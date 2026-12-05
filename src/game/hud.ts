// The HUD: room and health along the top, the prompts that made the gun in the
// bottom-left corner (always visible), the gun's one-line description, ammo,
// model status, a crosshair, the text box for typing a gun, a pause notice and
// a card slot (the death card, Task 15). Plain DOM; styles live in index.html.

export interface Hud {
  /** Opens the text box with `label` and resolves with what was typed ('' when cancelled with Escape). */
  askForGun(label: string): Promise<string>;
  /** Closes an open text box as if cancelled (its promise resolves with ''). No-op when closed. */
  cancelAsk(): void;
  /** True while the text box is open. */
  readonly asking: boolean;
  setPrompts(lines: string[]): void;
  setPips(n: number): void;
  setRoom(text: string): void;
  setAmmo(a: number, mag: number): void;
  setDescription(s: string): void;
  setModelStatus(s: string): void;
  /** Shows or hides the pause notice (null hides it). */
  setPaused(message: string | null): void;
  /** Shows `el` in a centred card; replaces any card shown before. */
  showCard(el: HTMLElement): void;
}

const MAX_PIPS = 5;

function div(parent: HTMLElement, cls: string): HTMLDivElement {
  const el = document.createElement('div');
  el.className = cls;
  parent.appendChild(el);
  return el;
}

export function createHud(root: HTMLElement): Hud {
  root.classList.add('hud');
  const top = div(root, 'hud-top');
  const room = div(top, 'hud-room');
  const pips = div(top, 'hud-pips');
  const model = div(top, 'hud-model');
  div(root, 'hud-crosshair');
  const corner = div(root, 'hud-corner');
  const prompts = div(corner, 'hud-prompts');
  const description = div(corner, 'hud-description');
  const ammo = div(root, 'hud-ammo');
  const paused = div(root, 'hud-paused');
  paused.hidden = true;
  const card = div(root, 'hud-card');
  card.hidden = true;

  const box = div(root, 'hud-box');
  box.hidden = true;
  const label = document.createElement('label');
  const input = document.createElement('input');
  input.type = 'text';
  input.maxLength = 300;
  input.autocomplete = 'off';
  input.spellcheck = false;
  label.appendChild(document.createElement('span'));
  label.appendChild(input);
  box.appendChild(label);
  const hint = div(box, 'hud-box-hint');
  hint.textContent = 'Enter to build · Esc to cancel';

  let resolveAsk: ((text: string) => void) | null = null;

  function closeBox(text: string): void {
    const r = resolveAsk;
    if (!r) return;
    resolveAsk = null;
    box.hidden = true;
    input.blur();
    r(text);
  }

  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); closeBox(input.value.trim()); }
    else if (e.key === 'Escape') { e.preventDefault(); closeBox(''); }
  });
  input.addEventListener('keyup', (e) => e.stopPropagation());

  const hud: Hud = {
    get asking() { return resolveAsk !== null; },
    askForGun(text) {
      closeBox('');
      (label.firstChild as HTMLElement).textContent = text;
      input.value = '';
      box.hidden = false;
      input.focus();
      return new Promise<string>((resolve) => { resolveAsk = resolve; });
    },
    cancelAsk() { closeBox(''); },
    setPrompts(lines) {
      prompts.replaceChildren(...lines.map((l) => {
        const el = document.createElement('div');
        el.textContent = l;
        return el;
      }));
    },
    setPips(n) {
      const k = Math.max(0, Math.min(MAX_PIPS, Math.round(n)));
      pips.textContent = '♥'.repeat(k) + '░'.repeat(MAX_PIPS - k);
    },
    setRoom(text) { room.textContent = text; },
    setAmmo(a, mag) { ammo.textContent = `${a} / ${mag}`; },
    setDescription(s) { description.textContent = s; },
    setModelStatus(s) { model.textContent = s; },
    setPaused(message) {
      paused.hidden = message === null;
      paused.textContent = message ?? '';
    },
    showCard(el) {
      card.replaceChildren(el);
      card.hidden = false;
    },
  };
  return hud;
}
