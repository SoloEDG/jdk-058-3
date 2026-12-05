import type { DiveState } from '../model/types.ts';
import type { Analysis } from '../model/correct.ts';
import { clock, f2 } from './lib.ts';

const fmt = (v: number | null, unit = '') => (v === null ? '—' : `${f2(v)}${unit}`);

/** 回看：各次校准前后的状态及对应样本 */
export function ReviewPanel({ dives, analyses }: { dives: DiveState[]; analyses: Analysis[] }) {
  return (
    <div className="review">
      <p className="note">
        原始读数不可变：后测的标液只作为新锚点参与插值，<b>不覆盖、不改写历史读数</b>。
        下表「校正前估计」为仅用更早锚点的插值，「本次实测」为该次校准/采样得到的新锚点。
      </p>
      {dives.map((d, i) => (
        <section key={d.routeId}>
          <h3>航线{d.routeId === 1 ? '一' : '二'} · 校准日志（{analyses[i].review.length} 条）</h3>
          {analyses[i].review.length === 0 && <p className="dim">本航次没有任何校准或采样——所有历史区段都只能依赖出发前检查外推。</p>}
          {analyses[i].review.map(({ event: e, pre, post }) => (
            <div className="review-item" key={e.id}>
              <header>
                <b>{clock(e.t)}</b> @{Math.round(e.x)} m ·{' '}
                {e.kind === 'blank' ? `空白校准 #${e.id}` : e.kind === 'std' ? `标液校准 #${e.id}` : `封存瓶 #${e.id}`}
              </header>
              <table>
                <tbody>
                  <tr>
                    <td>校正前估计</td>
                    <td>温度偏置 {fmt(pre.biasT, ' °C')}</td>
                    <td>化学零偏 {fmt(pre.offset)}</td>
                    <td>化学增益 {fmt(pre.gain)}</td>
                  </tr>
                  <tr>
                    <td>本次实测</td>
                    <td>温度偏置 {fmt(post.biasT, ' °C')}</td>
                    <td>化学零偏 {fmt(post.offset)}</td>
                    <td>化学增益 {fmt(post.gain)}</td>
                  </tr>
                  <tr>
                    <td>样本</td>
                    <td colSpan={2}>
                      {e.kind === 'blank' && `空白液读数均值 ${f2(e.offset)} a.u.（真值 0）`}
                      {e.kind === 'std' && `标液读数 ${f2(e.rStd)} a.u.（真值 ${150}）${e.tauHat !== null ? ` · τ̂ ${f2(e.tauHat)} min · 结壳度估计 ${f2(e.fHat ?? 0)}` : ' · 热阶跃未充分建立，温度锚点无效'}`}
                      {e.kind === 'bottle' && `封存水体真值：T=${f2(e.trueT)} °C，C=${f2(e.trueC)} a.u.（当时水体的一次性参照）`}
                    </td>
                    <td>{e.kind === 'std' ? `标液环境：结壳速率 0×` : ''}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          ))}
          {analyses[i].bottleChecks.length > 0 && (
            <div className="bottle-checks">
              {analyses[i].bottleChecks.map(c => (
                <p key={c.bottle.id} className={c.tConflict || c.cConflict ? 'conflict' : 'ok-line'}>
                  封存瓶#{c.bottle.id} @{Math.round(c.bottle.x)} m：校正曲线与瓶值偏差 T {c.tDiff >= 0 ? '+' : ''}{f2(c.tDiff)} °C /
                  C {c.cDiff >= 0 ? '+' : ''}{f2(c.cDiff)} a.u. —— {c.tConflict || c.cConflict ? '冲突：该校正模型在此不成立，相关区段标记为不可校正' : '一致'}
                </p>
              ))}
            </div>
          )}
        </section>
      ))}
    </div>
  );
}
