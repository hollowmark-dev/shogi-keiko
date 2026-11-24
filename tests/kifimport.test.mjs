// 貼り付け棋譜（KIF / CSA / KI2）の読み取りのテスト
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseGameText } from "../docs/js/game/kifimport.js";
import { toSq, SENTE, GOTE, B, legalMoves, parseSfen, makeMove, sameMove } from "../docs/js/engine/shogi.js";
import { START_SFEN } from "../docs/js/engine/kif.js";

// 10手の棋譜（3手目に角成・4手目に同銀・5手目に角打・9手目に同角を含む）
const KIF_HEAD = [
  "開始日時：2026/10/20 21:03:11",
  "棋戦：将棋ウォーズ(10分切れ負け)",
  "手合割：平手",
  "先手：taro 3級",
  "後手：hanako 3級",
  "手数----指手---------消費時間--",
];
const KIF_MOVES = [
  "   1 ７六歩(77)   ( 0:01/00:00:01)",
  "   2 ３四歩(33)   ( 0:02/00:00:02)",
  "   3 ２二角成(88)   ( 0:03/00:00:03)",
  "   4 同　銀(31)   ( 0:04/00:00:04)",
  "   5 ５五角打   ( 0:05/00:00:05)",
  "   6 ４二玉(51)   ( 0:01/00:00:06)",
  "   7 ２六歩(27)   ( 0:02/00:00:07)",
  "   8 ４四歩(43)   ( 0:03/00:00:08)",
  "   9 同　角(55)   ( 0:04/00:00:09)",
  "  10 ３二玉(42)   ( 0:05/00:00:01)",
];
const KIF_MAIN = [...KIF_HEAD, ...KIF_MOVES, "  11 投了   ( 0:03/00:05:12)", "まで10手で後手の勝ち"].join("\n");

const CSA_MAIN = [
  "V2.2",
  "N+taro",
  "N-hanako",
  "$START_TIME:2026/10/20 21:03:11",
  "$EVENT:将棋ウォーズ(10分切れ負け)",
  "PI",
  "+",
  "+7776FU,T1",
  "-3334FU,T2",
  "+8822UM,T3",
  "-3122GI,T4",
  "+0055KA,T5",
  "-5142OU,T1",
  "+2726FU,T2",
  "-4344FU,T3",
  "+5544KA,T4",
  "-4232OU,T5",
  "%TORYO",
].join("\n");

const KI2_MAIN = [
  "先手：taro",
  "後手：hanako",
  "▲７六歩 △３四歩 ▲２二角成 △同　銀 ▲５五角打",
  "△４二玉 ▲２六歩 △４四歩 ▲同　角 △３二玉",
  "まで10手で後手の勝ち",
].join("\n");

// KIF の手（ヘッダと終局行を除く）の指し手だけを比較するため、結果の moves を返す
const movesOf = (text) => {
  const r = parseGameText(text);
  assert.equal(r.ok, true, r.error);
  return r.moves;
};

// KIF の「11 行目」を差し替えた棋譜を作る
const withEnd = (endLine, extra = []) =>
  [...KIF_HEAD, ...KIF_MOVES, endLine, ...extra].join("\n");

test("KIF: 形式・対局者・開始日時・棋戦・手の数", () => {
  const r = parseGameText(KIF_MAIN);
  assert.equal(r.ok, true, r.error);
  assert.equal(r.format, "kif");
  assert.equal(r.startSfen, START_SFEN);
  assert.equal(r.moves.length, 10);
  assert.deepEqual(r.players, { sente: "taro", gote: "hanako" });
  assert.equal(r.startedAt, "2026-10-20T21:03:11+09:00");
  assert.equal(r.event, "将棋ウォーズ(10分切れ負け)");
});

test("KIF: 角成・同銀・打ちの手が正しい内部形式になる", () => {
  const moves = movesOf(KIF_MAIN);
  assert.equal(moves[2].promote, true);
  assert.equal(moves[2].from, toSq(8, 8));
  assert.equal(moves[2].to, toSq(2, 2));
  assert.equal(moves[3].from, toSq(3, 1));
  assert.equal(moves[3].to, toSq(2, 2));
  assert.equal(moves[4].drop, B);
  assert.equal(moves[4].to, toSq(5, 5));
});

test("KIF: 投了で手番側が負け・まで行の勝者を優先", () => {
  const r = parseGameText(KIF_MAIN);
  assert.equal(r.reason, "resign");
  assert.equal(r.winner, GOTE);
  // まで行が「先手の勝ち」なら、投了の判定より行を優先する
  const conflict = parseGameText(withEnd("  11 投了", ["まで10手で先手の勝ち"]));
  assert.equal(conflict.winner, SENTE);
});

