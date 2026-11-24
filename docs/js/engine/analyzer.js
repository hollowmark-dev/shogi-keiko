// 対局の解析: 全局面をエンジンで読み、評価値と最善手を集める
// 勝率や悪手の判定は game/analysis.js（エンジンに依存しない）
import { MATE_SCORE } from "./usi-session.js";
import { positionCommand, moveToUsi } from "./usi.js";
import { parseSfen, makeMove, legalMoves } from "./shogi.js";
import { ensureThreads } from "./threads.js";

// 1局面あたりの標準のノード数（高速）。Node.js の計測で約0.25秒（100手で30秒前後）。実際の値は設定の解析の精度（accuracy.js）
export const ANALYZE_NODES = 150000;
// 保存する読み筋の長さ
export const PV_PLIES = 8;

// session: UsiSession。exclusive: エンジンを1つずつ使うための包み（ブラウザでは cpu.js の runExclusive）
// opts: { nodes, threads（指定するとその数のスレッドで読む）, onProgress(done, total), isCancelled() }
// → evals: 長さ moves.length+1。evals[i] = { score /* i手目を指す前の局面の手番側から見た値 */, best /* USI */ }
//   pv: 最善の読み筋（USI の配列・最大 PV_PLIES 手）。古い解析には無い
//   中断したときは null
export async function analyzeWithSession(session, rec, opts = {}, exclusive = (fn) => fn()) {
  const { nodes = ANALYZE_NODES, threads, onProgress, isCancelled } = opts;
  const usi = rec.moves.map(moveToUsi);
  const evals = [];
  let pos = parseSfen(rec.startSfen);
  for (let i = 0; i <= rec.moves.length; i++) {
    if (isCancelled?.()) return null;
    if (!legalMoves(pos).length) {
      // 詰んでいる局面はエンジンに渡さない（手番側の負けで確定）
      evals.push({ score: -MATE_SCORE, best: null });
    } else {
      const r = await exclusive(async () => {
        if (threads) await ensureThreads(session, threads);
        session.setOption("MultiPV", 1);
        return session.search(positionCommand(rec.startSfen, usi.slice(0, i)), `go nodes ${nodes}`);
      });
      const top = r.lines[0];
      const e = { score: top ? top.score : null, best: top?.pv[0] ?? (/^(resign|win)$/.test(r.bestmove) ? null : r.bestmove) };
      if (top?.pv.length) e.pv = top.pv.slice(0, PV_PLIES);
      evals.push(e);
    }
    onProgress?.(i + 1, rec.moves.length + 1);
    if (i < rec.moves.length) pos = makeMove(pos, rec.moves[i]);
  }
  return evals;
}

// ブラウザ用。CPUと同じエンジンを使い回す
export async function analyzeGame(rec, opts = {}) {
  const { getSession, runExclusive } = await import("./cpu.js");
  const session = await getSession(opts.onLoading);
  return analyzeWithSession(session, rec, opts, runExclusive);
}
