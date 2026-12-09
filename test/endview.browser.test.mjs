/* End of a game (Tim, 2026-12-09): "Once a game finishes, the user wants to be able to see how everything
 * went ... or just have a picture of the board". A real finished 7-player game (the online engine's own
 * recorded events, played to the end) loaded as the companion's live game: the "Liberals/Fascists win"
 * box shows; "See the board" puts it away and the table (every seat, both boards) is in view with nothing
 * on top; a "Game over" bar with "Show result" is on screen; "Show result" brings the box back (Record roles).
 * WebKit 393x659 (phone) and Chromium 1280x800 (laptop). Blocks every non-local request (no Firebase).
 *   node test/endview.browser.test.mjs [--shots dir]
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
let pw;
for (const dir of [process.env.PLAYWRIGHT_DIR, path.join(os.homedir(), ".claude", "tools", "node_modules"), path.join(ROOT, "test", "node_modules")]) {
  if (!dir) continue;
  try { pw = createRequire(path.join(dir, "x.js"))("playwright"); break; } catch (e) {}
}
if (!pw) { console.log("endview.browser.test.mjs: SKIPPED (Playwright not found)"); process.exit(0); }
const args = process.argv.slice(2);
const shots = args.includes("--shots") ? args[args.indexOf("--shots") + 1] : null;
if (shots) fs.mkdirSync(shots, { recursive: true });

let failed = 0;
const check = (ok, msg) => { console.log((ok ? "PASS " : "FAIL ") + msg); if (!ok) failed++; };

// ---- fixture: a real game played to the end by the engine (same bot moves as app.browser.test.mjs)
const E = require(path.join(ROOT, "js", "engine.js"));
function rng(seed) { let a = seed >>> 0; return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function botAction(S) {
  const pres = E.presUid(S), alive = E.aliveUids(S);
  switch (S.phase) {
    case "nominate": { const tl = E.termLimited(S); return { type: "nominate", by: pres, target: alive.find((u) => u !== pres && !tl[u]) }; }
    case "vote": return { type: "vote", by: alive.find((x) => !(x in S.votes)), vote: "ja" };
    case "president_play": return { type: "president_play", by: pres, discard: 0, claim: S.drawn.filter((c) => c === "L").length };
    case "chancellor_play": return { type: "chancellor_play", by: S.chancellorUid, enact: 0 };
    case "veto": return { type: "veto", by: pres, agree: true };
    case "power_investigate": return { type: "power", by: pres, target: alive.find((u) => u !== pres && S.investigatedUids.indexOf(u) < 0) || alive.find((u) => u !== pres) };
    case "power_special": case "power_execute": return { type: "power", by: pres, target: alive.find((u) => u !== pres) };
    case "power_peek": return { type: "power", by: pres };
  }
  return null;
}
const NAMES = ["Ann", "Ben", "Cal", "Dee", "Eve", "Fay", "Gus"];
let S = E.initGame(NAMES.map((n, i) => ({ uid: "p" + i, name: n })), rng(3));
const r = rng(22);
for (let i = 0; i < 3000 && S.phase !== "gameover"; i++) { const res = E.applyAction(S, botAction(S), r); if (!res.ok) break; S = res.state; }
check(S.phase === "gameover", "fixture: a finished game");
const rec = E.toRecordedGame(S);
const active = {
  date: null, players: rec.players.map((p) => ({ name: p.name, dead: false })), firstPres: rec.firstPres || 0, events: rec.events, roundMods: {},
  form: { chanIdxOverride: null, conflictArmed: false, vetoArmed: false }, pendingChaos: false, pendingPower: null,
  gameOver: { winner: rec.result.winner, reason: S.winReason }, recordingRoles: false, roleDraft: { hitlerIdx: null, fascistIdxs: [] }, winnerDraft: null,
  review: false, autoResult: { winner: rec.result.winner }, result: null,
};

// ---- server
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, "http://x").pathname); if (p.endsWith("/")) p += "index.html";
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": TYPES[path.extname(p)] || "application/octet-stream", "cache-control": "no-store" });
  fs.createReadStream(f).pipe(res);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const BASE = `http://127.0.0.1:${server.address().port}`;

const LOOK = () => {
  const m = document.getElementById("gameOverModal");
  const modal = !!m && !m.classList.contains("hidden");
  const parts = [...document.querySelectorAll(".seatNode, .board")].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && b.top < innerHeight && b.bottom > 0; });
  const covered = parts.filter((e) => { const b = e.getBoundingClientRect(); const x = b.left + b.width / 2, y = Math.max(0, b.top) + Math.min(b.height / 2, 14); const hit = document.elementFromPoint(x, y); return !hit || !e.contains(hit); }).length;
  const bar = document.querySelector(".end-bar");
  const bb = bar && bar.getBoundingClientRect();
  return { modal, parts: parts.length, seats: document.querySelectorAll(".seatNode").length, covered, bar: bar ? bar.textContent : "",
    barOn: !!bb && bb.height > 0 && bb.top >= 0 && bb.bottom <= innerHeight + 1 && document.elementFromPoint(bb.left + bb.width / 2, bb.top + bb.height / 2)?.closest(".end-bar") === bar,
    scrollW: document.scrollingElement.scrollWidth - innerWidth };
};

for (const [label, engine, vp] of [["phone 393x659", "webkit", { width: 393, height: 659 }], ["laptop 1280x800", "chromium", { width: 1280, height: 800 }]]) {
  const browser = await pw[engine].launch();
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 2, hasTouch: vp.width < 900 });
  await ctx.route("**/*", (route) => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
  await ctx.addInitScript((v) => { if (!sessionStorage.getItem("s")) { localStorage.setItem("secretHitler.activeGame.v1", v); sessionStorage.setItem("s", "1"); } }, JSON.stringify(active));
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(BASE + "/", { waitUntil: "load" });
  await page.waitForTimeout(900);
  await page.evaluate(() => { document.querySelectorAll(".coach-offer").forEach((e) => e.remove()); });
  const a = await page.evaluate(LOOK);
  check(a.modal && a.seats === NAMES.length, `${label}: result box shows over the table (${a.seats} seats)`);
  if (shots) await page.screenshot({ path: path.join(shots, `${vp.width}-1-result.png`) });
  const see = page.locator("#goSee");
  check(await see.count() === 1, `${label}: "See the board" in the result box`);
  if (await see.count()) {
    await see.click(); await page.waitForTimeout(400);
    const b = await page.evaluate(LOOK);
    check(!b.modal && b.parts >= NAMES.length && b.covered === 0, `${label}: table uncovered (${b.covered}/${b.parts} covered, box ${b.modal})`);
    check(/Game over/.test(b.bar) && /Show result/.test(b.bar) && b.barOn, `${label}: Game over bar on screen ("${b.bar}")`);
    check(b.scrollW <= 0, `${label}: no sideways scroll`);
    if (shots) await page.screenshot({ path: path.join(shots, `${vp.width}-2-board.png`) });
    await page.reload({ waitUntil: "load" }); await page.waitForTimeout(900);
    const k = await page.evaluate(LOOK);
    check(!k.modal && /Game over/.test(k.bar), `${label}: still on the board after a reload`);
    await page.locator(".end-bar #goShow").click(); await page.waitForTimeout(400);
    const c = await page.evaluate(LOOK);
    check(c.modal && await page.locator("#goEnd").count() === 1 && !c.bar, `${label}: Show result brings the box back (Record roles)`);
  }
  check(!errors.length, `${label}: no page errors ${errors.join(" | ")}`);
  await browser.close();
}
server.close();
console.log(failed ? `${failed} FAILED` : "ALL PASS");
process.exit(failed ? 1 : 0);
