// CPUの強さ。エンジンの候補手から、評価値の差に応じて確率的に「ほどほどの手」を選ぶ
//
// nodes:   探索するノード数（少ないほど浅い読み）
// multipv: 候補手の数
// temp:    評価値の差をどれだけ気にしないか（cp）。大きいほど2番手以下を選びやすい
// maxLoss: 最善手からこれ以上悪い手は選ばない（cp）
// mateSee: 何手詰まで読めるか。これより長い詰みは「かなり良い／悪い」程度にしか見えない
//
// 弱さは主に temp と maxLoss で作る。nodes を減らしすぎると評価が雑音になり、段階の差が出なくなる
// （初版で nodes 500/1000 にしたら、レベル1がレベル2・3と互角以上だった）。
// 数値は仮置き。対局の勝率から自動で調整する仕組み（第3段階）で合わせていく
export const LEVELS = [
  null,
  Object.freeze({ nodes: 2000, multipv: 10, temp: 450, maxLoss: 1500, mateSee: 1 }),
  Object.freeze({ nodes: 2000, multipv: 10, temp: 380, maxLoss: 1200, mateSee: 1 }),
  Object.freeze({ nodes: 2500, multipv: 10, temp: 320, maxLoss: 950, mateSee: 3 }),
  Object.freeze({ nodes: 3000, multipv: 9, temp: 260, maxLoss: 750, mateSee: 3 }),
  Object.freeze({ nodes: 4000, multipv: 8, temp: 210, maxLoss: 580, mateSee: 3 }),
  Object.freeze({ nodes: 6000, multipv: 8, temp: 165, maxLoss: 440, mateSee: 5 }),
  Object.freeze({ nodes: 9000, multipv: 7, temp: 125, maxLoss: 320, mateSee: 5 }),
  Object.freeze({ nodes: 15000, multipv: 6, temp: 90, maxLoss: 220, mateSee: 7 }),
  Object.freeze({ nodes: 30000, multipv: 5, temp: 55, maxLoss: 140, mateSee: 9 }),
  Object.freeze({ nodes: 80000, multipv: 3, temp: 25, maxLoss: 70, mateSee: 11 }),
];
export const MAX_LEVEL = LEVELS.length - 1;
// 小数のレベル（自動調整で 3.4 などになる）は、上下の段階の間を補間する。
// nodes は倍率で、それ以外は直線で。段階の間が「2段離れると勝負にならない」ほど開いているため
export function levelOf(n) {
  const x = Math.min(MAX_LEVEL, Math.max(1, Number(n) || 1));
  const lo = Math.floor(x), hi = Math.min(MAX_LEVEL, lo + 1), t = x - lo;
  if (t === 0 || lo === hi) return LEVELS[lo];
  const a = LEVELS[lo], b = LEVELS[hi];
  const lin = (k) => a[k] + (b[k] - a[k]) * t;
  return {
    nodes: Math.round(a.nodes * (b.nodes / a.nodes) ** t),
    multipv: Math.round(lin("multipv")),
    temp: lin("temp"),
    maxLoss: lin("maxLoss"),
    mateSee: Math.round(lin("mateSee")),
  };
}

// 読み切れない詰みは、この程度の形勢に見えることにする
const UNSEEN_MATE = 1500;

// その強さのCPUから見た評価値（読めない長い詰みをぼかす）
export function perceived(line, cfg) {
  if (line.mate == null) return line.scoreCp;
  const n = Math.abs(line.mate);
  if (n <= cfg.mateSee) return line.score;
  return (line.mate > 0 ? 1 : -1) * UNSEEN_MATE;
}

// lines: UsiSession.search の候補（multipv順）。rand: 0以上1未満を返す関数
// → 選んだ候補（lines の要素）。候補が無ければ null
export function pickLine(lines, level, rand = Math.random) {
  if (!lines.length) return null;
  const cfg = levelOf(level);
  const cands = lines.map((l) => ({ l, v: perceived(l, cfg) }));
  const best = Math.max(...cands.map((c) => c.v));
  const ok = cands.filter((c) => best - c.v <= cfg.maxLoss);
  if (cfg.temp <= 0 || ok.length === 1) return ok.reduce((a, b) => (b.v > a.v ? b : a)).l;
  const w = ok.map((c) => Math.exp(-(best - c.v) / cfg.temp));
  let r = rand() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < ok.length; i++) {
    r -= w[i];
    if (r < 0) return ok[i].l;
  }
  return ok[ok.length - 1].l;
}
