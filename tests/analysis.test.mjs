// 対局解析（勝率・落ち幅・評価の名前・集計）のテスト
import { test } from "node:test";
import assert from "node:assert/strict";
import { START_SFEN } from "../docs/js/engine/kif.js";
import { parseSfen, makeMove, SENTE, GOTE } from "../docs/js/engine/shogi.js";
import { usiToMove } from "../docs/js/engine/usi.js";
import { MATE_SCORE } from "../docs/js/engine/usi-session.js";
import { RATE_SCALE, winRate, gradeOf, buildAnalysis, summarize } from "../docs/js/game/analysis.js";

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

// USI の手順から内部形式の手の配列を作る（合法でない手があればテストを落とす）
function movesOf(startSfen, usis) {
  let pos = parseSfen(startSfen);
  return usis.map((u) => {
    const m = usiToMove(pos, u);
    assert.ok(m && typeof m === "object", `${u} が合法手でない`);
    pos = makeMove(pos, m);
    return m;
  });
}

test("winRate: 0 は 0.5、符号で勝率が上下し、和は1", () => {
  near(winRate(0), 0.5);
  near(winRate(RATE_SCALE), 1 / (1 + Math.exp(-1)));
  near(winRate(300) + winRate(-300), 1);
  assert.ok(winRate(-300) < 0.5 && winRate(300) > 0.5);
});

test("winRate: 詰みは手番側の勝ち(1)か負け(0)。境界は 29001", () => {
  assert.equal(winRate(MATE_SCORE - 5), 1);
  assert.equal(winRate(-(MATE_SCORE - 5)), 0);
  assert.equal(winRate(MATE_SCORE - 999), 1);
  assert.equal(winRate(-(MATE_SCORE - 999)), 0);
  // 29000 は詰みではないので、通常の式（シグモイド）の値になる
  near(winRate(MATE_SCORE - 1000), 1 / (1 + Math.exp(-(MATE_SCORE - 1000) / RATE_SCALE)));
  near(winRate(-(MATE_SCORE - 1000)), 1 / (1 + Math.exp((MATE_SCORE - 1000) / RATE_SCALE)));
});

test("winRate: 読めなかった（null）は null", () => {
  assert.equal(winRate(null), null);
  assert.equal(winRate(undefined), null);
});

test("gradeOf: しきい値の境界（下限ちょうどは該当、届かなければ次）", () => {
  assert.equal(gradeOf(0.3), "大悪手");
  assert.equal(gradeOf(0.2999), "悪手");
  assert.equal(gradeOf(0.15), "悪手");
  assert.equal(gradeOf(0.1499), "疑問手");
  assert.equal(gradeOf(0.08), "疑問手");
  assert.equal(gradeOf(0.0799), null);
  assert.equal(gradeOf(0), null);
  assert.equal(gradeOf(null), null);
});

test("先手番開始: 手番が交代しても先手の勝率系列が連続する", () => {
  const moves = movesOf(START_SFEN, ["7g7f", "3c3d", "2g2f"]);
  // 各局面の評価は手番側から見た値。先手が+600の状態が続く（後手番の局面では -600）
  const evals = [
    { score: 600, best: "7g7f" },
    { score: -600, best: "3c3d" },
    { score: 600, best: "2g2f" },
    { score: null, best: null },
  ];
  const a = buildAnalysis({ startSfen: START_SFEN, moves, me: SENTE }, evals);
  assert.equal(a.senteRate.length, 4);
  for (let j = 0; j < 3; j++) near(a.senteRate[j], winRate(600));
  assert.equal(a.senteRate[3], null);
  assert.deepEqual(a.moves.map((m) => m.color), [SENTE, GOTE, SENTE]);
  assert.deepEqual(a.moves.map((m) => m.ply), [1, 2, 3]);
  // 後手の手（2手目）の before は後手の側から見た値（-600 の勝率）
  near(a.moves[1].before, winRate(-600));
  near(a.moves[1].after, 1 - winRate(600));
  assert.equal(a.moves[1].played, "3c3d");
});

