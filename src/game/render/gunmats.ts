// The gun's paints, from the look's colours: the body colours toned toward
// gunmetal (a typed "#ff0000" gun reads as red-anodised metal, not a toy), and an
// accent for the emissive parts taken from the gun's element (freeze is ice blue,
// burn is orange, shock violet...) or else the look's secondary, made vivid.
// Pure apart from three's Color maths.

import * as THREE from 'three';
import type { EffectKind, Recipe } from '../../recipe/schema';

/** The emissive accent per element (the first matching rule wins). */
export const ELEMENT_ACCENT: Partial<Record<EffectKind, number>> = {
  freeze: 0x7fe4ff, burn: 0xff7a1a, shock: 0xb48cff, explode: 0xffa030, charm: 0xff70d0, heal: 0x60ff9a, leech: 0xff3a5a,
  pull: 0x9a6aff, push: 0x9ad8ff, slowTime: 0x8ab8ff, mark: 0xff3a5a, gravityFlip: 0x9a6aff, split: 0xff9af0,
  poison: 0x7cff4a, gasCloud: 0x7cff4a, slowEnemies: 0x7fe4ff, glue: 0xe8e070, zone: 0xff7a1a, corpseExplode: 0xff3a3a,
  freezeTime: 0x7fe4ff, ricochet: 0xffe84a, blind: 0xf0f0f0, knockDown: 0xffc040, fear: 0xb070ff, shrink: 0x60e0c0,
};

/** The newest effect's element colour (the last rule with one: a pick's effect recolours the glow and the flash), or null. */
export function elementTint(recipe: Pick<Recipe, 'rules'> | undefined): number | null {
  const rules = recipe?.rules ?? [];
  // A hit's effect leads (the shots' colour); a rule's (kills explode) only when there is none.
  for (let i = rules.length - 1; i >= 0; i--) {
    const r = rules[i]!;
    if (r.of === 'arch' || !['onHit', 'onExpire', 'onBounce'].includes(r.trigger)) continue;
    const hex = ELEMENT_ACCENT[r.effect.kind];
    if (hex !== undefined) return hex;
  }
  for (let i = rules.length - 1; i >= 0; i--) {
    const r = rules[i]!;
    if (r.of === 'arch') continue;
    const hex = ELEMENT_ACCENT[r.effect.kind];
    if (hex !== undefined) return hex;
  }
  return null;
}

/** Gunmetal the body colours are pulled toward. */
export const GUNMETAL = 0x3a3f47;
/** Body colours keep at most this saturation, and this lightness band. */
export const BODY_MAX_SAT = 0.5;
export const BODY_LIGHT: readonly [number, number] = [0.18, 0.5];

const hsl = { h: 0, s: 0, l: 0 };

/** The accent for a gun: its element's colour when a rule has one, else `fallback`, made vivid. */
export function accentOf(recipe: Pick<Recipe, 'rules'> | undefined, fallback: THREE.Color, out = new THREE.Color()): THREE.Color {
  const hex = elementTint(recipe) ?? (recipe?.rules ?? []).map((r) => ELEMENT_ACCENT[r.effect.kind]).find((h) => h !== undefined);
  if (hex !== undefined && hex !== null) return out.setHex(hex);
  out.copy(fallback).getHSL(hsl);
  return out.setHSL(hsl.h, Math.max(0.7, hsl.s), Math.min(0.7, Math.max(0.55, hsl.l)));
}

function tone(c: THREE.Color, maxSat: number, light: readonly [number, number], metal: number, out: THREE.Color): THREE.Color {
  c.getHSL(hsl);
  out.setHSL(hsl.h, Math.min(maxSat, hsl.s), Math.min(light[1], Math.max(light[0], hsl.l)));
  return out.lerp(new THREE.Color(GUNMETAL), metal);
}

export interface GunPalette { primary: THREE.Color; secondary: THREE.Color; accent: THREE.Color; metal: THREE.Color }

/**
 * The four paints for a gun of these colours. `vivid`: the player typed the colour (Look.paint), so it is shown
 * as typed (purple is purple, gold is gold), only kept out of pure black and white so it still takes light.
 */
export function gunMaterialColors(primary: THREE.Color, secondary: THREE.Color, accent: THREE.Color, vivid = false): GunPalette {
  if (vivid) {
    return {
      primary: tone(primary, 1, [0.08, 0.72], 0, new THREE.Color()),
      secondary: tone(secondary, 1, [0.08, 0.72], 0.05, new THREE.Color()),
      accent: accent.clone(),
      metal: new THREE.Color(0x6e7580),
    };
  }
  return {
    primary: tone(primary, BODY_MAX_SAT, BODY_LIGHT, 0.3, new THREE.Color()),
    secondary: tone(secondary, BODY_MAX_SAT + 0.1, [0.22, 0.55], 0.2, new THREE.Color()),
    accent: accent.clone(),
    metal: new THREE.Color(0x6e7580),
  };
}
