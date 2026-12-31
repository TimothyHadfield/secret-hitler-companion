/* ============================================================================
 * online.js — real-time ONLINE PLAY (Phase 1: lobby, secret roles, night).
 *
 * HOST-AUTHORITATIVE, serverless. One player hosts; their browser is the dealer
 * and referee. Public state lives in a table doc every group member can read;
 * each player's SECRETS live in a private doc only they can read (enforced by
 * firestore.rules). The pure rules live in js/engine.js; this module is the
 * Firestore sync + host loop around it.
 *
 * Data model (under the active group, so membership + recording come for free):
 *   groups/{gid}/tables/{tid}                       — public table + board state
 *   groups/{gid}/tables/{tid}/players/{uid}         — lobby seats (each writes own)
 *   groups/{gid}/tables/{tid}/private/{uid}         — that player's secrets (host writes)
 *   groups/{gid}/tables/{tid}/actions/{autoId}      — player action queue (later phases)
 *
 * ES module (loads AFTER cloud.js, reusing the same Firebase app so it shares
 * auth). Talks to app.js only through `window.Online` + `online:*` DOM events.
 * ==========================================================================*/
import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/12.16.0/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.16.0/firebase-auth.js";
import {
  getFirestore, doc, getDoc, setDoc, updateDoc, deleteDoc, collection, addDoc,
  getDocs, onSnapshot, serverTimestamp, query, where, runTransaction,
} from "https://www.gstatic.com/firebasejs/12.16.0/firebase-firestore.js";

// Reuse the app cloud.js created (same default app ⇒ same auth session).
const app = getApps().length ? getApp() : initializeApp(window.FIREBASE_CONFIG);
const auth = getAuth(app);
const db = getFirestore(app);
const E = () => window.Engine;

const MIN_PLAYERS = 5, MAX_PLAYERS = 10;

let me = null;                 // { uid, displayName }
let gid = null;                // active group id (mirrored from Cloud)
let tableId = null;            // the table we're at
let table = null;             // its public doc data
let players = [];              // [{ uid, name }]
let myPrivate = null;          // my secret doc
let subs = [];                 // active onSnapshot unsubscribers

// Host-only: the full authoritative game state + the action-processing pump.
let hostState = null;          // parsed full secret state (host device only)
let processing = false;        // reentrancy guard for the action loop
let rerun = false;             // an action snapshot arrived mid-process
let recorded = false;          // the finished game has been saved once
let closedOut = false;         // the finished table has been marked finished
let done = [];                 // ids of moves already dealt with (saved with the state)
let unswept = false;           // applied moves still sit in the queue
let loading = null;            // the one load of the saved state in flight
let resuming = false;          // picking a running game back up after a reload
// One referee at a time: the host's saved state names the page that runs the game.
// Reopening the game on another device (or tab) moves it there; the older page
// then stops refereeing and only shows the table.
const SESSION = newId();
let standby = false;
let lastCount = -1;            // lobby head count last written
const MAX_AGE_MS = 12 * 3600 * 1000; // older tables aren't listed (never deleted)

// Host-only: computer players in the seats nobody took. They run on the host's
// device (js/bots.js, same as Play vs computers), see only what a player would
// (publicView + their own privateView), and their moves are applied straight to
// the host's state, so they never touch the action queue or firestore.rules.
const BOT_NAMES = ["Ada", "Ben", "Cleo", "Dev", "Eli", "Fay", "Gus", "Hana", "Ivo"];
let bots = null;               // { level, uids: [...], mems: { uid: memory } }
let botTimer = null;
let lastPriv = {};             // uid -> JSON last written (skip unchanged private docs)
let lastPub = "";              // JSON of the last public projection written
const B = () => window.Bots;
const isBot = (u) => !!(bots && bots.uids.indexOf(u) >= 0);

const emit = (name, detail) => document.dispatchEvent(new CustomEvent(name, { detail }));
const myName = () =>
  (me && (me.displayName || (me.email || "").split("@")[0])) || "Player";
const isHost = () => !!(table && me && table.hostUid === me.uid);

