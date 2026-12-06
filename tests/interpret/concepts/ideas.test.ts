// 300+ hand-written ideas across categories, checked at the property level.
import { describe, expect, it } from 'vitest';
import { understand, type Understanding } from '../../../src/interpret/concepts';
import { ideas } from './ideas';
import { nonPlain, schemaLegal } from './helpers';

function check(u: Understanding, c: string): boolean {
  const p = u.props;
  const alts = (s: string) => s.split('/');
  const m = /^([a-z]+)=(.+)$/.exec(c);
  if (m) {
    const [, key, val] = m as unknown as [string, string, string];
    const any = alts(val);
    switch (key) {
      case 'd': return any.includes(u.delivery);
      case 'b': return any.includes(u.body ?? '');
      case 'h': return any.includes(u.hold);
      case 'e': return any.includes(u.parts.emitter.kind);
      case 'p': return any.some((v) => u.payloads[0]?.noun === v.replace(/_/g, ' '));
      case 'r': return u.parts.rules.some((r) => any.includes(r.effect.kind));
      case 'f': return u.parts.projectile.flight.some((f) => any.includes(f));
      case 'w': return u.wishes.some((w) => any.includes(w));
      case 'c': return u.parts.emitter.count! >= Number(val);
      case 'm': return p?.mass === Number(val);
      case 's': return any.includes(u.parts.projectile.shape);
      default: throw new Error(`unknown check ${c}`);
    }
  }
  if (c.startsWith('n~')) return u.name.toLowerCase().includes(c.slice(2));
  if (c === 'np') return u.payloads.length === 0;
  if (c === 'left') return u.leftovers.length > 0;
  if (c === 'lunge') return (u.parts.emitter.lunge ?? 0) > 0;
  if (c === 'grav') return (u.parts.projectile.gravity ?? 0) > 0;
  if (c === 'melee') return u.look.model === null;
  if (c === 'model') return u.look.model !== null;
  const v = alts(c.slice(1));
  switch (c[0]) {
    case '@': return v.includes(p.shape ?? '');
    case '%': return v.includes(p.material ?? '');
    case '!': return v.includes(p.element ?? '');
    case '~': return p.surface.some((s) => v.includes(s));
    case '+': return p.traits.some((t) => v.includes(t));
    default: throw new Error(`unknown check ${c}`);
  }
}

const ALL = ideas();

describe('hand-written ideas', () => {
  it('there are at least 300', () => expect(ALL.length).toBeGreaterThanOrEqual(300));
  it.each(ALL.map((i) => [i.text, i.checks.join(' ')] as const))('%s  [%s]', (text, checks) => {
    const u = understand(text);
    const failed = checks.split(' ').filter(Boolean).filter((c) => !check(u, c));
    expect(failed, `${u.name} ${u.delivery} ${JSON.stringify(u.payloads[0]?.props)} ${u.parts.rules.map((r) => r.effect.kind)}`).toEqual([]);
    expect(schemaLegal(u)).toBe(true);
    expect(nonPlain(u)).toBe(true);
    expect(u.name.length).toBeGreaterThan(0);
  });
});
