import { useEffect, useReducer, useRef, useState } from 'react';
import { MODEL } from '../model/constants.ts';
import type { DiveState } from '../model/types.ts';
import { createDive, stepDive, startBlank, startStandard, deployBottle, finishDive, type SensorCoefs } from '../model/sim.ts';
import { LineChart, type ChartMarker } from './LineChart.tsx';
import { clock, f1, f2 } from './lib.ts';

interface Props {
  routeId: number;
  kind: DiveState['routeKind'];
  seed: number;
  coefs: SensorCoefs;
  onDone: (dive: DiveState) => void;
}

const SPEEDS = [1, 3, 8];

export function DiveScreen({ routeId, kind, seed, coefs, onDone }: Props) {
  const diveRef = useRef<DiveState | null>(null);
  if (diveRef.current === null) diveRef.current = createDive(routeId, kind, seed, coefs);
  const d = diveRef.current;
  const [, force] = useReducer((x: number) => x + 1, 0);
  const [paused, setPaused] = useState(false);
  const [speedIdx, setSpeedIdx] = useState(1);

  useEffect(() => {
    const id = setInterval(() => {
      const dv = diveRef.current!;
      if (paused || dv.status === 'done') return;
      const steps = SPEEDS[speedIdx] * 6;
      for (let i = 0; i < steps; i++) stepDive(dv);
      force();
    }, 100);
    return () => clearInterval(id);
  }, [paused, speedIdx]);

  const busy = d.status === 'calibrating';
  const done = d.status === 'done';
  const last = d.series[d.series.length - 1];
  const recovering = d.recoveryUntil > d.t && !busy;
  const foulingRate = d.mode === 'sea' ? '1.0×' : d.mode === 'blank' ? '0.3×' : '0×';

  const markers: ChartMarker[] = d.events.map(e => ({
    x: e.x,
    label: e.kind === 'blank' ? `空${e.id}` : e.kind === 'std' ? `标${e.id}` : `瓶${e.id}`,
    color: e.kind === 'blank' ? '#8fd3ff' : e.kind === 'std' ? '#ffd166' : '#7dffb2',
  }));

  return (
    <div className="dive">
      <div className="dive-head">
        <h2>航线{routeId === 1 ? '一' : '二'} · 下潜扫测</h2>
        <div className="dive-stats">
          <span>任务时钟 <b>{clock(d.t)}</b> / {MODEL.timeBudget} min</span>
          <span>位置 <b>{Math.round(d.x)}</b> / {MODEL.xMax} m</span>
          <span>结壳速率 <b>{foulingRate}</b></span>
          {recovering && <span className="warn">热恢复中 · 剩余 {f1(d.recoveryUntil - d.t)} min（温度通道不可用）</span>}
        </div>
      </div>

      <div className="dive-body">
        <div className="charts">
          <LineChart
            yLabel="温度原始读数 °C"
            series={[{ pts: d.series.map(p => ({ x: p.x, y: p.tRaw })), color: '#ff8a7a' }]}
            markers={markers}
          />
          <LineChart
            yLabel="化学原始读数 a.u."
            series={[{ pts: d.series.map(p => ({ x: p.x, y: p.cRaw })), color: '#8fd3ff' }]}
            markers={markers}
          />
        </div>

        <aside className="panel">
          <div className="readout">
            <div><small>温度读数</small><b>{last && !busy ? `${f2(last.tRaw)} °C` : '—'}</b></div>
            <div><small>化学读数</small><b>{last && !busy ? `${f1(last.cRaw)} a.u.` : '—'}</b></div>
          </div>
          {busy && (
            <div className="calib">
              <p>{d.mode === 'blank' ? '空白校准中…' : '标液校准中…'} 剩余 {f1(Math.max(d.busy, 0))} min</p>
              <div className="bar"><div style={{ width: `${100 * (1 - d.busy / (d.mode === 'blank' ? MODEL.blankDur : MODEL.stdDur))}%` }} /></div>
            </div>
          )}
          <div className="actions">
            <button disabled={busy || done} onClick={() => { startBlank(d); force(); }}>空白校准 · 2 min</button>
            <button disabled={busy || done || d.standardsLeft <= 0} onClick={() => { startStandard(d); force(); }}>
              标液校准 · 3 min（剩 {d.standardsLeft}）
            </button>
            <button disabled={busy || done || d.bottlesLeft <= 0} onClick={() => { deployBottle(d); force(); }}>
              投放封存瓶（剩 {d.bottlesLeft}）
            </button>
            <button disabled={done} onClick={() => setPaused(p => !p)}>{paused ? '继续' : '暂停'}</button>
            <button disabled={done} onClick={() => setSpeedIdx(i => (i + 1) % SPEEDS.length)}>速度 {SPEEDS[speedIdx]}×</button>
            <button disabled={busy || done} className="ghost" onClick={() => { finishDive(d, '提前结束下潜'); force(); }}>提前结束下潜</button>
          </div>
          <div className="log">
            <small>校准与采样记录</small>
            {d.events.length === 0 && <p className="dim">尚无事件。空白给零偏、标液给增益与温度偏置、封存瓶给真值参照。</p>}
            {[...d.events].reverse().map(e => (
              <p key={e.id} className="log-item">
                <b>{clock(e.t)}</b> @{Math.round(e.x)}m ·{' '}
                {e.kind === 'blank' && `空白#${e.id}：零偏 ${f2(e.offset)}`}
                {e.kind === 'std' && `标液#${e.id}：增益 ${f2(e.gain)}${e.biasT !== null ? `，温度偏置 +${f2(e.biasT)}°C，τ̂ ${f1(e.tauHat ?? 0)} min` : '，热阶跃无效（未充分建立）'}`}
                {e.kind === 'bottle' && `封存瓶#${e.id}：已封存（真值待实验室分析）`}
              </p>
            ))}
          </div>
        </aside>
      </div>

      {done && (
        <div className="done-banner">
          <p>下潜结束：{d.endReason}。记录 {d.series.length} 个原始读数点、{d.events.length} 个校准/采样事件。</p>
          <button className="primary" onClick={() => onDone(d)}>
            {routeId === 1 ? '回收探头 · 开始航线二' : '回收探头 · 进入分析'}
          </button>
        </div>
      )}
    </div>
  );
}
