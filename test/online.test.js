/* Online tables with the REAL js/online.js on several fake devices (fake-firebase.js,
 * no network). Run: node test/online.test.js
 * Set SH_ROOT=<other checkout> to run the same checks against older code. */
const { World, sleep, until, seedGroup } = require("./fake-firebase.js");
const E = require("../js/engine.js");

let pass = 0, fail = 0;
function ok(cond, label) { if (cond) pass++; else { fail++; console.log("  FAIL " + label); } }
async function section(name, fn) {
  try { await fn(); } catch (e) { fail++; console.log(`  FAIL ${name}: ${e.message}`); }
}

const PEOPLE = ["ann", "ben", "cal", "dee", "eve"];
async function people(world, uids) {
  const d = {};
  for (const u of uids) {
    d[u] = world.device(u, u, { online: true });
    collect(d[u]);
    await until(() => d[u].Online.groupId === "g1" && d[u].Online.me, u + " signed in");
  }
  return d;
}
const finished = [];
function collect(dev) { dev.document.addEventListener("online:finished", (e) => finished.push({ uid: dev.uid, rec: e.detail.record })); }

// The move a person's phone would make, from what THEIR phone knows only.
function moveFor(dev) {
  const O = dev.Online, t = O.table, pv = O.myPrivate, me = dev.uid;
  if (!t || !pv || t.status !== "playing") return null;
  const alive = t.seatOrder.filter((u) => t.deadUids.indexOf(u) < 0);
  const other = alive.find((u) => u !== me && t.termLimited.indexOf(u) < 0) || alive.find((u) => u !== me);
  const pres = t.presUid === me;
  if (t.phase === "nominate" && pres) return { type: "nominate", target: other };
  if (t.phase === "vote" && alive.indexOf(me) >= 0 && t.votedUids.indexOf(me) < 0) return { type: "vote", vote: "ja" };
  if (t.phase === "president_play" && pres && pv.drawn) return { type: "president_play", discard: 0, claim: pv.drawn.filter((c) => c === "L").length };
  if (t.phase === "chancellor_play" && t.chancellorUid === me && pv.passed) return { type: "chancellor_play", enact: 0 };
  if (t.phase === "veto" && pres) return { type: "veto", agree: true };
  if (t.phase === "power_peek" && pres) return { type: "power" };
  if (/^power_/.test(t.phase || "") && pres) return { type: "power", target: alive.find((u) => u !== me && t.investigatedUids.indexOf(u) < 0) };
  return null;
}
async function playUntil(devs, stop, label, ms) {
  const last = {};
  await until(async () => {
    if (stop()) return true;
    for (const d of Object.values(devs)) {
      const m = moveFor(d);
      const key = m && JSON.stringify([m, d.Online.table.events.length, d.Online.table.phase, d.Online.table.tracker]);
      if (m && last[d.uid] !== key) { last[d.uid] = key; await d.Online.submitAction(m); }
    }
    return false;
  }, label, ms || 15000);
}
async function startedTable(world, d, host, guests, opts) {
  const h = await d[host].Online.hostGame();
  for (const g of guests) await d[g].Online.joinTable(h.id);
  await until(() => d[host].Online.players.length === guests.length + 1, "everyone in the lobby");
  const s = await d[host].Online.startGame(opts || {});
  if (!s.ok) throw new Error("start: " + s.message);
  await d[host].Online.beginPlay();
  await until(() => [host].concat(guests).every((u) => d[u].Online.table && d[u].Online.table.status === "playing" && d[u].Online.myPrivate), "playing everywhere");
  return h.id;
}
const T = (w, id) => w.docs.get("groups/g1/tables/" + id);

/* Everything other people's phones were handed about this table must be free of
 * secrets: only their own private doc, never the host's copy or the move queue,
 * and nothing on the public table that gives a role or a card away. */
