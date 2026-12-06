// Keyboard and mouse for the game: WASD move, Space jump, C or V crouch
// (slide when fast), Shift dash, mouse look under pointer lock, left button
// fires, right button aims down sights, R reloads. Edge-triggered inputs (fire press, dash, reload) and a jump
// tap are held until a sim step consumes them, so a quick tap between two steps
// is never lost.

import type { FireInput } from '../sim/types';
import type { MoveInput } from './player';

/**
 * Keys (KeyboardEvent.code) that crouch / slide. No modifier keys: Ctrl+W closes the
 * tab (preventDefault cannot stop it) and Alt or Meta open browser and system menus.
 */
export const CROUCH_KEYS: ReadonlySet<string> = new Set(['KeyC', 'KeyV']);

const LOOK_SENSITIVITY = 0.0022; // radians per pixel
export const PITCH_LIMIT = Math.PI / 2 - 0.01;

export class Input {
  yaw = 0;
  pitch = 0;
  /** Radians of yaw turned since the last `takeYawDelta`, for later weapon sway. */
  private yawDelta = 0;
  private readonly keys = new Set<string>();
  private mouseDown = false;
  /** Right button held: aiming down sights. */
  private adsDown = false;
  private pressed = false;
  private dash = false;
  private reload = false;
  /** Space went down since the last step (a tap shorter than a step still jumps). */
  private jumpTap = false;
  private readonly move: MoveInput = { fwd: 0, right: 0, jump: false, dash: false, yaw: 0, pitch: 0, crouch: false };
  private readonly fire: FireInput = { held: false, pressed: false, reload: false };

  /** `enabled` says whether game controls are live (pointer locked, no text box open). */
  constructor(private readonly target: HTMLElement, private readonly enabled: () => boolean) {
    window.addEventListener('keydown', (e) => {
      if (isTyping(e) || !this.enabled()) return;
      this.keys.add(e.code);
      if (!e.repeat && (e.code === 'ShiftLeft' || e.code === 'ShiftRight')) this.dash = true;
      if (!e.repeat && e.code === 'KeyR') this.reload = true;
      if (!e.repeat && e.code === 'Space') this.jumpTap = true;
      if (e.code === 'Space' || CROUCH_KEYS.has(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => { this.keys.delete(e.code); });
    window.addEventListener('blur', () => this.clear());
    target.addEventListener('mousedown', (e) => {
      if (e.button === 2 && this.enabled()) { this.adsDown = true; return; }
      if (e.button !== 0 || !this.enabled()) return;
      this.mouseDown = true;
      this.pressed = true;
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseDown = false;
      if (e.button === 2) this.adsDown = false;
    });
    // The right button aims: no context menu over the game.
    target.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== this.target || !this.enabled()) return;
      const dy = e.movementX * LOOK_SENSITIVITY;
      this.yaw -= dy;
      this.yawDelta -= dy;
      this.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, this.pitch - e.movementY * LOOK_SENSITIVITY));
    });
  }

  /** Drops every held key and button (on pause, blur, or opening the text box). */
  clear(): void {
    this.keys.clear();
    this.mouseDown = false;
    this.adsDown = false;
    this.pressed = false;
    this.dash = false;
    this.reload = false;
    this.jumpTap = false;
  }

  /** Movement for one sim step; consumes the dash edge and a jump tap. The returned object is reused. */
  takeMove(): MoveInput {
    const k = this.keys;
    const m = this.move;
    m.fwd = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    m.right = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    m.jump = k.has('Space') || this.jumpTap;
    m.crouch = false;
    for (const c of CROUCH_KEYS) if (k.has(c)) m.crouch = true;
    m.dash = this.dash;
    m.yaw = this.yaw;
    m.pitch = this.pitch;
    this.dash = false;
    this.jumpTap = false;
    return m;
  }

  /** Trigger state for one sim step; consumes the press and reload edges. The returned object is reused. */
  takeFire(): FireInput {
    const f = this.fire;
    f.held = this.mouseDown;
    f.pressed = this.pressed;
    f.reload = this.reload;
    f.ads = this.adsDown;
    this.pressed = false;
    this.reload = false;
    return f;
  }

  /** Aiming down sights now (right button held). */
  get ads(): boolean {
    return this.adsDown;
  }

  takeYawDelta(): number {
    const d = this.yawDelta;
    this.yawDelta = 0;
    return d;
  }
}

function isTyping(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
}
