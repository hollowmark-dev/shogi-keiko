// 検討モードの変化の状態遷移（game/variation.js）
import { test } from "node:test";
import assert from "node:assert/strict";
import { START_SFEN } from "../docs/js/engine/kif.js";
import { parseSfen, makeMove } from "../docs/js/engine/shogi.js";
import { usiToMove } from "../docs/js/engine/usi.js";
import * as V from "../docs/js/game/variation.js";

// 開始局面から usi を順に指した手の配列
function movesOf(usis) {
  let pos = parseSfen(START_SFEN);
  return usis.map((u) => { const m = usiToMove(pos, u); assert.ok(m && typeof m === "object", u); pos = makeMove(pos, m); return m; });
}
const MAIN = ["7g7f", "3c3d", "2g2f", "8c8d"];
const main = movesOf(MAIN);
// 本譜の ply 手目まで指したあと、usis を続けて指した手（続き分だけ）
const after = (ply, usis) => movesOf([...MAIN.slice(0, ply), ...usis]).slice(ply);

test("本譜の手を指すと本譜が進む", () => {
  const s = V.playMove(V.createState(main, 1), main[1]);
  assert.equal(s.ply, 2);
  assert.equal(s.branch, null);
  assert.ok(V.isMainMove(V.createState(main, 1), main[1]));
});

test("本譜と違う手を指すと分岐する", () => {
  const [m] = after(1, ["8c8d"]);
  const s = V.playMove(V.createState(main, 1), m);
  assert.equal(s.ply, 1);
  assert.equal(s.branch.i, 1);
  assert.deepEqual(V.currentMoves(s), [main[0], m]);
  assert.ok(!V.isMainMove(s, main[2])); // 変化の中は本譜の手ではない
});

test("変化の中でもさらに指せて、1手ずつ戻れる。最初の手を戻すと本譜に戻る", () => {
  const v = after(1, ["8c8d", "2g2f"]);
  let s = V.playMove(V.createState(main, 1), v[0]);
  s = V.playMove(s, v[1]);
  assert.equal(s.branch.i, 2);
  assert.deepEqual(V.currentMoves(s), [main[0], v[0], v[1]]);
  s = V.stepBack(s);
  assert.equal(s.branch.i, 1);
  s = V.stepBack(s);
  assert.equal(s.branch, null);
  assert.equal(s.ply, 1);
});

test("変化の途中で違う手を指すと先を差し替える。同じ手なら進めるだけ", () => {
  const v = after(1, ["8c8d", "2g2f"]);
  let s = V.playMove(V.playMove(V.createState(main, 1), v[0]), v[1]);
  s = V.stepBack(s);
  const same = V.playMove(s, v[1]);
  assert.equal(same.branch.moves.length, 2);
  assert.equal(same.branch.i, 2);
  const other = after(1, ["8c8d", "6i7h"]);
  const diff = V.playMove(s, other[1]);
  assert.equal(diff.branch.moves.length, 2);
  assert.equal(diff.branch.moves[1], other[1]);
});

test("本譜に戻る・本譜へ移る", () => {
  const v = after(2, ["6i7h"]);
  const s = V.playMove(V.createState(main, 2), v[0]);
  assert.equal(V.backToMain(s).ply, 2);
  assert.equal(V.backToMain(s).branch, null);
  assert.equal(V.goPly(s, 0).branch, null);
  assert.equal(V.goPly(s, 99).ply, main.length);
});

test("進める・最初へ・最後へ", () => {
  const v = after(1, ["8c8d", "2g2f"]);
  let s = V.playMove(V.playMove(V.createState(main, 1), v[0]), v[1]);
  s = V.stepBack(s);
  assert.equal(V.stepForward(s).branch.i, 2);
  assert.equal(V.stepForward(V.stepForward(s)).branch.i, 2); // 変化の最後で止まる
  assert.equal(V.goLast(s).branch.i, 2);
  assert.equal(V.goFirst(s).ply, 0);
  assert.equal(V.stepForward(V.createState(main, 3)).ply, 4);
  assert.equal(V.stepForward(V.createState(main)).ply, main.length);
  assert.equal(V.stepBack(V.createState(main, 0)).ply, 0);
  assert.equal(V.goBranch(s, 1).branch.i, 1);
});

test("本譜の最後の局面からも変化を指せる", () => {
  const m = movesOf([...MAIN, "2f2e"])[4];
  const s = V.playMove(V.createState(main), m);
  assert.equal(s.ply, main.length);
  assert.equal(s.branch.i, 1);
});