test("KIF: 切れ負け・詰み・千日手・反則・中断・終局なし", () => {
  const timeout = parseGameText(withEnd("  11 切れ負け   ( 0:00/00:10:00)"));
  assert.deepEqual([timeout.reason, timeout.winner], ["timeout", GOTE]);

  const mate = parseGameText(withEnd("  11 詰み"));
  assert.deepEqual([mate.reason, mate.winner], ["mate", GOTE]);

  const rep = parseGameText(withEnd("  11 千日手"));
  assert.deepEqual([rep.reason, rep.winner], ["repetition", null]);

  const foul = parseGameText(withEnd("  11 反則負け"));
  assert.deepEqual([foul.reason, foul.winner], ["illegal", GOTE]);

  const abort = parseGameText(withEnd("  11 中断"));
  assert.deepEqual([abort.reason, abort.winner], ["abort", null]);

  const none = parseGameText([...KIF_HEAD, ...KIF_MOVES].join("\n"));
  assert.deepEqual([none.reason, none.winner], ["unknown", null]);
});

test("KIF: 「変化：」以降と * & 行と空行は読まない", () => {
  const text = withEnd("  11 投了", [
    "",
    "*これはコメント",
    "&これもコメント",
    "変化：3手",
    "   3 ４八銀(39)",
    "   4 ２二玉(51)",
  ]);
  const r = parseGameText(text);
  assert.equal(r.ok, true, r.error);
  assert.equal(r.moves.length, 10);
  assert.equal(r.winner, GOTE);
});

test("KIF: 平手以外は ok:false", () => {
  const r = parseGameText(KIF_MAIN.replace("手合割：平手", "手合割：角落ち"));
  assert.equal(r.ok, false);
  assert.match(r.error, /平手以外/);
});

test("KIF: 途中の非合法手は何手目かを含むエラー", () => {
  const bad = [...KIF_HEAD, "   1 ７六歩(77)", "   2 ２五歩(23)   ( 0:02/00:00:02)"].join("\n");
  const r = parseGameText(bad);
  assert.equal(r.ok, false);
  assert.match(r.error, /2手目/);
});

test("CSA: 同じ棋譜が KIF と同じ moves になる（1行に複数手・1行1手の両方）", () => {
  const kifMoves = movesOf(KIF_MAIN);
  const one = parseGameText(CSA_MAIN);
  assert.equal(one.ok, true, one.error);
  assert.equal(one.format, "csa");
  assert.deepStrictEqual(one.moves, kifMoves);
  assert.equal(one.reason, "resign");
  assert.equal(one.winner, GOTE);
  assert.deepEqual(one.players, { sente: "taro", gote: "hanako" });
  assert.equal(one.startedAt, "2026-10-20T21:03:11+09:00");

  // 1行1手の書き方（符号・時間行を含む）
  const lines = CSA_MAIN.replace("+7776FU,T1", "+7776FU\nT1").replace("+8822UM,T3", "+8822UM\nT3");
  const split = parseGameText(lines);
  assert.equal(split.ok, true, split.error);
  assert.deepStrictEqual(split.moves, kifMoves);
});

test("CSA: 終局の語と勝者", () => {
  const timeout = parseGameText(CSA_MAIN.replace("%TORYO", "%TIME_UP"));
  assert.deepEqual([timeout.reason, timeout.winner], ["timeout", GOTE]);
  const mate = parseGameText(CSA_MAIN.replace("%TORYO", "%TSUMI"));
  assert.deepEqual([mate.reason, mate.winner], ["mate", GOTE]);
  const rep = parseGameText(CSA_MAIN.replace("%TORYO", "%SENNICHITE"));
  assert.deepEqual([rep.reason, rep.winner], ["repetition", null]);
});

test("CSA: 平手以外の初期配置は ok:false", () => {
  const r = parseGameText(CSA_MAIN.replace("PI\n", "PI82HI22KA\n"));
  assert.equal(r.ok, false);
});

test("KI2: 同じ棋譜が KIF と同じ moves になる", () => {
  const kifMoves = movesOf(KIF_MAIN);
  const r = parseGameText(KI2_MAIN);
  assert.equal(r.ok, true, r.error);
  assert.equal(r.format, "ki2");
  assert.deepStrictEqual(r.moves, kifMoves);
  assert.equal(r.winner, GOTE);
  assert.equal(r.reason, "unknown");
  assert.deepEqual(r.players, { sente: "taro", gote: "hanako" });
});

test("KI2: 投了の語で終局を読む", () => {
  const r = parseGameText(KI2_MAIN.replace("まで10手で後手の勝ち", "▲投了"));
  assert.equal(r.ok, true, r.error);
  assert.deepEqual([r.reason, r.winner], ["resign", GOTE]);
});

test("全角空白・\\r\\n・BOM を吸収する", () => {
  const messy = "﻿" + KIF_MAIN.replace(/\n/g, "\r\n").replace("先手：taro", "先手：　taro　");
  const r = parseGameText(messy);
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(r.players.sente, "taro");
  assert.deepStrictEqual(r.moves, movesOf(KIF_MAIN));
  assert.equal(r.winner, GOTE);
});

