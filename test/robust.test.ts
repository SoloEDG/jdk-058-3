import { createDive, stepDive, startBlank, startStandard, deployBottle, type SensorCoefs } from '../src/model/sim.ts';
import { analyze } from '../src/model/correct.ts';
import type { DiveState } from '../src/model/types.ts';

interface Plan { atX: number; type: 'blank' | 'std' | 'bottle'; }
function runDive(kind: 'warm' | 'flat', plan: Plan[], coefs: SensorCoefs, seed: number): DiveState {
  const d = createDive(kind === 'warm' ? 1 : 2, kind, seed, coefs);
  const queue = [...plan];
  let guard = 0;
  while (d.status !== 'done' && guard++ < 20000) {
    if (d.status === 'sailing' && queue.length && d.x >= queue[0].atX) {
      const a = queue.shift()!;
      if (a.type === 'blank') startBlank(d);
      else if (a.type === 'std') startStandard(d);
      else deployBottle(d);
    }
    stepDive(d);
  }
  return d;
}
const good: Plan[] = [
  { atX: 150, type: 'blank' }, { atX: 300, type: 'std' }, { atX: 450, type: 'bottle' },
  { atX: 500, type: 'blank' }, { atX: 650, type: 'std' }, { atX: 780, type: 'bottle' },
  { atX: 880, type: 'std' },
];
let rng = 12345;
const rnd = () => ((rng = (rng * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
let okWarm = 0, okFlat = 0, n = 0;
for (let i = 0; i < 20; i++) {
  const coefs = { coefT: 1 + 0.12 * (rnd() * 2 - 1), coefOff: 1 + 0.12 * (rnd() * 2 - 1), coefGain: 1 + 0.12 * (rnd() * 2 - 1) };
  const seed = 1000 + i * 77;
  const aW = analyze(runDive('warm', good, coefs, seed));
  const aF = analyze(runDive('flat', good, coefs, seed));
  n++;
  if (aW.provable === 'real') okWarm++;
  if (aF.provable === 'drift') okFlat++;
  else console.log(`  seed=${seed} flat → ${aF.provable}  coefs=${JSON.stringify(coefs)}`);
  if (aW.provable !== 'real') console.log(`  seed=${seed} warm → ${aW.provable}`);
}
console.log(`good 策略: warm 可证 ${okWarm}/${n}, flat 可证 ${okFlat}/${n}`);
