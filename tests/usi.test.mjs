// USI 変換の検証: 手の往復変換・position コマンド・info / bestmove の解析
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSfen, legalMoves, sameMove, toSq, P, L, N, S, G, B, R } from "../docs/js/engine/shogi.js";
import { START_SFEN } from "../docs/js/engine/kif.js";
import { moveToUsi, usiToMove, positionCommand, parseInfo, parseBestMove } from "../docs/js/engine/usi.js";

const START = parseSfen(START_SFEN);
// 7四の歩（成れる）と、先手の持ち駒に歩1枚。玉同士は離れている
const PROMO = parseSfen("4k4/9/9/2P6/9/9/9/9/4K4 b P");

test("初期局面: 全合法手で moveToUsi → usiToMove が元の手に戻る", () => {
  const moves = legalMoves(START);
  assert.equal(moves.length, 30);
  for (const m of moves) {
    const usi = moveToUsi(m);
    const back = usiToMove(START, usi);
    assert.ok(back && sameMove(back, m), `${usi}: 元の手に戻らない`);
  }
});

test("後手番でも往復変換できる", () => {
  const gote = parseSfen(START_SFEN.replace(" b ", " w "));
  const moves = legalMoves(gote);
  assert.equal(moves.length, 30);
  for (const m of moves) {
    const back = usiToMove(gote, moveToUsi(m));
    assert.ok(back && sameMove(back, m), `${moveToUsi(m)}: 元の手に戻らない`);
  }
});

test("成りを含む局面でも全合法手が往復する（成り・不成・打つ手を含む）", () => {
  const moves = legalMoves(PROMO);
  assert.ok(moves.some((m) => m.promote), "成りの手が含まれていない");
  assert.ok(moves.some((m) => m.drop), "打つ手が含まれていない");
  for (const m of moves) {
    const back = usiToMove(PROMO, moveToUsi(m));
    assert.ok(back && sameMove(back, m), `${moveToUsi(m)}: 元の手に戻らない`);
  }
});

test("初期局面の代表手: 7g7f", () => {
  const from = toSq(7, 7), to = toSq(7, 6);
  assert.equal(moveToUsi({ from, to, promote: false }), "7g7f");
  assert.equal(moveToUsi({ from, to }), "7g7f");
  assert.ok(sameMove(usiToMove(START, "7g7f"), { from, to, drop: 0, promote: false }));
});

test("成り・不成の変換", () => {
  const from = toSq(7, 4), to = toSq(7, 3); // 7d → 7c
  assert.equal(moveToUsi({ from, to, promote: true }), "7d7c+");
  assert.equal(moveToUsi({ from, to, promote: false }), "7d7c");
  assert.equal(usiToMove(PROMO, "7d7c+").promote, true);
  assert.equal(usiToMove(PROMO, "7d7c").promote, false);
});

test("打つ手の変換と駒文字", () => {
  assert.equal(moveToUsi({ drop: P, to: toSq(5, 5) }), "P*5e");
  for (const [t, ch] of [[P, "P"], [L, "L"], [N, "N"], [S, "S"], [G, "G"], [B, "B"], [R, "R"]]) {
    assert.equal(moveToUsi({ drop: t, to: toSq(1, 1) }), `${ch}*1a`);
  }
  const drop = usiToMove(PROMO, "P*5e");
  assert.equal(drop.drop, P);
  assert.equal(drop.to, toSq(5, 5));
});

test("合法でない手は null（持ち駒なし・行き所なし・二歩・不成れない手への+）", () => {
  assert.equal(usiToMove(PROMO, "R*5e"), null, "持ち駒にない駒");
  assert.equal(usiToMove(PROMO, "P*5a"), null, "歩の行き所なし");
  assert.equal(usiToMove(PROMO, "P*7e"), null, "二歩");
  assert.equal(usiToMove(START, "7g7e"), null, "動けない移動");
  assert.equal(usiToMove(START, "7g7f+"), null, "成れない駒の成り");
  assert.equal(usiToMove(START, "zz"), null, "形式不正");
});

test("resign / win は文字列のまま返す", () => {
  assert.equal(usiToMove(START, "resign"), "resign");
  assert.equal(usiToMove(START, "win"), "win");
});

test("positionCommand: 平手は startpos", () => {
  assert.equal(positionCommand(START_SFEN, ["7g7f", "3c3d"]), "position startpos moves 7g7f 3c3d");
  assert.equal(positionCommand(START_SFEN, []), "position startpos");
});

test("positionCommand: 途中局面は sfen に手数 1 を足す（3フィールドのとき）", () => {
  assert.equal(
    positionCommand("4k4/9/9/9/9/9/9/9/4K4 b -", ["7g7f"]),
    "position sfen 4k4/9/9/9/9/9/9/9/4K4 b - 1 moves 7g7f",
  );
  assert.equal(positionCommand("4k4/9/9/9/9/9/9/9/4K4 b -", []), "position sfen 4k4/9/9/9/9/9/9/9/4K4 b - 1");
});

test("positionCommand: 4フィールドのSFENは手数を足さない", () => {
  assert.equal(
    positionCommand("4k4/9/9/9/9/9/9/9/4K4 b - 12", ["7g7f"]),
    "position sfen 4k4/9/9/9/9/9/9/9/4K4 b - 12 moves 7g7f",
  );
});

test("parseInfo: cp スコアと pv", () => {
  assert.deepEqual(
    parseInfo("info depth 10 seldepth 12 score cp 123 multipv 2 nodes 1000 pv 7g7f 3c3d"),
    { depth: 10, multipv: 2, scoreCp: 123, mate: null, nodes: 1000, pv: ["7g7f", "3c3d"] },
  );
  assert.equal(parseInfo("info depth 5 score cp -45 nodes 10 pv 2g2f").scoreCp, -45);
});

test("parseInfo: mate 数値・+ / -（数字なし）", () => {
  const a = parseInfo("info depth 8 score mate 5 pv 2g2f");
  assert.equal(a.mate, 5);
  assert.equal(a.scoreCp, null);
  assert.equal(parseInfo("info depth 8 score mate -3 pv 2g2f").mate, -3);
  assert.equal(parseInfo("info depth 8 score mate +").mate, Infinity);
  assert.equal(parseInfo("info depth 8 score mate -").mate, -Infinity);
});

test("parseInfo: multipv 省略時は 1、pv が無ければ空配列", () => {
  const r = parseInfo("info depth 3 score cp 10 nodes 50");
  assert.equal(r.multipv, 1);
  assert.deepEqual(r.pv, []);
});

test("parseInfo: info string・スコアの無い行・info 以外は null", () => {
  assert.equal(parseInfo("info string NNUE evaluation using nn.bin"), null);
  assert.equal(parseInfo("info depth 3 nodes 100"), null);
  assert.equal(parseInfo("bestmove 7g7f"), null);
  assert.equal(parseInfo(""), null);
});

test("parseBestMove: ponder あり・なし・resign", () => {
  assert.deepEqual(parseBestMove("bestmove 7g7f ponder 3c3d"), { move: "7g7f", ponder: "3c3d" });
  assert.deepEqual(parseBestMove("bestmove 2g2f"), { move: "2g2f" });
  assert.deepEqual(parseBestMove("bestmove resign"), { move: "resign" });
  assert.equal(parseBestMove("info depth 3 score cp 10"), null);
});
