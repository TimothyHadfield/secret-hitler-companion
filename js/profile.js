/* profile.js: a local player profile for Tim's board games. Name + avatar (shared by every game on the
 site), per-game stats, a local Elo against the computer levels, achievements, a daily-game helper and
 a "My stats" panel. Since 2.0 also a game log (one record per game, challenge games, win rate over
 time; see "game log" below). localStorage only, no network; works with storage blocked (keeps it in memory).
 Copy unchanged into js/profile.js (and profile.css into css/). Load: <script src="js/profile.js"></script>
 or import "./profile.js"; then use window.Profile.  See README.md. */
(function (G) {
'use strict';
if (G.Profile && G.Profile.version) return;
const VERSION = '2.5.2';
const ID_KEY = 'profile:me';              // name + avatar, shared by all games on this site
const gameKey = g => 'profile:' + g;      // one stats record per game
const START = 1200, K_NEW = 40, K = 24, NEW_GAMES = 10, FLOOR = 100;
const MAX_RECENT = 30, MAX_DAYS = 120;

// ---------- storage (every access guarded) ----------
const mem = {};          // in-page copy of keys that storage refused (blocked, private mode, full)
let blocked = false;
function store() { try { const s = G.localStorage; if (s) { s.getItem('profile:probe'); blocked = false; return s; } } catch (e) { /* blocked */ } blocked = true; return null; }
function read(k) {
  let raw = null;
  if (k in mem) raw = mem[k];
  else { try { const s = store(); raw = s ? s.getItem(k) : null; } catch (e) { blocked = true; raw = null; } }
  try { return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
}
function write(k, v) {
  const raw = JSON.stringify(v);
  try { const s = store(); if (!s) throw new Error('no storage'); s.setItem(k, raw); delete mem[k]; } catch (e) { mem[k] = raw; }
}

// ---------- small helpers ----------
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const cnt = v => (Number.isInteger(v) && v >= 0 ? v : 0);
const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
const str = (v, n, d) => (typeof v === 'string' ? v.slice(0, n) : d);
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function dayOf(d) { const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; }
function addDays(day, n) { const [y, m, d] = day.split('-').map(Number); return dayOf(new Date(y, m - 1, d + n)); }
function hash(s) { let h = 2166136261 >>> 0; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h >>> 0; }
function mulberry(a) { return function () { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
/** Expected score of a player rated a against b. */
const expected = (a, b) => 1 / (1 + Math.pow(10, (b - a) / 400));
/** New rating after one game: s = 1 win, 0.5 draw, 0 loss; games = rated games played before this one. */
function eloStep(r, opp, s, games) { const k = games < NEW_GAMES ? K_NEW : K; return Math.max(FLOOR, Math.round(r + k * (s - expected(r, opp)))); }

// ---------- avatars: original icons, one colour disc + a white glyph ----------
const AV = [
  ['fox', '#e0763a', '<path d="M7 9 9 4l3 4 3-4 2 5c1 2 1 4-1 6l-4 3-4-3c-2-2-2-4-1-6z" fill="#fff"/><path d="M10 13h.01M14 13h.01" stroke="#333" stroke-width="1.8" stroke-linecap="round"/><path d="M12 16.2 11 15h2z" fill="#333"/>'],
  ['owl', '#8a6bd1', '<path d="M6 8c0-2 2-3 3-1l3 1 3-1c1-2 3-1 3 1v6c0 3-3 5-6 5s-6-2-6-5z" fill="#fff"/><circle cx="9.5" cy="11" r="1.9" fill="#333"/><circle cx="14.5" cy="11" r="1.9" fill="#333"/><path d="M12 13l-1 1.4h2z" fill="#e0a43a"/>'],
  ['cat', '#4f8fd8', '<path d="M6 6l3 3h6l3-3v8c0 3-3 5-6 5s-6-2-6-5z" fill="#fff"/><path d="M9.7 12.5h.01M14.3 12.5h.01" stroke="#333" stroke-width="2" stroke-linecap="round"/><path d="M11.2 15h1.6l-.8.9z" fill="#e57"/>'],
  ['bear', '#a06a42', '<circle cx="7.5" cy="7.5" r="2.4" fill="#fff"/><circle cx="16.5" cy="7.5" r="2.4" fill="#fff"/><circle cx="12" cy="13" r="6" fill="#fff"/><path d="M9.8 11.8h.01M14.2 11.8h.01" stroke="#333" stroke-width="1.9" stroke-linecap="round"/><ellipse cx="12" cy="15" rx="1.4" ry="1" fill="#333"/>'],
  ['crown', '#d6a419', '<path d="M5 17 4 8l4.5 3.5L12 6l3.5 5.5L20 8l-1 9z" fill="#fff"/><rect x="5" y="17.5" width="14" height="2" rx="1" fill="#fff"/>'],
  ['rocket', '#d8504f', '<path d="M12 3c3 2 4.5 5.5 4 10l-2 3h-4l-2-3c-.5-4.5 1-8 4-10z" fill="#fff"/><circle cx="12" cy="9.5" r="1.8" fill="#d8504f"/><path d="M8.5 13 6 16l3 .5M15.5 13 18 16l-3 .5" fill="#fff"/><path d="M11 17.5h2l-1 3z" fill="#f6c453"/>'],
  ['anchor', '#2f7d9a', '<circle cx="12" cy="5.5" r="2" fill="none" stroke="#fff" stroke-width="1.8"/><path d="M12 7.5V19M8.5 10.5h7M5.5 13c0 3.5 3 6 6.5 6s6.5-2.5 6.5-6" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/>'],
  ['leaf', '#3f9c5a', '<path d="M5 19C5 10 10 5 19 5c0 9-5 14-14 14z" fill="#fff"/><path d="M6 18 15 9" stroke="#3f9c5a" stroke-width="1.5" stroke-linecap="round"/>'],
  ['flame', '#e2613a', '<path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2.5 1.5-4 2.5-5 0 2 1 3 2 3-1-3 0-6 .5-8z" fill="#fff"/>'],
  ['bolt', '#6d63d8', '<path d="M13.5 3 6 13.5h5L10 21l8-11h-5z" fill="#fff"/>'],
  ['moon', '#3b4f8f', '<path d="M15.5 4.5a7.5 7.5 0 1 0 4 12.8A6.5 6.5 0 0 1 15.5 4.5z" fill="#fff"/><circle cx="17.5" cy="7" r="1" fill="#fff"/>'],
  ['sun', '#e59a1f', '<circle cx="12" cy="12" r="4" fill="#fff"/><path d="M12 3.5v2.5M12 18v2.5M3.5 12H6M18 12h2.5M6 6l1.8 1.8M16.2 16.2 18 18M6 18l1.8-1.8M16.2 7.8 18 6" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/>'],
  ['star', '#c94f8f', '<path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z" fill="#fff"/>'],
  ['gem', '#2aa6a0', '<path d="M7 5h10l3.5 4.5L12 20 3.5 9.5z" fill="#fff"/><path d="M3.5 9.5h17M9 5l3 15 3-15" fill="none" stroke="#2aa6a0" stroke-width="1.1"/>'],
  ['peak', '#5b6b84', '<path d="M3 19 9.5 8l3 5 2-3L21 19z" fill="#fff"/><path d="m9.5 8 1.8 3-1.8-.8-1.6.9z" fill="#5b6b84"/>'],
  ['wave', '#2f78c9', '<path d="M3 15c2-2 4-2 6 0s4 2 6 0 4-2 6 0M3 10c2-2 4-2 6 0s4 2 6 0 4-2 6 0" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/>'],
];
const AVATAR_IDS = AV.map(a => a[0]);
function avatarSVG(id, size) {
  const a = AV.find(x => x[0] === id) || AV[0];
  const s = size || 40;
  return `<svg class="pf-av" viewBox="0 0 24 24" width="${s}" height="${s}" aria-hidden="true"><circle cx="12" cy="12" r="12" fill="${a[1]}"/><circle cx="12" cy="12" r="11.3" fill="none" stroke="rgba(255,255,255,.28)" stroke-width=".8"/><g transform="translate(2.4 2.4) scale(.8)">${a[2]}</g></svg>`;
}

// ---------- state ----------
let cfg = { game: 'game', levels: [], achievements: [], modes: {}, daily: null, toast: true, elo: true, log: {}, now: () => new Date() };
let me = { name: '', avatar: 'fox' };
let st = null;   // this game's stats
let subs = [];

function cleanMe(o) {
  o = isObj(o) ? o : {};
  return { name: str(o.name, 20, '').trim(), avatar: AVATAR_IDS.includes(o.avatar) ? o.avatar : 'fox' };
}
const blankRec = () => ({ g: 0, w: 0, l: 0, d: 0 });
function cleanRec(r) { r = isObj(r) ? r : {}; return { g: cnt(r.g), w: cnt(r.w), l: cnt(r.l), d: cnt(r.d) }; }
function cleanMap(m, max) {
  const out = {};
  if (isObj(m)) Object.keys(m).slice(0, max || 200).forEach(k => { out[String(k).slice(0, 40)] = cleanRec(m[k]); });
  return out;
}
function blankStats() {
  return { v: 1, games: 0, wins: 0, losses: 0, draws: 0, streak: 0, bestStreak: 0, byMode: {}, byLevel: {},
    elo: { rating: START, peak: START, games: 0, base: {}, mig: 0 }, ach: {}, daily: { days: {}, streak: 0, best: 0, last: '' }, recent: [], first: '' };
}
/** Whatever was stored (or imported) -> a complete, valid stats record. */
function cleanStats(o) {
  const d = blankStats();
  if (!isObj(o)) return d;
  ['games', 'wins', 'losses', 'draws', 'streak', 'bestStreak'].forEach(k => { d[k] = cnt(o[k]); });
  d.bestStreak = Math.max(d.bestStreak, d.streak);
  d.byMode = cleanMap(o.byMode); d.byLevel = cleanMap(o.byLevel);
  if (isObj(o.elo)) {
    d.elo.rating = Math.max(FLOOR, Math.round(num(o.elo.rating, START)));
    d.elo.peak = Math.max(d.elo.rating, Math.round(num(o.elo.peak, d.elo.rating)));
    d.elo.games = cnt(o.elo.games);
    // 2.1: rating = start + each device's pre-2.1 offset (base) + the change stored on every rated game record
    if (isObj(o.elo.base)) Object.keys(o.elo.base).slice(0, 50).forEach(k => { const b = o.elo.base[k]; if (isObj(b)) d.elo.base[String(k).slice(0, 24)] = { o: Math.round(num(b.o, 0)), n: cnt(b.n) }; });
    d.elo.mig = o.elo.mig ? 1 : 0;
  }
  if (isObj(o.ach)) Object.keys(o.ach).slice(0, 200).forEach(k => { const v = o.ach[k]; if (typeof v === 'string' && DAY_RE.test(v)) d.ach[k.slice(0, 40)] = v; });
  if (isObj(o.daily)) {
    const days = isObj(o.daily.days) ? o.daily.days : {};
    Object.keys(days).filter(k => DAY_RE.test(k)).sort().slice(-MAX_DAYS).forEach(k => {
      const r = days[k]; if (!isObj(r)) return;
      d.daily.days[k] = { r: ['w', 'l', 'd', 'p'].includes(r.r) ? r.r : 'p', score: r.score == null ? null : num(r.score, null) };
    });
    d.daily.best = cnt(o.daily.best);
    d.daily.last = typeof o.daily.last === 'string' && DAY_RE.test(o.daily.last) ? o.daily.last : '';
    d.daily.streak = cnt(o.daily.streak);
    d.daily.best = Math.max(d.daily.best, d.daily.streak);
  }
  if (Array.isArray(o.recent)) d.recent = o.recent.slice(0, MAX_RECENT).filter(isObj).map(x => ({
    t: str(x.t, 10, ''), mode: str(x.mode, 30, ''), level: x.level == null ? null : str(String(x.level), 30, null),
    r: ['w', 'l', 'd', 'p'].includes(x.r) ? x.r : 'p', score: x.score == null ? null : num(x.score, null), elo: x.elo == null ? null : num(x.elo, null),
  }));
  d.first = typeof o.first === 'string' && DAY_RE.test(o.first) ? o.first : '';
  // owe (2.5.1): games in these totals that their device hasn't sent a record of yet: { device: [how many, they ended by then] }
  if (isObj(o.owe)) Object.keys(o.owe).slice(0, 20).forEach(k => { const v = Array.isArray(o.owe[k]) ? o.owe[k] : [], n = cnt(v[0]), t = cnt(v[1]); if (n && t) (d.owe || (d.owe = {}))[String(k).slice(0, 24)] = [n, t]; });
  return d;
}
const saveMe = () => write(ID_KEY, me);
const saveStats = () => write(gameKey(cfg.game), st);
function emit(what) { subs.slice().forEach(fn => { try { fn(what); } catch (e) { /* ignore */ } }); }
const today = () => dayOf(cfg.now());

function load() { me = cleanMe(read(ID_KEY)); st = cleanStats(read(gameKey(cfg.game))); seedLog(cfg.game, st); if (migrate(st, readLog(cfg.game), devId())) saveStats(); }
/** Name and picture as saved now: another tab (the Hub) may have changed them since this page loaded. */
function rereadMe() { const m = read(ID_KEY); if (isObj(m)) me = cleanMe(m); }
/** The stats as saved now: another tab with this game may have added to them since this page loaded. */
function reread() {
  const raw = read(gameKey(cfg.game)); if (!isObj(raw)) return;   // storage wiped under an open page: keep what we have
  const s = cleanStats(raw), was = st;
  if (s.games < was.games && (s.games || readLog(cfg.game).g.length)) {   // a tab with an older kit saved its old copy over ours (nothing at all = a reset)
    atLeast(s, was); s.ach = Object.assign({}, was.ach, s.ach); s.bestStreak = Math.max(s.bestStreak, was.bestStreak);
    s.elo.base = joinBase(s.elo.base, was.elo.base);
  }
  st = s;
}

// ---------- rating from the log (2.1) ----------
// Every rated game record carries its rating change (ed). The rating shown is START + the pre-2.1 offsets
// (one per device, kept in stats.elo.base) + the changes of games rolled into totals (log.re) + every
// record's ed. Records merge by id, so the sum is the same on every device, in any order, never doubled.
/** Once per stats record: the rating it had before 2.1 becomes this device's base offset. */
function migrate(S, L, key) {
  if (S.elo.mig) return false;
  S.elo.mig = 1;
  const rated = L.g.some(q => q.ed != null);
  if (!rated && (S.elo.rating !== START || S.elo.games)) S.elo.base[key] = { o: S.elo.rating - START, n: S.elo.games };
  return true;
}
function eloOf(S, L) {
  let r = START + num(L.re, 0), n = cnt(L.rn);
  Object.keys(S.elo.base).forEach(k => { r += S.elo.base[k].o; n += S.elo.base[k].n; });
  L.g.forEach(q => { if (q.ed != null) { r += q.ed; n++; } });
  return { rating: Math.max(FLOOR, Math.round(r)), n };
}
/** Brings the cached rating in the stats up to the log (after a merge, an import, a restore). */
function syncElo(S, L) { const e = eloOf(S, L); S.elo.rating = e.rating; S.elo.games = e.n; S.elo.peak = Math.max(S.elo.peak, e.rating); return e; }

// ---------- levels ----------
function cleanLevels(list) {
  return (Array.isArray(list) ? list : []).filter(l => l && l.id != null).map(l => ({ id: String(l.id), name: String(l.name || l.id), rating: num(l.rating, START) }));
}
const levelOf = id => cfg.levels.find(l => l.id === String(id)) || null;

// ---------- achievements ----------
function ctx(last) {
  return { stats: snapshot(), last: last || null, levels: cfg.levels.slice(), daily: dailyInfo() };
}
function checkAchievements(last) {
  const got = [];
  const c = ctx(last);
  for (const a of cfg.achievements) {
    if (!a || !a.id || st.ach[a.id] || typeof a.test !== 'function') continue;
    let ok = false;
    try { ok = !!a.test(c); } catch (e) { ok = false; }
    if (ok) { st.ach[a.id] = today(); got.push({ id: a.id, title: a.title, desc: a.desc || '' }); }
  }
  return got;
}

// ---------- recording ----------
/** One finished game. o = { mode, level, won (true / false / null = nobody of mine), draw, score, daily, extra,
 *  date ('YYYY-MM-DD', for bringing in older games; default today), quiet (no banner) }. */
function recordResult(o) {
  o = o || {};
  if (!st) load(); else reread();
  const rec = logFinish(o);
  if (rec === 'dup') return { unlocked: [], elo: null, streak: st.streak, daily: null, dup: true };
  const mode = String(o.mode || 'computer').slice(0, 30);
  const draw = !!o.draw;
  const r = draw ? 'd' : o.won === true ? 'w' : o.won === false ? 'l' : 'p';
  const lv = o.level != null ? levelOf(o.level) : null;
  const t = typeof o.date === 'string' && DAY_RE.test(o.date) ? o.date : today();
  if (!st.first) st.first = t;
  st.games++;
  if (r === 'w') st.wins++; else if (r === 'l') st.losses++; else if (r === 'd') st.draws++;
  if (r === 'w') { st.streak++; st.bestStreak = Math.max(st.bestStreak, st.streak); }
  else if (r === 'l' || r === 'd') st.streak = 0;
  const bm = st.byMode[mode] || (st.byMode[mode] = blankRec()); bm.g++; if (r !== 'p') bm[r]++;
  let elo = null;
  if (lv && r !== 'p' && !cfg.elo) { const bl = st.byLevel[lv.id] || (st.byLevel[lv.id] = blankRec()); bl.g++; bl[r]++; }
  if (lv && r !== 'p' && cfg.elo) {
    const L0 = readLog(cfg.game), now = eloOf(st, L0), before = now.rating, s = r === 'w' ? 1 : r === 'd' ? 0.5 : 0;
    const after = eloStep(before, lv.rating, s, now.n), change = after - before;
    // the change goes on the game's record; a game kept out of the log adds to this device's base instead
    const at = rec && rec.i ? L0.g.findIndex(q => q.i === rec.i) : -1;
    if (at >= 0) { L0.g[at].ed = change; writeLog(cfg.game, L0); }
    else { const b = st.elo.base[devId()] || (st.elo.base[devId()] = { o: 0, n: 0 }); b.o += change; b.n++; }
    syncElo(st, readLog(cfg.game));
    elo = { before, after: st.elo.rating, change: st.elo.rating - before };
    const bl = st.byLevel[lv.id] || (st.byLevel[lv.id] = blankRec()); bl.g++; bl[r]++;
  }
  let dailyNew = false;
  // a Daily belongs to the day it was started (left overnight, or finished after midnight), unless the game says which
  const dt = t !== o.date && rec && rec.day ? rec.day : t;
  if (o.daily && !st.daily.days[dt]) {
    dailyNew = true;
    st.daily.days[dt] = { r, score: o.score == null ? null : num(o.score, null) };
    const keys = Object.keys(st.daily.days).sort();
    if (keys.length > MAX_DAYS) keys.slice(0, keys.length - MAX_DAYS).forEach(k => delete st.daily.days[k]);
    dailyRuns(st.daily, [st.daily]);
  }
  st.recent.unshift({ t, mode, level: lv ? lv.id : null, r, score: o.score == null ? null : num(o.score, null), elo: elo ? elo.after : null });
  st.recent = st.recent.slice(0, MAX_RECENT);
  const last = { mode, level: lv ? lv.id : null, won: r === 'w', draw: r === 'd', result: r, score: o.score == null ? null : o.score, daily: !!o.daily, dailyNew, elo, extra: isObj(o.extra) ? o.extra : {} };
  const unlocked = checkAchievements(last);
  saveStats();
  cloudMark(cfg.game, []);
  emit('result');
  // one banner per game, however many unlocked (the rest are named in the panel)
  if (unlocked.length && cfg.toast && !o.quiet) setTimeout(() => banner(unlocked[0], unlocked.length - 1), 900);
  if (unlocked.length && typeof cfg.onUnlock === 'function') unlocked.forEach(a => { try { cfg.onUnlock(a); } catch (e) { /* ignore */ } });
  return { unlocked, elo, streak: st.streak, daily: dailyNew ? dailyInfo() : null };
}

// ---------- game log ----------
// Tim 2026-12-14: "I want to be able to play 30 times of the same game and look at how I'm doing, and by a
// function of time" + challenge games: "if you abort or don't finish a challenge game, count that as an abort
// and a loss". One record per game under "gamelog:<game>"; games still going under "gamelog:<game>:open".
//   i id · s start, e end (seconds) · u time played (s) · r w/l/d/p(no winner of mine)/a(aborted) · c 1 = challenge
//   m mode · l level · n players · f my place in the turn order (1 = I started) · o opponents' levels when mixed
//   v variant · sc my score · os the others' scores · k rounds/turns · sd seed · h help used · y 1 = daily
//   b 1 = a regular game left, which this game counts as a loss
//   x game-specific numbers / words · z 1 = from the old list of recent games (day only, no details)
const MAX_LOG = 3000;            // per game (~170 bytes each); then the oldest regular games become totals only
const MIN_QUIT = 30;             // a regular game left within 30 s of play is not worth a record
const logKey = g => 'gamelog:' + g;
const openKey = () => logKey(cfg.game) + ':open';
const chalKey = () => logKey(cfg.game) + ':challenge';
const RES = ['w', 'l', 'd', 'p', 'a'];
const blankLog = () => ({ v: 1, g: [], old: { g: 0, w: 0, l: 0, d: 0 } });
const secs = () => Math.round(cfg.now().getTime() / 1000);
const newId = () => secs().toString(36) + Math.floor(Math.random() * 1679616).toString(36).padStart(4, '0');
const small = v => (typeof v === 'number' && isFinite(v) ? Math.round(v * 100) / 100 : null);
const clip = (v, n) => (v == null || v === '' ? null : String(v).slice(0, n));

/** One record from anything: bad fields are dropped, empty ones are left out (so records stay short). */
function cleanGame(o) {
  if (!isObj(o) || !RES.includes(o.r)) return null;
  const e = small(o.e); if (e == null || e < 0) return null;
  const out = { i: clip(o.i, 24) || newId(), e, r: o.r };
  const put = (k, v) => { if (v != null && v !== 0) out[k] = v; };
  if (o.s != null && small(o.s) != null) out.s = small(o.s);
  put('u', small(o.u)); put('c', o.c ? 1 : null); put('m', clip(o.m, 30)); put('l', clip(o.l, 30));
  put('n', cnt(o.n) || null); put('f', cnt(o.f) || null); put('v', clip(o.v, 60)); put('k', small(o.k));
  if (Array.isArray(o.o) && o.o.length) out.o = o.o.slice(0, 12).map(q => clip(q, 20) || '?');
  if (small(o.sc) != null) out.sc = small(o.sc);
  if (small(o.ed) != null) out.ed = small(o.ed);   // rating change of a rated game (kept even when 0: it counts as rated)
  if (Array.isArray(o.os) && o.os.length) out.os = o.os.slice(0, 12).map(small).filter(q => q != null);
  put('sd', clip(o.sd, 24)); put('h', clip(o.h, 40)); put('y', o.y ? 1 : null); put('z', o.z ? 1 : null); put('b', o.b ? 1 : null);
  if (isObj(o.x)) {
    const x = {}; let any = false;
    Object.keys(o.x).slice(0, 16).forEach(k => {
      const v = typeof o.x[k] === 'boolean' ? (o.x[k] ? 1 : 0) : typeof o.x[k] === 'string' ? clip(o.x[k], 30) : small(o.x[k]);
      if (v != null) { x[k.slice(0, 20)] = v; any = true; }
    });
    if (any) out.x = x;
  }
  return out;
}
function cleanLog(o) {
  const d = blankLog();
  if (!isObj(o)) return d;
  const seen = {};
  (Array.isArray(o.g) ? o.g : []).forEach(q => { const c = cleanGame(q); if (c && !seen[c.i]) { seen[c.i] = 1; d.g.push(c); } });
  d.g.sort((a, b) => a.e - b.e);
  d.old = cleanRec(o.old);
  // games rolled into totals: their rating changes (re, rn) and the end time of the newest one (cut)
  if (num(o.re, 0)) d.re = Math.round(num(o.re, 0) * 100) / 100;
  if (cnt(o.rn)) d.rn = cnt(o.rn);
  if (num(o.cut, 0) > 0) d.cut = num(o.cut, 0);
  return d;
}
const readLog = g => cleanLog(read(logKey(g)));
/** The oldest regular games (then the oldest of all) become totals; challenge games keep their details longest. */
function roll(L, n) {
  for (let k = 0; k < n && L.g.length; k++) {
    let i = L.g.findIndex(q => !q.c); if (i < 0) i = 0;
    const q = L.g.splice(i, 1)[0];
    if (q.ed != null) { L.re = Math.round((num(L.re, 0) + q.ed) * 100) / 100; L.rn = cnt(L.rn) + 1; }
    L.cut = Math.max(num(L.cut, 0), q.e);   // a backup copy of a game this old is not brought back in
    if (left(q)) continue;
    L.old.g++; if (q.r === 'w') L.old.w++; else if (q.r === 'd') L.old.d++; else if (q.r !== 'p') L.old.l++;
  }
}
function writeLog(g, L) {
  if (L.g.length > MAX_LOG) roll(L, L.g.length - MAX_LOG);
  // storage full: drop old details and try again, so the newest game is never the one that gets lost
  for (let k = 0; k < 6; k++) {
    write(logKey(g), L);
    if (blocked || !(logKey(g) in mem)) return;
    if (L.g.length < 50) return;
    delete mem[logKey(g)];
    roll(L, Math.ceil(L.g.length / 5));
  }
  write(logKey(g), L);
}
function addGame(q) {
  let c = cleanGame(q); if (!c) return null;
  const L = readLog(cfg.game), at = L.g.findIndex(p => p.i === c.i);
  if (at >= 0) { if (L.g[at].r !== 'a') return 'dup'; c = Object.assign({}, L.g[at], c); L.g.splice(at, 1); }   // finished after all (second tab)
  L.g.push(c); L.g.sort((a, b) => a.e - b.e);
  writeLog(cfg.game, L);
  cloudMark(cfg.game, [c.e]);
  return c;
}
/** First run with the log: the old "recent" list (30 games at most) comes in as regular games, day only. */
function seedLog(g0, S) {
  if (read(logKey(g0))) return;
  const L = blankLog(), rec = S.recent.slice().reverse();
  rec.forEach((q, k) => {
    if (!DAY_RE.test(q.t)) return;
    const [y, m, d] = q.t.split('-').map(Number);
    const help = q.mode === 'help';
    const g = cleanGame({ i: 'z' + newId() + k, e: Math.round(new Date(y, m - 1, d, 12).getTime() / 1000) + k, r: q.r, m: help ? 'computer' : q.mode, h: help ? 'help' : null, l: q.level, sc: q.score, z: 1 });
    if (g) L.g.push(g);
  });
  if (L.g.length) write(logKey(g0), L);
}

// ---- games still going ----
const live = {};      // slot -> { id, t: last tick while this page is showing the game }
const sticky = {};    // slot -> true while the game on screen is (or just was) a challenge game
const readOpen = () => { const o = read(openKey()); return isObj(o) ? o : {}; };
const writeOpen = o => write(openKey(), o);
const hiddenNow = () => { try { return G.document.visibilityState === 'hidden'; } catch (e) { return false; } };
/** Adds the time since the last tick to the open record (time played, not time since you started). */
function tick(stop) {
  const t = secs(); let o = null;
  Object.keys(live).forEach(slot => {
    const v = live[slot];
    if (v.t != null) { o = o || readOpen(); if (o[slot] && o[slot].i === v.id) o[slot].u = cnt(o[slot].u) + Math.max(0, Math.min(t - v.t, 7200)); }
    v.t = stop ? null : t;
  });
  if (o) writeOpen(o);
}
/** A game starts (or is picked up again: same key). Anything else still open in this slot was abandoned.
 *  o = { key, slot, mode, level, players, seat, opp: [levels], variant, seed, daily, challenge } */
function begin(o) {
  o = o || {};
  if (!st) load();
  const slot = o.slot || 'g', key = o.key == null ? null : String(o.key).slice(0, 60);
  let all = readOpen(), cur = all[slot];
  if (key != null && !cur && all[slot + '~'] === key) return null;   // that game is already over and recorded
  if (cur && key != null && cur.key === key) {
    let more = false;   // things only known later (who started, who joined)
    [['l', o.level], ['n', o.players], ['f', o.seat], ['o', o.opp], ['v', o.variant], ['sd', o.seed]].forEach(([k, v]) => { if (cur[k] == null && v != null) { cur[k] = v; more = true; } });
    if (more) writeOpen(all);
    if (live[slot] && live[slot].id === cur.i) return cur;
    live[slot] = { id: cur.i, t: hiddenNow() ? null : secs() };
    sticky[slot] = !!cur.c; refreshChallenge(); return cur;
  }
  if (cur) abandon(slot, true);
  all = readOpen();
  const c = o.challenge != null ? !!o.challenge : (challengeOn() && o.mode !== 'friends');
  cur = { i: newId(), key, s: secs(), u: 0, c: c ? 1 : 0, m: o.mode || 'computer', l: o.level, n: o.players, f: o.seat, o: o.opp, v: o.variant, sd: o.seed, y: o.daily ? 1 : 0 };
  all[slot] = cur; writeOpen(all);
  live[slot] = { id: cur.i, t: hiddenNow() ? null : secs() };
  sticky[slot] = c; refreshChallenge();
  return cur;
}
/** On load: can the game saved in this slot still be picked up? If not, it was abandoned. */
function settle(resumable, slot) { if (!resumable && readOpen()[slot || 'g']) return abandon(slot); refreshChallenge(); return null; }
/** The open game is given up: a challenge game is an abort and a loss, a regular one is only noted as left. */
function abandon(slot, any) {
  slot = slot || 'g';
  if (!st) load();
  let cur = readOpen()[slot];
  sticky[slot] = false;
  // another tab started the open one: leaving the old game here must not end theirs (starting a new one does)
  if (cur && live[slot] && live[slot].id !== cur.i) { delete live[slot]; if (!any) cur = null; }
  if (!cur) { refreshChallenge(); return null; }
  if (cur.c) recordResult({ mode: cur.m, level: cur.l, won: false, daily: !!cur.y, quiet: true, log: { slot, abort: true } });
  else { const q = takeOpen(slot); if (cnt(q.u) >= MIN_QUIT) addGame(Object.assign(q, { e: secs(), r: 'a' })); emit('log'); }
  sticky[slot] = false; refreshChallenge();
  return cur;
}
/** The game ended through no fault of the player (the host closed the room): noted as left, never a loss. */
function cancel(slot) {
  slot = slot || 'g';
  const q = takeOpen(slot); sticky[slot] = false;
  if (q && cnt(q.u) >= MIN_QUIT) addGame(Object.assign(q, { e: secs(), r: 'a', c: 0 }));
  refreshChallenge(); return q;
}
function takeOpen(slot) {
  tick(false);
  const all = readOpen(), q = all[slot];
  if (q) { delete all[slot]; if (q.key != null) all[slot + '~'] = q.key; writeOpen(all); }
  delete live[slot];
  return q || null;
}
/** Called by recordResult: the record for the game that just ended.
 *  o.log = { slot, abort, score, others: [], rounds, players, seat, opp, variant, seed, help, x: {} } or false for no record. */
function logFinish(o) {
  if (o.log === false) return null;
  const g = isObj(o.log) ? o.log : {}, slot = g.slot || 'g';
  const old = typeof o.date === 'string' && !!o.quiet && !g.abort && DAY_RE.test(o.date);   // an older game brought in
  let q = null, day = '';
  if (!old) {
    // another tab may have started a new game: then close our own game by its id, never theirs
    const cur = readOpen()[slot], mine = live[slot];
    if (cur && (!mine || mine.id === cur.i)) { q = takeOpen(slot); if (q.y && num(q.s, 0) > 0) day = dayOf(new Date(q.s * 1000)); }
    else if (mine) { q = { i: mine.id }; delete live[slot]; }
  }
  const e = old ? Math.round(new Date(...o.date.split('-').map((v, k) => (k === 1 ? v - 1 : +v)), 12).getTime() / 1000) : secs();
  const r = g.abort ? 'a' : o.draw ? 'd' : o.won === true ? 'w' : o.won === false ? 'l' : 'p';
  const help = o.mode === 'help';
  q = Object.assign({ i: newId(), m: help ? 'computer' : o.mode || 'computer', l: o.level }, q || {}, { e, r });
  if (q.l == null && o.level != null) q.l = o.level;
  if (o.daily) q.y = 1;
  if (g.abort && !q.c && o.won === false) q.b = 1;   // the game's own rule: leaving it (a Daily, a rated game) is a loss
  if (old) q.z = 1;
  const hs = [q.h, help && !q.h ? 'help' : null, g.help].filter(Boolean); if (hs.length) q.h = [...new Set(hs.join(',').split(','))].join(',');
  q.sc = g.score != null ? g.score : o.score;
  if (g.others) q.os = g.others;
  if (g.rounds != null) q.k = g.rounds;
  if (g.players != null) q.n = g.players;
  if (g.seat != null) q.f = g.seat;
  if (g.opp) q.o = g.opp;
  if (g.variant != null) q.v = g.variant;
  if (g.seed != null) q.sd = g.seed;
  if (isObj(g.x)) q.x = g.x;
  const done = addGame(q);
  return day && isObj(done) ? Object.assign({}, done, { day }) : done;
}
/** Undo, a hint… was used in the game going on: remembered on its record. */
function used(what, slot) {
  const all = readOpen(), q = all[slot || 'g']; if (!q) return;
  const have = q.h ? String(q.h).split(',') : [];
  if (!have.includes(what)) { have.push(String(what).slice(0, 10)); q.h = have.join(','); writeOpen(all); }
}

// ---- challenge switch, mark and quit question ----
const challengeOn = () => read(chalKey()) === 1;
function setChallenge(on) { write(chalKey(), on ? 1 : 0); refreshChallenge(); }
/** Is the game on screen a challenge game? (Stays true on its end screen, until the next game.) */
const isChallenge = slot => !!sticky[slot || 'g'];
const CHAL_NOTE = 'Counted apart. Quitting is a loss.';
/** The new-game switch, as HTML. Or put <div data-pf-challenge></div> in the page: the kit fills it. */
const challengeHTML = () => `<label class="pf-chal"><span><b>Challenge game</b><small>${esc(cfg.log.note || CHAL_NOTE)}</small></span><input type="checkbox" role="switch" data-pf-chal ${challengeOn() ? 'checked' : ''}><i></i></label>`;
const markHTML = slot => (isChallenge(slot) ? '<span class="pf-mark">Challenge</span>' : '') + (slot === 'online' && matchRated() ? '<span class="pf-mark">Rated</span>' : '');
function refreshChallenge() {
  if (!hasDoc()) return;
  const on = challengeOn();
  G.document.querySelectorAll('[data-pf-challenge]').forEach(n => { if (!n.firstChild) n.innerHTML = challengeHTML(); });
  G.document.querySelectorAll('[data-pf-chal]').forEach(n => { if (n.checked !== on) n.checked = on; });
  G.document.querySelectorAll('[data-pf-mark]').forEach(n => { const h = markHTML(n.dataset.pfMark || 'g'); if (n.innerHTML !== h) n.innerHTML = h; n.hidden = !h; });
}
/** Before leaving or replacing a game: resolves true at once unless it is a challenge game still going, or (slot
 *  'online') a game against a friend that counts: yes to that one = the loss is sent before this resolves.
 *  always: true = ask for a normal game too, without the line about a loss. */
function confirmQuit(slot, o) {
  o = o || {};
  const q = readOpen()[slot || 'g'], ch = !!(q && q.c), m = slot === 'online' && matchLeaving();
  if (!hasDoc() || !(ch || m || o.always)) return Promise.resolve(true);
  return new Promise(done => {
    const d = G.document, box = d.createElement('div');
    box.className = 'pf-ov pf-ask';
    box.innerHTML = `<div class="pf-dlg" role="alertdialog" aria-modal="true" aria-label="${ch ? 'Challenge game' : m ? 'Leave' : 'Quit'}"><b>${esc(o.title || (ch ? 'Quit this challenge game?' : m ? 'Leave this game?' : 'Quit this game?'))}</b>${ch || m ? '<p>It counts as a loss.</p>' : '<p></p>'}<div><button type="button" class="pf-btn" data-a="0">Keep playing</button><button type="button" class="pf-btn bad" data-a="1">${esc(o.ok || (m && !ch ? 'Leave' : 'Quit'))}</button></div></div>`;
    let off = null, ended = false;
    // the answer waits for the box's own history entry to be gone: the game may change its history right after it
    const end = v => { if (ended) return; ended = true; box.remove(); d.removeEventListener('keydown', key, true); const say = () => { if (v && m) matchLeave().then(() => done(true)); else done(v); }; if (off) { off(); backGone(say); } else say(); };
    const key = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(false); } };
    box.addEventListener('click', e => { e.stopPropagation(); if (e.target === box) end(false); const b = e.target.closest && e.target.closest('[data-a]'); if (b) end(b.dataset.a === '1'); });
    d.addEventListener('keydown', key, true);
    d.body.appendChild(box);
    off = backStep(() => { off = null; end(false); });   // the phone's Back = Keep playing
    const f = box.querySelector('[data-a="0"]'); if (f) f.focus({ preventScroll: true });
  });
}
let wired = false;
function logInit() {
  if (!hasDoc()) return;
  wireBack();
  refreshChallenge();
  if (!wired) {
    wired = true;
    const d = G.document;
    d.addEventListener('change', e => { const t = e.target; if (t && t.dataset && 'pfChal' in t.dataset) setChallenge(t.checked); }, true);
    d.addEventListener('visibilitychange', () => tick(hiddenNow()));
    G.addEventListener('pagehide', () => tick(true));
    G.addEventListener('pageshow', () => tick(false));
  }
  // the Hub links here with ?stats
  try {
    const u = new URL(G.location.href);
    if (u.searchParams.has('stats')) { u.searchParams.delete('stats'); G.history.replaceState(G.history.state, '', u.href); setTimeout(() => openPanel({ tab: 'stats', link: true }), 0); }
  } catch (e) { /* no URL here */ }
}

// ---- reading the log (pure) ----
const left = q => q.r === 'a' && !q.c && !q.b;   // a regular game left early: noted, never a loss (unless the game itself says so: b)
const counts = q => q.r !== 'p' && !left(q);   // what a win rate is made of
const oppLevel = q => q.l || (q.o && q.o.length ? (q.o.every(v => v === q.o[0]) ? q.o[0] : 'mixed') : null);
/** The value of one thing you can sort by (players, seat, level, mode, variant, or a word the game records). */
function dim(q, k) {
  if (k === 'players') return q.n == null ? null : String(q.n);
  if (k === 'seat') return q.f == null ? null : String(q.f);
  if (k === 'level') return oppLevel(q);
  if (k === 'mode') return q.m || null;
  if (k === 'variant') return q.v || null;
  const v = q.x && q.x[k]; return v == null ? null : String(v);
}
function filterLog(list, f) {
  f = f || {};
  return list.filter(q => {
    if (f.kind === 'challenge' && !q.c) return false;
    if (f.kind === 'regular' && q.c) return false;
    return Object.keys(f).every(k => k === 'kind' || k === 'axis' || k === 'metric' || !f[k] || dim(q, k) === f[k]);
  });
}
/** 95% range for the true win rate (Wilson score interval). */
function wilson(w, n) {
  if (!n) return null;
  const z = 1.96, p = w / n, b = 1 + z * z / n, m = p + z * z / (2 * n), s = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n));
  return [Math.max(0, (m - s) / b), Math.min(1, (m + s) / b)];
}
/** How sure is it that the later games are better than the earlier ones? 0..1 (0.5 = no idea). */
function better(w1, n1, w2, n2) {
  const p1 = (w1 + 1) / (n1 + 2), p2 = (w2 + 1) / (n2 + 2);
  const z = (p2 - p1) / Math.sqrt(p1 * (1 - p1) / (n1 + 3) + p2 * (1 - p2) / (n2 + 3));
  const t = 1 / (1 + 0.2316419 * Math.abs(z)), d = 0.39894228 * Math.exp(-z * z / 2);
  const q = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z >= 0 ? 1 - q : q;
}
const mean = a => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
function summarize(list) {
  const s = { all: list.length, g: 0, w: 0, l: 0, d: 0, aborts: 0, quits: 0, played: 0, rate: null, range: null, cur: 0, best: 0, worst: 0, trend: null, par: null };
  const dec = [], par = [];
  list.forEach(q => {
    if (q.r === 'p') s.played++;
    if (left(q)) s.quits++;
    if (!counts(q)) return;
    dec.push(q); s.g++;
    if (q.r === 'w') { s.w++; s.cur = s.cur > 0 ? s.cur + 1 : 1; } else if (q.r === 'd') { s.d++; s.cur = 0; }
    else { s.l++; if (q.r === 'a') s.aborts++; s.cur = s.cur < 0 ? s.cur - 1 : -1; }
    s.best = Math.max(s.best, s.cur); s.worst = Math.min(s.worst, s.cur);
    const pr = parOf(q); if (pr) par.push(pr);
  });
  if (!s.g) return s;
  s.rate = s.w / s.g; s.range = wilson(s.w, s.g);
  if (par.length === dec.length) s.par = mean(par);
  if (s.g >= 10) {
    const h = Math.floor(s.g / 2), a = dec.slice(0, h), b = dec.slice(s.g - h), w = x => x.filter(q => q.r === 'w').length;
    s.trend = { n: h, first: w(a) / h, last: w(b) / h, sure: better(w(a), h, w(b), h) };
  }
  return s;
}
/** The win rate an average player would have in that game: 1 / players, or what the game says (teams, co-op: none). */
function parOf(q) {
  const p = cfg.log.par;
  if (p === false) return null;
  if (typeof p === 'function') { try { return p(q) || null; } catch (e) { return null; } }
  return q.n >= 2 ? 1 / q.n : null;
}
/** Points for the charts, oldest first. */
function series(list, metric) {
  const out = []; let w = 0; const win = [];
  list.forEach(q => {
    if (metric === 'score') {
      if (q.sc == null || q.r === 'a') return;
      win.push(q.sc); if (win.length > 10) win.shift();
      out.push({ q, n: out.length + 1, t: q.e, a: mean(win), b: q.sc });
    } else {
      if (!counts(q)) return;
      const v = q.r === 'w' ? 1 : 0; w += v; win.push(v); if (win.length > 10) win.shift();
      out.push({ q, n: out.length + 1, t: q.e, a: win.length === 10 ? mean(win) * 100 : null, b: 100 * w / (out.length + 1) });
    }
  });
  return out;
}
/** Every game on this site that has stats (for the Hub): totals from the profile, challenge games from the log. */
function allGames() {
  const names = {};
  const add = k => { const m = /^(?:profile|gamelog):([a-z0-9_-]{1,40})$/i.exec(k); if (m && m[1] !== 'me' && m[1] !== 'probe') names[m[1]] = 1; };
  Object.keys(mem).forEach(add);
  try { const s = store(); if (s) for (let i = 0; i < s.length; i++) add(s.key(i)); } catch (e) { /* blocked */ }
  return Object.keys(names).map(g => {
    const t = cleanStats(read(gameKey(g))), L = readLog(g), s = summarize(L.g), c = summarize(filterLog(L.g, { kind: 'challenge' }));
    const dec = t.wins + t.losses + t.draws;
    return { game: g, games: Math.max(t.games, s.all - s.quits), decided: Math.max(dec, s.g), wins: dec >= s.g ? t.wins : s.w, challenge: { g: c.g, w: c.w }, last: L.g.length ? L.g[L.g.length - 1].e : 0 };
  }).filter(q => q.games > 0).sort((a, b) => b.last - a.last || b.games - a.games);
}

// ---------- daily ----------
const dayNo = t => { const [y, m, d] = t.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / 864e5); };
/** Streak, last day and best of the Daily, from the days known. claims = streaks counted earlier ({ last, streak }): they
 *  reach back past the days still kept (120). The best never goes down. */
