// node scripts/layout-check.cjs [port=4619] [outdir=.]  (needs `npx vite preview --port <port>` running)
//
// Visits every screen at 1024×576 and 1280×720 through window.__tag's debug hooks (hangar tabs, stats, daily,
// map, pick, workshop, rest, event, cache and its perk draft, pause, the end of a lost run and of a won one) and
// checks the layout: no visible element's box leaves the viewport, the panel never needs scrolling (so nothing
// sits under its sticky footer), and no element outside the footer overlaps it. Also checks the cache's perk
// draft takes a number key like the pick screen. Writes a screenshot per screen and size, prints one line per
// screen and exits non-zero on any failure.
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const fs = require('fs');
const port = process.argv[2] || '4619';
const out = process.argv[3] || '.';
fs.mkdirSync(out, { recursive: true });
const SIZES = [[1024, 576], [1280, 720]];
const wait = (p, ms) => p.waitForTimeout(ms);

/** In the page: what breaks the layout of the screen up now. */
function audit() {
  const W = window.innerWidth, H = window.innerHeight;
  const bad = [];
  const panel = document.querySelector('.scr-panel');
  const visible = (e) => { const s = getComputedStyle(e); if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity === 0) return false; const r = e.getBoundingClientRect(); return r.width > 0.5 && r.height > 0.5; };
  const name = (e) => `${e.tagName.toLowerCase()}.${[...e.classList].join('.')}${e.textContent ? ` "${e.textContent.trim().slice(0, 28)}"` : ''}`;
  if (!panel) return { screen: '', bad: ['no panel'] };
  // The sticky footer's own negative margin leaves a few pixels of scroll height: more than 6 is content under it.
  if (panel.scrollHeight > panel.clientHeight + 6) bad.push(`panel scrolls: ${panel.scrollHeight} > ${panel.clientHeight} (content under the footer)`);
  const foot = [...panel.querySelectorAll(':scope > .scr-actions')].pop() || null;
  const fr = foot ? foot.getBoundingClientRect() : null;
  // A list made to scroll in its own box (.scr-scrollbox: the achievements) holds its rows inside that box.
  const inBox = (e) => { const b = e.closest('.scr-scrollbox'); return !!b && b !== e; };
  for (const e of panel.querySelectorAll('*')) {
    if (!visible(e) || inBox(e)) continue;
    const r = e.getBoundingClientRect();
    if (r.left < -1 || r.top < -1 || r.right > W + 1 || r.bottom > H + 1) bad.push(`off screen ${Math.round(r.left)},${Math.round(r.top)}–${Math.round(r.right)},${Math.round(r.bottom)}: ${name(e)}`);
    if (fr && foot && !foot.contains(e) && !e.contains(foot)) {
      const ox = Math.min(r.right, fr.right) - Math.max(r.left, fr.left);
      const oy = Math.min(r.bottom, fr.bottom) - Math.max(r.top, fr.top);
      if (ox > 1 && oy > 1) bad.push(`under the footer: ${name(e)}`);
    }
  }
  // Clipped by a scrolling or hidden-overflow box inside the panel.
  for (const e of panel.querySelectorAll('*')) {
    if (!visible(e)) continue;
    const s = getComputedStyle(e);
    if (!/(auto|scroll|hidden)/.test(s.overflowY + s.overflowX) || e.classList.contains('scr-scrollbox') || inBox(e)) continue;
    if (e.scrollHeight > e.clientHeight + 2 || e.scrollWidth > e.clientWidth + 2) bad.push(`clips its content (${e.scrollWidth}×${e.scrollHeight} in ${e.clientWidth}×${e.clientHeight}): ${name(e)}`);
  }
  return { screen: window.__tag.state().screen, bad: [...new Set(bad)].slice(0, 12) };
}

async function until(page, want, kill = false, n = 120) {
  for (let i = 0; i < n; i++) {
    const st = await page.evaluate((kill) => { if (kill && __tag.state().phase === 'fighting') __tag.debug.killAll(); __tag.debug.frames(kill ? 30 : 4); return __tag.state(); }, kill);
    if (want(st)) return st;
    await wait(page, 40);
  }
  return page.evaluate(() => __tag.state());
}

async function fresh(page) {
  await page.goto(`http://localhost:${port}/`);
  await page.waitForFunction(() => window.__tag, null, { timeout: 60000 });
  await page.evaluate(() => { __tag.debug.resetSave(); __tag.debug.play(true); __tag.debug.grant({ level: 30 }); });
  await wait(page, 400);
}
async function startRun(page, gun = 'pistol') {
  await page.keyboard.press('Enter'); await wait(page, 800);
  let st = await page.evaluate(() => __tag.state());
  if (st.screen === 'draft') { await page.keyboard.press('1'); await wait(page, 600); }
  await page.evaluate((g) => __tag.typeGun(g), gun); await wait(page, 1200);
}

