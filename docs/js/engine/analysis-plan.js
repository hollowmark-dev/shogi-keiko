// 解析系（対局解析・まとめて解析・候補手・ドリル）の読み方を決める: ノード数とスレッド数
// auto のときは、最初に1回だけ解析用のスレッドでベンチを取って段階を決め、ページを閉じるまで覚える
import { positionCommand } from "./usi.js";
import { analysisThreads, levelForNps, resolveLevel, nodesOf, BENCH_NODES } from "./accuracy.js";
import { ensureThreads } from "./threads.js";

// ベンチに使う局面（初期局面から数手）。最初の1局面は置換表の確保などで遅いので、nps には含めない
const BENCH_MOVES = [[], ["7g7f"], ["7g7f", "3c3d"], ["7g7f", "3c3d", "2g2f", "8c8d"]];
const START = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";

let measured = null; // { nps, level } auto のベンチ結果。測るのは1回だけ
let measuring = null;

// 測った結果（まだなら null）。設定画面の表示用
export const knownNps = () => measured?.nps ?? null;
export const knownAutoLevel = () => measured?.level ?? null;

export const hardwareThreads = () =>
  analysisThreads(typeof navigator !== "undefined" ? navigator.hardwareConcurrency : undefined);

// 解析用のスレッドでベンチを取り nps を返す（exclusive の中で動かす）。測れなければ null
export async function measureNps(session, exclusive, threads, now = () => Date.now()) {
  return exclusive(async () => {
    await ensureThreads(session, threads);
    session.setOption("MultiPV", 1);
    let nodes = 0, ms = 0;
    for (let i = 0; i < BENCH_MOVES.length; i++) {
      const t0 = now();
      const r = await session.search(positionCommand(START, BENCH_MOVES[i]), `go nodes ${BENCH_NODES}`);
      const dt = now() - t0;
      if (i === 0 || r.stopped) continue;
      nodes += r.nodes || 0;
      ms += dt;
    }
    return nodes > 0 && ms > 0 ? (nodes / ms) * 1000 : null;
  });
}

// 設定 setting（"auto" | "standard" | "deep"）から { level, nodes, threads, nps } を決める
// onLoading(text): エンジンの読み込み・ベンチ中の表示
// session / exclusive / now はテスト用（偽のエンジンと時計を渡す）
export async function getAnalysisPlan(setting, { onLoading, session: given, exclusive: givenEx, now } = {}) {
  const threads = hardwareThreads();
  if (setting === "standard" || setting === "deep") {
    const level = resolveLevel(setting, null);
    return { level, nodes: nodesOf(level), threads, nps: knownNps() };
  }
  if (!measured) {
    if (!measuring) {
      measuring = (async () => {
        const cpu = given ? null : await import("./cpu.js");
        const session = given || await cpu.getSession(onLoading);
        onLoading?.("この端末の解析の速さを測っています…");
        const nps = await measureNps(session, givenEx || cpu.runExclusive, threads, now);
        measured = { nps, level: levelForNps(nps) };
      })().finally(() => { measuring = null; });
    }
    await measuring;
  }
  const level = resolveLevel(setting, measured.level);
  return { level, nodes: nodesOf(level), threads, nps: measured.nps };
}

// テスト用: 覚えた結果を消す
export function resetAnalysisPlan() { measured = null; measuring = null; }
