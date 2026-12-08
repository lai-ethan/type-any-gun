// Feel probe: each prompt read as the run's start gun, and its feel line (game/feelline.ts).
//   npx tsx scripts/feelprobe.ts "prompt" ...
import { interpret } from '../src/interpret/index';
import { capStartGun } from '../src/interpret/startcap';
import { feelLine } from '../src/game/feelline';

for (const t of process.argv.slice(2)) {
  const read = (x: string) => interpret(x, undefined, {});
  const { result } = await capStartGun(t, await read(t), read);
  const r = result.recipe;
  console.log(`${t.padEnd(30)} ${r.look.name.padEnd(24)} ${feelLine(r)}`);
}
