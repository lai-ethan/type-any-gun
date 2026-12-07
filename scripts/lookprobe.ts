// Look probe: the family, theme and themed parts a typed gun is drawn with.
//   npx tsx scripts/lookprobe.ts "prompt" ...
import { interpret } from '../src/interpret/index';
import '../src/game/render/holdfamilies';
import '../src/game/render/gunframes';
import { gunFamily, setPlayerTyped } from '../src/game/render/gunfamily';
import { familyDef, gunLayout } from '../src/game/render/gunparts';
import { gunTheme, themeLayout } from '../src/game/render/guntheme';

for (const t of process.argv.slice(2)) {
  const r = (await interpret(t, undefined, {})).recipe;
  setPlayerTyped(r.look.name ?? '', t);
  const family = gunFamily(r.look, r.emitter, r);
  const theme = gunTheme({ ...r, typed: t });
  const parts = themeLayout(gunLayout(r.look, r.emitter, r, family), family, familyDef(family).hold.grip, theme).parts;
  console.log(t, '|', family, '| derived', theme.derived, 'rider', theme.rider ?? false, 'object', theme.object ?? '-', 'named', theme.named ?? false,
    '| roles', parts.map((p) => p.role ?? '').filter(Boolean).join(','));
}