(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const results = [];
  let fails = 0;
  try {
    for (const [W, H] of SIZES) {
      const page = await browser.newPage({ viewport: { width: W, height: H } });
      const errs = [];
      page.on('pageerror', (e) => errs.push(String(e)));
      const check = async (label) => {
        await wait(page, 350);
        const a = await page.evaluate(audit);
        await page.screenshot({ path: `${out}/${W}x${H}-${label}.png` });
        const ok = a.bad.length === 0;
        if (!ok) fails++;
        results.push(`${W}x${H} ${label.padEnd(16)} ${a.screen.padEnd(9)} ${ok ? 'OK' : 'FAIL\n    ' + a.bad.join('\n    ')}`);
      };
      // The hangar and its tabs.
      await fresh(page);
      for (const [k, t] of [['F1', 'hangar-loadout'], ['F2', 'hangar-locker'], ['F3', 'hangar-achieve'], ['F4', 'hangar-stats'], ['F5', 'hangar-daily']]) {
        await page.keyboard.press(k); await wait(page, 250);
        await check(t);
      }
      await page.keyboard.press('F1'); await wait(page, 200);
      // A run: the first room cleared opens PICK A CHANGE, then the map.
      await startRun(page);
      let st = await until(page, (s) => s.screen === 'pick' && s.offers, true);
      await check('pick');
      await page.evaluate(() => __tag.debug.pick(0)); await wait(page, 500);
      st = await until(page, (s) => s.screen === 'map');
      await check('map');
      // Pause in a fight.
      await page.evaluate(() => __tag.debug.node('fight', 1)); await wait(page, 500);
      await page.evaluate(() => __tag.debug.play(false)); await page.keyboard.press('Escape'); await wait(page, 400);
      st = await page.evaluate(() => __tag.state());
      if (st.screen === 'pause') await check('pause'); else results.push(`${W}x${H} pause            (not reached: screen '${st.screen}' phase ${st.phase})`);
      await page.keyboard.press('Escape'); await page.evaluate(() => __tag.debug.play(true)); await wait(page, 300);
      for (const node of ['workshop', 'rest', 'event']) {
        await page.evaluate((n) => __tag.debug.node(n, 2), node); await wait(page, 600);
        await check(node);
        await page.keyboard.press('Escape'); await wait(page, 200);
      }
      // A cache with a perk draft: try steps until one holds a draft; the draft takes the number key 1.
      let drafted = false;
      for (let step = 0; step < 5 && !drafted; step++) {
        for (let act = 1; act <= 3 && !drafted; act++) {
          await page.evaluate((s) => __tag.debug.node('cache', s), step); await wait(page, 500);
          st = await page.evaluate(() => __tag.state());
          if (st.screen !== 'cache') continue;
          await check(`cache-s${step}`);
          await page.keyboard.press('Enter'); await wait(page, 500);
          st = await page.evaluate(() => __tag.state());
          if (st.screen === 'draft') {
            drafted = true;
            await check('cache-draft');
            const before = JSON.stringify(st.perks);
            await page.keyboard.press('1'); await wait(page, 500);
            const after = await page.evaluate(() => __tag.state());
            const took = JSON.stringify(after.perks) !== before && after.screen !== 'draft';
            if (!took) fails++;
            results.push(`${W}x${H} cache-draft key 1: ${took ? 'OK (a perk taken)' : `FAIL (screen ${after.screen}, perks ${JSON.stringify(after.perks)})`}`);
          }
          break;
        }
      }
      if (!drafted) results.push(`${W}x${H} cache-draft      (no cache with a perk draft found)`);
      // The end of a lost run.
      await page.evaluate(() => __tag.debug.die()); await wait(page, 300);
      st = await until(page, (s) => s.screen === 'end');
      await check('end-dead');
      // A won run: act III's boss falls.
      await fresh(page);
      await startRun(page);
      await page.evaluate(() => __tag.debug.boss(3)); await wait(page, 500);
      st = await until(page, (s) => s.screen === 'end' || s.phase === 'won', true, 200);
      await check('end-won');
      if (errs.length) { fails++; results.push(`${W}x${H} page errors: ${errs.slice(0, 3).join(' | ')}`); }
      await page.close();
    }
  } finally {
    await browser.close();
  }
  const text = results.join('\n');
  fs.writeFileSync(`${out}/layout.txt`, text + '\n');
  console.log(text);
  console.log(fails ? `${fails} FAILED` : 'ALL OK');
  process.exit(fails ? 1 : 0);
})();
