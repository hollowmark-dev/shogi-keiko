// 局面の区分（序盤・中盤・終盤）と、区分ごとの悪手の集計。画面には依存しない純粋関数。
import { parseSfen, makeMove, inCheck } from "../engine/shogi.js";
import { buildAnalysis, validAnalysis } from "./analysis.js";
import { moveEvals } from "./candidates.js";

export const PHASES = ["序盤", "中盤", "終盤"];

// 序盤は、駒取りがなくてもこの手数で終わりにする
export const OPENING_LIMIT = 40;

// 区分ごとの手の数がこれより少ないと、「いちばん崩れやすい」の比較から外す
export const MIN_MOVES = 10;

// 各手（1手目から）の区分の配列。
//   序盤: 最初に駒が取られる手まで（取った手を含む）。ただし40手を超えたら中盤扱い
//   終盤: 序盤が終わったあとで、最初に王手がかかった手から後ろすべて
//   中盤: その間
export function phaseOfMoves(rec) {
  let pos = parseSfen(rec.startSfen);
  let openingEnd = null; // 序盤の最後の手数
  let endgameFrom = null; // 終盤の最初の手数
  const n = rec.moves.length;
  for (let i = 0; i < n; i++) {
    const m = rec.moves[i], ply = i + 1;
    const capture = !m.drop && pos.board[m.to] !== 0;
    pos = makeMove(pos, m);
    if (openingEnd == null && (capture || ply >= OPENING_LIMIT)) openingEnd = ply;
    // 序盤の最中にかかった王手は数えない（序盤が終わったあとの最初の王手から）
    if (endgameFrom == null && openingEnd != null && ply > openingEnd && inCheck(pos, pos.turn)) endgameFrom = ply;
  }
  return rec.moves.map((_, i) => {
    const ply = i + 1;
    if (openingEnd == null || ply <= openingEnd) return "序盤";
    if (endgameFrom != null && ply >= endgameFrom) return "終盤";
    return "中盤";
  });
}

// 解析済みの対局の、自分の手を区分ごとに集計する。me を渡すとその手番、なければ各記録の rec.me
// 返り値: { games: 対象局数, byPhase: { 序盤|中盤|終盤: {
//   moves(評価の付いた自分の手), bad(悪手+大悪手), dubious(疑問手), avgLoss(手がなければ null),
//   perGame(悪手/局), dubiousPerGame(疑問手/局), worst: [{ gameId, ply, grade, loss, before, after /* 指す前後の評価値（指した側から見た値） */ }] 落ち幅の大きい上位3 } } }
export function phaseStats(games, me) {
  const acc = Object.fromEntries(PHASES.map((p) => [p, { moves: 0, bad: 0, dubious: 0, sum: 0, n: 0, all: [] }]));
  let used = 0;
  for (const rec of games) {
    if (!validAnalysis(rec)) continue;
    used++;
    const color = me ?? rec.me;
    const phases = phaseOfMoves(rec);
    const an = buildAnalysis(rec, rec.analysis.evals);
    for (const m of an.moves) {
      if (m.color !== color) continue;
      const a = acc[phases[m.ply - 1]];
      a.moves++;
      if (m.loss != null) { a.sum += m.loss; a.n++; }
      if (m.grade === "疑問手") a.dubious++;
      else if (m.grade) {
        a.bad++;
        a.all.push({ gameId: rec.id, ply: m.ply, grade: m.grade, loss: m.loss, ...moveEvals(rec.analysis.evals, m.ply - 1) });
      }
    }
  }
  const byPhase = {};
  for (const p of PHASES) {
    const a = acc[p];
    byPhase[p] = {
      moves: a.moves, bad: a.bad, dubious: a.dubious,
      avgLoss: a.n ? a.sum / a.n : null,
      // 1局あたりに、この区分で落とした勝率の合計。「どこで崩れたか」はこれで比べる
      // （平均の落ち幅は手数の少ない区分で小さな揺れに引っぱられ、悪手が集中した区分より大きく出ることがある）
      lossPerGame: used && a.n ? a.sum / used : null,
      perGame: used ? a.bad / used : 0,
      dubiousPerGame: used ? a.dubious / used : 0,
      worst: a.all.sort((x, y) => y.loss - x.loss).slice(0, 3),
    };
  }
  // 失った勝率のうち、その区分で失った割合（表示用。合計は足すと100%を超えることがあるので割合で見せる）
  const total = PHASES.reduce((t, p) => t + (byPhase[p].lossPerGame || 0), 0);
  for (const p of PHASES) byPhase[p].lossShare = total > 0 ? (byPhase[p].lossPerGame || 0) / total : null;
  return { games: used, byPhase };
}

// いちばん崩れやすい区分（1局あたりに落とした勝率の合計が最大）。手の数が minMoves より少ない区分は除く。
// 返り値: { phase, reason } か、比べられる区分がなければ null
export function weakestPhase(stats, minMoves = MIN_MOVES) {
  let best = null;
  for (const p of PHASES) {
    const s = stats.byPhase[p];
    if (s.moves < minMoves || s.lossPerGame == null) continue;
    if (!best || s.lossPerGame > stats.byPhase[best].lossPerGame) best = p;
  }
  if (!best) return null;
  const s = stats.byPhase[best];
  return { phase: best, reason: `損ねた形勢の ${Math.round((s.lossShare ?? 0) * 100)}% がここ・悪手 ${s.perGame.toFixed(1)}回/局` };
}
