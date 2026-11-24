// 定跡の練習モード（joseki.js: linesFollowing・josekiDeviation・bookMove・deviationText）のテスト
// 自分は後手（四間飛車）、CPUは先手（居飛車）。docs/data/joseki.json の手順を使う
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { flattenLines, linesFollowing, josekiDeviation, bookMove, deviationText, ME } from "../docs/js/game/joseki.js";
import { parseSfen, legalMoves, makeMove, sameMove, GOTE } from "../docs/js/engine/shogi.js";
import { START_SFEN } from "../docs/js/engine/kif.js";

const data = JSON.parse(readFileSync(new URL("../docs/data/joseki.json", import.meta.url), "utf8"));
const lines = flattenLines(data);
const kumi1 = lines.find((l) => l.id === "kumi-1");

// 手順の頭から局面を作る（指し手は内部形式）
function positionAfter(moves) {
  let pos = parseSfen(START_SFEN);
  for (const m of moves) pos = makeMove(pos, m);
  return pos;
}
// 局面の合法手のうち、定跡のどの手順とも同じ手にならないもの（その手で定跡を外れる）
function offBookMove(prefix) {
  const pos = positionAfter(prefix);
  const next = prefix.length;
  return legalMoves(pos).find((m) => !lines.some((l) => l.moves.length > next && linesFollowing(lines, [...prefix, m]).length));
}

test("前提: 自分は後手、データには手順が複数ある", () => {
  assert.equal(ME, GOTE);
  assert.ok(lines.length >= 3);
  assert.ok(kumi1 && kumi1.moves.length >= 6);
});

test("linesFollowing: 頭が一致する手順だけを返す。空の列は全部、外れた手は空", () => {
  assert.equal(linesFollowing(lines, []).length, lines.length);
  const head = kumi1.moves.slice(0, 2);
  const follow = linesFollowing(lines, head);
  assert.ok(follow.some((l) => l.id === kumi1.id));
  assert.ok(follow.every((l) => l.moves.length >= 2 && sameMove(l.moves[0], head[0]) && sameMove(l.moves[1], head[1])));
  const off = offBookMove([]);
  assert.deepEqual(linesFollowing(lines, [off]).length, 0);
});

test("定跡どおりに指した場合: 途中は in、手順を指し終えたら end", () => {
  for (let n = 1; n <= kumi1.moves.length; n++) {
    const dev = josekiDeviation(lines, kumi1.moves.slice(0, n));
    assert.equal(dev.status, "in", `${n}手目まで`);
    assert.equal(dev.ply, n);
  }
  // 最長の手順を最後まで指すと、もう続く手順は無い
  const longest = lines.reduce((a, b) => (b.moves.length > a.moves.length ? b : a));
  const done = josekiDeviation(lines, longest.moves);
  assert.equal(done.status, "end");
  assert.equal(done.ply, longest.moves.length);
  assert.equal(deviationText(done), null);
});

test("定跡が尽きたあとに指すと end（外れにはしない）", () => {
  const longest = lines.reduce((a, b) => (b.moves.length > a.moves.length ? b : a));
  const extra = offBookMove(longest.moves) ?? legalMoves(positionAfter(longest.moves))[0];
  const dev = josekiDeviation(lines, [...longest.moves, extra]);
  assert.equal(dev.status, "end");
  assert.equal(dev.ply, longest.moves.length);
});

test("自分（後手）が外れた: status は me・手数は偶数（後手の手）・定跡の候補を挙げる", () => {
  const head = kumi1.moves.slice(0, 1); // 先手の1手目のあと、後手が指す
  const pos = positionAfter(head);
  const live = linesFollowing(lines, head).filter((l) => l.moves.length > 1);
  const off = legalMoves(pos).find((m) => !live.some((l) => sameMove(l.moves[1], m)));
  assert.ok(off, "定跡にない後手の手がある");
  const dev = josekiDeviation(lines, [...head, off]);
  assert.equal(dev.status, "me");
  assert.equal(dev.ply, 2);
  assert.ok(dev.lineId);
  assert.deepEqual(new Set(dev.expected), new Set(live.map((l) => l.kif[1])));
  assert.equal(deviationText(dev).startsWith("2手目で定跡を外れました（定跡: "), true);
});