function newId() {
  return (crypto.randomUUID && crypto.randomUUID()) ||
    "t-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function pathTable(t) { return doc(db, "groups", gid, "tables", t); }
function colPlayers(t) { return collection(db, "groups", gid, "tables", t, "players"); }
function pathPlayer(t, uid) { return doc(db, "groups", gid, "tables", t, "players", uid); }
function pathPrivate(t, uid) { return doc(db, "groups", gid, "tables", t, "private", uid); }
function colActions(t) { return collection(db, "groups", gid, "tables", t, "actions"); }
function pathHostState(t) { return doc(db, "groups", gid, "tables", t, "host", "state"); }

function stopSubs() { subs.forEach((u) => { try { u(); } catch (e) {} }); subs = []; }

function emitState() {
  emit("online:state", {
    table, players: players.slice(), myPrivate, tableId,
    isHost: isHost(), me,
  });
}

// --------------------------------------------------------------- listeners
function subscribe(t) {
  stopSubs();
  tableId = t;
  subs.push(onSnapshot(pathTable(t), (snap) => {
    table = snap.exists() ? { id: snap.id, ...snap.data() } : null;
    if (!table) { // host deleted / it vanished
      cleanupLocal();
      emit("online:closed", {});
      return;
    }
    // The deal happened without me (I tapped the game while it was starting).
    if (table.status !== "lobby" && (table.seatOrder || []).indexOf(me.uid) < 0) {
      deleteDoc(pathPlayer(t, me.uid)).catch(() => {});
      cleanupLocal();
      emit("online:closed", { message: "That game has already started." });
      return;
    }
    syncCount();
    runHostLoop();
    emitState();
  }, () => { /* permission/transient — ignore */ }));

  subs.push(onSnapshot(colPlayers(t), (snap) => {
    const list = [];
    snap.forEach((d) => list.push({ uid: d.id, ...d.data() }));
    // Keep a stable order: seatOrder if the game has started, else join time.
    players = list;
    syncCount();
    emitState();
  }, () => {}));

  subs.push(onSnapshot(pathPrivate(t, me.uid), (snap) => {
    myPrivate = snap.exists() ? snap.data() : null;
    emitState();
  }, () => {}));
}

// Lobby only: the host keeps the head count others see in "Open games".
function syncCount() {
  if (!isHost() || table.status !== "lobby" || hostState || !players.length) return;
  if (players.length === lastCount || players.length === table.playerCount) return;
  lastCount = players.length;
  updateDoc(pathTable(tableId), { playerCount: lastCount }).catch(() => { lastCount = -1; });
}

// The host watches the action queue and processes moves. Attached lazily once we
// know we're the host (only the host may read the queue), detached otherwise.
let actionsUnsub = null;
function ensureHostLoop() {
  if (isHost() && !standby && !actionsUnsub && tableId) {
    actionsUnsub = onSnapshot(colActions(tableId), (snap) => { processActions(snap); }, () => {});
  } else if ((!isHost() || standby) && actionsUnsub) {
    try { actionsUnsub(); } catch (e) {}
    actionsUnsub = null;
  }
}

function cleanupLocal() {
  stopSubs();
  if (actionsUnsub) { try { actionsUnsub(); } catch (e) {} actionsUnsub = null; }
  tableId = null; table = null; players = []; myPrivate = null;
  hostState = null; processing = false; rerun = false; recorded = false; closedOut = false;
  done = []; unswept = false; loading = null; resuming = false; standby = false; lastCount = -1;
  clearTimeout(botTimer); botTimer = null; bots = null; lastPriv = {}; lastPub = "";
  // Back at the browser: pick up whichever group is active now.
  if (window.Cloud && window.Cloud.groupId) gid = window.Cloud.groupId;
}

// ----------------------------------------------------------- lobby actions
async function hostGame() {
  if (!me) return { ok: false, message: "Sign in to host a game." };
  if (!gid) return { ok: false, message: "Join or create a group first — online games belong to a group." };
  const t = newId();
  try {
    await setDoc(pathTable(t), {
      hostUid: me.uid,
      hostName: myName(),
      status: "lobby",
      createdAt: serverTimestamp(),
      seatOrder: [],
      firstPres: 0,
      playerCount: 0,
      names: {},
    });
    await setDoc(pathPlayer(t, me.uid), { name: myName(), joinedAt: serverTimestamp() });
    subscribe(t);
    return { ok: true, id: t };
  } catch (e) { return { ok: false, message: humanError(e) }; }
}

async function listTables() {
  if (!me || !gid) return [];
  try {
    const q = query(collection(db, "groups", gid, "tables"), where("status", "in", ["lobby", "night", "playing"]));
    const snap = await getDocs(q);
    const out = [];
    snap.forEach((d) => {
      const x = d.data();
      const at = x.createdAt && x.createdAt.toMillis ? x.createdAt.toMillis() : Date.now();
      if (Date.now() - at > MAX_AGE_MS) return;
      // A running game is only of use to the people sitting in it (they can get back in).
      if (x.status !== "lobby" && (x.seatOrder || []).indexOf(me.uid) < 0) return;
      out.push({ id: d.id, hostName: x.hostName || "Someone", status: x.status, playerCount: x.playerCount || 0 });
    });
    return out;
  } catch (e) { return []; }
}

async function joinTable(t) {
  if (!me || !gid) return { ok: false, message: "Sign in and join a group first." };
  try {
    const snap = await getDoc(pathTable(t));
    if (!snap.exists()) return { ok: false, message: "That game is no longer available." };
    const x = snap.data();
    if (x.status !== "lobby") {
      // Running: only the people dealt into it come back (after a reload). They get
      // the public table and their own private doc, exactly as before the reload.
      if ((x.seatOrder || []).indexOf(me.uid) < 0) return { ok: false, message: "That game has already started." };
      subscribe(t);
      return { ok: true };
    }
    await setDoc(pathPlayer(t, me.uid), { name: myName(), joinedAt: serverTimestamp() });
    subscribe(t);
    return { ok: true };
  } catch (e) { return { ok: false, message: humanError(e) }; }
}

async function leaveTable() {
  if (!tableId) return { ok: true };
  const t = tableId;
  const wasHost = isHost();
  try {
    // The host leaving the lobby ends the table (they're the dealer). During a
    // game we just drop the player doc; abandonment handling comes in a later phase.
    if (wasHost && table && table.status === "lobby") {
      await abortTable();
    } else {
      try { await deleteDoc(pathPlayer(t, me.uid)); } catch (e) {}
    }
  } catch (e) {}
  cleanupLocal();
  emit("online:left", {});
  return { ok: true };
}

async function abortTable() {
  if (!tableId || !isHost()) return { ok: false };
  const t = tableId;
  const seated = new Set((table.seatOrder || []).concat(players.map((p) => p.uid)).filter((u) => !/^cpu-/.test(u)));
  standby = true; hostState = null; clearTimeout(botTimer); botTimer = null; // no more refereeing
  try {
    // Best-effort teardown of the docs this table created (host-scoped, per-doc;
    // never a wholesale delete — see DATA_SAFETY.md). The rules let the host delete
    // the secret docs but not list them, so those go by name.
    const gone = [...seated].map((u) => pathPrivate(t, u)).concat(pathHostState(t));
    await Promise.all(gone.map((r) => deleteDoc(r).catch(() => {})));
    for (const sub of ["players", "actions"]) {
      try {
        const snap = await getDocs(collection(db, "groups", gid, "tables", t, sub));
        for (const d of snap.docs) { try { await deleteDoc(d.ref); } catch (e) {} }
      } catch (e) {}
    }
    await deleteDoc(pathTable(t));
  } catch (e) {}
  cleanupLocal();
  emit("online:closed", {});
  return { ok: true };
}

// ----------------------------------------------------- host: start the game
// Builds the full authoritative state (js/engine.js), writes every player's
// SECRET private doc + the public table doc + the host-only secret state, and
// flips the table to "night". Only the host runs this (rules enforce it).
// opts.computers: how many computer players fill empty seats; opts.level: their level.
async function startGame(opts) {
  if (!isHost()) return { ok: false, message: "Only the host can start the game." };
  opts = opts || {};
  const humans = players.slice();
  const want = Math.max(0, Math.min(MAX_PLAYERS - humans.length, opts.computers | 0));
  const taken = new Set(humans.map((p) => (p.name || "").toLowerCase()));
  const botList = [];
  for (let i = 0; botList.length < want && i < BOT_NAMES.length; i++) {
    if (taken.has(BOT_NAMES[i].toLowerCase())) continue;
    botList.push({ uid: "cpu-" + (i + 1), name: BOT_NAMES[i] });
  }
  const roster = humans.concat(botList);
  if (roster.length < MIN_PLAYERS) return { ok: false, message: `Need at least ${MIN_PLAYERS} players.` };
  if (roster.length > MAX_PLAYERS) return { ok: false, message: `Secret Hitler is ${MIN_PLAYERS}–${MAX_PLAYERS} players.` };
  try {
    hostState = E().initGame(roster.map((p) => ({ uid: p.uid, name: p.name || "Player" })), Math.random);
    const level = B() && B().LEVELS.indexOf(opts.level) >= 0 ? opts.level : "normal";
    bots = botList.length ? { level, uids: botList.map((b) => b.uid), mems: {} } : null;
    if (bots) bots.uids.forEach((u) => { bots.mems[u] = B().newMemory(); });
    recorded = false; closedOut = false; lastPriv = {}; lastPub = "";
    done = []; unswept = false; standby = false;
    await pushState(true);
    await updateDoc(pathTable(tableId), { status: "night", playerCount: hostState.n, names: hostState.names,
      botUids: bots ? bots.uids : [], botLevel: bots ? level : null });
    return { ok: true };
  } catch (e) { return { ok: false, message: humanError(e) }; }
}

// Host advances the night reveal → live play. The engine is already at the first
// nomination; this only flips the table status so clients switch views.
async function beginPlay() {
  if (!isHost()) return { ok: false, message: "Only the host can start play." };
  try { await updateDoc(pathTable(tableId), { status: "playing" }); return { ok: true }; }
  catch (e) { return { ok: false, message: humanError(e) }; }
}

// --------------------------------------------------- host: the action pump
// Write the current authoritative state out: the host-only secret copy (so a
// host reload can resume), the PUBLIC projection (table doc), and each player's
// PRIVATE doc. Firestore forbids nested arrays, so the secret blob is a JSON
// string; the public/private views are plain maps the rules already allow.
// To save Firestore writes, the public table and each private doc are written only
// when they actually changed, and computers get no private doc (they live here).
async function pushState(first) {
  if (!hostState || standby) return;
  const t = tableId;
  observeBots();
  await saveHostState(t, first);
  if (tableId !== t || !hostState) return;
  const pub = E().publicView(hostState);
  const pubJ = JSON.stringify(pub);
  if (pubJ !== lastPub) { await updateDoc(pathTable(t), pub); lastPub = pubJ; }
  await Promise.all(hostState.seatOrder.map(async (uid) => {
    if (isBot(uid)) return;
    const pv = E().privateView(hostState, uid);
    const j = JSON.stringify(pv);
    if (lastPriv[uid] === j) return;
    await setDoc(pathPrivate(t, uid), pv);
    lastPriv[uid] = j;
  }));
  if (tableId !== t || !hostState) return;
  if (hostState.phase === "gameover") {
    if (!recorded) { recorded = true; finishGame(); }
    if (!closedOut) { await updateDoc(pathTable(t), { status: "finished" }); closedOut = true; }
  }
  scheduleBots();
}

// The secret copy, written only while this page is still the referee: a page that
// slept through a move to another device must not put its old game back.
const takenOver = () => Object.assign(new Error("This game is running on another device."), { code: "taken-over" });
async function saveHostState(t, first) {
  const data = {
    s: JSON.stringify(hostState), b: bots ? JSON.stringify(botsForSave()) : null,
    done: done.slice(-60), session: SESSION, updatedAt: serverTimestamp(),
  };
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(pathHostState(t));
    if (!first && (!snap.exists() || (snap.data().session && snap.data().session !== SESSION))) throw takenOver();
    tx.set(pathHostState(t), data);
  });
}
// Publishing failed. Another page took over: stand down. Anything else: try again.
function pushFailed(e, wait) {
  clearTimeout(botTimer); botTimer = null;
  if (e && e.code === "taken-over") { standby = true; hostState = null; bots = null; ensureHostLoop(); return; }
  if (hostState) botTimer = setTimeout(retryPush, wait);
}

