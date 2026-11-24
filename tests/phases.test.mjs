// 局面の区分（序盤・中盤・終盤）と区分ごとの集計のテスト
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSfen, makeMove, SENTE, GOTE } from "../docs/js/engine/shogi.js";
import { usiToMove } from "../docs/js/engine/usi.js";
import { phaseOfMoves, phaseStats, weakestPhase } from "../docs/js/game/phases.js";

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
const rec = (sfen, usis, extra = {}) => ({ id: "g", startSfen: sfen, moves: movesOf(sfen, usis), me: SENTE, ...extra });

// 玉と飛だけの局面。飛が 9九⇄9八、玉が 5一⇄4一 と往復するだけの手順（駒取りも王手もない）
const BARE = "4k4/9/9/9/9/9/9/9/R3K4 b - 1";
const shuffle = (n) => Array.from({ length: n }, (_, i) => ["9i9h", "5a4a", "9h9i", "4a5a"][i % 4]);
// 9九の飛で 9一の王手（5一の玉の段）
const CHECK = "9i9a";

test("駒取りも王手もなければ40手までが序盤、41手目からは中盤", () => {
  const p = phaseOfMoves(rec(BARE, shuffle(60)));
  assert.equal(p.length, 60);
  assert.ok(p.slice(0, 40).every((x) => x === "序盤"));
  assert.ok(p.slice(40).every((x) => x === "中盤"));
});

test("序盤は最初の駒取りの手まで（取った手を含む）。そのあと王手がかかる手から終盤", () => {
  // 9八の歩を飛で取る(1)→玉(2)→飛が9一へ王手(3)
  const r = rec("4k4/9/9/9/9/9/9/p8/R3K4 b - 1", ["9i9h", "5a4a", "9h9a"]);
  assert.deepEqual(phaseOfMoves(r), ["序盤", "中盤", "終盤"]);
});

test("終盤は最初の王手から後ろすべて（王手がなくなっても終盤のまま）", () => {
  const r = rec("4k4/9/9/9/9/9/9/p8/R3K4 b - 1", ["9i9h", "5a4a", "9h9a", "4a4b", "9a9b", "4b4a"]);
  assert.deepEqual(phaseOfMoves(r), ["序盤", "中盤", "終盤", "終盤", "終盤", "終盤"]);
});

test("序盤の最中にかかった王手は数えない（序盤が終わったあとの最初の王手から終盤）", () => {
  // 1手目で王手(序盤の最中)→玉→飛が1一の歩を取る(3手目・ここで序盤終わり)→玉→飛が1二へ王手(5手目)
  const r = rec("4k3p/9/9/9/9/9/9/9/R3K4 b - 1", ["9i9a", "5a5b", "9a1a", "5b4b", "1a1b"]);
  assert.deepEqual(phaseOfMoves(r), ["序盤", "序盤", "序盤", "中盤", "終盤"]);
});

test("駒取りがないまま40手を超えたあとの王手から終盤", () => {
  const usis = [...shuffle(44), CHECK, "5a5b"];
  const p = phaseOfMoves(rec(BARE, usis));
  assert.equal(p[39], "序盤");
  assert.equal(p[40], "中盤");
  assert.equal(p[43], "中盤");
  assert.equal(p[44], "終盤"); // 45手目の王手
  assert.equal(p[45], "終盤");
});

test("手がない記録は空の配列", () => {
  assert.deepEqual(phaseOfMoves({ startSfen: BARE, moves: [] }), []);
});

// 勝率 w（手番側）から評価値へ。悪手の落ち幅を思いどおりに作るために使う
const score = (w) => (w === 0.5 ? 0 : 600 * Math.log(w / (1 - w)));
// 先手の手: 1手目 落ち幅0.2(悪手)・3手目 0・5手目 0.35(大悪手)。評価値の並びは勝率で指定
const RATES = [0.7, 0.5, 0.6, 0.4, 0.8, 0.55, 0.5];
const GAME = ["9i9a", "5a5b", "9a1a", "5b4b", "1a1b", "4b4a"];
const analyzed = (extra = {}) => ({
  ...rec("4k3p/9/9/9/9/9/9/9/R3K4 b - 1", GAME, extra),
  analysis: { v: 1, nodes: 1, at: "", evals: RATES.map((w) => ({ score: score(w), best: null })) },
});