function dailyRuns(d, claims) {
  const spans = Object.keys(d.days).map(k => [dayNo(k), dayNo(k), k]);
  claims.forEach(c => { if (c.last && c.streak > 0) spans.push([dayNo(c.last) - c.streak + 1, dayNo(c.last), c.last]); });
  if (!spans.length) return;
  spans.sort((a, b) => a[0] - b[0]);
  let run = null, best = 0;
  spans.forEach(p => { if (run && p[0] <= run[1] + 1) { if (p[1] > run[1]) { run[1] = p[1]; run[2] = p[2]; } } else run = p.slice(); best = Math.max(best, run[1] - run[0] + 1); });
  d.streak = run[1] - run[0] + 1; d.last = run[2]; d.best = Math.max(d.best, best);
}
function dailyInfo() {
  const t = today(), y = addDays(t, -1);
  const live = st.daily.last === t || st.daily.last === y;
  return { date: t, played: !!st.daily.days[t], result: st.daily.days[t] || null, streak: live ? st.daily.streak : 0, best: st.daily.best };
}
const daily = {
  /** Today's local date, YYYY-MM-DD (or the date of d). */
  date: d => (d ? dayOf(d) : today()),
  /** A 32-bit seed: same for every player on the same day of the same game. */
  seed: (day, salt) => hash((cfg.game || '') + '|' + (day || today()) + '|' + (salt || '')),
  /** A seeded random function (0..1), like Math.random, for building today's deal. */
  rng: (day, salt) => mulberry(daily.seed(day, salt)),
  played: day => !!(st && st.daily.days[day || today()]),
  result: day => (st && st.daily.days[day || today()]) || null,
  streak: () => { const i = dailyInfo(); return { cur: i.streak, best: i.best }; },
  info: () => dailyInfo(),
};

