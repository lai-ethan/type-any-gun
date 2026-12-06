import { describe, expect, it } from 'vitest';

// The pure layers (sim, recipe, balance) are scanned file by file, so a new file
// is covered without editing a list. Comments are stripped first: they may name
// what the code avoids.

interface Fs {
  readdirSync(p: URL, opts: { withFileTypes: true }): { name: string; isDirectory(): boolean }[];
  readFileSync(p: URL, enc: 'utf8'): string;
}
// Loaded at run time: the project has no Node type definitions.
const fsModule = 'node:fs';
const fs = (await import(/* @vite-ignore */ fsModule)) as Fs;

/** Every .ts file under src/<dir>, recursively, as [path relative to src, source]. */
function sources(dir: string): [string, string][] {
  const out: [string, string][] = [];
  const walk = (rel: string) => {
    for (const e of fs.readdirSync(new URL(`../src/${rel}/`, import.meta.url), { withFileTypes: true })) {
      const path = `${rel}/${e.name}`;
      if (e.isDirectory()) walk(path);
      else if (e.name.endsWith('.ts')) out.push([path, fs.readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')]);
    }
  };
  walk(dir);
  return out;
}

/** Code only: block and line comments removed. */
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

/** Clocks, randomness, the DOM and the global object (through which a clock can be reached under another name). */
const IMPURE = /\b(?:document|window|globalThis|self|performance|Date|Math\s*\.\s*random|requestAnimationFrame)\b/;

/** Every module specifier: static imports and re-exports, dynamic import() and require(). */
function specifiers(code: string): string[] {
  const out: string[] = [];
  for (const m of code.matchAll(/\bfrom\s*['"]([^'"]+)['"]|\bimport\s*\(\s*['"`]([^'"`]+)['"`]|\bimport\s*['"]([^'"]+)['"]|\brequire\s*\(\s*['"`]([^'"`]+)['"`]/g)) {
    out.push(m[1] ?? m[2] ?? m[3] ?? m[4]!);
  }
  return out;
}

const LAYERS: { dir: string; allowed: RegExp }[] = [
  { dir: 'sim', allowed: /^\.\/|^\.\.\/recipe\// },
  { dir: 'recipe', allowed: /^\.\// },
  { dir: 'balance', allowed: /^\.\/|^\.\.\/(?:recipe|sim)\// },
];

describe('purity of sim, recipe and balance', () => {
  for (const { dir, allowed } of LAYERS) {
    it(`src/${dir} has no clock, randomness, DOM or three.js, and imports only ${allowed}`, () => {
      const files = sources(dir);
      expect(files.length).toBeGreaterThan(0);
      for (const [path, src] of files) {
        const code = stripComments(src);
        expect(code, path).not.toMatch(IMPURE);
        expect(code, path).not.toMatch(/\bimport\s*\(\s*[^'"`]/); // no computed dynamic import
        for (const s of specifiers(code)) {
          expect(s, path).not.toMatch(/^three(?:\/|$)/);
          expect(s, path).toMatch(allowed);
        }
      }
    });
  }

  it('the scan finds what it must reject, and lets comments through', () => {
    const bad = [
      'const t = performance.now();',
      'const t = globalThis.performance.now();',
      'const g = globalThis; const t = g["perf" + "ormance"];',
      'const t = Date.now();',
      'const d = new Date();',
      'const r = Math.random();',
      'const r = Math . random();',
      'document.body;',
      'window.x = 1;',
    ];
    for (const code of bad) expect(stripComments(code), code).toMatch(IMPURE);
    expect(specifiers("import * as THREE from 'three';\nconst m = await import('three/addons/x.js');")).toEqual(['three', 'three/addons/x.js']);
    expect(stripComments('// no performance.now, Date or window here\nconst a = 1; /* nor Math.random */')).not.toMatch(IMPURE);
    expect(stripComments("const url = 'http://example'; // performance")).not.toMatch(IMPURE);
  });
});