test("phaseStats: 区分ごとに自分の手だけを数え、悪手・落ち幅・上位を出す", () => {
  // 区分: 序盤(1〜3手) 中盤(4手) 終盤(5〜6手)。先手の手は 1・3・5手目
  const s = phaseStats([analyzed()]);
  assert.equal(s.games, 1);
  const o = s.byPhase["序盤"], m = s.byPhase["中盤"], e = s.byPhase["終盤"];
  assert.equal(o.moves, 2);
  assert.equal(o.bad, 1);
  assert.equal(o.dubious, 0);
  near(o.avgLoss, 0.1);
  near(o.perGame, 1);
  assert.equal(m.moves, 0);
  assert.equal(m.avgLoss, null);
  assert.equal(e.moves, 1);
  assert.equal(e.bad, 1);
  near(e.avgLoss, 0.35);
  assert.deepEqual(e.worst.map((w) => [w.gameId, w.ply, w.grade]), [["g", 5, "大悪手"]]);
  near(e.worst[0].loss, 0.35);
});

test("phaseStats: me を渡すとその手番の手を数える（後手なら2・4・6手目）", () => {
  const s = phaseStats([analyzed()], GOTE);
  assert.deepEqual(PHASES_MOVES(s), [1, 1, 1]);
});
const PHASES_MOVES = (s) => ["序盤", "中盤", "終盤"].map((p) => s.byPhase[p].moves);

test("phaseStats: 未解析の記録は除き、対局数にも数えない。解析の長さが合わないものも除く", () => {
  const noAn = rec("4k3p/9/9/9/9/9/9/9/R3K4 b - 1", GAME, { id: "x" });
  const broken = { ...analyzed({ id: "y" }), analysis: { v: 1, evals: [{ score: 0 }] } };
  const s = phaseStats([noAn, broken, analyzed({ id: "z" })]);
  assert.equal(s.games, 1);
  assert.equal(s.byPhase["序盤"].moves, 2);
  assert.equal(phaseStats([noAn]).games, 0);
  assert.equal(phaseStats([noAn]).byPhase["終盤"].perGame, 0);
});

test("phaseStats: 悪手/局は対局数で割る。worst は落ち幅の大きい順で上位3つ", () => {
  const s = phaseStats([analyzed({ id: "a" }), analyzed({ id: "b" }), analyzed({ id: "c" }), analyzed({ id: "d" })]);
  assert.equal(s.games, 4);
  near(s.byPhase["序盤"].perGame, 1); // 4局で悪手4回
  assert.equal(s.byPhase["序盤"].bad, 4);
  assert.equal(s.byPhase["序盤"].worst.length, 3);
});

test("weakestPhase: 1局あたりに落とした勝率が最大の区分。手の数が少ない区分は除く", () => {
  const mk = (moves, lossPerGame, perGame = 1) => ({ moves, avgLoss: lossPerGame == null ? null : 0.05, lossPerGame, perGame, bad: 0, dubious: 0, dubiousPerGame: 0, worst: [] });
  const st = { games: 5, byPhase: { 序盤: mk(40, 0.2), 中盤: mk(60, 0.5), 終盤: mk(30, 0.62, 1.4) } };
  st.byPhase["終盤"].lossShare = 0.47;
  const w = weakestPhase(st);
  assert.equal(w.phase, "終盤");
  assert.equal(w.reason, "損ねた形勢の 47% がここ・悪手 1.4回/局");
  // 終盤が少なすぎるときは比べない
  st.byPhase["終盤"] = mk(3, 0.5);
  assert.equal(weakestPhase(st).phase, "中盤");
  // どの区分も少なければ null
  assert.equal(weakestPhase({ games: 1, byPhase: { 序盤: mk(2, 0.1), 中盤: mk(0, null), 終盤: mk(1, 0.3) } }), null);
});

test("weakestPhase: 平均の落ち幅が大きくても、1局で落とした勝率が小さい区分は選ばない", () => {
  const mk = (moves, avgLoss, lossPerGame) => ({ moves, avgLoss, lossPerGame, perGame: 0, bad: 0, dubious: 0, dubiousPerGame: 0, worst: [] });
  // 序盤は手数が少なく平均が高い。中盤は悪手が集中して合計が大きい
  const st = { games: 1, byPhase: { 序盤: mk(13, 0.046, 0.6), 中盤: mk(29, 0.036, 1.04), 終盤: mk(4, 0, 0) } };
  assert.equal(weakestPhase(st).phase, "中盤");
});