// ---------- export / import ----------
function exportJSON() {
  return JSON.stringify({ kit: 'game-profile', v: 2, exported: today(), me, games: { [cfg.game]: st }, logs: { [cfg.game]: readLog(cfg.game) } }, null, 1);
}
/** Every game on this site in one file (the Hub's button). */
function exportAll() {
  const games = {}, logs = {};
  allGames().forEach(q => { games[q.game] = cleanStats(read(gameKey(q.game))); logs[q.game] = readLog(q.game); });
  return JSON.stringify({ kit: 'game-profile', v: 2, exported: today(), me, games, logs });
}
/** Counts one logged game into the totals (used when two devices' games are put together). */
function tally(s, q) {
  if (left(q)) return;
  const r = q.r === 'a' ? 'l' : q.r;
  s.games++; if (r === 'w') s.wins++; else if (r === 'l') s.losses++; else if (r === 'd') s.draws++;
  const m = q.m || 'computer', bm = s.byMode[m] || (s.byMode[m] = blankRec()); bm.g++; if (r !== 'p') bm[r]++;
  if (q.l && r !== 'p' && !q.h) { const bl = s.byLevel[q.l] || (s.byLevel[q.l] = blankRec()); bl.g++; bl[r]++; }
}
/** Adds the file's games to the ones here (a game in both counts once). A file from before 2.0 has no game log:
 *  its totals replace the ones here, as before. Returns { ok, games, added, error }. */
function importJSON(text) {
  let o = null;
  try { o = typeof text === 'string' ? JSON.parse(text) : text; } catch (e) { return { ok: false, error: 'Not a profile file.' }; }
  if (!isObj(o) || o.kit !== 'game-profile' || !isObj(o.games)) return { ok: false, error: 'Not a profile file.' };
  const names = Object.keys(o.games).filter(k => /^[a-z0-9_-]{1,40}$/i.test(k) && isObj(o.games[k]));
  if (isObj(o.me)) { me = cleanMe(o.me); saveMe(); }
  let added = 0;
  names.forEach(k => {
    const theirs = cleanStats(o.games[k]);
    const fl = isObj(o.logs) && isObj(o.logs[k]) ? cleanLog(o.logs[k]) : null;
    if (!fl) { migrate(theirs, readLog(k), 'imp' + hash(JSON.stringify(theirs.elo)).toString(36)); syncElo(theirs, readLog(k)); write(gameKey(k), theirs); cloudMark(k, []); return; }
    const mine = cleanStats(read(gameKey(k))), L = readLog(k);
    migrate(mine, L, devId()); migrate(theirs, fl, 'imp' + hash(JSON.stringify(theirs.elo)).toString(36));
    const here = new Set(L.g.map(q => q.i)), there = new Set(fl.g.map(q => q.i));
    const fresh = fl.g.filter(q => !here.has(q.i)), only = L.g.filter(q => !there.has(q.i));
    const big = theirs.games >= mine.games, s = big ? theirs : mine;   // start from the longer history, add what it lacks
    (big ? only : fresh).forEach(q => tally(s, q));
    s.ach = Object.assign({}, big ? mine.ach : theirs.ach, s.ach);
    // a file that adds no games (e.g. this device's own export) leaves the rating alone
    s.elo.base = fresh.length ? Object.assign({}, theirs.elo.base, mine.elo.base) : mine.elo.base; s.elo.mig = 1;
    L.g = L.g.concat(fresh).sort((a, b) => a.e - b.e);
    if (big) L.old = fl.old;
    added += fresh.length;
    syncElo(s, L);
    write(gameKey(k), s); writeLog(k, L);
    cloudMark(k, fresh.map(q => q.e));
  });
  st = cleanStats(read(gameKey(cfg.game)));
  emit('import');
  return { ok: true, games: names, added };
}