// Load the saved game and take over as its referee. One load at a time: a second,
// slower one could otherwise put an older state back.
function loadHostState() {
  if (hostState || standby || !tableId) return Promise.resolve();
  if (!loading) {
    const p = readHostState(tableId).finally(() => { if (loading === p) loading = null; });
    loading = p;
  }
  return loading;
}
async function readHostState(t) {
  const x = await runTransaction(db, async (tx) => {
    const snap = await tx.get(pathHostState(t));
    if (!snap.exists() || !snap.data().s) return null;
    tx.update(pathHostState(t), { session: SESSION });
    return snap.data();
  });
  if (!x || tableId !== t || standby || hostState) return;
  hostState = JSON.parse(x.s);
  done = Array.isArray(x.done) ? x.done.slice() : [];
  recorded = false; closedOut = false; lastPriv = {}; lastPub = "";
  const b = x.b ? JSON.parse(x.b) : null;
  bots = b && b.uids && b.uids.length ? b : null;
  if (bots) bots.uids.forEach((u) => { if (!bots.mems[u]) bots.mems[u] = B().newMemory(); });
}

// ------------------------------------------------- host: computer players
function botsForSave() {
  const m = {};
  Object.keys(bots.mems).forEach((u) => { m[u] = Object.assign({}, bots.mems[u], { cache: null }); });
  return { level: bots.level, uids: bots.uids, mems: m };
}
// Every computer watches every state (votes are only public until the next election).
function observeBots() {
  if (!bots || !hostState || !B()) return;
  const pub = E().publicView(hostState);
  bots.uids.forEach((u) => { B().observe(bots.mems[u], pub, E().privateView(hostState, u), u); });
}
// The computers' next moves: every computer vote at once (votes are simultaneous),
// otherwise the one computer the game is waiting on.
function nextBotActions() {
  if (!bots || !hostState || !B()) return [];
  observeBots();
  const pub = E().publicView(hostState);
  const out = [];
  for (const u of hostState.seatOrder) {
    if (!isBot(u)) continue;
    const a = B().act(pub, E().privateView(hostState, u), u, bots.level, bots.mems[u], Math.random);
    if (!a) continue;
    out.push(Object.assign({ by: u }, a));
    if (a.type !== "vote") break;
  }
  if (out.length > 1) return out.filter((a) => a.type === "vote");
  return out;
}
function botDelay() { return (window.Solo && window.Solo.delay != null) ? window.Solo.delay : 900; }
function scheduleBots() {
  clearTimeout(botTimer); botTimer = null;
  if (!isHost() || !bots || !hostState || !table || table.status !== "playing" || hostState.phase === "gameover") return;
  const acts = nextBotActions();
  if (!acts.length) return; // waiting on a person
  botTimer = setTimeout(runBots, acts[0].type === "vote" ? Math.round(botDelay() * 0.35) : botDelay());
}
async function runBots() {
  botTimer = null;
  if (processing) { botTimer = setTimeout(runBots, 300); return; }
  if (!isHost() || !hostState || !table || table.status !== "playing") return;
  processing = true;
  let changed = false, failed = null;
  try {
    for (const a of nextBotActions()) {
      const r = E().applyAction(hostState, a, Math.random);
      if (r.ok) { hostState = r.state; changed = true; }
      if (hostState.phase === "gameover") break;
    }
    if (changed) await pushState();
  } catch (e) { failed = e; /* a write failed: publish again shortly */ }
  finally {
    processing = false;
    if (failed) pushFailed(failed, 1500);
    if (rerun) { rerun = false; processCatchUp(); }
    else if (failed) { /* retried above */ }
    else if (!changed) botTimer = setTimeout(scheduleBots, 1500);
  }
}
async function retryPush() {
  botTimer = null;
  if (processing) { botTimer = setTimeout(retryPush, 300); return; }
  processing = true;
  try { await pushState(); } catch (e) { pushFailed(e, 3000); return; }
  finally { processing = false; }
  if (rerun || unswept) { rerun = false; processCatchUp(); }
}

