/* Cloud sync with the REAL js/cloud.js on several fake devices (fake-firebase.js,
 * no network). Run: node test/sync.test.js
 * Set SH_ROOT=<other checkout> to run the same checks against older code. */
const { World, sleep, until, seedGroup } = require("./fake-firebase.js");

let pass = 0, fail = 0;
function ok(cond, label) { if (cond) pass++; else { fail++; console.log("  FAIL " + label); } }
async function section(name, fn) {
  try { await fn(); } catch (e) { fail++; console.log(`  FAIL ${name}: ${e.message}`); }
}
const game = (id) => ({
  id, players: ["Ann", "Ben", "Cal", "Dee", "Eve"].map((name) => ({ name })), playerCount: 5, firstPres: 0,
  events: [{ type: "gov", presidentIdx: 0, chancellorIdx: 1, claimLibs: 1, conflict: false, enacted: "L" }],
  roundMods: {}, result: { winner: "Liberal", hitlerIdx: 2, fascistIdxs: [3] }, date: "2026-12-30T00:00:00.000Z",
});
async function device(w, uid, opts) {
  const d = w.device(uid, uid, opts);
  await until(() => d.Cloud.groupId === "g1" && d.Cloud.status === "idle", uid + " signed in");
  d.Cloud.setUploadAllowed(true);
  return d;
}
const cloudGames = (w) => w.count("groups/g1/games/");
const drop = (d, id) => d.setGames(d.games().filter((g) => g.id !== id)); // what Stats.deleteGame does

(async () => {
  await section("a deleted game stays deleted", async () => {
    const w = new World(); seedGroup(w, "g1", ["ann", "ben"]);
    const phone = await device(w, "ann"), laptop = await device(w, "ann"), ben = await device(w, "ben");
    phone.setGames([game("x"), game("keep")]);
    await phone.Cloud.sync(); await laptop.Cloud.sync(); await ben.Cloud.sync();
    ok(cloudGames(w) === 2 && ben.games().length === 2 && laptop.games().length === 2, "everyone has both games");

    const r = await phone.Cloud.deleteGame("x", "g1"); drop(phone, "x");
    ok(r.ok && cloudGames(w) === 1, "deleted from the group");
    w.writes.length = 0;
    await ben.Cloud.sync(); await laptop.Cloud.sync(); await phone.Cloud.sync(); await ben.Cloud.sync();
    ok(cloudGames(w) === 1, `no other device uploads it again (${cloudGames(w)} in the cloud)`);
    ok(!phone.games().some((g) => g.id === "x"), "it doesn't come back to the phone that deleted it");
    ok(ben.games().length === 2 && laptop.games().length === 2, "the copies on the other phones are left alone");
    ok(!w.writes.some((x) => x.op === "delete"), "and syncing deleted nothing");
    ok(ben.Cloud.pendingCount() === 0, "it isn't shown as waiting to upload");

    // The leftover copy must not be stuck: its owner can still remove or correct it.
    const e = await laptop.Cloud.updateGameResult("x", "g1", { winner: "Fascist", hitlerIdx: 2, fascistIdxs: [3] });
    ok(e.ok, `roles of a leftover copy can still be corrected (${e.message})`);
    const b = await ben.Cloud.deleteGame("x", "g1");
    ok(b.ok, `a member can delete the leftover copy from their own phone (${b.message})`);
    const k = await ben.Cloud.deleteGame("keep", "g1");
    ok(!k.ok && w.docs.has("groups/g1/games/keep"), "but still not a game that is in the group");
  });

  await section("new games still upload", async () => {
    const w = new World(); seedGroup(w, "g1", ["ann", "ben"]);
    const a = await device(w, "ann");
    a.setGames([game("n1")]); await a.Cloud.sync();
    a.setGames(a.games().concat(game("n2"))); await a.Cloud.sync();
    ok(cloudGames(w) === 2, "a game recorded later uploads");
  });

  await section("restoring from a backup on purpose", async () => {
    const w = new World(); seedGroup(w, "g1", ["ann", "ben"]);
    const a = await device(w, "ann");
    a.setGames([game("x"), game("y")]); await a.Cloud.sync();
    w.docs.delete("groups/g1/games/x"); // lost by accident
    await a.Cloud.sync();
    ok(cloudGames(w) === 1, "not restored by itself");
    ok(typeof a.Cloud.allowUpload === "function", "an import can allow it again");
    await a.Cloud.allowUpload(["x", "y"]);
    ok(cloudGames(w) === 2 && w.docs.get("groups/g1/games/x").createdBy === "ann", "importing the backup puts it back");
  });

  await section("clearing a label or favourite", async () => {
    const w = new World(); seedGroup(w, "g1", ["ann"]);
    const phone = await device(w, "ann"), laptop = await device(w, "ann");
    phone.setGames([game("x")]); await phone.Cloud.sync();
    await phone.Cloud.setGameMeta("x", { label: "best", favorite: true });
    await laptop.Cloud.sync();
    ok(laptop.games()[0].label === "best" && laptop.games()[0].favorite === true, "the label reaches the laptop");
    await phone.Cloud.setGameMeta("x", { label: "", favorite: false });
    await laptop.Cloud.sync();
    ok(!laptop.games()[0].label && !laptop.games()[0].favorite, `clearing it reaches the laptop too (${laptop.games()[0].label}, ${laptop.games()[0].favorite})`);
  });

  await section("the finished online game reaches a slow guest", async () => {
    const w = new World(); seedGroup(w, "g1", ["host", "guest"]);
    const guest = await device(w, "guest");
    const upload = () => w.docs.set("groups/g1/games/t1", Object.assign(game("t1"), { createdBy: "host" }));
    setTimeout(upload, 120); // the host is still uploading when the guest first looks
    await sleep(40); await guest.Cloud.sync();
    ok(!guest.games().some((g) => g.id === "t1"), "one look too early misses it (what the app used to do)");
    ok(typeof guest.Cloud.syncUntil === "function", "the app can keep looking");
    const t = Date.now();
    ok(await guest.Cloud.syncUntil("t1", [5, 200, 5000]), "it looks again until the game is there");
    ok(guest.games().filter((g) => g.id === "t1").length === 1 && Date.now() - t < 3000, "once, and it stops looking then");
    ok((await guest.Cloud.syncUntil("never", [5, 5])) === false, "it gives up on a game that never comes");
  });

  await section("inviting twice", async () => {
    const w = new World(); seedGroup(w, "g1", ["ann"]);
    w.docs.set("profiles/ben", { displayName: "ben", groupIds: [] });
    const a = await device(w, "ann");
    ok((await a.Cloud.invitePerson("ben")).ok, "first invite");
    const r = await a.Cloud.invitePerson("ben");
    ok(r.ok, `inviting the same person again is fine (${r.message})`);
    ok(w.count("profiles/ben/invites/") === 1, "one invitation in the inbox");
  });

  console.log(`sync.test.js: ${pass} passed, ${fail} failed.`);
  process.exit(fail ? 1 : 0);
})();