function leaksTo(world, uid, tid, hostUid) {
  const bad = [];
  let over = false;
  (world.received[uid] || []).forEach(({ path, data }) => {
    if (!path.includes("/tables/" + tid)) return;
    const rest = path.split("/tables/" + tid)[1];
    if (/^\/private\//.test(rest) && rest !== "/private/" + uid) bad.push(path);
    if (uid !== hostUid && /^\/(host|actions)\//.test(rest)) bad.push(path);
    if (rest === "") {
      if (data.phase === "gameover") { over = true; return; }
      if (/roleOf|hitlerUid|fascistUids|"role"|"deck":|"drawn"|"passed":\[|"learned"|"reveals"|"session"|"liberal"/.test(JSON.stringify(data))) bad.push(path + " " + JSON.stringify(data).slice(0, 200));
    }
    if (/^\/players\//.test(rest) && Object.keys(data).some((k) => ["name", "joinedAt"].indexOf(k) < 0)) bad.push(path + " " + JSON.stringify(data));
  });
  return { bad, over };
}

(async () => {
  await section("host reload", async () => {
    const w = new World(); seedGroup(w, "g1", PEOPLE.concat("zed"));
    const d = await people(w, PEOPLE.concat("zed"));
    const id = await startedTable(w, d, "ann", PEOPLE.slice(1));
    await playUntil(d, () => T(w, id).events.length >= 2, "two governments");
    const before = { roles: PEOPLE.map((u) => w.docs.get(`groups/g1/tables/${id}/private/${u}`).role).join(), events: JSON.stringify(T(w, id).events) };

    d.ann = d.ann.reload(); collect(d.ann);
    await until(() => d.ann.Online.groupId === "g1" && d.ann.Online.me, "host back");
    const list = await d.ann.Online.listTables();
    ok(list.some((t) => t.id === id), "the running game is listed for the host");
    const r = await d.ann.Online.joinTable(id);
    ok(r.ok === true, `the host gets back into the running game (${JSON.stringify(r)})`);
    if (!r.ok) return;
    await until(() => d.ann.Online.isHost, "and is still the host");
    ok(JSON.stringify(T(w, id).events) === before.events, "the history is unchanged");
    ok(PEOPLE.map((u) => w.docs.get(`groups/g1/tables/${id}/private/${u}`).role).join() === before.roles, "everyone keeps their role");

    d.cal = d.cal.reload(); collect(d.cal);
    await until(() => d.cal.Online.groupId === "g1" && d.cal.Online.me, "guest back");
    ok((await d.cal.Online.listTables()).some((t) => t.id === id), "the running game is listed for a guest who sits in it");
    ok(!(await d.zed.Online.listTables()).some((t) => t.id === id), "but not for someone who doesn't");
    const rg = await d.cal.Online.joinTable(id);
    ok(rg.ok === true, `a guest gets back in too (${JSON.stringify(rg)})`);
    const rz = await d.zed.Online.joinTable(id);
    ok(rz.ok === false && /already started/.test(rz.message) && !d.zed.Online.tableId, "a stranger is still refused");

    finished.length = 0;
    await playUntil(d, () => T(w, id).status === "finished", "the game finishes after both reloads");
    await until(() => finished.length, "recorded");
    await sleep(60);
    ok(finished.length === 1 && finished[0].uid === "ann", `recorded exactly once, by the host (${finished.map((f) => f.uid)})`);
    ok(finished[0].rec.id === id, "the record carries the table's id");
    PEOPLE.slice(1).concat("zed").forEach((u) => {
      const l = leaksTo(w, u, id, "ann");
      ok(l.bad.length === 0, `${u}'s phone never received a secret (${l.bad.slice(0, 2)})`);
      if (u !== "zed") ok(l.over, `${u} saw the end`);
    });
  });

  await section("host reload with computers", async () => {
    const w = new World(); seedGroup(w, "g1", ["ann", "ben"]);
    const d = await people(w, ["ann", "ben"]);
    const id = await startedTable(w, d, "ann", ["ben"], { computers: 5, level: "normal" });
    await playUntil(d, () => T(w, id).events.length >= 1, "first government");
    d.ann = d.ann.reload(); collect(d.ann);
    await until(() => d.ann.Online.groupId === "g1" && d.ann.Online.me, "host back");
    const r = await d.ann.Online.joinTable(id);
    ok(r.ok === true, "the host gets back into a game with computers");
    if (!r.ok) return;
    finished.length = 0;
    await playUntil(d, () => T(w, id).status === "finished", "the computers play on to the end");
    await until(() => finished.length, "recorded");
    ok(finished.length === 1 && finished[0].rec.players.filter((p) => /\(computer\)$/.test(p.name)).length === 5, "recorded once, computers marked");
    ok(leaksTo(w, "ben", id, "ann").bad.length === 0, "the guest never received a secret");
  });

  await section("reload between saving and clearing a move", async () => {
    const w = new World(); seedGroup(w, "g1", PEOPLE);
    const d = await people(w, PEOPLE);
    const id = await startedTable(w, d, "ann", PEOPLE.slice(1));
    const pres = T(w, id).presUid, target = PEOPLE.find((u) => u !== pres);
    // The host's phone dies at the first write it makes for this move.
    w.onWrite = (uid, op, p) => { if (uid === "ann" && !/actions/.test(p)) { w.onWrite = null; d.ann.kill(); } else if (uid === "ann" && op === "delete") { w.onWrite = null; d.ann.kill(); } };
    d[pres].Online.submitAction({ type: "nominate", target });
    await until(() => w.onWrite === null, "host died mid-move");
    await sleep(20);
    d.ann = d.ann.reload(); await until(() => d.ann.Online.groupId === "g1" && d.ann.Online.me, "host back");
    const r = await d.ann.Online.joinTable(id);
    if (!r.ok) throw new Error("rejoin refused: " + r.message);
    await until(() => T(w, id).phase === "vote", "the move survived the reload", 1500);
    ok(T(w, id).nomineeUid === target, "the nomination made before the reload stands");
    await until(() => w.count(`groups/g1/tables/${id}/actions/`) === 0, "queue cleared", 1500);
    ok(true, "the queue is cleared");
  });

  await section("reload at the last move", async () => {
    const w = new World(); seedGroup(w, "g1", PEOPLE);
    const d = await people(w, PEOPLE);
    const id = await startedTable(w, d, "ann", PEOPLE.slice(1));
    // The host's phone dies right after saving the finished game, before anything else.
    w.onWrite = (uid, op, p) => {
      if (!/\/host\/state$/.test(p) || op === "delete") return;
      if (JSON.parse(w.docs.get(p).s).phase === "gameover") { w.onWrite = null; d.ann.kill(); }
    };
    finished.length = 0;
    await playUntil(d, () => w.onWrite === null, "game over saved");
    await sleep(20);
    ok(finished.length === 0, "nothing recorded before the reload");
    d.ann = d.ann.reload(); collect(d.ann);
    await until(() => d.ann.Online.groupId === "g1" && d.ann.Online.me, "host back");
    const r = await d.ann.Online.joinTable(id);
    if (!r.ok) throw new Error("rejoin refused: " + r.message);
    await until(() => finished.length, "the result is recorded after the reload", 1500);
    await until(() => T(w, id).status === "finished", "table marked finished", 1500);
    await until(() => d.ben.Online.table && d.ben.Online.table.phase === "gameover", "guests see the end", 1500);
    ok(finished.length === 1, "exactly once");
  });

  await section("the same host on two devices", async () => {
    const w = new World(); seedGroup(w, "g1", PEOPLE);
    const d = await people(w, PEOPLE);
    const id = await startedTable(w, d, "ann", PEOPLE.slice(1));
    const old = d.ann; // left open, not reloaded
    d.ann = w.device("ann", "ann", { online: true }); collect(d.ann);
    await until(() => d.ann.Online.groupId === "g1" && d.ann.Online.me, "second device");
    const r = await d.ann.Online.joinTable(id);
    if (!r.ok) throw new Error("rejoin refused: " + r.message);
    finished.length = 0;
    let shrank = 0, len = 0;
    w.onWrite = (uid, op, p) => { if (p === "groups/g1/tables/" + id) { const n = (T(w, id).events || []).length; if (n < len) shrank++; len = n; } };
    await playUntil(d, () => T(w, id).status === "finished", "the game finishes");
    await sleep(60);
    ok(shrank === 0, "the older device never puts an old table back");
    ok(finished.length === 1, `recorded once (${finished.length})`);
    ok(old.Online.table && old.Online.table.phase === "gameover", "the older device follows along");
  });

  await section("a slow second load", async () => {
    const w = new World(); seedGroup(w, "g1", PEOPLE);
    const d = await people(w, PEOPLE);
    const id = await startedTable(w, d, "ann", PEOPLE.slice(1));
    await playUntil(d, () => T(w, id).events.length >= 1, "one government");
    d.ann = d.ann.reload(); await until(() => d.ann.Online.groupId === "g1" && d.ann.Online.me, "host back");
    // Moves waiting in the queue + a table snapshot: both used to load the saved state.
    const pres = T(w, id).presUid;
    if (pres !== "ann") { const m = moveFor(d[pres]); if (m) await d[pres].Online.submitAction(m); }
    w.received.ann = [];
    const r = await d.ann.Online.joinTable(id);
    if (!r.ok) throw new Error("rejoin refused: " + r.message);
    await sleep(80);
    const loads = w.received.ann.filter((x) => /\/host\/state$/.test(x.path) && x.data.session !== undefined).length;
    ok(loads >= 1, "the saved game was loaded");
    ok(w.count(`groups/g1/tables/${id}/actions/`) === 0, "the waiting move was handled");
  });

  await section("joining while the host starts", async () => {
    const w = new World(); seedGroup(w, "g1", PEOPLE.concat("zed"));
    const d = await people(w, PEOPLE.concat("zed"));
    const h = await d.ann.Online.hostGame();
    for (const g of PEOPLE.slice(1)) await d[g].Online.joinTable(h.id);
    await until(() => d.ann.Online.players.length === 5, "lobby full");
    let closed = null;
    d.zed.document.addEventListener("online:closed", (e) => { closed = e.detail || {}; });
    let late = null; // zed taps the game at the first write of the start
    w.onWrite = (uid, op, p) => { if (/\/host\/state$/.test(p) && !late) late = d.zed.Online.joinTable(h.id); };
    await d.ann.Online.startGame({});
    const r = await late;
    await sleep(60);
    const out = !d.zed.Online.tableId;
    ok(out, "someone who wasn't dealt in is not left on the table");
    ok(/already started/.test((r && r.message) || (closed && closed.message) || ""), "and is told the game has already started");
    ok(T(w, h.id).seatOrder.length === 5 && d.ben.Online.tableId === h.id, "the seated players stay");
  });

  await section("the list of open games", async () => {
    const w = new World(); seedGroup(w, "g1", ["ann", "ben", "cal", "zed"]);
    const d = await people(w, ["ann", "ben", "cal", "zed"]);
    const h = await d.ann.Online.hostGame();
    await d.ben.Online.joinTable(h.id); await d.cal.Online.joinTable(h.id);
    await until(() => d.ann.Online.players.length === 3, "three in the lobby");
    await sleep(40);
    const mine = (await d.zed.Online.listTables()).find((t) => t.id === h.id);
    ok(mine && mine.playerCount === 3, `the lobby says how many are in it (${mine && mine.playerCount})`);
    const old = { hostUid: "ben", hostName: "ben", status: "lobby", createdAt: { __ts: Date.now() - 48 * 3600e3 }, seatOrder: [], playerCount: 0, names: {} };
    w.docs.set("groups/g1/tables/old", old);
    w.docs.set("groups/g1/tables/fresh", Object.assign({}, old, { createdAt: { __ts: Date.now() - 3600e3 } }));
    const ids = (await d.zed.Online.listTables()).map((t) => t.id);
    ok(ids.indexOf("old") < 0, "a two-day-old lobby isn't listed");
    ok(ids.indexOf("fresh") >= 0, "an hour-old one is");
    ok(w.docs.has("groups/g1/tables/old"), "hidden, not deleted");
  });

  await section("a failed save", async () => {
    const w = new World(); seedGroup(w, "g1", PEOPLE);
    const d = await people(w, PEOPLE);
    const id = await startedTable(w, d, "ann", PEOPLE.slice(1));
    const pres = T(w, id).presUid, target = PEOPLE.find((u) => u !== pres);
    let fails = 0;
    w.failWrite = (uid, op, p) => { if (uid === "ann" && /\/host\/state$/.test(p) && fails < 2) { fails++; return true; } return false; };
    await d[pres].Online.submitAction({ type: "nominate", target });
    await until(() => T(w, id).phase === "vote", "the move is published after a failed save", 1500);
    ok(fails === 2, "the save really failed first");
  });

  await section("closing a table", async () => {
    const w = new World(); seedGroup(w, "g1", PEOPLE);
    const d = await people(w, PEOPLE);
    const id = await startedTable(w, d, "ann", PEOPLE.slice(1));
    await d.ann.Online.abortTable();
    await sleep(60);
    ok(w.count("groups/g1/tables/" + id) === 0, `nothing is left behind (${[...w.docs.keys()].filter((k) => k.includes(id))})`);
    ok(w.group("g1") && w.count("groups/g1/members/") === 5, "and nothing else is touched");
  });

  console.log(`online.test.js: ${pass} passed, ${fail} failed.`);
  process.exit(fail ? 1 : 0);
})();
