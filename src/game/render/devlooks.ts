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
w.__nopause = (): void => {
  // Hide the pause panel only: the .scr host is reused by the next screen.
  document.querySelectorAll<HTMLElement>('.scr-p-pause').forEach((e) => { e.style.display = 'none'; });
};
export {};
