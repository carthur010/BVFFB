// Safety check: load the site with the current data files and render every page.
// Fails (exit 1) if any page throws or shows a broken value, so a bad refresh never goes live.
// Usage: npm install --no-save jsdom && node scripts/smoke.js
const { JSDOM } = require('jsdom');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const file = n => { const p = path.join(root, 'data', n); return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null; };

const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'https://bvffb.test/#home', pretendToBeVisual: true });
const w = dom.window;
w.scrollTo = () => {};
w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() {}, removeListener() {} }));
w.fetch = u => {
  const body = file(String(u).split('?')[0].split('/').pop());
  return Promise.resolve(body == null ? { ok: false, status: 404, headers: { get: () => null } }
    : { ok: true, headers: { get: () => null }, json: () => Promise.resolve(JSON.parse(body)) });
};
const errors = [];
let current = 'boot';
w.console.error = (...a) => errors.push(`[${current}] ` + a.map(x => (x && x.stack) || String(x)).join(' '));
w.addEventListener('error', e => errors.push(`[${current}] ${e.message} :: ${e.error && e.error.stack ? e.error.stack.split('\n').slice(0, 6).join(' | ') : ''}`));
for (const s of w.document.querySelectorAll('script')) {
  try { w.eval(s.textContent); } catch (e) { errors.push(e.stack); }
}

const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  await wait(2000);
  const data = JSON.parse(file('league.json'));
  const years = Object.keys(data.S);
  const routes = ['home', 'now', 'playoffs', 'standings', 'champions', 'ratings', 'trends', 'timeline', 'h2h', 'achievements',
    'records-games', 'records-seasons', 'records-playoffs', 'records-streaks', 'records-career', 'records-players',
    'draft', 'draft-all', 'auction', 'trades', 'waivers', 'franchise', 'versus-0-1',
    ...years.map(y => 'season-' + y), ...years.map(y => 'draft-' + y), ...years.filter(y => +y >= 2024).map(y => 'auction-' + y),
    ...data.M.map((_, i) => 'franchise-' + i)];
  // this week's matchup previews and last week's game recaps
  w.location.hash = 'now'; await wait(150);
  w.document.querySelectorAll('a[href^="#matchup-"],a[href^="#game-"]').forEach(a => routes.push(a.getAttribute('href').slice(1)));
  w.document.querySelectorAll('[onclick*="location.hash"]').forEach(el => { const m = el.getAttribute('onclick').match(/'((?:matchup|game)-[\d-]+)'/); if (m) routes.push(m[1]); });
  const bad = [];
  for (const r of [...new Set(routes)]) {
    current = r;
    w.location.hash = r;
    await wait(80);
    const t = w.document.getElementById('app').textContent;
    const hits = ['undefined', 'NaN', '[object Object]', 'Something went wrong'].filter(k => t.includes(k));
    if (t.trim().length < 50) hits.push('empty page');
    if (hits.length) bad.push(`${r}: ${hits.join(', ')}`);
  }
  // stale-data banner: quiet after a good pull, shown after a failed one
  if (w.STALE) {
    const keep = w.STATUS, ok = new Date(Date.now() - 3600e3).toISOString(), later = new Date().toISOString();
    w.STATUS = { ok }; if (w.STALE()) bad.push('banner: shows right after a good pull');
    w.STATUS = { ok, fail: later, why: 'test' }; if (!w.STALE().includes('failed')) bad.push('banner: missing after a failed refresh');
    w.STATUS = keep;
  } else bad.push('banner: check not reachable');
  if (errors.length) bad.push(...errors.slice(0, 5).map(e => 'error: ' + e.split('\n').slice(0, 8).join(' | ')));
  if (bad.length) { console.log('Safety check FAILED:\n  ' + bad.join('\n  ')); process.exit(1); }
  console.log(`Safety check passed: ${new Set(routes).size} pages rendered cleanly.`);
  process.exit(0);
})();
