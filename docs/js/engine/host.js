// エンジンの窓口。画面からは「この局面を MultiPV で読んで」だけ頼めばよい。
// CPU・解析と同じエンジンを使うので、cpu.js の runExclusive で1つずつ流す
import { getSession, runExclusive } from "./cpu.js";
import { positionCommand } from "./usi.js";
import { StoppedError, MATE_SCORE } from "./usi-session.js";
import { ANALYZE_NODES } from "./analyzer.js";
import { ensureThreads } from "./threads.js";

// これ以上の評価値は詰み（analysis.js と同じ基準）
const MATE_LINE = MATE_SCORE - 999;
let inFlight = null; // いま実行中の evaluate の session（stopEvaluate で止める用）

// これより浅い読みは、止められた読みとみなして使わない（通常は 150000 ノードで深さ10前後）
export const MIN_DEPTH = 6;
// 途中で止まった読みの疑い: この割合より少ないノード数で終わった読みは、詰みでなければ使わない
// （正常な読みでも 150000 ノードの3割ほどで終わることがある）
export const MIN_NODE_RATIO = 0.15;
export const MAX_ATTEMPTS = 3;

// 読み r が「指定ノード数を読み切った、使える結果」か。止められた読み（stopped）・極端に浅い読み・
// ノード数が極端に少ない読みは false。詰みの評価が出ているときは浅くても正しいので true
export function isCompleteRead(r, nodes) {
  if (!r || r.stopped) return false;
  const top = r.lines?.[0];
  if (!top) return true; // 投了など。出す候補が無いだけで、読みは終わっている
  if (Math.abs(top.score) >= MATE_LINE) return true;
  if (r.depth != null && r.depth < MIN_DEPTH) return false;
  if (r.nodes != null && r.nodes > 0 && r.nodes < nodes * MIN_NODE_RATIO) return false;
  return true;
}

// startSfen から usiMoves（USI の配列）を指した局面を読む
// opts: { nodes, threads（指定するとその数のスレッドで読む）, multipv, searchmoves（USI の配列。指定するとその手だけを読む）, cancelled() 途中で true になったら StoppedError,
//         onLoading(text), session, exclusive  差し替え用（テスト・Node.js）。無ければブラウザのエンジン }
// → { bestmove, lines: [{ multipv, depth, scoreCp, mate, score /* 手番側から見た値 */, pv }], depth, nodes }
// 止められた読み・浅すぎる読みは結果にしない（読み直す。MAX_ATTEMPTS 回やっても読み切れなければ Error）
export async function evaluate(startSfen, usiMoves, opts = {}) {
  const { nodes = ANALYZE_NODES, multipv = 4, cancelled, onLoading, searchmoves, threads } = opts;
  if (cancelled?.()) throw new StoppedError();
  const session = opts.session || await getSession(onLoading);
  const exclusive = opts.exclusive || runExclusive;
  const go = `go nodes ${nodes}${searchmoves?.length ? ` searchmoves ${searchmoves.join(" ")}` : ""}`;
  let lastFree = null; // 止められてはいないが浅かった読み（合法手が1つだけの局面など、エンジンが自分で早く終えた場合）
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const r = await exclusive(async () => {
      if (cancelled?.()) throw new StoppedError(); // 順番待ちの間に止められた
      if (threads) await ensureThreads(session, threads);
      if (cancelled?.()) throw new StoppedError();
      session.setOption("MultiPV", multipv);
      inFlight = session;
      return session.search(positionCommand(startSfen, usiMoves), go, { cancelled })
        .finally(() => { if (inFlight === session) inFlight = null; });
    });
    if (cancelled?.()) throw new StoppedError(); // stop で途中打ち切りになった結果は使わない
    if (isCompleteRead(r, nodes)) return r;
    // 止める指示が次の読みに当たった・極端に浅い、など。結果は捨てて読み直す
    if (!r.stopped && r.lines?.length) lastFree = r;
  }
  // 何度読んでも浅いのに止められてはいないなら、エンジン自身が早く終えている（合法手がほぼ無い局面など）ので、その結果を使う
  if (lastFree) return lastFree;
  throw new Error("候補手の読みが途中で止まりました。もう一度読んでください。");
}

// 実行中の evaluate があれば探索を打ち切る（結果は cancelled 側で捨てる）。ほかの探索には stop を送らない
export function stopEvaluate() {
  if (inFlight) inFlight.stop();
}
