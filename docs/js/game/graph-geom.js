// 検討画面の評価値グラフの寸法と目盛り。画面にも DOM にも依存しない純粋関数
// 高さは120px固定、幅は置き場所の幅に合わせる（文字が拡縮されない）。縦軸は評価値 ±EVAL_CLIP で頭打ち（v は -1〜1）
export function graphGeom(width, n) {
  const g = { GW: Math.max(260, Math.round(width) || 340), GH: 120, GL: 46, GR: 12, GT: 8, GB: 18 };
  g.gx = (p) => g.GL + (n ? p / n : 0) * (g.GW - g.GL - g.GR);
  g.gy = (v) => g.GT + (1 - (v + 1) / 2) * (g.GH - g.GT - g.GB);
  g.n = n;
  return g;
}

// 横軸の目盛り（手数）。→ [{ p, x, anchor }]。右端で文字が切れる目盛りは、右端に揃えて text-anchor="end" にする
export function graphTicks(g) {
  const step = g.n > 100 ? 40 : 20;
  const out = [];
  for (let p = 0; p <= g.n; p += step) {
    const x = g.gx(p);
    const half = String(p).length * 3.7 + 2; // 12px の数字1字は約7.4px
    out.push(x + half > g.GW - 2 ? { p, x: g.GW - 2, anchor: "end" } : { p, x, anchor: "middle" });
  }
  return out;
}