// Drain the action queue: apply each move to the authoritative state (invalid
// ones are dropped), publish the new state once, and only then clear the queue, so
// a reload in between never loses a move. `done` keeps a move that is still in the
// queue from being applied twice. Serialized via `processing`; a snapshot that
// lands mid-run re-runs afterwards.
async function processActions(snap) {
  if (!isHost() || standby || (!hostState && table.status === "lobby")) return;
  if (processing) { rerun = true; return; }
  const t = tableId;
  processing = true;
  let failed = null;
  try {
    await loadHostState();
    if (!hostState || tableId !== t) return;
    const docs = snap.docs.slice().sort((a, b) => {
      const ta = a.data().at && a.data().at.toMillis ? a.data().at.toMillis() : 0;
      const tb = b.data().at && b.data().at.toMillis ? b.data().at.toMillis() : 0;
      return ta - tb;
    });
    let changed = false;
    for (const d of docs) {
      if (done.indexOf(d.id) >= 0) continue;
      done.push(d.id);
      const res = E().applyAction(hostState, d.data(), Math.random);
      if (res.ok) { hostState = res.state; changed = true; }
    }
    if (docs.length) unswept = true;
    if (changed) await pushState();
    if (standby || tableId !== t) return;
    let left = 0;
    for (const d of docs) { try { await deleteDoc(d.ref); } catch (e) { left++; } }
    if (tableId === t) unswept = left > 0;
  } catch (e) { failed = e; }
  finally {
    if (tableId === t) {
      processing = false;
      if (failed) pushFailed(failed, 1500);
      if (rerun) { rerun = false; await processCatchUp(); }
    }
  }
}

