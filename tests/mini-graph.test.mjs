// mini-graph.js: 直近の一局の選び方・評価値の線・いちばん大きい悪手
import { test } from "node:test";
import assert from "node:assert/strict";
import { START_SFEN } from "../docs/js/engine/kif.js";
import { parseSfen, makeMove, SENTE, GOTE } from "../docs/js/engine/shogi.js";
import { usiToMove } from "../docs/js/engine/usi.js";
import { MATE_SCORE } from "../docs/js/engine/usi-session.js";
import { pickRecentGame, evalSeries, linePath, miniGraphHtml } from "../docs/js/ui/mini-graph.js";

function movesOf(usis) {
  let pos = parseSfen(START_SFEN);
  return usis.map((u) => { const m = usiToMove(pos, u); assert.ok(m && typeof m === "object", u); pos = makeMove(pos, m); return m; });
}
const moves = movesOf(["7g7f", "3c3d", "2g2f", "8c8d"]);
// evals[j].score は j 手指した後の局面の手番側から見た値。先手が3手目(2g2f)で大きく損をする
const evalsA = [
  { score: 0, best: "7g7f" }, { score: -50, best: "3c3d" }, { score: 100, best: "1g1f" },
  { score: 900, best: "8c8d" }, { score: -3000, best: null },
];
const rec = (id, extra = {}) => ({ id, me: SENTE, startSfen: START_SFEN, moves, analysis: { v: 1, evals: evalsA }, ...extra });

test("pickRecentGame: 新しい順の先頭から、解析済みの最初の対局", () => {
  const games = [rec("new", { analysis: undefined }), rec("a"), rec("b")];
  assert.equal(pickRecentGame(games).rec.id, "a");
  assert.equal(pickRecentGame([rec("x", { analysis: undefined })]), null);
  assert.equal(pickRecentGame([]), null);
  assert.equal(pickRecentGame(undefined), null);
  // evals の長さが合わない（壊れた解析）は飛ばす
  assert.equal(pickRecentGame([rec("bad", { analysis: { v: 1, evals: evalsA.slice(0, 3) } })]), null);
});

test("pickRecentGame: いちばん大きい悪手はあなたの手の中から。前後の評価値はあなたから見た値", () => {
  const p = pickRecentGame([rec("a")]);
  assert.equal(p.worst.ply, 3);
  assert.equal(p.worst.grade, "大悪手");
  assert.equal(p.worst.before, 100);
  assert.equal(p.worst.after, -900);
  assert.equal(p.worst.change, "+100 → −900");
  assert.match(p.worst.kif, /２六歩/);
});

test("pickRecentGame: 相手の悪手は数えない。悪手が無ければ worst は null", () => {
  // あなたを後手にすると、3手目の落ち込みは相手（先手）の悪手
  const g = pickRecentGame([rec("g", { me: GOTE })]);
  assert.equal(g.worst?.ply === 3, false);
  const calm = [0, -10, 10, -10, 10].map((s) => ({ score: s, best: null }));
  assert.equal(pickRecentGame([rec("c", { analysis: { v: 1, evals: calm } })]).worst, null);
});

test("evalSeries: あなたから見た値で ±2000 に頭打ち。詰みも張り付く。読めない所は null", () => {
  const v = evalSeries(rec("a"));
  assert.deepEqual(v, [0, 50, 100, -900, -2000]); // 先手視点: j=1 は後手番の -50 → +50、j=4 は先手番の -3000 → 頭打ち
  const mate = evalSeries(rec("m", { analysis: { v: 1, evals: [
    { score: 0 }, { score: MATE_SCORE - 3 }, { score: null }, { score: 0 }, { score: 0 }] } }));
  assert.equal(mate[1], -2000); // 後手番で詰みあり → あなた(先手)は詰まされる
  assert.equal(mate[2], null);
  const g = evalSeries(rec("g", { me: GOTE }));
  assert.equal(g[1], -50);
});

test("linePath / miniGraphHtml: null で線が途切れ、丸は割合で置く。丸が無ければ出さない", () => {
  const d = linePath([0, null, 0, 0]);
  assert.equal((d.match(/M/g) || []).length, 2);
  assert.match(d, /^M0\.0 48\.0M213\.3 48\.0L320\.0 48\.0$/);
  const html = miniGraphHtml([0, 1000, -1000], 1, { draw: true });
  assert.match(html, /mg-dot draw/);
  assert.match(html, /left:50\.00%/);
  assert.equal(/mg-dot/.test(miniGraphHtml([0, 1000, -1000], -1)), false);
  assert.equal(/mg-dot/.test(miniGraphHtml([0, null, 0], 1)), false); // 読めない局面には置かない
});
