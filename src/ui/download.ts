import type { Conclusion, DiveState } from '../model/types.ts';
import type { Analysis } from '../model/correct.ts';

export interface ExportBundle {
  game: { seed: number; kinds: string[]; coefs: { coefT: number; coefOff: number; coefGain: number } };
  dives: DiveState[];
  analyses: Analysis[];
  conclusions: (Conclusion | null)[];
  score: number | null;
}

function trigger(filename: string, text: string, mime: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: mime }));
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

/** 完整记录：原始读数、校正层、各次校准前后状态与样本。原始读数不可变。 */
export function exportJSON(bundle: ExportBundle) {
  const payload = {
    title: '下潜校准实验记录',
    exportedAt: new Date().toISOString(),
    note: '原始读数不可变；后测标液仅作为锚点参与插值校正，不覆盖、不改写历史原始读数。封存瓶读数只是当时水体的一次性参照。',
    game: bundle.game,
    conclusions: bundle.conclusions,
    score: bundle.score,
    dives: bundle.dives.map((d, i) => ({
      routeId: d.routeId,
      routeKind: d.routeKind,
      endReason: d.endReason,
      events: d.events,
      bottles: d.bottles,
      review: bundle.analyses[i].review,
      segments: bundle.analyses[i].segments,
      hypotheses: bundle.analyses[i].hypotheses,
      provable: bundle.analyses[i].provable,
      rawSeries: d.series,
      correctedLayer: bundle.analyses[i].corrected,
    })),
  };
  trigger(`calibration-dive-${Date.now()}.json`, JSON.stringify(payload, null, 2), 'application/json');
}

export function exportCSV(bundle: ExportBundle) {
  const lines = ['route,t_min,x_m,T_raw,C_raw,T_corr,T_band,C_corr,C_band,disturbed'];
  bundle.dives.forEach((d, i) => {
    for (const p of bundle.analyses[i].corrected) {
      lines.push([
        d.routeId, p.t.toFixed(2), p.x.toFixed(1),
        p.tRaw.toFixed(3), p.cRaw.toFixed(3),
        p.tCorr.toFixed(3), p.tBand.toFixed(3),
        p.cCorr.toFixed(3), p.cBand.toFixed(3),
        p.disturbed ? 1 : 0,
      ].join(','));
    }
  });
  trigger(`calibration-dive-${Date.now()}.csv`, lines.join('\n'), 'text/csv');
}
