// 対局解析（engine/analyzer.js の analyzeWithSession）のテスト。エンジンは偽物（session を手で作る）
import { test } from "node:test";
import assert from "node:assert/strict";
import { START_SFEN } from "../docs/js/engine/kif.js";
import { parseSfen, makeMove, legalMoves } from "../docs/js/engine/shogi.js";
import { usiToMove } from "../docs/js/engine/usi.js";
import { MATE_SCORE } from "../docs/js/engine/usi-session.js";
import { analyzeWithSession, PV_PLIES } from "../docs/js/engine/analyzer.js";

// 詰んでいる局面（後手番・金と飛で詰み。合法手0）
const MATED_SFEN = "8k/7G1/7PR/9/9/9/9/9/4K4 w - 1";
// 先手の飛車を 1i→1c に動かすと、後手玉が詰む局面
const MATE_IN_ONE_SFEN = "8k/7G1/7P1/9/9/9/9/9/4K3R b - 1";

// 偽のエンジン: setOption を記録し、search は呼ばれた順に決めた結果を返す
function fakeSession(results = []) {
  const s = { options: [], positions: [], goes: [], searches: 0 };
  s.setOption = (name, value) => s.options.push([name, value]);
  s.search = async (positionCmd, goCmd) => {
    s.positions.push(positionCmd);
    s.goes.push(goCmd);
    const r = results[s.searches] ?? { lines: [{ score: 0, pv: ["7g7f"] }], bestmove: "7g7f" };
    s.searches++;
    return r;
  };
  return s;
}

// USI の手順から内部形式の手の配列（合法でなければ落とす）
function movesOf(startSfen, usis) {
  let pos = parseSfen(startSfen);
  return usis.map((u) => {
    const m = usiToMove(pos, u);
    assert.ok(m && typeof m === "object", `${u} が合法手でない`);
    pos = makeMove(pos, m);
    return m;
  });
}

const GAME = ["7g7f", "3c3d", "2g2f"];
const rec = (startSfen = START_SFEN, usis = GAME) => ({ startSfen, moves: movesOf(startSfen, usis) });

test("evals の長さは手数+1。各局面の評価値と最善手を返す", async () => {
  const session = fakeSession([
    { lines: [{ score: 10, pv: ["7g7f", "3c3d"] }], bestmove: "7g7f" },
    { lines: [{ score: -20, pv: ["3c3d"] }], bestmove: "3c3d" },
    { lines: [{ score: 30, pv: ["2g2f"] }], bestmove: "2g2f" },
    { lines: [{ score: 40, pv: ["8c8d"] }], bestmove: "8c8d" },
  ]);
  const evals = await analyzeWithSession(session, rec());
  assert.equal(evals.length, GAME.length + 1);
  assert.deepEqual(evals.map((e) => e.score), [10, -20, 30, 40]);
  assert.deepEqual(evals.map((e) => e.best), ["7g7f", "3c3d", "2g2f", "8c8d"]);
  assert.equal(session.searches, GAME.length + 1);
});

test("position コマンドは USI 文字列で組まれる（[object Object] にならない）", async () => {
  const session = fakeSession();
  await analyzeWithSession(session, rec());
  assert.deepEqual(session.positions, [
    "position startpos",
    "position startpos moves 7g7f",
    "position startpos moves 7g7f 3c3d",
    "position startpos moves 7g7f 3c3d 2g2f",
  ]);
  for (const p of session.positions) assert.ok(!p.includes("object"), p);
  // 局面から始まる棋譜は sfen で始まる
  const s2 = fakeSession([{ lines: [{ score: 0, pv: ["1i1c"] }], bestmove: "1i1c" }]);
  await analyzeWithSession(s2, rec(MATE_IN_ONE_SFEN, []));
  assert.equal(s2.positions[0], "position sfen 8k/7G1/7P1/9/9/9/9/9/4K3R b - 1");
});

test("探索は MultiPV 1・go nodes（既定値または opts.nodes）で行う", async () => {
  const session = fakeSession();
  await analyzeWithSession(session, rec(START_SFEN, ["7g7f"]));
  assert.deepEqual(session.options[0], ["MultiPV", 1]);
  assert.match(session.goes[0], /^go nodes \d+$/);
  const s2 = fakeSession();
  await analyzeWithSession(s2, rec(START_SFEN, ["7g7f"]), { nodes: 1234 });
  assert.equal(s2.goes[0], "go nodes 1234");
});