test("最善手と違う手は落ち幅と評価が付き、最善手と同じ手は loss 0 で評価なし", () => {
  const moves = movesOf(START_SFEN, ["7g7f"]);
  // 先手視点 +600 の局面で悪手（最善は 2g2f）→ 手番側の勝率が 0.73 から 0.27 に落ちる
  const bad = buildAnalysis({ startSfen: START_SFEN, moves, me: SENTE }, [
    { score: 600, best: "2g2f" },
    { score: 600, best: "3c3d" },
  ]);
  const m = bad.moves[0];
  near(m.before, winRate(600));
  near(m.after, 1 - winRate(600));
  near(m.loss, winRate(600) - (1 - winRate(600)));
  assert.equal(m.grade, "大悪手");
  assert.equal(m.played, "7g7f");
  assert.equal(m.best, "2g2f");

  // 同じ手が最善手なら、評価が下がって見えても悪手とは呼ばない
  const same = buildAnalysis({ startSfen: START_SFEN, moves, me: SENTE }, [
    { score: 600, best: "7g7f" },
    { score: 600, best: "3c3d" },
  ]);
  assert.equal(same.moves[0].loss, 0);
  assert.equal(same.moves[0].grade, null);
});

test("評価が読めない局面を含む手は loss・grade とも null", () => {
  const moves = movesOf(START_SFEN, ["7g7f", "3c3d"]);
  const a = buildAnalysis({ startSfen: START_SFEN, moves, me: SENTE }, [
    { score: 0, best: "7g7f" },
    { score: null, best: "3c3d" },
    { score: 0, best: "2g2f" },
  ]);
  assert.equal(a.senteRate[1], null);
  assert.equal(a.moves[0].after, null);
  assert.equal(a.moves[0].loss, null);
  assert.equal(a.moves[0].grade, null);
  assert.equal(a.moves[1].before, null);
  assert.equal(a.moves[1].loss, null);
});

test("後手番開始のSFEN: 手番と先手視点の勝率が正しく反転する", () => {
  const goteStart = START_SFEN.replace(" b ", " w ");
  const moves = movesOf(goteStart, ["3c3d", "7g7f"]);
  const a = buildAnalysis({ startSfen: goteStart, moves, me: GOTE }, [
    { score: 100, best: "3c3d" }, // 後手番の局面
    { score: 200, best: "7g7f" }, // 先手番の局面
    { score: 0, best: null }, // 後手番の局面
  ]);
  assert.deepEqual(a.moves.map((m) => m.color), [GOTE, SENTE]);
  near(a.senteRate[0], 1 - winRate(100));
  near(a.senteRate[1], winRate(200));
  near(a.senteRate[2], 0.5);
  near(a.moves[0].before, winRate(100));
  near(a.moves[0].after, 1 - winRate(200));
  assert.equal(a.moves[1].loss, 0); // 最善手と同じ手
});

test("summarize: 側ごとの件数・平均（null除外）・落ち幅の大きい順の上位3手", () => {
  const analysis = {
    moves: [
      { ply: 1, color: SENTE, loss: 0.5, grade: "大悪手" },
      { ply: 2, color: GOTE, loss: 0.2, grade: "悪手" },
      { ply: 3, color: SENTE, loss: 0.1, grade: "疑問手" },
      { ply: 4, color: SENTE, loss: null, grade: null },
      { ply: 5, color: SENTE, loss: 0.02, grade: null },
      { ply: 6, color: SENTE, loss: 0.35, grade: "大悪手" },
      { ply: 7, color: SENTE, loss: 0.16, grade: "悪手" },
    ],
  };
  const s = summarize(analysis, SENTE);
  assert.deepEqual(s.count, { 大悪手: 2, 悪手: 1, 疑問手: 1 });
  near(s.avgLoss, (0.5 + 0.1 + 0.02 + 0.35 + 0.16) / 5);
  assert.deepEqual(s.worst.map((m) => m.ply), [1, 6, 7]);

  const g = summarize(analysis, GOTE);
  assert.deepEqual(g.count, { 大悪手: 0, 悪手: 1, 疑問手: 0 });
  near(g.avgLoss, 0.2);
  assert.deepEqual(g.worst.map((m) => m.ply), [2]);

  assert.equal(summarize({ moves: [] }, SENTE).avgLoss, null);
});
