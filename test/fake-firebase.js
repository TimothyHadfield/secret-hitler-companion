/* An in-memory stand-in for Firebase, so js/cloud.js and js/online.js run for real
 * in Node with several "devices" and no network. Used by sync.test.js and
 * online.test.js.
 *
 * - One `World` = one database. `world.device(uid, name)` loads the REAL module
 *   sources with their own window, document and localStorage.
 * - `mayRead` / `mayWrite` repeat firestore.rules for the paths used here (the
 *   real rules are tested by rules.test.js and online.e2e.mjs on the emulator).
 * - `world.received[uid]` keeps every document any device of that person was
 *   ever handed, which is what the "nobody else sees a role" test reads.
 * - `device.kill()` = the tab is gone: its timers and pending calls never return,
 *   its localStorage stays.
 */
const fs = require("fs");
const path = require("path");
const ROOT = process.env.SH_ROOT || path.join(__dirname, "..");

const never = new Promise(() => {});
const denied = () => Object.assign(new Error("Missing or insufficient permissions."), { code: "permission-denied" });
const copy = (v) => JSON.parse(JSON.stringify(v));
const NOW = { __now: true };

class World {
  constructor() {
    this.docs = new Map();      // "a/b/c/d" -> data
    this.listeners = new Set();
    this.received = {};         // uid -> [{ path, data }]
    this.writes = [];           // { uid, op, path }
    this.clock = Date.now();
    this.failWrite = null;      // (uid, op, path) => true makes that write reject
    this.onWrite = null;        // (uid, op, path) => void, after a write landed
    this.seq = 0;
  }
  // ------------------------------------------------- firestore.rules, repeated
  group(gid) { return this.docs.get("groups/" + gid); }
  member(uid, gid) { const g = this.group(gid); return !!g && g.memberUids.indexOf(uid) >= 0; }
  mayRead(uid, p) {
    if (p[0] === "profiles") return p[1] === uid;
    if (p[0] !== "groups") return false;
    if (p.length === 2) return true;
    if (!this.member(uid, p[1])) return false;
    if (p[2] !== "tables" || p.length <= 4) return true;
    const t = this.docs.get(p.slice(0, 4).join("/"));
    if (p[4] === "players") return true;
    if (p[4] === "private") return p[5] === uid;
    return !!t && t.hostUid === uid; // host, actions
  }
  mayWrite(uid, op, p, next) {
    const old = this.docs.get(p.join("/"));
    if (op === "set") op = old ? "update" : "create";
    if (p[0] === "profiles") {
      if (p.length === 2) return p[1] === uid && op !== "delete";
      if (p[2] === "invites") return op === "create" ? next.from === uid : op === "delete" && p[1] === uid;
      return p[1] === uid;
    }
    if (p[0] !== "groups") return false;
    if (p.length === 2) return op === "create" ? next.ownerUid === uid : !!old;
    if (!this.member(uid, p[1])) return false;
    if (p[2] === "members") return true;
    if (p[2] === "games") {
      if (op === "create") return next.createdBy === uid;
      if (!old) return false; // the rule reads resource.data, which isn't there
      if (op === "delete") return old.createdBy === uid || this.group(p[1]).ownerUid === uid;
      return old.createdBy === uid && Object.keys(next).every((k) => k === "result" || JSON.stringify(next[k]) === JSON.stringify(old[k]));
    }
    if (p[2] === "tables") {
      const t = this.docs.get(p.slice(0, 4).join("/")), host = !!t && t.hostUid === uid;
      if (p.length === 4) return op === "create" ? next.hostUid === uid && next.status === "lobby" : !!old && old.hostUid === uid;
      if (p[4] === "players") return p[5] === uid || (op === "delete" && host);
      if (p[4] === "actions") return op === "create" ? next.by === uid : host;
      return host; // private, host
    }
    return false;
  }
  // -------------------------------------------------------------------- data
  stamp(v) {
    if (v === NOW) { this.clock += 1; return { __ts: this.clock }; }
    if (v === undefined) throw new Error("Unsupported field value: undefined");
    if (Array.isArray(v)) {
      if (v.some(Array.isArray)) throw new Error("Nested arrays are not supported");
      return v.map((x) => this.stamp(x));
    }
    if (v && typeof v === "object") { const o = {}; Object.keys(v).forEach((k) => { o[k] = this.stamp(v[k]); }); return o; }
    return v;
  }
  put(uid, op, p, data) {
    const key = p.join("/"), old = this.docs.get(key);
    if (op === "update" && !old) throw Object.assign(new Error("No document to update"), { code: "not-found" });
    let next = null;
    if (op !== "delete") {
      next = this.stamp(data);
      if (op === "update" || op === "merge") next = Object.assign({}, old || {}, next);
    }
    if (!this.mayWrite(uid, op === "merge" ? "set" : op, p, next)) throw denied();
    if (this.failWrite && this.failWrite(uid, op, key)) throw Object.assign(new Error("backend unavailable"), { code: "unavailable" });
    if (op === "delete") this.docs.delete(key); else this.docs.set(key, next);
    this.writes.push({ uid, op, path: key });
    if (this.onWrite) this.onWrite(uid, op, key);
    for (const l of [...this.listeners]) l.changed(key);
  }
  under(colPath) {
    const pre = colPath.join("/") + "/", n = colPath.length + 1;
    return [...this.docs.keys()].filter((k) => k.startsWith(pre) && k.split("/").length === n);
  }
  count(prefix) { return [...this.docs.keys()].filter((k) => k.startsWith(prefix)).length; }

