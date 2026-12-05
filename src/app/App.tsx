import { useMemo, useState } from 'react';
import type { Conclusion, DiveState } from '../model/types.ts';
import type { RouteKind } from '../model/constants.ts';
import { analyze } from '../model/correct.ts';
import { scoreRoute } from '../model/score.ts';
import type { SensorCoefs } from '../model/sim.ts';
import { Briefing } from '../ui/Briefing.tsx';
import { DiveScreen } from '../ui/DiveScreen.tsx';
import { AnalysisScreen } from '../ui/AnalysisScreen.tsx';
import { ResultsScreen } from '../ui/ResultsScreen.tsx';
import { exportJSON, exportCSV, type ExportBundle } from '../ui/download.ts';

function mulberry(seed: number) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Game {
  seed: number;
  kinds: [RouteKind, RouteKind];
  coefs: SensorCoefs;
}

function newGame(seed: number): Game {
  const r = mulberry(seed);
  const kinds: [RouteKind, RouteKind] = r() < 0.5 ? ['warm', 'flat'] : ['flat', 'warm'];
  return {
    seed,
    kinds,
    coefs: {
      coefT: 1 + 0.12 * (r() * 2 - 1),
      coefOff: 1 + 0.12 * (r() * 2 - 1),
      coefGain: 1 + 0.12 * (r() * 2 - 1),
    },
  };
}

type Phase = 'brief' | 'dive' | 'analysis' | 'results';

export function App() {
  const [game, setGame] = useState<Game>(() => newGame((Date.now() / 1000) | 0));
  const [phase, setPhase] = useState<Phase>('brief');
  const [dives, setDives] = useState<DiveState[]>([]);
  const [conclusions, setConclusions] = useState<(Conclusion | null)[]>([null, null]);

  const analyses = useMemo(() => dives.map(d => analyze(d)), [dives]);
  const totalScore = phase === 'results'
    ? dives.reduce((acc, d, i) => {
        const truth = game.kinds[i] === 'warm' ? 'real' as const : 'drift' as const;
        return acc + scoreRoute(truth, analyses[i].provable, conclusions[i] ?? 'insufficient').score;
      }, 0)
    : null;

  const bundle: ExportBundle = {
    game: { seed: game.seed, kinds: [...game.kinds], coefs: game.coefs },
    dives, analyses, conclusions, score: totalScore,
  };

  const restart = () => {
    setGame(newGame((Math.random() * 1e9) | 0));
    setDives([]);
    setConclusions([null, null]);
    setPhase('brief');
  };

  return (
    <main className="app">
      <header className="masthead">
        <h1>结壳与暖流 <small>下潜校准实验</small></h1>
        <span className="phase-tag">
          {phase === 'brief' && '任务简报'}
          {phase === 'dive' && `下潜 ${dives.length + 1}/2`}
          {phase === 'analysis' && '数据分析'}
          {phase === 'results' && '结算'}
        </span>
      </header>

      {phase === 'brief' && <Briefing onStart={() => setPhase('dive')} />}

      {phase === 'dive' && (
        <DiveScreen
          key={dives.length}
          routeId={dives.length + 1}
          kind={game.kinds[dives.length]}
          seed={game.seed + dives.length * 131}
          coefs={game.coefs}
          onDone={d => {
            const next = [...dives, d];
            setDives(next);
            if (next.length === 2) setPhase('analysis');
          }}
        />
      )}

      {phase === 'analysis' && (
        <AnalysisScreen
          dives={dives}
          analyses={analyses}
          conclusions={conclusions}
          setConclusion={(route, c) => setConclusions(prev => prev.map((v, i) => (i === route ? c : v)))}
          onSubmit={() => setPhase('results')}
          onExportJSON={() => exportJSON(bundle)}
          onExportCSV={() => exportCSV(bundle)}
        />
      )}

      {phase === 'results' && (
        <ResultsScreen
          kinds={game.kinds}
          dives={dives}
          analyses={analyses}
          conclusions={conclusions}
          onRestart={restart}
          onExportJSON={() => exportJSON(bundle)}
          onExportCSV={() => exportCSV(bundle)}
        />
      )}
    </main>
  );
}
