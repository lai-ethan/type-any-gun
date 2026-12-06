// Dev builds only (scene.ts imports it when import.meta.env.DEV): page helpers for looking
// at the game in screenshots. __snap() freezes the last drawn frame over the page (the
// canvas is redrawn every frame, so a page screenshot can catch a stale or cleared one);
// __look(ms) plays for ms, pauses, hides the pause card and snaps; __gun(text) types a
// fresh gun in the range; __range() starts a run and walks into the range.

type Tag = { typeGun(t: string): Promise<{ recipe: { look: { name: string } }; via: string }>; debug: { killAll(): void; run(): { phase: string }; play(on: boolean): void; frames(n: number): unknown; input(i: Record<string, unknown> | null): void } };
const w = window as unknown as Record<string, unknown> & { __tag?: Tag };
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

w.__snap = (): number => {
  const c = document.querySelector('canvas');
  if (!c) return 0;
  const url = c.toDataURL('image/jpeg', 0.9);
  let img = document.getElementById('__snapimg') as HTMLImageElement | null;
  if (!img) {
    img = document.createElement('img');
    img.id = '__snapimg';
    img.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;z-index:99999;object-fit:fill;pointer-events:none';
    document.body.appendChild(img);
  }
  img.src = url;
  img.style.display = 'block';
  return url.length;
};
w.__unsnap = (): void => {
  const i = document.getElementById('__snapimg');
  if (i) i.style.display = 'none';
};
w.__look = async (ms = 600): Promise<number> => {
  // Stepped by hand (debug.frames draws the last one) and snapped in the same task: works in a hidden tab too.
  const d = w.__tag!.debug;
  d.play(false);
  document.querySelectorAll<HTMLElement>('.hud-paused').forEach((e) => { e.style.display = 'none'; });
  d.frames(Math.max(1, Math.round(ms / (1000 / 60))));
  return (w.__snap as () => number)();
};
/** Fires for `fireMs`, lets go, steps `afterMs` more and snaps: the shots in flight. */
w.__fly = (fireMs = 300, afterMs = 150): number => {
  const d = w.__tag!.debug;
  d.play(false);
  document.querySelectorAll<HTMLElement>('.hud-paused').forEach((e) => { e.style.display = 'none'; });
  d.input({ fire: true });
  d.frames(Math.max(1, Math.round(fireMs / (1000 / 60))));
  d.input(null);
  d.frames(Math.max(1, Math.round(afterMs / (1000 / 60))));
  return (w.__snap as () => number)();
};
w.__gun = async (text: string): Promise<string> => {
  (w.__unsnap as () => void)();
  const r = await w.__tag!.typeGun(`new ${text}`);
  return `${r.recipe.look.name} / ${r.via}`;
};
w.__range = async (): Promise<string> => {
  const a = await w.__tag!.typeGun('pistol').then((r) => r.recipe.look.name).catch((e: unknown) => String(e));
  document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Backquote', key: '`', bubbles: true }));
  await wait(400);
  return a;
};
/** From the hangar: a pistol, the first room cleared, no change, the first perk: the act map. Returns the screen shown. */
w.__toMap = async (): Promise<string> => {
  const t = w.__tag!;
  await t.typeGun('pistol').catch(() => null);
  for (let i = 0; i < 40 && t.debug.run().phase !== 'cleared'; i++) { t.debug.killAll(); t.debug.frames(60); await wait(20); }
  await t.typeGun('').catch(() => null);
  for (let i = 0; i < 30 && !document.querySelector('.scr-panel'); i++) { t.debug.frames(60); await wait(20); }
  document.querySelector<HTMLElement>('.scr-card')?.click();
  for (let i = 0; i < 20 && !document.querySelector('.scr-p-map'); i++) { t.debug.frames(30); await wait(20); }
  return [...document.querySelectorAll('.scr-panel')].map((p) => p.className).join(',');
};
/** Hides the pause card (it opens whenever the page has no focus). */
/** A contact sheet: each noun in hand and then in flight, tiled with its typed word, shown over the page. */
w.__sheet = async (nouns: string[], cols = 6): Promise<string[]> => {
  const c = document.querySelector('canvas')!;
  const tw = Math.floor(innerWidth / cols), th = Math.floor(tw * 9 / 16);
  const rows = Math.ceil((nouns.length * 2) / cols);
  const sheet = document.createElement('canvas');
  sheet.width = tw * cols; sheet.height = th * rows;
  const g = sheet.getContext('2d')!;
  g.fillStyle = '#111'; g.fillRect(0, 0, sheet.width, sheet.height);
  const names: string[] = [];
  const d = w.__tag!.debug;
  const tile = (k: number, label: string) => {
    const x = (k % cols) * tw, y = Math.floor(k / cols) * th;
    g.drawImage(c, x, y, tw - 2, th - 2);
    g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(x, y, tw - 2, 16);
    g.fillStyle = '#fff'; g.font = '12px monospace'; g.fillText(label, x + 4, y + 12);
  };
  for (let i = 0; i < nouns.length; i++) {
    let name = '?';
    try { name = await (w.__gun as (t: string) => Promise<string>)(nouns[i]!); } catch (e) { name = String(e); }
    names.push(`${nouns[i]} -> ${name}`);
    d.play(false);
    d.frames(40);
    tile(i * 2, `${nouns[i]} (hand)`);
    d.input({ fire: true }); d.frames(16); d.input(null); d.frames(10);
    tile(i * 2 + 1, `${nouns[i]} (flight)`);
  }
  let img = document.getElementById('__snapimg') as HTMLImageElement | null;
  if (!img) { (w.__snap as () => number)(); img = document.getElementById('__snapimg') as HTMLImageElement; }
  img.src = sheet.toDataURL('image/jpeg', 0.9);
  img.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:auto;z-index:99999;pointer-events:none;background:#111';
  img.style.display = 'block';
  return names;
};
w.__nopause = (): void => {
  // Hide the pause panel only: the .scr host is reused by the next screen.
  document.querySelectorAll<HTMLElement>('.scr-p-pause').forEach((e) => { e.style.display = 'none'; });
};
export {};
