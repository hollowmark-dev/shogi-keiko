// 候補手の表示用の整形（game/candidates.js）
import { test } from "node:test";
import assert from "node:assert/strict";
import { START_SFEN } from "../docs/js/engine/kif.js";
import { parseSfen, makeMove, SENTE, GOTE } from "../docs/js/engine/shogi.js";
import { usiToMove } from "../docs/js/engine/usi.js";
import { MATE_SCORE } from "../docs/js/engine/usi-session.js";
import { yourScore, evalParts, candidateRows, playedRank, playedRankText, pvTail, signed, clipEval, evalRatio, evalShort, evalLabel, evalChange, evalDiff, diffText, moveEvals } from "../docs/js/game/candidates.js";

test("評価値をあなたから見た値にする", () => {
  assert.equal(yourScore(210, SENTE, SENTE), 210);
  assert.equal(yourScore(210, GOTE, SENTE), -210);
  assert.equal(yourScore(210, GOTE, GOTE), 210);
  assert.equal(yourScore(null, SENTE, SENTE), null);
});

test("評価値の表示: 符号つきの評価値だけ（勝率は出さない）", () => {
  assert.deepEqual(evalParts(0), { main: "0", sub: "", mate: false });
  assert.equal(evalParts(210).main, "+210");
  assert.equal(evalParts(-1500).main, "−1500");
  assert.equal(evalParts(327.4).main, "+327");
  assert.equal(evalParts(null).main, "—");
  assert.ok(!/%/.test(evalParts(210).main));
});

test("signed / clipEval / evalRatio: 符号・頭打ち・詰みは端に張り付く", () => {
  assert.equal(signed(5), "+5");
  assert.equal(signed(-0.4), "0");
  assert.equal(clipEval(3500), 2000);
  assert.equal(clipEval(-2500), -2000);
  assert.equal(clipEval(1200), 1200);
  assert.equal(clipEval(MATE_SCORE - 5), 2000);
  assert.equal(clipEval(-(MATE_SCORE - 5)), -2000);
  assert.equal(clipEval(null), null);
  assert.equal(evalRatio(1000), 0.5);
  assert.equal(evalRatio(-9999), -1);
  assert.equal(evalRatio(MATE_SCORE - 1), 1);
});

test("前後の評価値・差の表示", () => {
  assert.equal(evalChange(120, -350), "+120 → −350");
  assert.equal(evalChange(MATE_SCORE - 7, -50), "詰みあり（7手） → −50");
  assert.equal(evalChange(300, -(MATE_SCORE - 3)), "+300 → 詰まされる（3手）");
  assert.equal(evalChange(null, null), "");
  assert.equal(evalShort(null), "—");
  assert.equal(evalLabel(210), "+210");
  assert.equal(evalLabel(MATE_SCORE - 4), "詰みあり");
  assert.equal(evalDiff(-155, 85), -240);
  assert.equal(diffText(-240), "−240");
  assert.equal(diffText(0), "±0");
  assert.equal(evalDiff(MATE_SCORE - 3, 85), null); // 詰みが絡むときは差を出さない
  assert.equal(diffText(evalDiff(100, MATE_SCORE - 3)), "");
});

test("moveEvals: 指す前後の評価値を指した側から見た値で", () => {
  const evals = [{ score: 120 }, { score: 350 }, { score: null }];
  assert.deepEqual(moveEvals(evals, 0), { before: 120, after: -350 });
  assert.deepEqual(moveEvals(evals, 1), { before: 350, after: null });
  assert.deepEqual(moveEvals(evals, 5), { before: null, after: null });
});

test("詰みは言葉で", () => {
  assert.equal(evalParts(MATE_SCORE - 11).main, "詰みあり（あなたの勝ち・11手）");
  assert.equal(evalParts(-(MATE_SCORE - 7)).main, "詰まされる（7手）");
  assert.match(evalParts(-MATE_SCORE).main, /詰まされています/);
  assert.ok(evalParts(MATE_SCORE - 3).mate);
});

const start = parseSfen(START_SFEN);
const lines = [
  { multipv: 1, score: 85, pv: ["7g7f", "3c3d", "2g2f", "8c8d", "2f2e", "8d8e"] },
  { multipv: 2, score: 20, pv: ["2g2f", "8c8d"] },
  { multipv: 3, score: -60, pv: ["9i9h"] },
  { multipv: 4, score: -100, pv: ["1a1b"] }, // 合法でない手の行は出さない
];

test("候補の行: あなたが先手で先手番なら、評価値はそのまま", () => {
  const rows = candidateRows(start, lines, SENTE);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].text, "▲７六歩");
  assert.equal(rows[0].usi, "7g7f");
  assert.equal(rows[0].main, "+85");
  assert.equal(rows[0].diff, 0);
  assert.equal(rows[1].main, "+20");
  assert.equal(rows[1].diff, -65);
  assert.equal(rows[1].diffText, "−65");
  assert.equal(rows[0].loss, 0);
  assert.ok(rows[1].loss > 0 && rows[1].loss < rows[2].loss);
  assert.equal(rows[1].rank, 2);
  assert.equal(rows[0].pv.length, 6);
});

test("あなたが後手なら、先手番の候補の評価値は符号が逆になる", () => {
  const rows = candidateRows(start, lines, GOTE);
  assert.equal(rows[0].main, "−85");
  assert.equal(rows[1].diffText, "−65"); // 最善との差は手番側の値の差なので変わらない
  assert.ok(rows[0].rate < 0.5);
  assert.equal(rows[0].loss, 0); // 差は手番側の1位との差なので変わらない
});

test("本譜の手が候補の何番目か", () => {
  const rows = candidateRows(start, lines, SENTE);
  assert.equal(playedRank(rows, "2g2f"), 2);
  assert.equal(playedRank(rows, "5g5f"), null);
  assert.equal(playedRankText(2, "▲２六歩"), "本譜の手 ▲２六歩 は候補の2番目です");
  assert.equal(playedRankText(null, "▲５六歩"), "本譜の手 ▲５六歩 は候補外です");
});

test("読み筋の表示は先頭の手を除いて切る", () => {
  const rows = candidateRows(start, lines, SENTE);
  assert.equal(pvTail(rows[0], 3), "△３四歩 ▲２六歩 △８四歩 …");
  assert.equal(pvTail(rows[1], 3), "△８四歩");
});

test("同の判定に prevTo を使う", () => {
  let pos = start;
  pos = makeMove(pos, usiToMove(pos, "7g7f"));
  const m2 = usiToMove(pos, "3c3d");
  pos = makeMove(pos, m2);
  const rows = candidateRows(pos, [{ multipv: 1, score: 0, pv: ["2g2f"] }], SENTE, m2.to);
  assert.equal(rows[0].text, "▲２六歩");
});
