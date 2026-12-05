export const clock = (min: number) => {
  const m = Math.floor(min);
  const s = Math.floor((min - m) * 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};

export const f1 = (v: number) => v.toFixed(1);
export const f2 = (v: number) => v.toFixed(2);

export const SEG_STATUS_TEXT = { ok: '可校正', partial: '部分可校正', bad: '不可校正' } as const;
export const HYP_STATUS_TEXT = { proven: '可证', open: '存疑', ruled: '已排除' } as const;