test("CPU（先手）が外れた: status は cpu・自分の外れは記録しない", () => {
  const off = offBookMove([]);
  const dev = josekiDeviation(lines, [off]);
  assert.equal(dev.status, "cpu");
  assert.equal(dev.ply, 1);
  assert.equal(deviationText(dev), null);
  // 途中（3手目の先手）で外れた場合
  const head = kumi1.moves.slice(0, 2);
  const off3 = offBookMove(head);
  const dev3 = josekiDeviation(lines, [...head, off3]);
  assert.equal(dev3.status, "cpu");
  assert.equal(dev3.ply, 3);
});

test("josekiDeviation: 外れた手の後ろは見ない（最初の外れを返す）", () => {
  const head = kumi1.moves.slice(0, 1);
  const pos = positionAfter(head);
  const live = linesFollowing(lines, head).filter((l) => l.moves.length > 1);
  const off = legalMoves(pos).find((m) => !live.some((l) => sameMove(l.moves[1], m)));
  const dev = josekiDeviation(lines, [...head, off, kumi1.moves[2], kumi1.moves[3]]);
  assert.equal(dev.status, "me");
  assert.equal(dev.ply, 2);
});

test("deviationText: 候補が1つなら「など」なし、null や me 以外は null", () => {
  assert.equal(deviationText(null), null);
  assert.equal(deviationText({ status: "in", ply: 3 }), null);
  assert.equal(deviationText({ status: "cpu", ply: 3, expected: ["▲７六歩"] }), null);
  assert.equal(deviationText({ status: "me", ply: 4, expected: ["△４四歩"] }), "4手目で定跡を外れました（定跡: △４四歩）");
  assert.equal(deviationText({ status: "me", ply: 6, expected: ["△３二金", "△４二玉"] }), "6手目で定跡を外れました（定跡: △３二金 など）");
});

test("bookMove: 続く手順の次の手を返す。候補の選び方は rand で決まる", () => {
  const seq = kumi1.moves.slice(0, 1);
  const cands = linesFollowing(lines, seq).filter((l) => l.moves.length > 1).map((l) => l.moves[1]);
  const first = bookMove(lines, seq, () => 0);
  const last = bookMove(lines, seq, () => 0.999999);
  assert.ok(cands.some((m) => sameMove(m, first)));
  assert.ok(cands.some((m) => sameMove(m, last)));
  assert.ok(cands.some((m) => sameMove(m, bookMove(lines, seq))));
});

test("bookMove: 定跡が尽きた・外れた手のあとは null（エンジンに任せる）", () => {
  const longest = lines.reduce((a, b) => (b.moves.length > a.moves.length ? b : a));
  assert.equal(bookMove(lines, longest.moves), null);
  assert.equal(bookMove(lines, [{ from: 0, to: 0 }]), null);
});

test("bookMove: 最初の一手は定跡の一手目のどれか（先手の初手）", () => {
  const m = bookMove(lines, []);
  assert.ok(lines.some((l) => sameMove(l.moves[0], m)));
});

test("練習モードの対象: 自分の手番と同じ側（side）の手順だけ", async () => {
  const { linesForColor, meOf } = await import("../docs/js/game/joseki.js");
  const { SENTE } = await import("../docs/js/engine/shogi.js");
  // 先手の章を仮に足す（本線と同じ手順を先手側として）
  const fake = { ...kumi1, id: "fake-sente-1", side: "sente", chapter: { key: "fake" } };
  const all = [...lines, fake];
  assert.equal(meOf(kumi1), GOTE);
  assert.equal(meOf(fake), SENTE);
  const mine = linesForColor(all, ME);
  assert.equal(mine.length, lines.length);
  assert.ok(!mine.includes(fake));
  assert.deepEqual(linesForColor(all, SENTE), [fake]);
  // 先手の手順しか無ければ、後手の練習では定跡の対象なし
  assert.equal(bookMove(linesForColor([fake], ME), []), null);
  assert.equal(josekiDeviation(linesForColor([fake], ME), kumi1.moves.slice(0, 3), ME).status, "end");
  // 今ある手順だけなら、絞り込んでも結果は同じ
  assert.deepEqual(josekiDeviation(linesForColor(lines, ME), kumi1.moves.slice(0, 4), ME), josekiDeviation(lines, kumi1.moves.slice(0, 4), ME));
});
