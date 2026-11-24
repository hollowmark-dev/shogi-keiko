// 対局解析: 各局面の勝率（先手視点）と、指した手ごとの落ち幅・評価（大悪手など）。画面には依存しない純粋関数。
import { MATE_SCORE } from "../engine/usi-session.js";
import { SENTE, parseSfen } from "../engine/shogi.js";
import { moveToUsi } from "../engine/usi.js";

// 評価値を勝率に直すときの尺度（600 のとき勝率はおよそ73%）
export const RATE_SCALE = 600;

// これ以上の評価値は詰み扱い（MATE_SCORE は詰みまでの手数で 1手ずつ減る）
const MATE_LINE = MATE_SCORE - 999;

// 評価値（その局面の手番側から見た値）→ 手番側の勝率 0〜1。読めなければ null
export function winRate(score) {
  if (score == null) return null;
  if (Math.abs(score) >= MATE_LINE) return score > 0 ? 1 : 0;
  return 1 / (1 + Math.exp(-score / RATE_SCALE));
}

// 落ち幅（勝率のポイント）のしきい値。大きい順。
// 目安。実際の対局で見ながら直す
export const GRADES = [
  { name: "大悪手", min: 0.3 },
  { name: "悪手", min: 0.15 },
  { name: "疑問手", min: 0.08 },
];

// 落ち幅 → 評価の名前（しきい値以上なら該当、どれにも届かなければ null）
export function gradeOf(loss) {
  if (loss == null) return null;
  const g = GRADES.find((x) => loss >= x.min);
  return g ? g.name : null;
}

// 解析済みの対局か（evals の長さが 手数+1 まで見る）。各画面の「解析済み」の判定はこれに揃える
export const validAnalysis = (rec) =>
  rec?.analysis?.v === 1 && Array.isArray(rec.analysis.evals) && Array.isArray(rec.moves) &&
  rec.analysis.evals.length === rec.moves.length + 1;

// rec: { startSfen, moves, me }（moves は内部形式の手）
// evals: 長さ moves.length+1。evals[i] = { score, best }。i手目を指す前の局面の読み
// 返り値: { senteRate: 各局面の先手勝率, moves: 手ごとの { ply, color, before, after, loss, grade, best, played } }
export function buildAnalysis(rec, evals) {
  const startTurn = parseSfen(rec.startSfen).turn;
  const turnAt = (j) => (startTurn + j) % 2; // j手指した後の手番（手番は1手ごとに交代）

  // 評価値は手番側から見た値なので、先手視点に直す
  const senteRate = Array.from({ length: rec.moves.length + 1 }, (_, j) => {
    const w = winRate(evals[j]?.score);
    if (w == null) return null;
    return turnAt(j) === SENTE ? w : 1 - w;
  });

  const moves = rec.moves.map((m, i) => {
    const color = turnAt(i);
    const before = winRate(evals[i]?.score); // i手目の局面は指す側の手番なのでそのまま
    const next = winRate(evals[i + 1]?.score); // 次の局面は相手の手番なので反転
    const after = next == null ? null : 1 - next;
    const best = evals[i]?.best ?? null;
    const played = moveToUsi(m);
    let loss = null;
    // 最善手と同じ手は、探索の揺れで評価が下がっても悪手とは呼ばない
    if (before != null && after != null) loss = played === best ? 0 : Math.max(0, before - after);
    return { ply: i + 1, color, before, after, loss, grade: gradeOf(loss), best, played };
  });

  return { senteRate, moves };
}

// 指定した側の手だけを集計する。avgLoss は読めなかった手（null）を除いた平均
// worst は評価の付いた手のうち落ち幅の大きい順に最大3手
export function summarize(analysis, color) {
  const mine = analysis.moves.filter((m) => m.color === color);
  const count = Object.fromEntries(GRADES.map((g) => [g.name, 0]));
  for (const m of mine) if (m.grade) count[m.grade]++;
  const losses = mine.map((m) => m.loss).filter((l) => l != null);
  const avgLoss = losses.length ? losses.reduce((a, b) => a + b, 0) / losses.length : null;
  const worst = mine
    .filter((m) => m.grade)
    .sort((a, b) => b.loss - a.loss)
    .slice(0, 3);
  return { count, avgLoss, worst };
}