  // ------------------------------------------------------------------ devices
  device(uid, name, opts) {
    opts = opts || {};
    const world = this, store = opts.store || new Map();
    let dead = false;
    const timers = new Set();
    const live = (fn) => new Promise((res, rej) => {
      setImmediate(() => {
        if (dead) return;
        let v, err;
        try { v = fn(); } catch (e) { err = e; }
        setImmediate(() => { if (!dead) { if (err) rej(err); else res(v); } });
      });
    });
    const unstamp = (v) => {
      if (Array.isArray(v)) return v.map(unstamp);
      if (v && typeof v === "object") {
        if ("__ts" in v) return { toMillis: () => v.__ts };
        const o = {}; Object.keys(v).forEach((k) => { o[k] = unstamp(v[k]); }); return o;
      }
      return v;
    };
    const snapOf = (key) => {
      const p = key.split("/"), has = world.docs.has(key), d = has ? copy(world.docs.get(key)) : null;
      if (has) (world.received[uid] = world.received[uid] || []).push({ path: key, data: d });
      return { id: p[p.length - 1], ref: { p, id: p[p.length - 1] }, exists: () => has, data: () => (has ? unstamp(d) : undefined) };
    };
    const readDoc = (ref) => { if (!world.mayRead(uid, ref.p)) throw denied(); return snapOf(ref.p.join("/")); };
    const readCol = (c) => {
      if (!world.mayRead(uid, c.p.concat(uid + "?"))) throw denied();
      let keys = world.under(c.p);
      (c.where || []).forEach(([f, op, val]) => { keys = keys.filter((k) => { const x = world.docs.get(k)[f]; return op === "in" ? val.indexOf(x) >= 0 : x === val; }); });
      const docs = keys.map(snapOf);
      return { docs, forEach: (fn) => docs.forEach(fn), size: docs.length };
    };
    const ref = (base, segs) => { const p = (base && base.p ? base.p : []).concat(segs); if (p.some((s) => typeof s !== "string" || !s)) throw new Error("bad path " + JSON.stringify(p)); return { p, id: p[p.length - 1] }; };
    const FB = {
      initializeApp: () => ({}), getApps: () => [{}], getApp: () => ({}),
      getAuth: () => ({ currentUser: null }), connectAuthEmulator() {}, connectFirestoreEmulator() {},
      GoogleAuthProvider: class {}, signInWithPopup: async () => {}, createUserWithEmailAndPassword: async () => {},
      signInWithEmailAndPassword: async () => {}, signOut: async () => {}, updateProfile: async () => {},
      onAuthStateChanged: (a, cb) => { setImmediate(() => { if (!dead) cb({ uid, email: uid + "@example.com", displayName: name }); }); return () => {}; },
      getFirestore: () => ({}), serverTimestamp: () => NOW,
      doc: (base, ...segs) => ref(base, segs), collection: (base, ...segs) => ref(base, segs),
      where: (f, op, val) => [f, op, val], query: (c, ...w) => ({ p: c.p, where: w }),
      getDoc: (r) => live(() => readDoc(r)), getDocs: (c) => live(() => readCol(c)),
      setDoc: (r, d, o) => live(() => world.put(uid, o && o.merge ? "merge" : "set", r.p, d)),
      updateDoc: (r, d) => live(() => world.put(uid, "update", r.p, d)),
      deleteDoc: (r) => live(() => world.put(uid, "delete", r.p)),
      addDoc: (c, d) => { const r = ref(c, ["auto" + (++world.seq)]); return live(() => { world.put(uid, "set", r.p, d); return r; }); },
      runTransaction: (db, fn) => live(() => 0).then(async () => {
        const todo = [];
        const out = await fn({
          get: (r) => live(() => readDoc(r)),
          set: (r, d, o) => todo.push([o && o.merge ? "merge" : "set", r, d]),
          update: (r, d) => todo.push(["update", r, d]),
          delete: (r) => todo.push(["delete", r]),
        });
        await live(() => todo.forEach(([op, r, d]) => world.put(uid, op, r.p, d)));
        return out;
      }),
      onSnapshot: (target, cb, onErr) => {
        const isDoc = target.p.length % 2 === 0, key = target.p.join("/");
        let off = false, queued = false;
        const fire = () => {
          if (queued) return;
          queued = true;
          setImmediate(() => {
            queued = false;
            if (off || dead) return;
            let s;
            try { s = isDoc ? readDoc(target) : readCol(target); } catch (e) { off = true; world.listeners.delete(l); if (onErr) onErr(e); return; }
            cb(s);
          });
        };
        const l = { changed: (k) => { if (isDoc ? k === key : k.startsWith(key + "/") && k.split("/").length === target.p.length + 1) fire(); } };
        world.listeners.add(l); fire();
        return () => { off = true; world.listeners.delete(l); };
      },
    };
    const document = new EventTarget();
    const window = {
      FIREBASE_CONFIG: {}, addEventListener() {}, Engine: require(path.join(ROOT, "js", "engine.js")),
      Bots: require(path.join(ROOT, "js", "bots.js")), Solo: { delay: 1 },
    };
    const localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
    const run = (file) => {
      const src = fs.readFileSync(path.join(ROOT, "js", file), "utf8")
        .replace(/import\s*(\{[\s\S]*?\})\s*from\s*"https:\/\/www\.gstatic\.com[^"]+";/g, (all, names) => `const ${names.replace(/ as /g, ": ")} = FB;`);
      new Function("window", "document", "localStorage", "location", "history", "navigator", "crypto", "FB", "setTimeout", "clearTimeout", "\"use strict\";" + src)(
        window, document, localStorage, { search: "", origin: "http://x", pathname: "/" }, { replaceState() {} }, { onLine: true }, globalThis.crypto, FB,
        (fn, ms) => { const h = setTimeout(() => { timers.delete(h); if (!dead) fn(); }, Math.min(ms, opts.maxWait || 40)); timers.add(h); return h; },
        (h) => { timers.delete(h); clearTimeout(h); });
    };
    run("cloud.js");
    if (opts.online) run("online.js");
    return {
      uid, name, window, document, store,
      get Cloud() { return window.Cloud; }, get Online() { return window.Online; },
      games: () => JSON.parse(store.get("secretHitler.games.v1") || "[]"),
      setGames: (g) => store.set("secretHitler.games.v1", JSON.stringify(g)),
      kill() { dead = true; timers.forEach(clearTimeout); timers.clear(); },
      reload(o) { this.kill(); return world.device(uid, name, Object.assign({}, opts, o || {}, { store })); },
    };
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, label, ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < (ms || 4000)) { const v = await fn(); if (v) return v; await sleep(4); }
  throw new Error("timed out: " + label);
}
/** A group with these people in it, everyone's profile pointing at it. */
function seedGroup(world, gid, uids) {
  world.docs.set("groups/" + gid, { name: "Friday", ownerUid: uids[0], inviteCode: "X", memberUids: uids.slice() });
  uids.forEach((u) => {
    world.docs.set("profiles/" + u, { displayName: u, groupIds: [gid] });
    world.docs.set("groups/" + gid + "/members/m-" + u, { displayName: u, uid: u });
  });
}
module.exports = { World, sleep, until, seedGroup, never };