// ---------- cloud backup (2.1) ----------
// Tim 2026-12-15: "I really don't want any data being deleted even if I don't use the cite for 7 days. Also I
// don't want to manually export/backup data". Signed in with Google (once per device), every game's log and
// stats copy themselves to the free Firebase project th-board-games, and come back after Safari wipes the device:
//   games/{game}/users/{uid}/log/{YYYY-MM}   { data: JSON list of that month's records (UTC), n, more, by, updatedAt }
//   games/{game}/users/{uid}/log/{YYYY-MM_2} overflow parts of a month over ~450 KB (more = how many)
//   games/{game}/users/{uid}/log/stats       { data: JSON of the stats record, by, updatedAt }
//   backup/{uid}                             { games: [game ids with a backup], updatedAt }  (private index for syncAll)
//   profiles/{uid}                           { name, avatar, createdAt, updatedAt }  (seen by signed-in players)
// Merged by record id (exact, never double-counted). A visit reads only docs changed since the last one.
// Not signed in = no network at all, exactly as before. Nothing is ever deleted in the cloud.
const CLOUD_KEY = 'pfcloud';             // not "profile:…", so allGames() never mistakes it for a game
const FB_CONFIG = {                      // public by design (it names the project; the rules are the boundary)
  apiKey: 'AIzaSyBUqX7BtfcOQjp8VeFa0D8YKnjuh-cgn2A', authDomain: 'th-board-games.firebaseapp.com', projectId: 'th-board-games',
  storageBucket: 'th-board-games.firebasestorage.app', messagingSenderId: '595827640712', appId: '1:595827640712:web:f992e21a46f453ee0ad23d',
};
const FB_CDN = 'https://www.gstatic.com/firebasejs/12.16.0/';
const FB_APP = 'game-profile';           // its own login, apart from online play's anonymous one
const PART_MAX = 450000;                 // characters per chunk doc (Firestore's cap is 1 MiB; the rules allow 700 000)
const BUDGET = { r: 1500, w: 300 };      // per device per day: far under the free 50k reads / 20k writes
const PUSH_DELAY = 1500;
const cloudId = g => String(g || '').toLowerCase().replace(/_/g, '-').replace(/[^a-z0-9-]/g, '').slice(0, 32);
const monthOf = e => { const d = new Date(e * 1000); return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0'); };
const MONTH_RE = /^\d{4}-\d{2}$/;
const tsAfter = (a, b) => !!a && (!b || a[0] > b[0] || (a[0] === b[0] && a[1] > b[1]));   // [seconds, nanos]
const isTs = t => Array.isArray(t) && t.length === 2 && t.every(v => Number.isInteger(v) && v >= 0);

function cloudState() {
  const o = isObj(read(CLOUD_KEY)) ? read(CLOUD_KEY) : {};
  const s = { dev: typeof o.dev === 'string' && /^[a-z0-9]{6,16}$/.test(o.dev) ? o.dev : '', uid: str(o.uid, 128, ''), on: o.on ? 1 : 0,
    all: str(o.all, 128, ''), pn: str(o.pn, 60, ''), idx: [], pull: {}, sent: {}, q: {}, day: str(o.day, 10, ''), r: cnt(o.r), w: cnt(o.w), last: num(o.last, 0) };
  if (Array.isArray(o.idx)) s.idx = o.idx.filter(v => typeof v === 'string').slice(0, 200);
  if (isObj(o.pull)) Object.keys(o.pull).forEach(g => { if (isTs(o.pull[g])) s.pull[g] = o.pull[g]; });
  // sent[game][month] = mark of the month's records here when all of them were in the cloud. An older kit drops this
  // when it saves (a page still open with it), and then everything is checked again.
  if (isObj(o.sent)) Object.keys(o.sent).forEach(g => { if (!isObj(o.sent[g])) return; s.sent[g] = {}; Object.keys(o.sent[g]).forEach(m => { if (MONTH_RE.test(m) && typeof o.sent[g][m] === 'string') s.sent[g][m] = o.sent[g][m].slice(0, 20); }); });
  if (isObj(o.q)) Object.keys(o.q).forEach(g => { if (Array.isArray(o.q[g])) s.q[g] = o.q[g].filter(m => m === '*' || MONTH_RE.test(m)).slice(0, 600); });
  return s;
}
const saveCloud = s => write(CLOUD_KEY, s);
/** This browser's id (for the pre-2.1 rating offset and to know its own cloud writes). */
function devId() { const s = cloudState(); if (!s.dev) { s.dev = (Math.random().toString(36).slice(2) + Date.now().toString(36)).slice(0, 12).replace(/[^a-z0-9]/g, '0').padEnd(8, '0'); saveCloud(s); } return s.dev; }

// ---- the queue: months (and '*' = stats only) still to send, per game; kept in storage, so offline is fine ----
function cloudMark(g, ends) {
  const s = cloudState(); if (!s.on && !s.uid) return;   // login lost, not signed out: it still goes in the queue
  const q = s.q[g] || (s.q[g] = []);
  (ends.length ? ends.map(monthOf) : ['*']).forEach(m => { if (!q.includes(m)) q.push(m); });
  saveCloud(s); cloudSoon();
}
/** Same game in two copies: is c the better one? Finished beats left, then the later end, then the one with a rating change. */
function recBetter(h, c) {
  if ((h.r === 'a') !== (c.r === 'a')) return h.r === 'a';
  if (c.e !== h.e) return c.e > h.e;
  return h.ed == null && c.ed != null;
}
/** Merge two lists of records by id: a finished game beats a left one, else the later end wins. */
function mergeRecs(a, b) {
  const m = new Map();
  a.concat(b).forEach(q => {
    const c = cleanGame(q); if (!c) return;
    const h = m.get(c.i);
    if (!h || recBetter(h, c)) m.set(c.i, c);
  });
  return [...m.values()].sort((x, y) => x.e - y.e || (x.i < y.i ? -1 : 1));
}
/** One month's records -> chunk docs of at most PART_MAX characters each: [{ id, data, n }]. */
function packMonth(m, recs) {
  const parts = []; let cur = [], size = 2;
  recs.forEach(q => { const t = JSON.stringify(q); if (cur.length && size + t.length + 1 > PART_MAX) { parts.push(cur); cur = []; size = 2; } cur.push(q); size += t.length + 1; });
  if (cur.length || !parts.length) parts.push(cur);
  return parts.map((p, k) => ({ id: k ? `${m}_${k + 1}` : m, data: JSON.stringify(p), n: p.length }));
}
const parseRecs = t => { try { const a = JSON.parse(t); return Array.isArray(a) ? a.map(cleanGame).filter(Boolean) : []; } catch (e) { return []; } };

/** The months of a log, each with a mark that changes when one of its records does. */
function monthMarks(L) {
  const by = {}; L.g.forEach(q => { const m = monthOf(q.e); (by[m] || (by[m] = [])).push(q); });
  Object.keys(by).forEach(m => { by[m] = by[m].length + '.' + hash(by[m].map(q => JSON.stringify(q)).sort().join()).toString(36); });
  return by;
}
/** Months of game g with something the cloud may not have. */
const unsentMonths = (g, L, s) => { const by = monthMarks(L), ok = s.sent[g] || {}; return Object.keys(by).filter(m => by[m] !== ok[m]); };

const sumUp = recs => { const s = blankStats(); recs.forEach(q => tally(s, q)); return s; };
/** Raises the totals in a to those in b. Both count games this player really played, so neither may pull the other down. */
function atLeast(a, b) {
  ['games', 'wins', 'losses', 'draws'].forEach(k => { a[k] = Math.max(a[k], b[k]); });
  a.games = Math.max(a.games, a.wins + a.losses + a.draws);
  ['byMode', 'byLevel'].forEach(m => Object.keys(b[m]).forEach(k => {
    const x = a[m][k] || (a[m][k] = blankRec()), y = b[m][k];
    ['g', 'w', 'l', 'd'].forEach(v => { x[v] = Math.max(x[v], y[v]); });
    x.g = Math.max(x.g, x.w + x.l + x.d);
  }));
}
/** Pre-2.1 rating offsets of two copies: one per device, the copy with more games in it when both have it. */
function joinBase(a, b) { const out = Object.assign({}, a); Object.keys(b).forEach(k => { if (!out[k] || b[k].n > out[k].n) out[k] = b[k]; }); return out; }
/** Win streaks in a log, in time order. broke = there is a game in it that ended a streak. */
function winRuns(list) {
  const s = { cur: 0, best: 0, broke: false };
  list.filter(counts).sort((x, y) => x.e - y.e || (x.i < y.i ? -1 : 1)).forEach(q => { if (q.r === 'w') s.best = Math.max(s.best, ++s.cur); else { s.cur = 0; s.broke = true; } });
  return s;
}
/** Records (and maybe a stats record) from the cloud go into this device's copy of game g.
 *  Games without a record of their own (from before the log, or rolled into totals) exist only in the totals, and nothing
 *  says whether this device's and the cloud's are the same ones. So there are two honest counts: ours + the records we
 *  lacked, and the cloud's + the records it lacks. The larger one is taken, and no number goes below what either side
 *  had. Never doubled: such games of two devices are not added up.
 *  Since 2.5.1 a total sent to the cloud (exact: 1) only holds games whose records are there too, or says how many aren't
 *  (owe). An older kit's total may hold games without a record, unsaid; when one is taken over, the surplus is noted as
 *  owed by its device, so the record isn't counted again when it comes after all. Only games that ended before that total
 *  was written can be owed: the surplus may just as well be games from before the log, which never get a record.
 *  from = { by: the device that wrote the stats, t: when (seconds), sure: month => are all the cloud's records of that month in recs,
 *  wrote: month => the device that wrote it, first: nothing here was ever checked against the cloud }.
 *  Returns { n: new games, more: the cloud's stats lack something we have }. */
function mergeIn(g, recs, cloudStats, from) {
  from = from || {};
  const dev = devId(), sure = from.sure || (() => true), S = cleanStats(read(gameKey(g)));
  seedLog(g, S);   // a game not opened since 2.0: its recent list, then its old rating, come in first
  const L = readLog(g), blank = !S.games && !L.g.length && !L.old.g;
  migrate(S, L, dev);
  const was = cleanStats(S), own0 = S.games - sumUp(L.g).games, there = new Map(recs.map(q => [q.i, q]));
  // our records the cloud's totals can't have counted yet
  const unsent = L.g.filter(q => { const c = there.get(q.i); return c ? left(c) && !left(q) : sure(monthOf(q.e)); });
  const have = new Map(L.g.map(q => [q.i, q])), fresh = [];
  let own = own0, changed = false, newWins = 0;
  const owe = Object.assign({}, S.owe), wrote = from.wrote || (() => '');
  // a record made from another copy's old list of recent games (z), of a game our totals already hold?
  const oldest = S.recent.length >= MAX_RECENT ? S.recent[S.recent.length - 1].t : '';
  const counted = q => {
    if (!q.z || own <= 0) return false;
    const t = dayOf(new Date(q.e * 1000)), sc = q.sc == null ? null : q.sc;
    if (!(t <= oldest) && !S.recent.some(p => p.t === t && p.r === q.r && (p.level == null ? null : p.level) === (q.l == null ? null : q.l) && small(p.score) === sc)) return false;
    own--; return true;
  };
  recs.forEach(q => {
    const h = have.get(q.i);
    if (h) {
      const [w] = mergeRecs([h], [q]);
      if (w !== h && JSON.stringify(w) !== JSON.stringify(h)) { L.g[L.g.indexOf(h)] = w; have.set(q.i, w); changed = true; if (left(h) && !left(w)) { tally(S, w); if (w.r === 'w') newWins++; } }
      return;
    }
    if (L.cut && q.e <= L.cut) return;   // rolled into totals here already
    L.g.push(q); have.set(q.i, q); fresh.push(q);
    if (counted(q)) return;
    const who = wrote(monthOf(q.e)), o = owe[who];
    if (o && !left(q) && q.e <= o[1]) { if (o[0] > 1) owe[who] = [o[0] - 1, o[1]]; else delete owe[who]; return; }   // our totals have this one already
    tally(S, q); if (q.r === 'w') newWins++;
  });
  let more = false, c = null, streak = S.streak + newWins;
  if (cloudStats) {
    c = cleanStats(cloudStats);
    const raw = cleanStats(c), exact = !!cloudStats.exact, skip = new Set(unsent.map(q => q.i));
    let add = unsent.filter(q => !q.z && !left(q)).sort((x, y) => x.e - y.e);
    migrate(c, blankLog(), from.by || 'old');   // written by a kit before 2.1: that device's old rating
    const cloudOwn = c.games - L.old.g - sumUp(L.g.filter(q => !skip.has(q.i))).games;
    // which of our unsent games does that total hold already?
    if (exact) { const o = (c.owe || {})[dev]; if (o) { let n = o[0]; add = add.filter(q => !(n > 0 && q.e <= o[1] && n--)); } }
    else if (from.by === dev) add = [];   // our own total from before the update: every game here was in it
    else if (from.first && cloudOwn > own0 && cloudOwn - own0 <= add.length) add = add.slice(cloudOwn - own0);
    const theirs = cleanStats(c); add.forEach(q => tally(theirs, q));
    if (blank ? theirs.games >= S.games : theirs.games > S.games) {
      Object.keys(owe).forEach(k => delete owe[k]);
      if (exact) Object.assign(owe, c.owe); else if (from.by !== dev) owe[from.by || 'old'] = [theirs.games - S.games, from.t || Math.round(Date.now() / 1000)];
      delete owe[dev];
      ['games', 'wins', 'losses', 'draws', 'byMode', 'byLevel'].forEach(k => { S[k] = theirs[k]; });
      const mine = new Set(S.recent.map(q => JSON.stringify(q)));
      S.recent = S.recent.concat(c.recent.filter(q => !mine.has(JSON.stringify(q)))).sort((x, y) => (x.t < y.t ? 1 : x.t > y.t ? -1 : 0)).slice(0, MAX_RECENT);
      atLeast(S, was);
    } else if (own0 > 0 && cloudOwn > 0) atLeast(S, c);
    streak = Math.max(streak, c.streak + add.filter(q => q.r === 'w').length);
    Object.keys(c.ach).forEach(k => { if (!S.ach[k] || c.ach[k] < S.ach[k]) S.ach[k] = c.ach[k]; });
    S.elo.base = joinBase(S.elo.base, c.elo.base);
    Object.keys(c.daily.days).forEach(k => { if (!S.daily.days[k]) S.daily.days[k] = c.daily.days[k]; });
    S.daily.best = Math.max(S.daily.best, c.daily.best); S.bestStreak = Math.max(S.bestStreak, c.bestStreak);
    dailyRuns(S.daily, [was.daily, c.daily]);
    S.elo.peak = Math.max(S.elo.peak, c.elo.peak);
    if (c.first && (!S.first || c.first < S.first)) S.first = c.first;
    more = S.games > c.games || S.bestStreak > c.bestStreak || S.daily.best > c.daily.best || Object.keys(S.elo.base).some(k => !raw.elo.base[k]);
  }
  if (fresh.length || changed || c) {
    // the streak going on: from the log, unless nothing in it ever ended one (then older games may belong to it too)
    const w = winRuns(L.g);
    S.streak = w.broke ? w.cur : Math.max(w.cur, streak);
    S.bestStreak = Math.max(S.bestStreak, w.best, S.streak);
  }
  if (Object.keys(owe).length) S.owe = owe; else delete S.owe;
  L.g.sort((a, b) => a.e - b.e);
  syncElo(S, L);
  writeLog(g, L); write(gameKey(g), S);
  if (st && g === cfg.game) { st = S; emit('cloud'); if (ov && ov.isConnected && !editing) draw(); }
  return { n: fresh.length, more };
}

// ---- the link to Firestore: the real SDK, or a stand-in for tests (Profile.cloud._use) ----
let fb = null, fbLoad = null, adapter = null, cuser = null, emu = null;
const cloud = { status: 'off', error: '', busy: 0 };
let csubs = [], timer = null, running = null;
function cemit() { csubs.slice().forEach(fn => { try { fn(cloudInfo()); } catch (e) { /* ignore */ } }); if (ov && editing) { const b = ov.querySelector('.pf-cloud'); if (b) b.outerHTML = cloudHTML(); } }
function setStatus(s, err) { cloud.status = s; cloud.error = err || ''; cemit(); }
function emuFromUrl() { try { const m = /[?&]emu=([^&:]+):(\d+):(\d+)/.exec(G.location.search); return m ? { host: m[1], authPort: +m[2], firestorePort: +m[3] } : null; } catch (e) { return null; } }
function cloudLoad() {
  if (adapter) return Promise.resolve(true);
  if (fbLoad) return fbLoad;
  emu = emu || emuFromUrl();
  if (cloud.status === 'off') setStatus('loading');
  fbLoad = (async () => {
    let A, U, F;
    try { [A, U, F] = await Promise.all([import(FB_CDN + 'firebase-app.js'), import(FB_CDN + 'firebase-auth.js'), import(FB_CDN + 'firebase-firestore.js')]); }
    catch (e) { fbLoad = null; setStatus('offline', 'Needs the internet.'); return false; }
    const old = A.getApps().find(a => a.name === FB_APP), app = old || A.initializeApp(FB_CONFIG, FB_APP);
    const auth = U.getAuth(app), db = F.getFirestore(app);
    if (emu && !old) { U.connectAuthEmulator(auth, `http://${emu.host}:${emu.authPort}`, { disableWarnings: true }); F.connectFirestoreEmulator(db, emu.host, emu.firestorePort); }
    fb = { A, U, F, auth, db };
    adapter = sdkAdapter(fb);
    await auth.authStateReady();
    U.onAuthStateChanged(auth, u => authChanged(u && !u.isAnonymous ? u : null));
    authChanged(auth.currentUser && !auth.currentUser.isAnonymous ? auth.currentUser : null);
    return true;
  })();
  return fbLoad;
}
function sdkAdapter({ F, db }) {
  const logCol = (g, uid) => F.collection(db, 'games', g, 'users', uid, 'log');
  const ts = t => (t && t.seconds != null ? [t.seconds, t.nanoseconds] : null);
  return {
    async changed(g, uid, since) {
      const s = since || [0, 0];
      const snap = await F.getDocs(F.query(logCol(g, uid), F.where('updatedAt', '>', new F.Timestamp(s[0], s[1]))));
      return snap.docs.map(d => { const v = d.data(); return { id: d.id, data: v.data, more: v.more || 0, by: v.by || '', t: ts(v.updatedAt) }; });
    },
    txn(g, uid, fn) {
      return F.runTransaction(db, async tx => {
        const get = async id => { const s = await tx.get(F.doc(logCol(g, uid), id)); if (!s.exists()) return null; const v = s.data(); return { id, data: v.data, more: v.more || 0, by: v.by || '', t: ts(v.updatedAt) }; };
        const put = (id, o) => tx.set(F.doc(logCol(g, uid), id), Object.assign({}, o, { updatedAt: F.serverTimestamp() }));
        return fn(get, put);
      });
    },
    async index(uid) { const s = await F.getDoc(F.doc(db, 'backup', uid)); return s.exists() && Array.isArray(s.data().games) ? s.data().games : []; },
    addIndex: (uid, g) => F.setDoc(F.doc(db, 'backup', uid), { games: F.arrayUnion(g), updatedAt: F.serverTimestamp() }, { merge: true }),
    async profile(uid, want) {
      const ref = F.doc(db, 'profiles', uid), s = await F.getDoc(ref);
      if (!s.exists()) { await F.setDoc(ref, { name: want.name, avatar: want.avatar, createdAt: F.serverTimestamp(), updatedAt: F.serverTimestamp() }); return { name: want.name, avatar: want.avatar, created: true }; }
      return s.data();
    },
    setProfile: (uid, o) => F.updateDoc(F.doc(db, 'profiles', uid), { name: o.name, avatar: o.avatar, updatedAt: F.serverTimestamp() }),
  };
}

// ---- budget: this device's reads and writes today; past the cap, syncing waits for tomorrow ----
function spend(r, w, dry) {
  const s = cloudState(), t = today();
  if (s.day !== t) { s.day = t; s.r = 0; s.w = 0; }
  if (s.r + r > BUDGET.r || s.w + w > BUDGET.w) { const e = new Error('budget'); e.code = 'budget'; throw e; }
  if (!dry) { s.r += r; s.w += w; saveCloud(s); }
}

/** Pull what changed in game g since the last visit. Returns the number of new games. */
async function pullGame(g) {
  const k = cloudId(g); if (!k || !cuser) return 0;
  spend(1, 0, true);
  const s0 = cloudState(), first = !s0.sent[g];
  let since = first ? undefined : s0.pull[g];   // the first time with 2.5.1: look at everything once
  let docs = await adapter.changed(k, cuser.uid, since);
  spend(Math.max(1, docs.length), 0);
  if (!docs.length) { if (first) { const s = cloudState(); s.sent[g] = {}; queueUnsent(g, s); saveCloud(s); } return 0; }
  // another device wrote new totals, and a month here isn't sent yet but not among the changed ones: which of its games are new?
  const dev = devId(), mine = readLog(g);
  if (since && docs.some(d => d.id === 'stats' && d.by !== dev) && unsentMonths(g, mine, s0).some(m => !docs.some(d => d.id.slice(0, 7) === m))) {
    since = undefined; docs = await adapter.changed(k, cuser.uid, since); spend(Math.max(1, docs.length), 0);
  }
  let recs = [], stats = null, by = '', at = 0, top = since;
  const got = new Map(), bad = new Set();
  docs.forEach(d => {
    if (tsAfter(d.t, top)) top = d.t;
    if (d.id === 'stats') { try { stats = JSON.parse(d.data); by = d.by; at = d.t ? d.t[0] : 0; } catch (e) { /* bad doc: skip */ } return; }
    got.set(d.id.slice(0, 7), d.by); recs = recs.concat(parseRecs(d.data));
    try { if (!Array.isArray(JSON.parse(d.data))) throw new Error('bad'); } catch (e) { bad.add(d.id.slice(0, 7)); }
  });
  const r = mergeIn(g, recs, stats, { by, t: at, first, sure: m => !bad.has(m) && (!since || got.has(m)), wrote: m => got.get(m) || '' });
  const s = cloudState(); if (top) s.pull[g] = top;
  // a month whose records here are all in the cloud, just the same, is done; the rest goes in the queue
  const there = new Map(recs.map(q => [q.i, JSON.stringify(q)])), L = readLog(g), marks = monthMarks(L), ok = s.sent[g] || (s.sent[g] = {});
  const differ = new Set(L.g.filter(q => there.get(q.i) !== JSON.stringify(q)).map(q => monthOf(q.e)));
  got.forEach((who, m) => { if (marks[m] && !bad.has(m) && !differ.has(m)) ok[m] = marks[m]; });
  queueUnsent(g, s);
  if (r.more && !s.q[g]) s.q[g] = ['*'];   // an older kit on another device sent smaller totals: put the full ones back
  saveCloud(s);
  return r.n;
}
/** Every month with a game the cloud may lack goes in the queue: a total never goes up without its records. */
function queueUnsent(g, s) {
  unsentMonths(g, readLog(g), s).forEach(m => { const q = s.q[g] || (s.q[g] = []); if (!q.includes(m)) q.push(m); });
}
/** Send game g's queued months + its stats in one transaction (merged with what the cloud has). */
async function pushGame(g) {
  const k = cloudId(g); if (!k || !cuser) return false;
  const s0 = cloudState(); if (!(s0.q[g] || []).length) return false;
  queueUnsent(g, s0); saveCloud(s0);
  const months = s0.q[g].slice();
  const real = months.filter(m => m !== '*');
  spend(1 + real.length, 1 + real.length, true);
  const L = readLog(g), S = cleanStats(read(gameKey(g))), dev = devId(), since = cloudState().pull[g], marks = monthMarks(L);
  const sent = (m, l, t) => JSON.stringify(m === '*' ? t : l.g.filter(q => monthOf(q.e) === m)), before = months.map(m => sent(m, L, S));
  let reads = 0, writes = 0;
  await adapter.txn(k, cuser.uid, async (get, put) => {
    reads = 0; writes = 0;
    const sd = await get('stats'); reads++;
    // another device wrote after our last pull: pull first (its games must be counted here), then try again
    if (sd && sd.by !== dev && tsAfter(sd.t, since)) { const e = new Error('behind'); e.code = 'behind'; throw e; }
    const cloud = [];   // Firestore refuses a read after a write: read every month first, then write
    for (const m of real) {
      const main = await get(m); reads++;
      let remote = main ? parseRecs(main.data) : [];
      for (let j = 2; main && j <= main.more + 1; j++) { const p = await get(`${m}_${j}`); reads++; if (p) remote = remote.concat(parseRecs(p.data)); }
      cloud.push({ m, main, remote });
    }
    for (const { m, main, remote } of cloud) {
      const parts = packMonth(m, mergeRecs(remote, L.g.filter(q => monthOf(q.e) === m)));
      const more = Math.max(parts.length - 1, main ? main.more : 0);
      for (let j = 0; j <= more; j++) {
        const p = parts[j] || { id: j ? `${m}_${j + 1}` : m, data: '[]', n: 0 };   // never delete: an emptied part stays as []
        put(p.id, j ? { data: p.data, n: p.n, by: dev } : { data: p.data, n: p.n, more, by: dev }); writes++;
      }
    }
    put('stats', { data: JSON.stringify(Object.assign({}, S, { exact: 1 })), by: dev }); writes++;
  });
  spend(reads, writes);
  // a game that ended while this was being sent stays in the queue
  const L2 = readLog(g), S2 = cleanStats(read(gameKey(g)));
  const s = cloudState(); s.q[g] = (s.q[g] || []).filter(m => { const k = months.indexOf(m); return k < 0 || sent(m, L2, S2) !== before[k]; }); if (!s.q[g].length) delete s.q[g];
  const ok = s.sent[g] || (s.sent[g] = {}); real.forEach(m => { if (marks[m]) ok[m] = marks[m]; });
  if (!s.idx.includes(k)) { await adapter.addIndex(cuser.uid, k); spend(0, 1); s.idx.push(k); }
  s.last = Date.now(); saveCloud(s);
  return true;
}
async function syncGame(g) {
  for (let t = 0; t < 3; t++) {
    await pullGame(g);
    try { await pushGame(g); return; } catch (e) { if (e.code !== 'behind') throw e; }
  }
}
/** Every month of every game on this device goes in the queue (first sign-in: back up everything). */
function queueAll(games) {
  games.forEach(g => {   // a game not opened since an older kit: its old rating and recent games go along
    const S = cleanStats(read(gameKey(g))); if (!S.games) return;
    seedLog(g, S); if (migrate(S, readLog(g), devId())) write(gameKey(g), S);
  });
  const s = cloudState();
  games.forEach(g => {
    const q = s.q[g] || (s.q[g] = []);
    readLog(g).g.forEach(r => { const m = monthOf(r.e); if (!q.includes(m)) q.push(m); });
    if (!q.includes('*') && cleanStats(read(gameKey(g))).games) q.push('*');
    if (!q.length) delete s.q[g];
  });
  saveCloud(s);
}
const localGames = () => { const out = {}; allGames().forEach(q => { out[q.game] = 1; }); Object.keys(cloudState().q).forEach(g => { out[g] = 1; }); return Object.keys(out); };
/** One run: this page's game (or every game), then anything still queued. Runs one at a time. */
function runSync(all) {
  if (running) return running.then(() => runSync(all));
  running = (async () => {
    if (!cuser) return { ok: false, error: 'Not signed in.' };
    cloud.busy++; setStatus('syncing');
    let err = '';
    try {
      try { await ensureProfile(); } catch (e) { if (!refused(e)) throw e; }   // a name that can't be saved never holds up the backup (tried again next sync)
      const s = cloudState();
      let games = [];
      if (all || s.all !== cuser.uid) {
        if (s.all !== cuser.uid) queueAll(localGames());
        spend(1, 0); const idx = await adapter.index(cuser.uid);
        const s2 = cloudState(); s2.idx = idx.slice(0, 200); saveCloud(s2);
        games = [...new Set(localGames().concat(idx))];
      } else if (cfg.game && cfg.game !== 'game') games = [cfg.game];
      games = [...new Set(games.concat(Object.keys(cloudState().q)))];
      for (const g of games) await syncGame(g);
      const s3 = cloudState(); s3.all = cuser.uid; saveCloud(s3);
      if (matchDb()) { if (all) await syncMatches(); else await flushSays(); }   // games between friends: the Hub reads them all, a game page only sends what's left
    } catch (e) {
      err = e.code === 'budget' ? 'paused' : (/unavailable|network|offline/i.test(String(e.code || e.message)) ? 'offline' : 'error');
      if (err === 'error') cloud.error = String(e.message || e).slice(0, 200);
    }
    cloud.busy--;
    setStatus(err || 'ok', err === 'paused' ? 'Paused until tomorrow.' : err === 'offline' ? 'Offline: saved here, sent later.' : err ? cloud.error : '');
    return { ok: !err, status: cloud.status };
  })();
  const p = running; p.then(() => { if (running === p) running = null; });
  return p;
}
function cloudSoon() {
  if (!cuser) return;
  clearTimeout(timer);
  timer = setTimeout(() => { timer = null; runSync(false); }, PUSH_DELAY);
}
const refused = e => /permission-denied/.test(String((e && e.code) || ''));
/** profiles/{uid}: made at the first sign-in (name: the one set here, or the Google first name). */
async function ensureProfile() {
  rereadMe();
  const s = cloudState(), want = { name: (me.name || String(cuser.name || '').trim().split(/\s+/)[0] || 'Player').slice(0, 20), avatar: me.avatar };
  if (s.pn === cuser.uid + '|' + want.name + '|' + want.avatar) return;
  spend(1, 1, true);
  if (!s.pn.startsWith(cuser.uid + '|')) {
    // Safari can drop the write's connection after the server took it; Firestore then sends it again and the
    // rules refuse the second one (createdAt is set once). So a refusal means: look again, the doc may be there.
    let p;
    try { p = await adapter.profile(cuser.uid, want); }
    catch (e) { if (!refused(e)) throw e; spend(1, 1); p = await adapter.profile(cuser.uid, want); }
    spend(1, p.created ? 1 : 0);
    if (!me.name && p.name) { me.name = str(p.name, 20, ''); if (AVATAR_IDS.includes(p.avatar)) me.avatar = p.avatar; saveMe(); emit('me'); }
    if (p.name === me.name && p.avatar === me.avatar) { const s2 = cloudState(); s2.pn = cuser.uid + '|' + me.name + '|' + me.avatar; saveCloud(s2); return; }
  }
  const now = { name: me.name || want.name, avatar: me.avatar };
  await adapter.setProfile(cuser.uid, now); spend(0, 1);
  const s3 = cloudState(); s3.pn = cuser.uid + '|' + now.name + '|' + now.avatar; saveCloud(s3);
}
function authChanged(u) {
  const was = cuser && cuser.uid;
  cuser = u ? { uid: u.uid, name: u.displayName || '', email: u.email || '' } : null;
  const s = cloudState();
  if (cuser) {
    if (s.uid !== cuser.uid) { s.uid = cuser.uid; s.pull = {}; s.sent = {}; s.q = {}; s.all = ''; s.pn = ''; s.idx = []; }   // another account: start over
    s.on = 1; saveCloud(s);
    if (was !== cuser.uid) runSync(false);
  } else { if (s.on) { s.on = 0; saveCloud(s); } setStatus('signed-out'); }
  if (was !== (cuser && cuser.uid)) cemit();
}
function cloudInfo() {
  const s = cloudState();
  return { user: cuser ? { uid: cuser.uid, name: cuser.name, email: cuser.email } : null, status: cloud.status, error: cloud.error,
    ready: !!adapter, queued: Object.keys(s.q).length, last: s.last || null, today: s.day === today() ? { reads: s.r, writes: s.w } : { reads: 0, writes: 0 } };
}
/** Google sign-in. Call it straight from the tap (no await before it): iPhone Safari only opens a popup
 *  inside the tap. Call Profile.cloud.load() earlier (e.g. when the page or menu opens) so it is ready. */
function signIn() {
  if (!fb) { cloudLoad(); return Promise.resolve({ ok: false, message: 'Still loading. Try again.' }); }
  const { U, auth } = fb;
  return U.signInWithPopup(auth, new U.GoogleAuthProvider()).then(r => { authChanged(r.user); return { ok: true }; }, e => {
    const m = { 'auth/popup-blocked': 'The sign-in window was blocked. Tap again.', 'auth/popup-closed-by-user': 'Sign-in was closed.', 'auth/cancelled-popup-request': 'Sign-in was closed.', 'auth/network-request-failed': 'No connection. Try again.' }[e && e.code];
    return { ok: false, message: m || 'Sign-in failed. Try again.' };
  });
}
async function signOut() {
  if (fb) { try { await fb.U.signOut(fb.auth); } catch (e) { /* ignore */ } }
  const s = cloudState(); s.on = 0; s.uid = ''; s.pull = {}; s.sent = {}; s.q = {}; s.all = ''; s.pn = ''; s.idx = []; saveCloud(s);
  cuser = null; setStatus('signed-out');
  return { ok: true };
}
/** Played, wins and rating per game on this device (after a sync it includes every device). For the Hub. */
function summary() {
  return allGames().map(q => {
    const S = cleanStats(read(gameKey(q.game))), L = readLog(q.game);
    migrate(S, L, devId());
    const e = eloOf(S, L);
    return { game: q.game, played: q.games, wins: q.wins, rating: e.n ? e.rating : null, ratingN: e.n, last: q.last };
  });
}
/** Start the cloud if this browser signed in before (no network otherwise). If storage was wiped but a
 *  Firebase login may still be there (this page has no games at all), look for it too. */
function cloudBoot() {
  if (cuser) { cloudSoon(); return; }
  if (adapter || !G.document) return;
  if (cloudState().on) { setTimeout(() => cloudLoad(), 0); return; }
  const blank = st && !st.games && !readLog(cfg.game).g.length;
  try {
    if (blank && G.indexedDB && G.indexedDB.databases) G.indexedDB.databases().then(l => { if (l.some(d => d.name === 'firebaseLocalStorageDb')) cloudLoad(); }, () => {});
  } catch (e) { /* no indexedDB */ }
}
const cloudApi = {
  get user() { return cloudInfo().user; }, get status() { return cloud.status; },
  info: cloudInfo, load: cloudLoad, signIn, signOut, summary,
  onChange(fn) { if (typeof fn === 'function') csubs.push(fn); return () => { csubs = csubs.filter(f => f !== fn); }; },
  /** This page's game + anything queued. */ sync: () => (cuser ? runSync(false) : Promise.resolve({ ok: false, error: 'Not signed in.' })),
  /** Every game in this browser and every game backed up before (the Hub). */ syncAll: () => (cuser ? runSync(true) : Promise.resolve({ ok: false, error: 'Not signed in.' })),
  /** { emulator: { host, authPort, firestorePort } } before load(), for tests. */ config(o) { if (o && o.emulator) emu = o.emulator; },
  /** Emulator only: sign in as a made-up Google user (the Auth emulator accepts an unsigned token). */
  async _emuSignIn(sub, name) {
    emu = emu || emuFromUrl();
    if (!emu) throw new Error('emulator only');
    await cloudLoad(); const { U, auth } = fb;
    const r = await U.signInWithCredential(auth, U.GoogleAuthProvider.credential(JSON.stringify({ sub, email: sub + '@example.com', email_verified: true, name })));
    authChanged(r.user); return running || runSync(false);
  },
  /** Tests: a stand-in for Firestore ({ changed, txn, index, addIndex, profile, setProfile }) and a user. */
  _use(a, u) { adapter = a; fb = null; authChanged(u || null); },
  _: { mergeRecs, packMonth, mergeIn, monthOf, cloudId, BUDGET, PART_MAX, state: cloudState },
};
function cloudHTML() {
  const i = cloudInfo();
  if (i.user) {
    const st2 = { syncing: 'Backing up…', offline: 'Offline: sent later', paused: 'Paused until tomorrow', error: 'Backup failed: tries again later' }[i.status];
    return `<div class="pf-cloud"><span><b>Backed up</b><small>${esc(i.user.email || i.user.name)}${st2 ? ' · ' + st2 : ''}</small></span><button type="button" class="pf-btn" data-pf="cloud-out">Sign out</button></div>`;
  }
  const wait = !i.ready;
  return `<div class="pf-cloud"><span><b>Back up my games</b><small>${i.status === 'offline' ? 'Needs the internet' : 'Google account, every game'}</small></span><button type="button" class="pf-btn pri" data-pf="cloud-in" ${wait ? 'disabled' : ''}>${wait ? 'Loading…' : 'Sign in'}</button></div>`;
}

// ---------- games between two friends (2.2) ----------
// Tim 2026-12-18: "I think maybe also making elos to certain games could be cool". Plan: docs/friends-elo-plan.md, phase 4.
// An online game between two signed-in friends is also written to matches/{game_code_roomCreatedAt}, under each
// player's own Google login (the room's seats stay anonymous). Both claim it as the game starts; at the end each adds
// their own result once, and it counts only when both say the same thing. From those docs come the head-to-head
// record and the friend rating (apart from the rating against the computer levels), so every device works out the
// same numbers. A guest, a stranger or an old build of the page never claims, so such a game simply doesn't count.
//   matches/{id} { game, code, v (rule set), std (rated), members: [uid, uid], p: { uid: { seat, r, n, say } }, createdAt, updatedAt }
//   pfmatches (this browser's copy) { uid, t: last change seen, fr: 1 = has a friend, m: { id: … }, q: { id: result still to send } }
const MATCH_KEY = 'pfmatches', MATCH_RE = /^[a-z0-9-]{1,32}_[A-Z0-9]{2,8}_\d{13}$/, CLAIM_MS = 62000, TAIL_MS = 30000, MAX_MATCHES = 3000, MATCH_PAGE = 200;
const SAY = ['w', 'l', 'd'];
let mstore = null, mcur = null;
function matchBook() {
  const o = read(MATCH_KEY), uid = cloudState().uid, b = { uid, t: null, fr: 0, m: {}, q: {} };
  if (!isObj(o) || !uid || o.uid !== uid) return b;
  if (isTs(o.t)) b.t = o.t;
  b.fr = o.fr ? 1 : 0;
  if (isObj(o.m)) Object.keys(o.m).forEach(id => { const c = o.m[id]; if (MATCH_RE.test(id) && isObj(c) && typeof c.o === 'string') b.m[id] = c; });
  if (isObj(o.q)) Object.keys(o.q).forEach(id => { if (MATCH_RE.test(id) && SAY.includes(o.q[id])) b.q[id] = o.q[id]; });
  return b;
}
function saveBook(b) {
  const ids = Object.keys(b.m);
  if (ids.length > MAX_MATCHES) ids.sort((x, y) => num(b.m[x].c, 0) - num(b.m[y].c, 0)).slice(0, ids.length - MAX_MATCHES).forEach(id => { delete b.m[id]; });
  write(MATCH_KEY, b);
}
/** One match doc, seen from uid: { g, v, s: rated, o: the other one, r, n, y: my result, or, on, oy: theirs, c: when }. */
function matchRow(d, uid) {
  if (!d || !Array.isArray(d.members) || d.members.length !== 2 || !d.members.includes(uid)) return null;
  const o = d.members[0] === uid ? d.members[1] : d.members[0], a = (d.p || {})[uid] || {}, z = (d.p || {})[o] || {};
  return { g: str(d.game, 32, ''), v: str(d.v, 60, ''), s: d.std ? 1 : 0, o, c: num(d.made, 0),
    r: num(a.r, START), n: cnt(a.n), y: SAY.includes(a.say) ? a.say : '', or: num(z.r, START), on: cnt(z.n), oy: SAY.includes(z.say) ? z.say : '' };
}
/** What it counts as for me: w, l or d when both say the same; 'x' when they don't (never counts); '' while one hasn't said. */
function matchResult(c) { return !c.y || !c.oy ? '' : c.y + c.oy === 'wl' || c.y + c.oy === 'lw' || c.y + c.oy === 'dd' ? c.y : 'x'; }
/** My rating change from one rated match: from the two ratings written down at its start. */
function matchChange(c) {
  const x = matchResult(c); if (!c.s || !SAY.includes(x)) return 0;
  return Math.round((c.n < NEW_GAMES ? K_NEW : K) * ((x === 'w' ? 1 : x === 'd' ? 0.5 : 0) - expected(c.r, c.or)));
}
/** My friend rating in game g: start + the change of every rated match that counts. */
function matchRating(g, b) {
  g = cloudId(g || cfg.game); b = b || matchBook(); let r = START, n = 0, w = 0, l = 0, d = 0;
  Object.keys(b.m).forEach(id => { const c = b.m[id], x = matchResult(c); if (c.g !== g || !c.s || !SAY.includes(x)) return; r += matchChange(c); n++; if (x === 'w') w++; else if (x === 'l') l++; else d++; });
  return { rating: n ? Math.max(FLOOR, r) : null, n, w, l, d };
}
/** My record against one friend (in game g, or in all). */
function matchVs(o, g) {
  const b = matchBook(), t = { w: 0, l: 0, d: 0, games: {} }; g = g ? cloudId(g) : '';
  Object.keys(b.m).forEach(id => {
    const c = b.m[id], x = matchResult(c); if (c.o !== o || (g && c.g !== g) || !SAY.includes(x)) return;
    t[x]++; const q = t.games[c.g] || (t.games[c.g] = { w: 0, l: 0, d: 0 }); q[x]++;
  });
  return t;
}
function sdkMatches({ F, db }) {
  const ref = id => F.doc(db, 'matches', id), P = uid => new F.FieldPath('p', uid);
  const plain = s => { const v = s.data(); return { id: s.id, game: v.game, v: v.v, std: v.std, members: v.members, p: v.p, made: v.createdAt ? v.createdAt.toMillis() : 0, t: v.updatedAt ? [v.updatedAt.seconds, v.updatedAt.nanoseconds] : null }; };
  return {
    /** [accepted friendships, docs read] */
    async friends(uid) { const s = await F.getDocs(F.query(F.collection(db, 'friendships'), F.where('members', 'array-contains', uid))); return [s.docs.filter(d => d.data().status === 'accepted').length, s.size]; },
    async list(uid, since) {
      const t = since || [0, 0];
      const s = await F.getDocs(F.query(F.collection(db, 'matches'), F.where('members', 'array-contains', uid), F.where('updatedAt', '>', new F.Timestamp(t[0], t[1])), F.orderBy('updatedAt'), F.limit(MATCH_PAGE)));
      return s.docs.filter(d => !d.metadata.hasPendingWrites).map(plain);
    },
    /** Make it, or join the one my friend made. True when I'm in it. */
    claim: (id, uid, m) => F.runTransaction(db, async tx => {
      const s = await tx.get(ref(id)), now = F.serverTimestamp();
      if (!s.exists()) {
        if (!m.early) return false;
        tx.set(ref(id), { game: m.game, code: m.code, v: m.v, std: m.std, members: [uid], p: { [uid]: m.me }, createdAt: now, updatedAt: now });
        return true;
      }
      const has = s.data().members;
      if (has.includes(uid)) return true;
      if (has.length !== 1) return false;
      tx.update(ref(id), 'members', [has[0], uid], P(uid), m.me, 'updatedAt', now);
      return true;
    }),
    // These two are transactions on purpose: plain requests, not the write / listen streams, which stall in WebKit now and then.
    look: id => F.runTransaction(db, async tx => { const s = await tx.get(ref(id)); return s.exists() ? plain(s) : null; }),
    /** Add my result (once), and return the match with it. */
    say: (id, uid, r) => F.runTransaction(db, async tx => {
      const s = await tx.get(ref(id)); if (!s.exists()) return null;
      const d = plain(s); if (!d.p[uid] || d.p[uid].say) return d;
      tx.update(ref(id), new F.FieldPath('p', uid, 'say'), r, 'updatedAt', F.serverTimestamp());
      return Object.assign(d, { p: Object.assign({}, d.p, { [uid]: Object.assign({}, d.p[uid], { say: r }) }) });
    }),
    watch: (id, fn, bad) => F.onSnapshot(ref(id), s => { if (s.exists() && !s.metadata.hasPendingWrites) fn(plain(s)); }, bad),
  };
}
const matchDb = () => mstore || (fb ? (mstore = sdkMatches(fb)) : null);
/** Every match that changed since the last look goes into this browser's copy. */
async function pullMatches() {
  for (let k = 0; k < 20 && cuser; k++) {
    const uid = cuser.uid; spend(1, 0, true);
    const docs = await matchDb().list(uid, matchBook().t);
    spend(Math.max(1, docs.length), 0);
    if (!cuser || cuser.uid !== uid || !docs.length) return;
    const b = matchBook();
    docs.forEach(d => { const c = matchRow(d, uid); if (c) b.m[d.id] = c; if (tsAfter(d.t, b.t)) b.t = d.t; });
    saveBook(b); emit('match');
    if (docs.length < MATCH_PAGE) return;
  }
}
/** Send my result. It waits in this browser until the server has it, so an offline moment or a closed page loses nothing. */
async function sendSay(id, r) {
  const uid = cuser.uid; let d; spend(1, 1);
  // refused: this very write may already have landed (Safari can send one twice; a result is set only once), so look.
  try { d = await matchDb().say(id, uid, r); } catch (e) { if (!refused(e)) throw e; spend(1, 0); d = await matchDb().look(id); }
  const was = d && d.p && d.p[uid] && d.p[uid].say;
  const b = matchBook(); delete b.q[id]; if (b.m[id] && SAY.includes(was)) b.m[id].y = was; saveBook(b);
  return d;
}
async function flushSays() { for (const id of Object.keys(matchBook().q)) if (cuser) await sendSay(id, matchBook().q[id]); }
const syncMatches = async () => { if (!cuser || !matchDb()) return; await flushSays(); await pullMatches(); };

/** An online game between two people is on the table (call it on every change; only the first call for a room does
 *  anything). o = { id: matchId, seat, v: rule set, std: counts for the rating, early: the game has only just begun }.
 *  away: the other one is gone just now (then leaving costs nothing).
 *  onChange('match') then tells when match.state() changed. */
function matchOpen(o) {
  if (mcur && mcur.id === o.id) {
    const c = mcur, gone = !!o.away && !c.o.away; c.o.away = !!o.away;
    if (gone && c.st === 'on') matchNudge(c);   // did they leave (their loss is written) or only lose their connection?
    return;
  }
  matchClose();
  const c = mcur = { id: String(o.id), o, st: 'off', d: null, want: '', sent: false, un: null, timer: null, ready: null };
  if (!MATCH_RE.test(c.id) || !(cuser || cloudState().on)) return;
  const old = matchBook().m[c.id];
  if (old && matchResult(old)) { c.d = old; c.st = 'on'; c.want = old.y; return; }   // back on a game both have reported: nothing to ask
  c.st = 'wait';
  const off = () => { if (c.st === 'wait') c.st = 'off'; };
  c.ready = claimMatch(c).then(ok => { if (!ok) off(); }, off).then(() => { if (mcur === c) emit('match'); });
}
async function claimMatch(c) {
  if (!cuser) await cloudLoad();
  if (!cuser || !matchDb()) return false;
  const uid = cuser.uid, [game, code] = c.id.split('_');
  if (!matchBook().m[c.id]) {
    if (!matchBook().fr) {   // no friends = nothing to claim
      const [n, reads] = await matchDb().friends(uid); spend(Math.max(1, reads), 0);
      if (!n) return false;
      const b = matchBook(); b.fr = 1; saveBook(b);
    }
    await syncMatches();     // my rating before this game, from every device
    if (mcur !== c) return false;
    const e = matchRating(game), m = { game, code, v: str(c.o.v, 60, ''), std: !!c.o.std, early: c.o.early !== false, me: { seat: c.o.seat ? 1 : 0, r: Math.min(4000, e.rating == null ? START : e.rating), n: e.n } };
    const go = () => { spend(2, 1); return matchDb().claim(c.id, uid, m); };
    let ok;
    // refused: we both made it at the same moment (then look again and join), or we aren't friends (refused again)
    try { ok = await go(); } catch (x) { if (!refused(x)) throw x; ok = await go(); }
    if (!ok || mcur !== c) return false;
  }
  c.timer = setTimeout(() => { if (mcur === c && c.st === 'wait') { matchStop(c); c.st = 'off'; emit('match'); } }, CLAIM_MS);   // the other one never came
  if (c.timer && c.timer.unref) c.timer.unref();   // (node tests)
  c.un = matchDb().watch(c.id, d => matchSeen(c, d), () => {});
  matchNudge(c);
  return true;
}
/** The news stream can stall. While something is awaited (the other one's claim, their result, my own result still to
 *  send), ask for the match itself now and then, a few times at most. */
const NUDGE = [4000, 8000, 16000, 30000];
function matchNudge(c, k = 0) {
  clearTimeout(c.nudge); if (k >= NUDGE.length) return;
  c.nudge = setTimeout(async () => {
    if ((mcur !== c && !c.tail) || !cuser || (c.d && matchResult(c.d)) || !(c.st === 'wait' || c.want || c.o.away)) return;
    try {
      if (c.want && !c.sent && c.d && !c.d.y) await matchSend(c);
      else { const d = await matchDb().look(c.id); if (d) matchSeen(c, d); }
    } catch (e) { /* offline: the next one */ }
    if (c.un && !(c.d && matchResult(c.d))) matchNudge(c, k + 1);
  }, NUDGE[k]);
  if (c.nudge && c.nudge.unref) c.nudge.unref();
}
function matchStop(c) { clearTimeout(c.nudge); if (c.un) { const u = c.un; c.un = null; try { u(); } catch (e) { /* ignore */ } } clearTimeout(c.timer); }
/** The page is done with this game. If my result is in and theirs isn't yet, keep listening a little longer (the one
 *  who leaves would otherwise see their new rating only on the next visit). */
function matchClose() {
  const c = mcur; mcur = null; if (!c) return;
  if (!c.un || !c.want || c.st !== 'on' || (c.d && matchResult(c.d))) { matchStop(c); return; }
  c.tail = true; clearTimeout(c.timer); c.timer = setTimeout(() => matchStop(c), TAIL_MS);
  if (c.timer && c.timer.unref) c.timer.unref();
}
function matchSeen(c, d, paid) {
  if ((mcur !== c && !c.tail) || !cuser) return;
  try { if (!paid) spend(1, 0); } catch (e) { /* the day's budget: this game still ends properly */ }
  const row = matchRow(d, cuser.uid); if (!row) return;
  if (c.d) { row.y = row.y || c.d.y; row.oy = row.oy || c.d.oy; }   // said once, never taken back: an older copy can't undo it
  c.d = row; c.st = 'on'; if (!c.tail) clearTimeout(c.timer);
  const b = matchBook(); b.m[c.id] = row; saveBook(b);
  if (!row.y && row.oy === 'l' && !c.want) c.want = 'w';   // they lost or left: agreed
  matchSend(c);
  if (row.y && row.oy) matchStop(c);
  emit('match');
}
function matchSend(c) {
  if (!c.want || c.sent || c.st !== 'on' || !c.d || c.d.y) return Promise.resolve();
  c.sent = true;
  const b = matchBook(); b.q[c.id] = c.want; saveBook(b);
  matchNudge(c);
  // failed: it stays queued, for the next nudge or the next visit
  return sendSay(c.id, c.want).then(d => { if (d) matchSeen(c, d, true); }, () => { c.sent = false; });
}
/** The game on the table ended: my result (w, l, d). Safe to call again, also after a reload. */
function matchFinish(id, r) {
  const c = mcur; if (!c || c.id !== id || c.want || !SAY.includes(r)) return;
  c.want = r; if (c.st === 'on') matchSend(c); emit('match');
}
const LEAVE_MS = 2500;
/** This game counts and has no result of mine yet. */
const matchLive = () => !!mcur && mcur.st === 'on' && !mcur.want && !(mcur.d && mcur.d.y);
/** No hints, solver or coach now: a game against a friend is on, or it is still being found out whether it is one. */
const matchLocked = () => matchLive() || (!!mcur && mcur.st === 'wait' && !mcur.want);
/** The Rated mark: until the match is decided (after a friend leaves, the computer plays on and nothing counts). */
const matchRated = () => !!mcur && mcur.st === 'on' && !!(mcur.d ? mcur.d.s && !matchResult(mcur.d) : mcur.o.std);
/** Leaving now would be a loss (not when the other one is away: a dead game may be left). */
const matchLeaving = () => matchLive() && !mcur.o.away;
/** I leave a game that counts: my loss is sent first (leaving also clears the room). Never holds the page up
 *  for long; offline it waits in this browser. */
function matchLeave() {
  if (!matchLeaving()) return Promise.resolve();
  const c = mcur; c.want = 'l'; const p = matchSend(c); emit('match');
  return Promise.race([p, new Promise(r => setTimeout(r, LEAVE_MS))]);
}
/** null (no match), or where it stands: { id, st: wait | on | off, std, opp, said, theirs, res, change, rating, n, rec }. */
function matchState() {
  const c = mcur; if (!c) return null;
  const s = { id: c.id, st: c.st, std: !!c.o.std, opp: '', said: '', theirs: '', res: '', change: 0, rec: null };
  if (c.d) {
    const row = matchBook().m[c.id] || c.d, e = matchRating(c.id.split('_')[0]);
    s.std = !!row.s; s.opp = row.o; s.said = row.y || c.want; s.theirs = row.oy; s.res = matchResult(row); s.change = matchChange(row); s.rating = e.rating; s.n = e.n; s.rec = matchVs(row.o, row.g);
  }
  return s;
}
/** The line for the end screen, as plain text (escape it): "You 2–1 Sam", with "Rating 1220 (+20)" after a rated game,
 *  "Waiting for Sam", or '' when it wasn't a match. */
function matchLine(name) {
  const s = matchState(); if (!s || s.st !== 'on' || !s.said) return '';
  if (!s.res) return 'Waiting for ' + name;
  if (s.res === 'x') return 'Results differ: not counted';
  return `You ${s.rec.w}–${s.rec.l} ${name}` + (s.rec.d ? `, ${s.rec.d} ${s.rec.d === 1 ? 'draw' : 'draws'}` : '')
    + (s.std ? ` · Rating ${s.rating} (${s.change < 0 ? '−' : '+'}${Math.abs(s.change)})` : '');
}
/** Every game I have a friend rating in: { game: { rating, n, w, l, d } }. */
function matchRatings() {
  const b = matchBook(), out = {};
  Object.keys(b.m).forEach(id => { const g = b.m[id].g; if (g && !out[g]) out[g] = matchRating(g, b); });
  Object.keys(out).forEach(g => { if (out[g].rating == null) delete out[g]; });
  return out;
}
const matchApi = {
  line: matchLine, open: matchOpen, finish: matchFinish, close: matchClose, state: matchState, vs: matchVs, rating: g => matchRating(g),
  ratings: matchRatings, live: matchLive, locked: matchLocked, leaving: matchLeaving, leave: matchLeave,
  sync: () => syncMatches().then(() => true, () => false),
  /** Tests: a stand-in for Firestore ({ friends, list, claim, look, say, watch }). */
  _use(s) { mstore = s; }, _: { matchRow, matchResult, matchChange, matchBook, CLAIM_MS, NUDGE },
};

// ---------- read-only snapshot ----------
function snapshot() {
  const s = JSON.parse(JSON.stringify(st || blankStats()));
  s.name = me.name; s.avatar = me.avatar;
  return s;
}

// ---------- UI: banner ----------
const hasDoc = () => !!(G.document && G.document.body);
const icons = {
  close: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  medal: (on) => `<svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><path d="M8 2h3l2 6H10zM13 2h3l-2 6h-3z" fill="${on ? '#c9473f' : '#4a4f60'}"/><circle cx="12" cy="15" r="6.5" fill="${on ? '#e8b53a' : '#3a3f4f'}" stroke="${on ? '#9c7414' : '#2a2e3a'}" stroke-width="1.2"/><path d="m12 11.3 1.1 2.3 2.5.3-1.8 1.7.5 2.5-2.3-1.2-2.3 1.2.5-2.5-1.8-1.7 2.5-.3z" fill="${on ? '#fff6d8' : '#4d5263'}"/></svg>`,
};
function banner(a, more) {
  if (!hasDoc()) return;
  const doc = G.document;
  const el = doc.createElement('div');
  el.className = 'pf-banner';
  el.setAttribute('role', 'status');
  el.innerHTML = `${icons.medal(true)}<span><small>Achievement${more ? 's' : ''}</small>${esc(a.title)}${more ? ` <em>+${more} more</em>` : ''}</span>`;
  doc.body.appendChild(el);
  try { if (G.FX && G.FX.play) G.FX.play('ding', { cat: 'celebrations' }); } catch (e) { /* ignore */ }
  setTimeout(() => el.classList.add('out'), 2300);
  setTimeout(() => el.remove(), 2700);
}

// ---------- UI: My stats panel ----------
let ov = null, tab = 'stats', editing = false, lastFocus = null;
/** Draw columns: init's draws true/false wins; by default shown only once a draw has been recorded
 *  (so games that can't draw, like Clue, never show an empty "Drawn" column). */
const showDraws = () => (cfg.draws === true || cfg.draws === false ? cfg.draws : st.draws > 0);
const pct = (w, d, g) => (g ? Math.round(100 * (w + d / 2) / g) : null);
/** red -> green for a 0..100 score (tight range: 30% red, 70% green). */
function scale(p) { if (p == null) return 'var(--muted,#969db4)'; const t = Math.max(0, Math.min(1, (p - 30) / 40)); const h = Math.round(4 + t * 128); return `hsl(${h} 62% 62%)`; }
function levelsHTML() {
  const D = showDraws();
  const rows = cfg.levels.map(l => {
    const r = st.byLevel[l.id] || blankRec(), p = pct(r.w, r.d, r.g);
    return `<tr><td><b>${esc(l.name)}</b>${cfg.elo ? `<small>${Math.round(l.rating)}</small>` : ''}</td><td>${r.w}</td>${D ? `<td>${r.d}</td>` : ''}<td>${r.l}</td><td style="color:${scale(p)}">${p == null ? '–' : p + '%'}</td></tr>`;
  }).join('');
  const other = Object.keys(st.byMode).filter(m => !(cfg.modes[m] && cfg.modes[m].hide) && m !== 'computer').map(m => {
    const r = st.byMode[m];
    const nm = (cfg.modes[m] && cfg.modes[m].name) || m;
    return `<tr><td><b>${esc(nm)}</b></td><td colspan="${D ? 4 : 3}">${r.g} game${r.g === 1 ? '' : 's'}${r.w + r.l + r.d ? ` · ${D ? `${r.w}–${r.d}–${r.l}` : `${r.w}–${r.l}`}` : ''}</td></tr>`;
  }).join('');
  // a game with no computer opponent (e.g. Wavelength) gets no empty "Vs the computer" heading
  return (cfg.levels.length ? `<h4>Vs the computer</h4><table class="pf-tbl"><thead><tr><th>Level</th><th>W</th>${D ? '<th>D</th>' : ''}<th>L</th><th>Score</th></tr></thead><tbody>${rows}</tbody></table>` : '') +
    (other ? `<h4>Other games</h4><table class="pf-tbl pf-modes"><tbody>${other}</tbody></table>` : '');
}
function awardsHTML() {
  const list = cfg.achievements.filter(a => a && a.id);
  const n = list.filter(a => st.ach[a.id]).length;
  return `<h4>Achievements <span class="pf-n">${n} / ${list.length}</span></h4><div class="pf-aw">` + list.map(a => {
    const on = !!st.ach[a.id];
    return `<div class="pf-a ${on ? 'on' : ''}">${icons.medal(on)}<span><b>${esc(a.title)}</b><small>${esc(a.desc || '')}</small></span></div>`;
  }).join('') + '</div>';
}
function dailyHTML() {
  const d = dailyInfo(), title = (cfg.daily && cfg.daily.title) || 'Daily game';
  const word = { w: 'Won', l: 'Lost', d: 'Drawn', p: 'Played' };
  const strip = [];
  for (let i = 13; i >= 0; i--) {
    const k = addDays(d.date, -i), r = st.daily.days[k];
    strip.push(`<i class="pf-dd ${r ? 'r-' + r.r : ''}" title="${k}${r ? ': ' + word[r.r] : ''}"></i>`);
  }
  const canPlay = cfg.daily && typeof cfg.daily.onPlay === 'function';
  return `<h4>${esc(title)}</h4><div class="pf-day">
    <div class="pf-today"><small>Today</small><b>${d.played ? word[d.result.r] + (d.result.score != null ? ` · ${d.result.score}` : '') : 'Not played'}</b></div>
    ${canPlay ? `<button type="button" class="pf-btn ${d.played ? '' : 'pri'}" data-pf="play" ${d.played ? 'disabled' : ''}>${d.played ? 'Done today' : 'Play'}</button>` : ''}</div>
    <div class="pf-nums pf-nums2"><div><b>${d.streak}</b><small>Streak</small></div><div><b>${d.best}</b><small>Best</small></div></div>
    <div class="pf-strip" aria-label="Last 14 days">${strip.join('')}</div>`;
}
// ---- Stats tab: how am I doing, and is it getting better? ----
const view = { kind: 'all', axis: 'game', metric: 'win' };
let listAll = false, chart = null;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dateOf = t => { const d = new Date(t * 1000), y = d.getFullYear() === cfg.now().getFullYear() ? '' : ` ${d.getFullYear()}`; return `${MONTHS[d.getMonth()]} ${d.getDate()}${y}`; };
const p100 = v => (v == null ? '–' : Math.round(v * 100) + '%');
const ORD = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
const durOf = s => (s < 60 ? '<1 min' : s < 5400 ? Math.round(s / 60) + ' min' : (s / 3600).toFixed(1) + ' h');
const fmt = (v, dp) => (v == null ? '–' : (+v.toFixed(dp == null ? 1 : dp)).toLocaleString('en-US'));
const xdef = k => { const d = cfg.log.x && cfg.log.x[k]; return d ? (isObj(d) ? d : { name: String(d) }) : null; };
/** What you can sort by: [key, its name]. Words the game records (a role, a side) come last. */
function dims() {
  const out = [['players', 'Players'], ['seat', cfg.log.seatTitle || 'Turn order'], ['level', 'Level'], ['mode', 'Mode'], ['variant', 'Rules']];
  Object.keys(cfg.log.x || {}).forEach(k => { const d = xdef(k); if (d && d.words) out.push([k, d.name]); });
  return out;
}
function dimName(k, v) {
  if (k === 'players') return `${v} players`;
  if (k === 'seat') return (cfg.log.seats && cfg.log.seats[v]) || (v === '1' ? 'Went first' : `Went ${ORD(+v)}`);
  if (k === 'level') { const l = levelOf(v); return l ? l.name : v.charAt(0).toUpperCase() + v.slice(1); }
  if (k === 'mode') return v === 'computer' ? 'Computer' : (cfg.modes[v] && cfg.modes[v].name) || v.charAt(0).toUpperCase() + v.slice(1);
  const d = xdef(k); return (d && isObj(d.words) && d.words[v]) || v;
}
function valuesOf(list, k) {
  const m = {}; list.forEach(q => { const v = dim(q, k); if (v != null) m[v] = (m[v] || 0) + 1; });
  const lv = cfg.levels.map(l => l.id);
  return Object.keys(m).sort((a, b) => (k === 'level' ? (lv.indexOf(a) + 99) % 99 - (lv.indexOf(b) + 99) % 99 : 0) || (+a - +b) || (a < b ? -1 : 1));
}
const WORD = { w: 'Won', l: 'Lost', d: 'Draw', p: 'Played', a: 'Quit' };
const scoreText = q => (q.sc == null ? '' : fmt(q.sc, 1) + (q.os && q.os.length ? '–' + q.os.map(v => fmt(v, 1)).join('–') : ''));
function trendText(s) {
  const t = s.trend; if (!t) return s.g ? `${10 - s.g} more game${s.g === 9 ? '' : 's'} to see a trend` : '';
  const w = t.sure > 0.95 ? 'Improving' : t.sure > 0.8 ? 'Maybe improving' : t.sure < 0.05 ? 'Slipping' : t.sure < 0.2 ? 'Maybe slipping' : 'No clear change';
  return `<b>${w}</b> · first half ${p100(t.first)}, last half ${p100(t.last)}`;
}
function statsHTML() {
  const L = readLog(cfg.game);
  if (view.metric === 'score' && !L.g.some(q => q.sc != null)) view.metric = 'win';
  dims().forEach(([k]) => { if (view[k] && !valuesOf(L.g, k).includes(view[k])) view[k] = ''; });
  const kinds = [['all', 'All'], ['challenge', 'Challenge'], ['regular', 'Regular']];
  const seg = `<div class="pf-seg" role="group" aria-label="Which games">${kinds.map(([k, t]) => `<button type="button" data-pf="kind" data-v="${k}" aria-pressed="${view.kind === k}">${t}</button>`).join('')}</div>`;
  // a filter only shows up when there is something to choose between
  const sel = dims().map(([k, t]) => {
    const v = valuesOf(L.g, k); if (v.length < 2) return '';
    return `<select data-pf-filter="${k}" aria-label="${esc(t)}" class="${view[k] ? 'on' : ''}"><option value="">${esc(t)}: all</option>${v.map(q => `<option value="${esc(q)}" ${view[k] === q ? 'selected' : ''}>${esc(dimName(k, q))}</option>`).join('')}</select>`;
  }).join('');
  const list = filterLog(L.g, view), s = summarize(list);
  const filtered = dims().some(([k]) => view[k]);
  const head = seg + (sel ? `<div class="pf-filters">${sel}</div>` : '');
  if (!list.length) return head + `<p class="pf-none">${view.kind === 'challenge' && !filtered ? 'No challenge games yet. Turn on Challenge game when you start one.' : L.g.length ? 'No games like that yet.' : 'Finish a game and it shows up here.'}</p>${olderLine(L, filtered)}`;
  const st3 = s.cur > 0 ? `${s.cur} won` : s.cur < 0 ? `${-s.cur} lost` : '–';
  const last = list.filter(counts).slice(-10), lw = last.filter(q => q.r === 'w').length;
  const hero = s.g ? `<div class="pf-hero"><div class="pf-big"><b>${p100(s.rate)}</b><small>won</small></div>
    <div class="pf-sub"><span><b>${s.g}</b> game${s.g === 1 ? '' : 's'} · ${s.w} won · ${s.l} lost${s.d ? ` · ${s.d} drawn` : ''}</span>
    <span class="pf-mut pf-trend">${trendText(s)}</span>
    <span class="pf-mut">True rate likely ${Math.round(s.range[0] * 100)}–${p100(s.range[1])}</span></div></div>
    <div class="pf-nums pf-nums4"><div><b>${lw}/${last.length}</b><small>Last ${last.length}</small></div><div><b>${st3}</b><small>In a row</small></div><div><b>${s.best}</b><small>Best streak</small></div><div><b>${s.aborts || s.quits || 0}</b><small>${s.aborts ? 'Quit = lost' : 'Left early'}</small></div></div>`
    : `<p class="pf-none">${list.length} game${list.length === 1 ? '' : 's'} played, none with a winner of yours.</p>`;
  const main = head + hero + `<div class="pf-chart">${chartHTML(list, s)}</div>`;
  return `<div class="pf-cols"><div>${main}</div><div>${breakHTML(list)}${numbersHTML(list)}${gamesHTML(list)}${olderLine(L, filtered || view.kind === 'challenge')}</div></div>`;
}
/** Games from before the log (or rolled up) have totals only: say so instead of hiding them. */
function olderLine(L, skip) {
  const n = st.games - L.g.filter(q => !left(q)).length;
  return !skip && n > 0 ? `<p class="pf-none">Plus ${n} older game${n === 1 ? '' : 's'} with totals only (Levels tab).</p>` : '';
}
function breakHTML(list) {
  const body = dims().map(([k, t]) => {
    const v = valuesOf(list, k); if (v.length < 2) return '';
    return `<tr class="pf-th"><th>${esc(t)}</th><th>Won</th><th>Lost</th><th>Rate</th><th>Likely</th></tr>` + v.map(q => {
      const s = summarize(list.filter(p => dim(p, k) === q));
      return `<tr><td>${esc(dimName(k, q))}</td><td>${s.w}</td><td>${s.l}</td><td><b>${p100(s.rate)}</b></td><td class="pf-mut">${s.range ? `${Math.round(s.range[0] * 100)}–${Math.round(s.range[1] * 100)}` : '–'}</td></tr>`;
    }).join('');
  }).join('');
  return body ? `<h4>Split up</h4><table class="pf-tbl pf-brk"><tbody>${body}</tbody></table>` : '';
}
function numbersHTML(list) {
  const ended = list.filter(q => q.r !== 'a');
  const rows = [];
  const row = (name, get, f) => {
    const a = [], w = [], l = [];
    ended.forEach(q => { const v = get(q); if (v == null) return; a.push(v); if (q.r === 'w') w.push(v); else if (q.r === 'l') l.push(v); });
    if (a.length) rows.push(`<tr><td>${esc(name)}</td><td><b>${f(mean(a))}</b></td><td>${w.length ? f(mean(w)) : '–'}</td><td>${l.length ? f(mean(l)) : '–'}</td></tr>`);
  };
  row(cfg.log.scoreName || 'Score', q => q.sc, v => fmt(v, 1));
  row(cfg.log.othersName || 'Best opponent', q => (q.os && q.os.length ? Math[cfg.log.low ? 'min' : 'max'](...q.os) : null), v => fmt(v, 1));
  Object.keys(cfg.log.x || {}).forEach(k => { const d = xdef(k); if (d.words) return; row(d.name, q => (q.x && typeof q.x[k] === 'number' ? q.x[k] : null), v => (d.pct ? Math.round(v * 100) + '%' : fmt(v, d.dp))); });
  // in Word Ladder, Same Word and Don't Say It the score IS the rounds (or moves): one row, not the same one twice
  if (!(cfg.log.roundsName && cfg.log.roundsName === cfg.log.scoreName && ended.some(q => q.sc != null))) row(cfg.log.roundsName || 'Rounds', q => q.k, v => fmt(v, 1));
  row('Time played', q => q.u, durOf);
  return rows.length ? `<h4>Averages</h4><table class="pf-tbl pf-avg"><thead><tr><th></th><th>All</th><th>Wins</th><th>Losses</th></tr></thead><tbody>${rows.join('')}</tbody></table>` : '';
}
function gamesHTML(list) {
  const all = list.slice().reverse(), show = listAll ? all : all.slice(0, 20);
  return `<h4>Games <span class="pf-n">${all.length}</span></h4><div class="pf-games">` + show.map(q => {
    const bits = [q.l || q.o ? dimName('level', oppLevel(q)) : q.m && q.m !== 'computer' ? dimName('mode', q.m) : '', q.n > 2 ? `${q.n} players` : ''].filter(Boolean).join(' · ');
    const more = [q.f ? dimName('seat', String(q.f)) : '', q.m ? dimName('mode', q.m) : '', q.v || '', q.o && oppLevel(q) === 'mixed' ? `vs ${q.o.map(v => dimName('level', v)).join(', ')}` : '', q.k ? `${cfg.log.roundsName || 'Rounds'}: ${fmt(q.k, 0)}` : '', q.u ? durOf(q.u) : '', q.y ? 'Daily game' : '', q.h ? `Used ${q.h.split(',').join(', ')}` : '']
      .concat(Object.keys(q.x || {}).map(k => { const d = xdef(k); return d ? `${d.name}: ${typeof q.x[k] === 'string' ? dimName(k, q.x[k]) : d.pct ? Math.round(q.x[k] * 100) + '%' : fmt(q.x[k], d.dp)}` : ''; })).filter(Boolean);
    return `<details class="pf-g"><summary><i class="r-${q.r === 'a' ? (left(q) ? 'p' : 'l') : q.r}">${WORD[q.r]}</i><span>${esc(bits)}${q.c ? ' <em class="pf-mark">Challenge</em>' : ''}</span><b>${esc(scoreText(q))}</b><small>${dateOf(q.e)}</small></summary><p>${more.length ? more.map(esc).join(' · ') : 'No details: played before games were logged.'}</p></details>`;
  }).join('') + '</div>' + (all.length > show.length ? `<button type="button" class="pf-btn pf-more" data-pf="more">Show all ${all.length}</button>` : '');
}
// ---- the chart: one line for the rate so far, one for the last 10 ----
const C_A = '#4f94f5', C_B = '#c98a2e';   // checked for colour-blind safety on the dark card
function chartHTML(list, s, width) {
  const score = view.metric === 'score', pts = series(list, view.metric);
  const hasScore = list.filter(q => q.sc != null && q.r !== 'a').length > 1;
  const W = width || 340, H = W > 400 ? 230 : 168, L = 34, R = 10, T = 10, B = 22;
  chart = { pts, W, L, R, xs: [] };
  if (pts.length < 2) return '';
  let lo = 0, hi = 100, ticks = [0, 50, 100];
  if (score) {
    const all = pts.map(p => p.b); lo = Math.min(...all); hi = Math.max(...all);
    const raw = Math.max(1, (hi - lo) / 3), mag = Math.pow(10, Math.floor(Math.log10(raw))), step = [1, 2, 5, 10].map(k => k * mag).find(k => k >= raw);
    lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step; if (hi === lo) hi = lo + step;
    ticks = []; for (let v = lo; v <= hi + 1e-9; v += step) ticks.push(v);
  }
  const t0 = pts[0].t, t1 = pts[pts.length - 1].t, byDate = view.axis === 'date' && t1 > t0;
  const x = p => L + (W - L - R) * (byDate ? (p.t - t0) / (t1 - t0) : (p.n - 1) / (pts.length - 1));
  const y = v => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
  chart.xs = pts.map(x);
  const path = k => { let d = '', on = false; pts.forEach((p, i) => { if (p[k] == null) { on = false; return; } d += `${on ? 'L' : 'M'}${chart.xs[i].toFixed(1)} ${y(p[k]).toFixed(1)}`; on = true; }); return d; };
  const grid = ticks.map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="g"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${fmt(v, 0)}${score ? '' : '%'}</text>`).join('');
  const par = !score && s.par ? `<line x1="${L}" x2="${W - R}" y1="${y(s.par * 100)}" y2="${y(s.par * 100)}" class="par"/>` : '';
  const mid = byDate ? (t0 + t1) / 2 : pts[Math.floor((pts.length - 1) / 2)].n;
  const lab = byDate ? [[L, dateOf(t0), 'start'], [(L + W - R) / 2, dateOf(mid), 'middle'], [W - R, dateOf(t1), 'end']] : [[L, 'Game 1', 'start'], [W - R, String(pts.length), 'end']].concat(pts.length > 4 ? [[x({ n: mid }), String(mid), 'middle']] : []);
  const end = pts[pts.length - 1], ex = chart.xs[pts.length - 1];
  const dot = (v, c) => (v == null ? '' : `<circle cx="${ex}" cy="${y(v)}" r="4" fill="${c}" class="dot"/>`);
  const marks = score
    ? pts.map((p, i) => `<circle cx="${chart.xs[i].toFixed(1)}" cy="${y(p.b).toFixed(1)}" r="${pts.length > 120 ? 1.5 : 2.5}" fill="${C_B}" opacity=".75"/>`).join('') + `<path d="${path('a')}" stroke="${C_A}" class="ln"/>${dot(end.a, C_A)}`
    : `<path d="${path('b')}" stroke="${C_B}" class="ln"/><path d="${path('a')}" stroke="${C_A}" class="ln"/>${dot(end.b, C_B)}${dot(end.a, C_A)}`;
  const u = score ? '' : '%';
  const key = (c, t, v) => `<span><i style="background:${c}"></i>${t}${v == null ? '' : ` <b>${fmt(v, score ? 1 : 0)}${u}</b>`}</span>`;
  const legend = score ? key(C_A, 'Average of last 10', end.a) + key(C_B, 'Each game', null) : (end.a == null ? '' : key(C_A, 'Last 10', end.a)) + key(C_B, 'So far', end.b) + (s.par ? `<span title="An average player's win rate"><i class="dash"></i>Even <b>${p100(s.par)}</b></span>` : '');
  const tog = (k, opts) => `<div class="pf-seg sm" role="group">${opts.map(([v, t]) => `<button type="button" data-pf="${k}" data-v="${v}" aria-pressed="${view[k] === v}">${t}</button>`).join('')}</div>`;
  return `<div class="pf-ctl">${hasScore ? tog('metric', [['win', 'Win rate'], ['score', cfg.log.scoreName || 'Score']]) : '<h4>Win rate</h4>'}${t1 > t0 ? tog('axis', [['game', 'By game'], ['date', 'By date']]) : ''}</div>
    <div class="pf-key" data-key>${legend}</div>
    <svg class="pf-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${score ? 'Score over time' : `Win rate over ${pts.length} games: ${p100(s.rate)}`}">${grid}${par}${lab.map(([a, t, k]) => `<text x="${a}" y="${H - 5}" text-anchor="${k}">${t}</text>`).join('')}<line class="cur" x1="0" x2="0" y1="${T}" y2="${H - B}" visibility="hidden"/>${marks}</svg>`;
}
/** Draws the chart at the real width of its box (text stays readable on the phone and the laptop). */
function fitChart() {
  const box = ov && ov.querySelector('.pf-chart'); if (!box || !box.clientWidth) return;
  const w = Math.round(box.clientWidth); if (chart && chart.W === w) return;
  const list = filterLog(readLog(cfg.game).g, view);
  box.innerHTML = chartHTML(list, summarize(list), w);
}
/** Finger or mouse on the chart: the line above it names that game. */
function onChartPoint(e) {
  const svg = e.target.closest && e.target.closest('.pf-svg'); if (!svg || !chart || !chart.xs.length) return;
  const b = svg.getBoundingClientRect(), px = (e.clientX - b.left) * chart.W / b.width;
  let k = 0; chart.xs.forEach((v, i) => { if (Math.abs(v - px) < Math.abs(chart.xs[k] - px)) k = i; });
  const p = chart.pts[k], cur = svg.querySelector('.cur'), key = ov.querySelector('[data-key]');
  cur.setAttribute('x1', chart.xs[k]); cur.setAttribute('x2', chart.xs[k]); cur.setAttribute('visibility', 'visible');
  if (key) key.innerHTML = `<span><b>Game ${p.n}</b> · ${dateOf(p.t)} · ${WORD[p.q.r]}${p.q.sc != null ? ' ' + esc(scoreText(p.q)) : ''}</span><span>${view.metric === 'score' ? `avg ${fmt(p.a, 1)}` : `${Math.round(p.b)}% so far${p.a == null ? '' : `, last 10 ${Math.round(p.a)}%`}`}</span>`;
}
function redrawStats() {
  const sec = ov && ov.querySelector('[data-sec="stats"]'); if (!sec) return;
  chart = null; sec.innerHTML = statsHTML(); fitChart();
}
function statsClick(b, k) {
  if (k === 'kind' || k === 'axis' || k === 'metric') { view[k] = b.dataset.v; redrawStats(); return true; }
  if (k === 'more') { listAll = true; redrawStats(); return true; }
  return false;
}

function editHTML() {
  return `<div class="pf-edit">
    <label class="pf-lab" for="pf-name">Name</label>
    <input type="text" id="pf-name" maxlength="20" autocomplete="nickname" placeholder="Your name" value="${esc(me.name)}">
    <span class="pf-lab">Picture</span>
    <div class="pf-pick" role="radiogroup" aria-label="Picture">${AVATAR_IDS.map(id => `<button type="button" role="radio" aria-checked="${me.avatar === id}" aria-label="${id}" data-av="${id}">${avatarSVG(id, 40)}</button>`).join('')}</div>
    ${cloudHTML()}
    <div class="pf-row"><button type="button" class="pf-btn" data-pf="export">Export</button><button type="button" class="pf-btn" data-pf="import">Import</button><input type="file" accept="application/json,.json" hidden data-pf="file"><button type="button" class="pf-btn pri" data-pf="done">Done</button></div>
    <div class="pf-msg" aria-live="polite">${blocked ? 'Storage is blocked here: stats last until you close the page.' : ''}</div></div>`;
}
function panelHTML() {
  const shown = st.wins + st.losses + st.draws;
  const tabs = [['stats', 'Stats'], ['levels', 'Levels']].concat(cfg.achievements.length ? [['awards', 'Awards']] : []).concat(cfg.daily ? [['daily', 'Daily']] : []);
  if (!tabs.some(t => t[0] === tab)) tab = 'stats';
  return `<div class="pf-panel ${editing ? 'is-edit' : ''}" data-show="${tab}" role="dialog" aria-modal="true" aria-label="My stats">
    <div class="pf-head">
      <button type="button" class="pf-me" data-pf="edit" aria-label="Change name and picture">${avatarSVG(me.avatar, 46)}<span class="pf-who"><b>${esc(me.name || 'You')}</b><small>${editing ? 'Editing' : 'Change'}</small></span></button>
      ${cfg.elo ? `<div class="pf-elo"><small>Elo</small><b>${st.elo.rating}</b><small>best ${st.elo.peak}</small></div>` : ''}
      <button type="button" class="pf-x" data-pf="close" aria-label="Close">${icons.close}</button>
    </div>
    ${editing ? editHTML() : `
    <div class="pf-nums${showDraws() ? '' : ' pf-nums5'}"><div><b>${st.games}</b><small>Games</small></div><div><b>${st.wins}</b><small>Won</small></div><div><b>${st.losses}</b><small>Lost</small></div>${showDraws() ? `<div><b>${st.draws}</b><small>Drawn</small></div>` : ''}<div><b style="color:${scale(pct(st.wins, st.draws, shown))}">${shown ? pct(st.wins, st.draws, shown) + '%' : '–'}</b><small>Score</small></div><div><b>${st.streak}</b><small>Streak${st.bestStreak ? ' · ' + st.bestStreak : ''}</small></div></div>
    <div class="pf-tabs" role="tablist">${tabs.map(([k, t]) => `<button type="button" role="tab" data-tab="${k}" aria-selected="${tab === k}">${t}</button>`).join('')}</div>
    <div class="pf-body" data-show="${tab}">
      <section class="pf-sec pf-st" data-sec="stats">${statsHTML()}</section>
      <section class="pf-sec" data-sec="levels">${levelsHTML()}</section>
      ${cfg.achievements.length ? `<section class="pf-sec" data-sec="awards">${awardsHTML()}</section>` : ''}
      ${cfg.daily ? `<section class="pf-sec" data-sec="daily">${dailyHTML()}</section>` : ''}
    </div>`}
  </div>`;
}
function draw() { if (ov) { ov.innerHTML = panelHTML(); fitChart(); } }
function msg(t) { const m = ov && ov.querySelector('.pf-msg'); if (m) m.textContent = t; }
function onClick(e) {
  const t = e.target;
  if (t === ov) { closePanel(); return; }
  const b = t.closest && t.closest('[data-pf],[data-tab],[data-av]');
  if (!b) return;
  // the page's own tab bar also listens for [data-tab]: without this it opens a tab that doesn't exist (blank screen)
  if (b.dataset.tab) { e.stopPropagation(); tab = b.dataset.tab; const body = ov.querySelector('.pf-body'); if (body) { body.dataset.show = tab; body.scrollTop = 0; } ov.querySelector('.pf-panel').dataset.show = tab; fitChart(); ov.querySelectorAll('[data-tab]').forEach(x => x.setAttribute('aria-selected', String(x.dataset.tab === tab))); return; }
  if (b.dataset.av) { setAvatar(b.dataset.av); ov.querySelectorAll('[data-av]').forEach(x => x.setAttribute('aria-checked', String(x.dataset.av === me.avatar))); const h = ov.querySelector('.pf-me .pf-av'); if (h) h.outerHTML = avatarSVG(me.avatar, 46); return; }
  const k = b.dataset.pf;
  if (statsClick(b, k)) { e.stopPropagation(); return; }
  if (k === 'close') closePanel();
  else if (k === 'edit') { editing = !editing; draw(); if (editing) { cloudLoad(); const i = ov.querySelector('#pf-name'); if (i && !matchTouch()) i.focus(); } }
  // the popup opens inside this tap (iPhone Safari blocks it after any wait)
  else if (k === 'cloud-in') signIn().then(r => { if (!r.ok) msg(r.message); });
  else if (k === 'cloud-out') signOut().then(() => msg('Signed out. Your games stay on this device.'));
  else if (k === 'done') { editing = false; draw(); }
  else if (k === 'play') { closePanel(); try { cfg.daily.onPlay(); } catch (err) { /* game's problem */ } }
  else if (k === 'export') {
    try {
      const blob = new G.Blob([exportJSON()], { type: 'application/json' });
      const a = G.document.createElement('a');
      a.href = G.URL.createObjectURL(blob); a.download = `${cfg.game}-profile-${today()}.json`;
      G.document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => G.URL.revokeObjectURL(a.href), 4000);
      msg('Saved a copy to your downloads.');
    } catch (err) { msg('Export failed on this browser.'); }
  } else if (k === 'import') { const f = ov.querySelector('input[data-pf="file"]'); if (f) f.click(); }
}
function onChangeEv(e) {
  const t = e.target;
  if (t.dataset && t.dataset.pfFilter) { e.stopPropagation(); if (e.type === 'change') { view[t.dataset.pfFilter] = t.value; redrawStats(); } return; }
  if (t.id === 'pf-name') { setName(t.value); const w = ov.querySelector('.pf-who b'); if (w) w.textContent = me.name || 'You'; }
  if (t.dataset && t.dataset.pf === 'file' && t.files && t.files[0]) {
    const file = t.files[0];
    if (file.size > 12e6) { msg('That file is too big.'); return; }
    const fr = new G.FileReader();
    fr.onload = () => {
      const ok = G.confirm ? G.confirm('Add the games in this file to yours?') : true;
      if (!ok) return;
      const r = importJSON(String(fr.result));
      if (!r.ok) { msg(r.error); return; }
      draw(); msg('Imported.');
    };
    fr.readAsText(file);
  }
}
const matchTouch = () => { try { return G.matchMedia('(pointer: coarse)').matches; } catch (e) { return false; } };
function onKey(e) { if (e.key === 'Escape' && ov) closePanel(); }

// ---------- the phone's Back closes what is open instead of leaving the site (2.3) ----------
// Each open layer (My stats, or a game's own sheet through Profile.backStep) gets one history entry: the page's own
// state plus pfBack = how many layers are open there. Back closes the top layer; closing it any other way steps its
// entry back. A game that adds its own entry for the same layer is left alone (seen by its state having changed).
const layers = [];
let stepping = false, pass = false, backWired = false, moving = 0, nativeGo = null;   // moving: the game's own history steps on their way
const depthNow = () => { try { const s = G.history.state; return s && s.pfBack > 0 ? s.pfBack : 0; } catch (e) { return 0; } };
const placeNow = () => { try { return JSON.stringify(G.history.state) + G.location.href; } catch (e) { return ''; } };
const wanted = () => layers.filter(l => !l.own).length;
function goBack(n) { stepping = true; try { (nativeGo || (k => G.history.go(k)))(-n); } catch (e) { stepping = false; } }
/** The game steps through its history itself (a menu that closes with history.back()): that step isn't the phone's
 *  Back, even when a box of the kit opened meanwhile. No step after 0.5 s = there was nowhere to go. */
function watchSteps() {
  const h = G.history;
  if (!h || !G.setTimeout || typeof h.go !== 'function' || typeof h.back !== 'function') return;
  const go = h.go.bind(h), back = h.back.bind(h);
  let ends = [];
  const step = f => {
    const m = {}; ends.push(m); moving = ends.length;
    G.setTimeout(() => { const i = ends.indexOf(m); if (i >= 0) { ends.splice(i, 1); moving = ends.length; syncBack(); } }, 500);
    return f();
  };
  stepDone = () => { ends.shift(); moving = ends.length; };
  try { h.back = () => step(back); h.go = n => n ? step(() => go(n)) : go(n); nativeGo = go; } catch (e) { /* this browser won't have it */ }
}
let stepDone = () => {};
function syncBack() {
  if (stepping || moving ||!hasDoc() || !G.history || !G.history.pushState) return;
  for (const l of layers) if (!l.seen) { l.seen = true; if (l.at && l.at !== placeNow()) l.own = true; }
  const d = depthNow(), w = wanted();
  try {
    if (d < w) for (let i = d + 1; i <= w; i++) G.history.pushState(Object.assign({}, G.history.state, { pfBack: i }), '', G.location.href);
    else if (d > w) goBack(d - w);
  } catch (e) { /* no history here: Back works as it always did */ }
  for (const l of layers) l.put = true;
}
function onPop(e) {
  const mine = () => { if (e.stopImmediatePropagation) e.stopImmediatePropagation(); };
  if (stepping) { stepping = false; if (!pass) mine(); pass = false; later(syncBack); return; }
  const d = depthNow(), w = wanted(), game = moving > 0;
  if (game) stepDone();
  // the game's own step, or a layer that has no entry yet: nothing of ours closes, it gets its entry from here
  if (game || !layers.every(l => l.own || l.put)) {
    for (const l of layers) if (!l.seen && l.at) l.at = placeNow();
    later(syncBack);
    if (d <= w) return;
  }
  if (d > w) { mine(); pass = true; goBack(d - w); return; }   // an entry whose layer is already closed: step over it
  if (d === w) return;                                         // the game's own entry
  mine();
  while (wanted() > d) { let i = layers.length - 1; while (layers[i].own) i--; const l = layers.splice(i, 1)[0]; try { l.close(); } catch (err) { /* game's problem */ } }
}
const later = f => { if (G.setTimeout) G.setTimeout(f, 30); };
function wireBack() {
  if (backWired || !G.addEventListener || !G.document) return;
  backWired = true;
  G.addEventListener('popstate', onPop, true);
  watchSteps();
  if (depthNow()) later(syncBack);   // reloaded with a layer open
}
/** A game's sheet just opened: Back now calls close(). Returns done(): call it whenever the sheet closes. */
function backStep(close) {
  wireBack();
  const l = { close, own: false, seen: false, put: false, at:stepping ? '' : placeNow() };
  layers.push(l); later(syncBack);
  return () => { const i = layers.indexOf(l); if (i >= 0) { layers.splice(i, 1); later(syncBack); } };
}
/** f() once the entries of closed layers are gone (at once when there are none; 0.5 s at most). */
function backGone(f) {
  syncBack();
  let n = 0;
  const look = () => { if ((stepping || moving) && n++ < 25 && G.setTimeout) G.setTimeout(look, 20); else f(); };
  look();
}
let panelDone = null;
function openPanel(o) {
  if (!hasDoc()) return false;
  if (!st) load();
  o = o || {};
  tab = o.tab || 'stats';
  editing = !!o.edit;
  const doc = G.document;
  if (!ov) {
    ov = doc.createElement('div');
    ov.className = 'pf-ov';
    ov.addEventListener('click', onClick);
    ov.addEventListener('input', onChangeEv);
    ov.addEventListener('change', onChangeEv);
    ov.addEventListener('pointermove', onChartPoint);
    ov.addEventListener('pointerdown', onChartPoint);
  }
  lastFocus = doc.activeElement;
  draw();
  if (editing) cloudLoad();
  doc.body.appendChild(ov);
  fitChart();
  doc.addEventListener('keydown', onKey);
  const x = ov.querySelector('.pf-x'); if (x && !matchTouch()) x.focus({ preventScroll: true });
  // from the Hub's ?stats link, Back should go straight back to the Hub
  if (panelDone) panelDone();
  panelDone = o.link ? null : backStep(closePanel);
  emit('open');
  return true;
}
function closePanel() {
  if (!ov || !ov.isConnected) return false;
  ov.remove();
  if (panelDone) { panelDone(); panelDone = null; }
  editing = false;
  G.document.removeEventListener('keydown', onKey);
  try { if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
  emit('close');
  return true;
}

// ---------- identity ----------
function setName(n) { if (!st) load(); rereadMe(); me.name = str(String(n == null ? '' : n), 20, '').trim(); saveMe(); emit('me'); cloudSoon(); return me.name; }
function setAvatar(id) { if (!st) load(); if (!AVATAR_IDS.includes(id)) return false; rereadMe(); me.avatar = id; saveMe(); emit('me'); cloudSoon(); return true; }

// ---------- init ----------
function init(o) {
  o = o || {};
  cfg = {
    game: /^[a-z0-9_-]{1,40}$/i.test(o.game || '') ? o.game : 'game',
    levels: cleanLevels(o.levels),
    achievements: Array.isArray(o.achievements) ? o.achievements.filter(a => a && a.id && typeof a.test === 'function') : [],
    modes: isObj(o.modes) ? o.modes : {},
    daily: o.daily ? (isObj(o.daily) ? o.daily : {}) : null,
    draws: o.draws === true || o.draws === false ? o.draws : 'auto',
    toast: o.toast !== false,
    elo: o.elo !== false,   // false: no rating (a table of several computers has no single rating)
    onUnlock: o.onUnlock,
    log: isObj(o.log) ? o.log : {},
    now: typeof o.now === 'function' ? o.now : () => new Date(),
  };
  load();
  if (!me.name && o.name) { me.name = str(String(o.name), 20, '').trim(); saveMe(); }
  // achievements that are already true (e.g. a list that grew) unlock quietly
  if (checkAchievements(null).length) saveStats();
  if (o.onChange) onChange(o.onChange);
  logInit();
  cloudBoot();
  return Profile;
}
function onChange(fn) { if (typeof fn === 'function') subs.push(fn); return () => { subs = subs.filter(f => f !== fn); }; }
function reset() { st = blankStats(); saveStats(); write(logKey(cfg.game), blankLog()); emit('reset'); }

const Profile = {
  version: VERSION, init, recordResult, openPanel, closePanel, onChange, setName, setAvatar, avatarSVG, reset,
  export: exportJSON, exportAll, import: importJSON, daily, cloud: cloudApi, match: matchApi,
  // game log + challenge games
  begin, settle, abandon, cancel, used, isChallenge, challengeOn, setChallenge, challengeHTML, markHTML, confirmQuit, refreshChallenge, backStep,
  log: () => readLog(cfg.game).g.slice(), openGame: slot => readOpen()[slot || 'g'] || null, allGames,
  isOpen: () => !!(ov && ov.isConnected),
  stats: () => snapshot(),
  get name() { return me.name; }, get avatar() { return me.avatar; },
  get elo() { return st ? st.elo.rating : START; },
  get storageBlocked() { if (!st) load(); return blocked; },
  avatars: AVATAR_IDS.slice(),
  levelRating: id => { const l = levelOf(id); return l ? l.rating : null; },
  // pure helpers (tested)
  _: { expected, eloStep, cleanStats, cleanMe, hash, mulberry, addDays, dayOf, START, panelHTML, cleanLog, filterLog, summarize, wilson, better, series, statsHTML, view, MAX_LOG },
};
G.Profile = Profile;
wireBack();   // now, not at init: Chrome runs listeners in the order they were added, and the kit must hear Back before the game
})(typeof window !== 'undefined' ? window : globalThis);