// A player (including the host) submits a move; the host applies it. `by` is
// pinned to the sender so the rules can verify authorship.
async function submitAction(action) {
  if (!me || !tableId) return { ok: false, message: "Not at a table." };
  try {
    await addDoc(colActions(tableId), Object.assign({}, action, { by: me.uid, at: serverTimestamp() }));
    return { ok: true };
  } catch (e) { return { ok: false, message: humanError(e) }; }
}

// The game finished — record it to the group as an ordinary reviewable game
// (true roles included), by the host. app.js saves + uploads it. The record carries
// the table's id, so finishing again after a reload can't record it twice.
function finishGame() {
  const rec = E().toRecordedGame(hostState);
  // Computers are marked in the recorded game so they never merge with a real friend's name.
  if (bots) hostState.seatOrder.forEach((u, i) => { if (isBot(u) && rec.players[i]) rec.players[i].name += " (computer)"; });
  rec.id = tableId;
  rec.groupId = gid; // the table's group, even if the host switched groups meanwhile
  emit("online:finished", { record: rec, isHost: isHost() });
}

// Called from the table snapshot: keep the host loop attached and, on a host
// reload mid-game, reload the authoritative state and resume.
function runHostLoop() {
  ensureHostLoop();
  if (!isHost() || standby) return;
  if ((table.status === "playing" || table.status === "night") && !hostState) resume();
  else if (hostState && !botTimer && !processing) scheduleBots(); // e.g. night → playing
}
// Publishing right after the load repairs whatever the reload cut short (a table or
// private doc not yet written, a finished game not yet recorded).
async function resume() {
  if (resuming) return;
  const t = tableId;
  resuming = true;
  let again = false;
  try { await loadHostState(); } catch (e) { again = true; }
  if (tableId !== t) return;
  resuming = false;
  if (again) { setTimeout(() => { if (tableId === t) runHostLoop(); }, 3000); return; }
  if (hostState && !standby) { unswept = true; await retryPush(); }
}
async function processCatchUp() {
  try { const s = await getDocs(colActions(tableId)); await processActions(s); } catch (e) {}
}

