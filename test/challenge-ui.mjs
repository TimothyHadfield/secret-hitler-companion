// Challenge games + game log, headless: node test/challenge-ui.mjs <url> [shotDir]   (local server only; Firebase is blocked)
import { check } from '../../_profile/tools/challenge-check.mjs';
const tap = (p) => p.evaluate(() => { const q = (s) => document.querySelector('#olAction ' + s); const b = q('.ol-choice:not([disabled])') || q('.ol-pcard:not([disabled])') || q('#olJa') || q('#olPk') || q('#olVy') || document.querySelector('#olBegin'); if (b) b.click(); return !!(Solo.table && Solo.table.status === 'finished'); });
await check({
  game: 'secret-hitler', url: process.argv[2], out: process.argv[3],
  init: () => { try { localStorage.setItem('coach-offer:sh-solo-first', '1'); if (!localStorage.getItem('secretHitler.soloPick.v1')) localStorage.setItem('secretHitler.soloPick.v1', JSON.stringify({ n: 7, level: 'normal' })); } catch (e) {} },
  localOnly: true, // the live Firebase must never be reached
  ready: async (p) => { await p.waitForTimeout(400); await p.evaluate(() => { window.Solo.delay = 5; }); },
  setup: async (p) => { if (!(await p.locator('#soloGo').isVisible())) await p.click('#btnMenuSolo'); await p.waitForSelector('#soloGo'); const no = p.locator('.coach-offer [data-o=no]'); await p.waitForTimeout(300); if (await no.isVisible().catch(() => false)) await no.click(); },
  start: async (p) => { await p.click('#soloGo'); await p.waitForSelector('#olBegin'); },
  move: async (p) => { for (let i = 0; i < 6; i++) { await tap(p); await p.waitForTimeout(60); } if (process.argv[3]) await p.screenshot({ path: process.argv[3] + '/393-2b-table.png' }); },
  resume: async () => {},
  leave: (p) => p.click('#btnBackFromOnline'),
  home: async (p) => { await p.waitForTimeout(300); },
  lost: () => localStorage.removeItem('secretHitler.solo.v1'),
  finish: async (p) => { for (let i = 0; i < 3000; i++) { if (await tap(p)) return; await p.waitForTimeout(15); } },
  finishMs: 8000, need: ['n', 'f', 'k', 'l', 'v', 'o'], x: ['govs', 'alive', 'libs', 'facs', 'hit'],
  verify: (g, p) => p.evaluate((g) => { const t = Solo.table, r = t.roleOf.you; return g.n === 7 && g.l === 'normal' && g.x.libs === t.libEnacted && g.x.facs === t.facEnacted && (g.r === 'w') === (t.winner === (r === 'liberal' ? 'Liberal' : 'Fascist')) && g.v.toLowerCase().includes(r) ? true : JSON.stringify([t.winner, r]); }, g),
});