// Safety check for the beta (beta/index.html + beta/playoffs.js): load it with the current data
// files and render every page. Fails (exit 1) if any page throws or shows a broken value.
// Usage: npm install --no-save jsdom && node scripts/smoke_beta.js
const { JSDOM } = require('jsdom');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const beta = path.join(root, 'beta');
const html = fs.readFileSync(path.join(beta, 'index.html'), 'utf8');
const dataFile = n => { const p = path.join(root, 'data', n); return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null; };

const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'https://bvffb.test/beta/#home', pretendToBeVisual: true });
const w = dom.window;
w.scrollTo = () => {};
w.Element.prototype.scrollIntoView = function () {};
w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
if (!w.AbortSignal.timeout) w.AbortSignal.timeout = () => new w.AbortController().signal;
w.fetch = u => {
  const name = String(u).split('?')[0].split('/').pop();
  const body = dataFile(name);
  return Promise.resolve(body == null ? { ok: false, status: 404, headers: { get: () => null }, json: () => Promise.reject(new Error('404')) }
    : { ok: true, status: 200, headers: { get: () => null }, json: () => Promise.resolve(JSON.parse(body)) });
};
const errors = [];
let current = 'boot';
w.console.error = (...a) => errors.push(`[${current}] ` + a.map(x => (x && x.stack) || String(x)).join(' '));
w.addEventListener('error', e => errors.push(`[${current}] ${e.message} :: ${e.error && e.error.stack ? e.error.stack.split('\n').slice(0, 6).join(' | ') : ''}`));

// Run the page's scripts in order; a <script src> is read from the beta folder.
for (const s of w.document.querySelectorAll('script')) {
  const src = s.getAttribute('src');
  const code = src ? fs.readFileSync(path.join(beta, src.split('?')[0]), 'utf8') : s.textContent;
  try { w.eval(code); } catch (e) { errors.push(`[script ${src || 'inline'}] ` + e.stack); }
}

const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  for (let i = 0; i < 50 && !w.BOOTED; i++) await wait(100);
  if (!w.BOOTED) errors.push('[boot] the beta never finished loading');
  const data = JSON.parse(dataFile('league.json'));
  const years = Object.keys(data.S);
  const routes = ['home', 'now', 'now/matchups', 'now/standings', 'now/power', 'now/stats', 'now/awards', 'now/moves',
    'playoffs', 'playoffs-matchups', 'playoffs-odds', 'playoffs-teams', 'playoffs-history', 'playoffs-championship',
    'playoffs-predict', 'playoffs-simulate', 'standings', 'champions', 'ratings', 'trends', 'timeline', 'h2h', 'achievements',
    'records', 'records-games', 'records-seasons', 'records-playoffs', 'records-streaks', 'records-career', 'records-players',
    'draft', 'trades', 'waivers', 'franchise', 'versus-0-1',
    'swap', 'picks', 'explore', 'players', 'trees', 'scout', 'yearbook',
    ...years.map(y => 'season-' + y), ...data.M.map((_, i) => 'franchise-' + i)];
  // add every in-site link the home and season pages offer (matchup previews, recaps, and so on)
  for (const start of ['home', 'now', 'playoffs']) {
    w.location.hash = start; await wait(150);
    w.document.querySelectorAll('a[href^="#"]').forEach(a => { const r = a.getAttribute('href').slice(1); if (r) routes.push(r); });
  }
  const bad = [];
  for (const r of [...new Set(routes)]) {
    current = r;
    w.location.hash = r;
    await wait(60);
    const t = w.document.getElementById('app').textContent;
    const hits = ['undefined', 'NaN', '[object Object]', 'Something went wrong', 'Unable to load BVFFB Beta'].filter(k => t.includes(k));
    if (t.trim().length < 50) hits.push('empty page');
    if (hits.length) bad.push(`${r}: ${hits.join(', ')}`);
  }
  if (errors.length) bad.push(...errors.slice(0, 5).map(e => 'error: ' + e.split('\n').slice(0, 8).join(' | ')));
  if (bad.length) { console.log('Beta safety check FAILED:\n  ' + bad.join('\n  ')); process.exit(1); }
  console.log(`Beta safety check passed: ${new Set(routes).size} pages rendered cleanly.`);
  process.exit(0);
})();