// -------------------------------------------------------------- auth bridge
onAuthStateChanged(auth, (u) => {
  me = u ? { uid: u.uid, email: u.email, displayName: u.displayName } : null;
  if (!me) { cleanupLocal(); emit("online:left", {}); }
  emitState();
});
// The active group is owned by cloud.js; mirror it so a group switch is seen here.
document.addEventListener("cloud:groups", (e) => {
  const next = (e.detail && e.detail.activeGroupId) || (window.Cloud && window.Cloud.groupId) || null;
  // While at a table, its group is fixed: every table path is built from `gid`,
  // so following a group switch would aim the game's writes at another group.
  if (next !== gid && !tableId) gid = next;
});
document.addEventListener("cloud:ready-to-sync", () => {
  if (!tableId) gid = (window.Cloud && window.Cloud.groupId) || gid;
});

function humanError(e) {
  const c = (e && e.code) || "";
  if (c.includes("permission-denied")) return "You don't have access to that game.";
  if (c.includes("unavailable") || c.includes("network")) return "Connection problem — check your internet.";
  return (e && e.message) || "Something went wrong.";
}

window.Online = {
  get me() { return me; },
  get groupId() { return gid; },
  get tableId() { return tableId; },
  get table() { return table; },
  get players() { return players.slice(); },
  get myPrivate() { return myPrivate; },
  get isHost() { return isHost(); },
  MIN_PLAYERS, MAX_PLAYERS,

  hostGame,
  listTables,
  async joinTable(t) { try { return await joinTable(t); } catch (e) { return { ok: false, message: humanError(e) }; } },
  async leaveTable() { try { return await leaveTable(); } catch (e) { return { ok: false, message: humanError(e) }; } },
  async startGame(opts) { try { return await startGame(opts); } catch (e) { return { ok: false, message: humanError(e) }; } },
  async beginPlay() { try { return await beginPlay(); } catch (e) { return { ok: false, message: humanError(e) }; } },
  async abortTable() { try { return await abortTable(); } catch (e) { return { ok: false, message: humanError(e) }; } },
  async submitAction(a) { try { return await submitAction(a); } catch (e) { return { ok: false, message: humanError(e) }; } },
  refresh: emitState,
};

// Pick up the group if cloud.js already resolved it before we loaded.
if (window.Cloud && window.Cloud.groupId) gid = window.Cloud.groupId;
emit("online:loaded", {});
