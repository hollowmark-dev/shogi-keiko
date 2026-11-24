// 盤の操作の状態遷移のテスト
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSfen, toSq, SENTE, GOTE } from "../docs/js/engine/shogi.js";
import { emptyInput, pressSquare, pressHand, pressPromo } from "../docs/js/game/move-input.js";

const START = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b -";
const sq = (f, r) => toSq(f, r);

test("駒を選ぶと移動先が出る・もう一度押すと取り消し・別の駒で選び直し", () => {
  const pos = parseSfen(START);
  let r = pressSquare(pos, SENTE, emptyInput(), sq(7, 7));
  assert.deepEqual(r.input.selected, { from: sq(7, 7) });
  assert.deepEqual([...r.input.targets], [sq(7, 6)]);
  assert.equal(r.move, undefined);
  r = pressSquare(pos, SENTE, r.input, sq(2, 7));
  assert.deepEqual(r.input.selected, { from: sq(2, 7) });
  r = pressSquare(pos, SENTE, r.input, sq(2, 7));
  assert.equal(r.input.selected, null);
  assert.equal(r.input.targets.size, 0);
});

test("移動先を押すと手が決まる", () => {
  const pos = parseSfen(START);
  const a = pressSquare(pos, SENTE, emptyInput(), sq(7, 7));
  const r = pressSquare(pos, SENTE, a.input, sq(7, 6));
  assert.equal(r.move.from, sq(7, 7));
  assert.equal(r.move.to, sq(7, 6));
  assert.equal(r.input.selected, null);
});

test("相手の駒・空きマス・動けないマスは選択にならない", () => {
  const pos = parseSfen(START);
  assert.equal(pressSquare(pos, SENTE, emptyInput(), sq(7, 3)).input.selected, null);
  assert.equal(pressSquare(pos, SENTE, emptyInput(), sq(5, 5)).input.selected, null);
  const a = pressSquare(pos, SENTE, emptyInput(), sq(7, 7));
  const r = pressSquare(pos, SENTE, a.input, sq(7, 5)); // 動けないマス → 選択が外れる
  assert.equal(r.input.selected, null);
  assert.equal(r.move, undefined);
});

test("持ち駒を選ぶと打てるマスが出て、同じ駒でもう一度押すと取り消し", () => {
  const pos = parseSfen("4k4/9/9/9/9/9/9/9/4K4 b P");
  let r = pressHand(pos, emptyInput(), 1);
  assert.deepEqual(r.input.selected, { drop: 1 });
  assert.ok(r.input.targets.has(sq(5, 5)));
  const d = pressSquare(pos, SENTE, r.input, sq(5, 5));
  assert.equal(d.move.drop, 1);
  assert.equal(d.move.to, sq(5, 5));
  r = pressHand(pos, r.input, 1);
  assert.equal(r.input.selected, null);
});

test("成れる手は成る・成らないの2候補を出し、選ぶと手が決まる", () => {
  const pos = parseSfen("k8/9/9/4P4/9/9/9/9/8K b -");
  const a = pressSquare(pos, SENTE, emptyInput(), sq(5, 4));
  const b = pressSquare(pos, SENTE, a.input, sq(5, 3));
  assert.equal(b.move, undefined);
  assert.equal(b.input.promo.length, 2);
  // 候補が出ている間は盤の操作を無視する
  assert.equal(pressSquare(pos, SENTE, b.input, sq(5, 4)).input, b.input);
  assert.equal(pressHand(pos, b.input, 1).input, b.input);
  const yes = pressPromo(b.input, "1");
  assert.equal(yes.move.promote, true);
  assert.equal(pressPromo(b.input, "0").move.promote, false);
  const x = pressPromo(b.input, "x");
  assert.equal(x.move, undefined);
  assert.equal(x.input.selected, null);
  assert.equal(x.input.promo, null);
});

test("行き所のない駒は成りだけなので、そのまま手が決まる", () => {
  const pos = parseSfen("k8/4P4/9/9/9/9/9/9/8K b -");
  const a = pressSquare(pos, SENTE, emptyInput(), sq(5, 2));
  const r = pressSquare(pos, SENTE, a.input, sq(5, 1));
  assert.equal(r.move.promote, true);
  assert.equal(r.input.promo, null);
});

test("後手でも自分の駒だけ選べる", () => {
  const pos = parseSfen("lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w -");
  assert.deepEqual(pressSquare(pos, GOTE, emptyInput(), sq(3, 3)).input.selected, { from: sq(3, 3) });
  assert.equal(pressSquare(pos, GOTE, emptyInput(), sq(7, 7)).input.selected, null);
});

test("成り候補がないときの成りボタンは何もしない", () => {
  const e = emptyInput();
  assert.equal(pressPromo(e, "1").input, e);
});
