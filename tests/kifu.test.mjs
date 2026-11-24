// 対局の棋譜（KIF変換）と千日手判定のテスト
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLine, START_SFEN } from "../docs/js/engine/kif.js";
import { SENTE, GOTE } from "../docs/js/engine/shogi.js";
import { gameToKif, judgeRepetition, replay, resultText } from "../docs/js/game/kifu.js";

const movesOf = (texts) => parseLine(texts).map((x) => x.move);

test("KIF: ヘッダ・指手・同・成・打・終局行", () => {
  const rec = {
    startedAt: new Date(2026, 9, 18, 12, 34, 56).toISOString(), me: SENTE, level: 3, result: "win", reason: "resign",
    startSfen: START_SFEN, moves: movesOf(["▲7六歩", "△3四歩", "▲2二角成", "△同　銀", "▲5五角打"]),
  };
  const lines = gameToKif(rec).split("\n");
  assert.equal(lines[0], "# KIF version=2.0 encoding=UTF-8");
  assert.equal(lines[1], "開始日時：2026/10/18 12:34:56");
  assert.equal(lines[2], "手合割：平手");
  assert.equal(lines[3], "先手：あなた");
  assert.equal(lines[4], "後手：CPU(Lv3)");
  assert.equal(lines[5], "手数----指手---------消費時間--");
  assert.match(lines[6], /^ {3}1 ７六歩\(77\) +\( 0:00\/00:00:00\)$/);
  assert.match(lines[8], /^ {3}3 ２二角成\(88\) +\( 0:00\/00:00:00\)$/);
  assert.match(lines[9], /^ {3}4 同　銀\(31\) +\( 0:00\/00:00:00\)$/);
  assert.match(lines[10], /^ {3}5 ５五角打 +\( 0:00\/00:00:00\)$/);
  assert.match(lines[11], /^ {3}6 投了 +\( 0:00\/00:00:00\)$/);
  assert.equal(lines[12], "まで5手で先手の勝ち");
});

test("KIF: CPUが先手・負け・千日手の終局行", () => {
  const base = { startedAt: new Date(2026, 0, 2, 3, 4, 5).toISOString(), me: GOTE, level: 7, startSfen: START_SFEN, moves: movesOf(["▲7六歩"]) };
  const lose = gameToKif({ ...base, result: "lose", reason: "mate" }).split("\n");
  assert.equal(lose[3], "先手：CPU(Lv7)");
  assert.equal(lose[4], "後手：あなた");
  assert.match(lose[7], /^ {3}2 詰み/);
  assert.equal(lose[8], "まで1手で先手の勝ち");
  const draw = gameToKif({ ...base, result: "draw", reason: "repetition" }).split("\n");
  assert.equal(draw[8], "まで1手で千日手");
});

test("結果の文言", () => {
  assert.equal(resultText({ result: "win", reason: "resign" }), "CPUが投了。あなたの勝ち");
  assert.equal(resultText({ result: "lose", reason: "perpetual" }), "連続王手の千日手であなたの負け");
});

// 飛車が往復して4手で元の局面に戻る
const SHUFFLE = ["▲6八飛", "△4二飛", "▲2八飛", "△8二飛"];
function run(texts, times) {
  const moves = [];
  for (let i = 0; i < times; i++) moves.push(...movesOf(texts));
  return replay(START_SFEN, moves);
}
test("千日手: 同一局面4回で成立（3回目まではまだ）", () => {
  const all = run(SHUFFLE, 3);
  const keys = ["start", ...all.map((s) => s.key)];
  // 開始局面に当たる key を実際の局面から作る
  keys[0] = all[3].key;
  const checks = keys.map(() => false);
  assert.equal(keys[4], keys[0]);
  assert.equal(judgeRepetition(keys.slice(0, 9), checks.slice(0, 9)), null); // 3回目
  assert.deepEqual(judgeRepetition(keys, checks), { type: "draw" }); // 4回目（0,4,8,12手）
});

test("千日手: 王手をかけ続けた側が負け", () => {
  // 先手が毎回王手、後手は王手なし。同一局面は 0,4,8,12 手目
  const keys = [], checks = [];
  for (let j = 0; j <= 12; j++) { keys.push(j % 4 === 0 ? "A" : `x${j % 4}`); checks.push(j % 2 === 1); }
  assert.deepEqual(judgeRepetition(keys, checks, SENTE), { type: "perpetual", loser: SENTE });
  // 王手の順序が逆（後手が連続王手）
  const checks2 = checks.map((_, j) => j > 0 && j % 2 === 0);
  assert.deepEqual(judgeRepetition(keys, checks2, SENTE), { type: "perpetual", loser: GOTE });
});

test("千日手: 周期の中に王手でない手があれば連続王手ではない", () => {
  const keys = [], checks = [];
  for (let j = 0; j <= 12; j++) { keys.push(j % 4 === 0 ? "A" : `x${j % 4}`); checks.push(j % 2 === 1); }
  checks[9] = false;
  assert.deepEqual(judgeRepetition(keys, checks, SENTE), { type: "draw" });
});

test("replay: 王手の記録", () => {
  const steps = replay(START_SFEN, movesOf(["▲7六歩", "△3四歩"]));
  assert.equal(steps.length, 2);
  assert.equal(steps[0].kif, "▲７六歩");
  assert.equal(steps[1].check, false);
});