test("形式が判定できないテキストは ok:false", () => {
  const r = parseGameText("これは棋譜ではありません");
  assert.equal(r.ok, false);
  assert.equal(typeof r.error, "string");
});

test("読んだ moves は実際に最後まで指せる（局面の整合）", () => {
  const moves = movesOf(KIF_MAIN);
  let pos = parseSfen(START_SFEN);
  for (const m of moves) {
    assert.ok(legalMoves(pos).some((x) => sameMove(x, m)));
    pos = makeMove(pos, m);
  }
});

// ---- 表記ゆれ ----
const baseMoves = movesOf(KIF_MAIN);
const kifWith = (head, moves) => [...head, "手数----指手---------消費時間--", ...moves, "  11 投了   ( 0:03/00:05:12)", "まで10手で後手の勝ち"].join("\n");
const sameAsBase = (text) => {
  const r = parseGameText(text);
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(r.moves, baseMoves);
  return r;
};
const TIME_RE = /\(\s*\d+:\d+\/.*\)/;

test("KIF表記ゆれ: 変化ありの「+」・全角括弧・手のあとのコメント", () => {
  sameAsBase(kifWith([], KIF_MOVES.map((l) => l + "+")));
  sameAsBase(kifWith([], KIF_MOVES.map((l) => l.replace(/\((\d\d)\)/, "（$1）"))));
  sameAsBase(kifWith([], KIF_MOVES.map((l) => `${l} *ここが分岐`)));
  sameAsBase(kifWith([], KIF_MOVES.map((l) => l.replace(/\s+\(.*$/, "") + "+"))); // 時間なし＋「+」
  sameAsBase(kifWith([], KIF_MOVES.map((l) => l.replace(/\((\d\d)\)\s+\(.*$/, "($1)+")))); // 「(77)+」
});

test("KIF表記ゆれ: 消費時間の空白入り・秒だけ・1時間以上", () => {
  sameAsBase(kifWith([], KIF_MOVES.map((l) => l.replace(TIME_RE, "( 0:01/ 0:00:01)"))));
  sameAsBase(kifWith([], KIF_MOVES.map((l) => l.replace(TIME_RE, "( 5)"))));
  sameAsBase(kifWith([], KIF_MOVES.map((l) => l.replace(TIME_RE, "( 1:23/ 1:02:03)"))));
  sameAsBase(kifWith([], KIF_MOVES.map((l) => l.replace(TIME_RE, "(0:01)"))));
  // 移動元の2桁と時間の2桁が並んでも取り違えない
  sameAsBase(kifWith([], KIF_MOVES.map((l) => l.replace(TIME_RE, "(12)"))));
});

test("KIF表記ゆれ: 開始日時のハイフン区切り・曜日つき", () => {
  const dt = (v) => parseGameText(kifWith([`開始日時：${v}`], KIF_MOVES)).startedAt;
  assert.equal(dt("2026-10-20 21:03:11"), "2026-10-20T21:03:11+09:00");
  assert.equal(dt("2026/10/20(火) 21:03:11"), "2026-10-20T21:03:11+09:00");
  assert.equal(dt("2026/10/20（火）21:03"), "2026-10-20T21:03:00+09:00");
  assert.equal(dt("2026年10月20日 21:03:11"), "2026-10-20T21:03:11+09:00");
  assert.equal(dt("2026/13/20 21:03:11"), null);
});

test("KIF表記ゆれ: 下手/上手・名前の段級が空白なし・未知のヘッダ", () => {
  const r = sameAsBase(kifWith(["先手の囲い：矢倉", "後手の戦型：振り飛車　投了図", "下手：taro3級", "上手：hanako 二段", "手合割：平手"], KIF_MOVES));
  assert.deepEqual(r.players, { sente: "taro", gote: "hanako" });
  assert.deepEqual(parseGameText(kifWith(["先手：taro初段", "後手：go5"], KIF_MOVES)).players, { sente: "taro", gote: "go5" });
  assert.deepEqual(parseGameText(kifWith(["先手：taro(3級)", "後手：段"], KIF_MOVES)).players, { sente: "taro", gote: "段" });
});

test("KIF表記ゆれ: 手数行が全角数字", () => {
  const full = KIF_MOVES.map((l) => l.replace(/^\s*(\d+)/, (_, n) => String(n).replace(/\d/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0))));
  sameAsBase(kifWith([], full));
});

test("読めない手のエラーに元の行が入る", () => {
  const bad = KIF_MOVES.slice();
  bad[2] = "   3 ９九銀(11)   ( 0:03/00:00:03)";
  const r = parseGameText(kifWith([], bad));
  assert.equal(r.ok, false);
  assert.ok(r.error.includes("3手目"), r.error);
  assert.ok(r.error.includes("元の行: 3 ９九銀(11)"), r.error);
});