test("詰んだ局面はエンジンに渡さず -30000（最善手 null）", async () => {
  const session = fakeSession();
  const evals = await analyzeWithSession(session, { startSfen: MATED_SFEN, moves: [] });
  assert.equal(session.searches, 0, "詰みの局面は search を呼ばない");
  assert.deepEqual(evals, [{ score: -MATE_SCORE, best: null }]);
  assert.equal(MATE_SCORE, 30000);
});

test("途中で詰んだ手の後ろは -30000。その前までは通常どおり読む", async () => {
  // 先手が1i1cで詰ませる。局面0（先手番）は読み、局面1（後手詰み）は読まない
  const session = fakeSession([{ lines: [{ score: 500, pv: ["1i1c"] }], bestmove: "1i1c" }]);
  const r = rec(MATE_IN_ONE_SFEN, ["1i1c"]);
  assert.equal(legalMoves(parseSfen(MATE_IN_ONE_SFEN)).length > 0, true);
  const evals = await analyzeWithSession(session, r);
  assert.equal(session.searches, 1);
  assert.equal(evals.length, 2);
  assert.deepEqual(evals[0], { score: 500, best: "1i1c", pv: ["1i1c"] });
  assert.deepEqual(evals[1], { score: -MATE_SCORE, best: null });
});

test("pv は最大 PV_PLIES（8手）まで保存される。pv が無ければ pv を付けない", async () => {
  assert.equal(PV_PLIES, 8);
  const long = ["7g7f", "3c3d", "2g2f", "8c8d", "2f2e", "2b2c", "6i7h", "4a3b", "2e2d", "2c2d"];
  const session = fakeSession([
    { lines: [{ score: 1, pv: long }], bestmove: "7g7f" },
    { lines: [{ score: 2, pv: ["3c3d"] }], bestmove: "3c3d" },
    { lines: [], bestmove: "2g2f" },
  ]);
  const evals = await analyzeWithSession(session, rec(START_SFEN, ["7g7f", "3c3d"]));
  assert.deepEqual(evals[0].pv, long.slice(0, 8));
  assert.equal(evals[0].pv.length, 8);
  assert.equal(evals[1].pv.length, 1);
  // 候補が無いとき: 評価値は null、最善手は bestmove、pv は付かない
  assert.equal(evals[2].score, null);
  assert.equal(evals[2].best, "2g2f");
  assert.equal("pv" in evals[2], false);
});

test("bestmove が resign/win のときは最善手 null", async () => {
  const session = fakeSession([{ lines: [], bestmove: "resign" }]);
  const evals = await analyzeWithSession(session, rec(START_SFEN, []));
  assert.deepEqual(evals, [{ score: null, best: null }]);
});

test("isCancelled が真になると途中で null を返し、以降は探索しない", async () => {
  const session = fakeSession();
  let calls = 0;
  const evals = await analyzeWithSession(session, rec(), { isCancelled: () => ++calls > 2 });
  assert.equal(evals, null);
  assert.equal(session.searches, 2);
  // 最初から中断されていれば探索は一度もしない
  const s2 = fakeSession();
  assert.equal(await analyzeWithSession(s2, rec(), { isCancelled: () => true }), null);
  assert.equal(s2.searches, 0);
});

test("onProgress は各局面のあとに (完了数, 全数) で呼ばれる", async () => {
  const session = fakeSession();
  const seen = [];
  await analyzeWithSession(session, rec(), { onProgress: (done, total) => seen.push([done, total]) });
  assert.deepEqual(seen, [[1, 4], [2, 4], [3, 4], [4, 4]]); // 手数3 → 全4局面
});

test("exclusive の包みを通して探索する（順番に実行される）", async () => {
  const session = fakeSession();
  const order = [];
  const exclusive = async (fn) => { order.push("in"); const r = await fn(); order.push("out"); return r; };
  await analyzeWithSession(session, rec(START_SFEN, ["7g7f"]), {}, exclusive);
  assert.deepEqual(order, ["in", "out", "in", "out"]);
  assert.equal(session.searches, 2);
});
