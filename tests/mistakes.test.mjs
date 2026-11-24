// 悪手ドリルの問題登録・出題の組み立てのテスト
import { test } from "node:test";
import assert from "node:assert/strict";
import { START_SFEN } from "../docs/js/engine/kif.js";
import { parseSfen, makeMove, SENTE, GOTE } from "../docs/js/engine/shogi.js";
import { usiToMove, moveToUsi } from "../docs/js/engine/usi.js";
import { MATE_SCORE } from "../docs/js/engine/usi-session.js";
import {
  extractMistakes, addMistakes, registerGames, buildMistakeSession, mistakeDueCount, MISTAKE_LIMIT,
} from "../docs/js/game/mistakes.js";

const USIS = ["7g7f", "3c3d", "2g2f", "8c8d", "2f2e", "8d8e"]; // 6手: 先手3手・後手3手

function movesOf(usis) {
  let pos = parseSfen(START_SFEN);
  return usis.map((u) => {
    const m = usiToMove(pos, u);
    assert.ok(m && typeof m === "object", u);
    pos = makeMove(pos, m);
    return m;
  });
}

// 評価値の配列（i手目を指す前の、手番側から見た評価値）から対局記録を作る。best は各手 "9i9h" など適当でよい
function recWith(id, me, scores, bests) {
  const moves = movesOf(USIS);
  return {
    id, me, startedAt: "2026-10-18T03:00:00.000Z", startSfen: START_SFEN, moves,
    analysis: { v: 1, nodes: 1, at: "x", evals: scores.map((score, i) => ({ score, best: bests?.[i] ?? "1g1f" })) },
  };
}

// 先手視点で: 0手目 0 → 先手が7六歩で評価 -1000（相手番で+1000 のとき自分は -1000 …）
// evals[i].score は i手目を指す前の手番側の値。先手の手(i=0,2,4)と後手の手(i=1,3,5)
//   i=0 (先手) score 0     → 次(後手番) +1200 → 先手の勝率は大きく下がる = 大悪手
//   i=1 (後手) score 1200  → 次(先手番) -1200 → 後手は落ちない
//   i=2 (先手) score -1200 → 次(後手番) +1000 → 先手はほぼ落ちない
//   i=3 (後手) score 1000  → 次(先手番) -200  → 後手の勝率 0.84→0.58 …後手の悪手
//   i=4 (先手) score 200   → 次(後手番) +500  → 先手 0.58→0.30 …落ち幅0.28 = 悪手
//   i=5 (後手) score 500, i=6 (終局図) score -500
const SCORES = [0, 1200, -1200, 1000, 200, 500, -500];

test("先手番: 自分の悪手・大悪手だけが問題になる（相手の悪手と疑問手は入らない）", () => {
  const rec = recWith("g1", SENTE, SCORES);
  const list = extractMistakes(rec, "2026-10-19T00:00:00.000Z");
  assert.deepEqual(list.map((p) => [p.ply, p.grade]), [[1, "大悪手"], [5, "悪手"]]);
  assert.equal(list[0].id, "g1-1");
  assert.equal(list[0].gameId, "g1");
  assert.equal(list[0].sfen, START_SFEN.split(" ").slice(0, 3).join(" "));
  assert.equal(list[0].best, "1g1f");
  assert.equal(list[0].played, "7g7f");
  assert.equal(list[0].me, SENTE);
  assert.equal(list[0].createdAt, "2026-10-19T00:00:00.000Z");
  assert.ok(list[0].loss >= 0.3);
});

test("問題に、指す前後の評価値（あなたから見た値）が入る", () => {
  const list = extractMistakes(recWith("g1b", SENTE, SCORES));
  assert.deepEqual(list.map((p) => [p.evBefore, p.evAfter]), [[0, -1200], [200, -500]]);
});

test("後手番: 後手の手だけが問題になり、sfen の手番は後手", () => {
  const rec = recWith("g2", GOTE, SCORES);
  const list = extractMistakes(rec);
  assert.deepEqual(list.map((p) => p.ply), [4]);
  assert.equal(list[0].sfen.split(" ")[1], "w");
  assert.equal(parseSfen(list[0].sfen).turn, GOTE);
  assert.equal(list[0].me, GOTE);
  assert.equal(list[0].played, moveToUsi(rec.moves[3]));
});

test("最善手と同じ手・最善手が無い手・未解析の対局は問題にならない", () => {
  const rec = recWith("g3", SENTE, SCORES, ["7g7f"]); // 1手目は最善手と同じ
  assert.deepEqual(extractMistakes(rec).map((p) => p.ply), [5]);
  const noBest = recWith("g4", SENTE, SCORES);
  noBest.analysis.evals[0].best = null;
  assert.deepEqual(extractMistakes(noBest).map((p) => p.ply), [5]);
  const raw = recWith("g5", SENTE, SCORES);
  delete raw.analysis;
  assert.deepEqual(extractMistakes(raw), []);
});

test("addMistakes: id で重複させない", () => {
  const items = extractMistakes(recWith("g1", SENTE, SCORES));
  const a = addMistakes([], items);
  assert.equal(a.added, 2);
  const b = addMistakes(a.list, items);
  assert.equal(b.added, 0);
  assert.equal(b.list.length, 2);
});

test("addMistakes: 上限200を超えたら古いものから消す", () => {
  const mk = (n) => ({ id: `x-${n}`, loss: 0.4 });
  const first = addMistakes([], Array.from({ length: 195 }, (_, i) => mk(i)));
  const r = addMistakes(first.list, Array.from({ length: 10 }, (_, i) => mk(1000 + i)));
  assert.equal(r.list.length, MISTAKE_LIMIT);
  assert.equal(r.list[0].id, "x-5");
  assert.equal(r.list.at(-1).id, "x-1009");
});

test("registerGames: 解析済みで未登録の対局だけを古い順に拾い、再実行しても増えない", () => {
  const newer = recWith("new", SENTE, SCORES);
  const older = recWith("old", SENTE, SCORES);
  const unanalyzed = recWith("raw", SENTE, SCORES);
  delete unanalyzed.analysis;
  const r1 = registerGames([], [], [newer, unanalyzed, older]); // 新しい順
  assert.equal(r1.added, 4);
  assert.deepEqual(r1.list.map((p) => p.gameId), ["old", "old", "new", "new"]);
  assert.deepEqual(r1.seen.sort(), ["new", "old"]);
  const r2 = registerGames(r1.list, r1.seen, [newer, unanalyzed, older]);
  assert.equal(r2.added, 0);
  // 登録済みの対局は、問題が上限で消えていても拾い直さない
  const r3 = registerGames([], r1.seen, [newer, older]);
  assert.equal(r3.list.length, 0);
});

test("buildMistakeSession: 期限の来たものが先、新しい問題は1日3問・合計5問まで", () => {
  const list = Array.from({ length: 10 }, (_, i) => ({ id: `p${i}`, loss: 0.3 + i / 100 }));
  // 新しいだけ: 落ち幅の大きい順に3問
  assert.deepEqual(buildMistakeSession(list, {}, 100), ["p9", "p8", "p7"]);
  assert.equal(mistakeDueCount(list, {}, 100), 3);
  // 復習が2問来ている: 復習2＋新規3
  const prog = { p0: { box: 1, due: 99 }, p1: { box: 1, due: 100 } };
  const ids = buildMistakeSession(list, prog, 100);
  assert.deepEqual(ids, ["p0", "p1", "p9", "p8", "p7"]);
  // 今日すでに新規を3問出した: 新規は出ない
  const done = { p9: { box: 1, due: 101, first: 100 }, p8: { box: 1, due: 101, first: 100 }, p7: { box: 1, due: 101, first: 100 } };
  assert.deepEqual(buildMistakeSession(list, done, 100), []);
  assert.equal(mistakeDueCount(list, done, 100), 0);
  // 復習が6問来ていれば5問まで
  const many = Object.fromEntries(list.slice(0, 6).map((p, i) => [p.id, { box: 1, due: 90 + i }]));
  assert.equal(buildMistakeSession(list, many, 100).length, 5);
});

import { replaceGameMistakes, pruneProgress, MASTERED_BOX } from "../docs/js/game/mistakes.js";
import { validAnalysis } from "../docs/js/game/analysis.js";

test("validAnalysis: evals の長さが 手数+1 のときだけ解析済み", () => {
  const rec = recWith("v1", SENTE, SCORES);
  assert.ok(validAnalysis(rec));
  assert.ok(!validAnalysis({ ...rec, analysis: { ...rec.analysis, evals: rec.analysis.evals.slice(1) } }));
  assert.ok(!validAnalysis({ ...rec, analysis: { ...rec.analysis, v: 2 } }));
  assert.ok(!validAnalysis({ ...rec, analysis: undefined }));
  assert.ok(!validAnalysis(null));
});

test("registerGames: 壊れた記録があっても落ちず、その記録も済みに入る", () => {
  const good = recWith("ok", SENTE, SCORES);
  const broken = { id: "bad", me: SENTE, startSfen: "xx", moves: good.moves, analysis: good.analysis }; // 開始局面が壊れている
  const r = registerGames([], [], [good, null, broken, { id: "noan" }]);
  assert.equal(r.added, 2);
  assert.ok(r.seen.includes("bad") && r.seen.includes("ok"));
});

test("replaceGameMistakes: 新しい解析で差し替える。進み具合は同じ id なら残り、悪手でなくなった問題は消える", () => {
  const rec = recWith("g1", SENTE, SCORES);
  const first = addMistakes([], extractMistakes(rec, "2026-10-19T00:00:00.000Z")).list; // g1-1, g1-5
  const other = { id: "z-1", gameId: "z", loss: 0.4 };
  const list = [other, ...first];
  const progress = { "g1-1": { box: 2, due: 5 }, "g1-5": { box: 1, due: 3 }, "z-1": { box: 1, due: 1 } };
  // 再解析で 1手目は悪手のまま、5手目は悪手でなくなった
  const again = recWith("g1", SENTE, [0, 1200, -1200, 1000, 200, -200, 200]);
  const r = replaceGameMistakes(list, progress, again, "2026-10-25T00:00:00.000Z");
  assert.deepEqual(r.list.map((p) => p.id).sort(), ["g1-1", "z-1"]);
  assert.equal(r.list.find((p) => p.id === "g1-1").createdAt, "2026-10-19T00:00:00.000Z");
  assert.deepEqual(Object.keys(r.progress).sort(), ["g1-1", "z-1"]);
  assert.equal(r.progress["g1-1"].box, 2);
  assert.equal(r.found, 1);
  assert.equal(r.removed, 1);
  assert.equal(r.added, 0);
  // 未解析の記録では何も変わらない
  const raw = { ...again, analysis: undefined };
  assert.equal(replaceGameMistakes(list, progress, raw).list, list);
});

test("addMistakes: 上限を超えたら、定着した（box が高い）問題から先に消す", () => {
  const mk = (id) => ({ id, gameId: "g", loss: 0.3 });
  const list = [mk("a"), mk("b"), mk("c"), mk("d")];
  const progress = { a: { box: 1 }, b: { box: MASTERED_BOX }, c: { box: MASTERED_BOX + 1 } };
  const r = addMistakes(list, [mk("e"), mk("f")], 4, progress);
  assert.deepEqual(r.list.map((p) => p.id), ["a", "d", "e", "f"]); // c と b が先に消える
  // progress が無いときは古いものから
  assert.deepEqual(addMistakes(list, [mk("e")], 4).list.map((p) => p.id), ["b", "c", "d", "e"]);
  // 定着したものが足りなければ、残りは古いものから
  assert.deepEqual(addMistakes(list, [mk("e"), mk("f"), mk("g")], 4, { b: { box: 9 } }).list.map((p) => p.id), ["d", "e", "f", "g"]);
  assert.deepEqual(pruneProgress({ a: 1, x: 2 }, list), { a: 1 });
});

// ---- 悪手の理由・出題の優先・ドリルの判定 ----
import { gameDrillIds, isAltCorrect, gradeMistake } from "../docs/js/game/mistakes.js";
import { INTERVALS } from "../docs/js/game/srs.js";

test("extractMistakes: 読み筋があれば reason / kind / pv を保存する。無い古い解析には付かない", () => {
  const rec = recWith("r1", SENTE, SCORES);
  assert.equal(extractMistakes(rec)[0].reason, undefined);
  assert.equal(extractMistakes(rec)[0].kind, undefined);
  rec.analysis.evals[0].pv = ["2g2f", "8c8d"];
  rec.analysis.evals[1].pv = ["8c8d"]; // 7六歩のあと、相手の狙い
  const p = extractMistakes(rec)[0];
  assert.equal(p.kind, "other");
  assert.equal(p.reason, "相手の狙いは △８四歩 です");
  assert.deepEqual(p.pv, ["2g2f", "8c8d"]);
  // 詰み逃し（指す前に詰みがある）
  const rec2 = recWith("r2", SENTE, SCORES);
  rec2.analysis.evals[0].score = MATE_SCORE - 7;
  const q = extractMistakes(rec2).find((x) => x.ply === 1);
  assert.equal(q.kind, "mate-missed");
  assert.equal(q.reason, "ここで7手詰がありました");
});

test("buildMistakeSession: gameId の問題を先に出し、1日の新規上限を超えてもよい", () => {
  const list = [
    ...Array.from({ length: 4 }, (_, i) => ({ id: `a${i}`, gameId: "A", loss: 0.3 + i / 100 })),
    ...Array.from({ length: 4 }, (_, i) => ({ id: `b${i}`, gameId: "B", loss: 0.5 + i / 100 })),
  ];
  // 通常なら落ち幅の大きい B から3問
  assert.deepEqual(buildMistakeSession(list, {}, 100), ["b3", "b2", "b1"]);
  // A を指定: A の4問が先（新規上限3問を超える）、残り枠に通常の新規
  const ids = buildMistakeSession(list, {}, 100, undefined, undefined, { gameId: "A" });
  assert.deepEqual(ids.slice(0, 4), ["a3", "a2", "a1", "a0"]);
  assert.equal(ids.length, 5);
  assert.equal(new Set(ids).size, ids.length);
  // 期限前の問題は A でも出さない
  const prog = { a3: { box: 2, due: 103, first: 99 } };
  assert.deepEqual(gameDrillIds(list, prog, "A", 100), ["a2", "a1", "a0"]);
  // 今日すでに新規3問を出していても、A は出る
  const done = { b0: { box: 1, due: 101, first: 100 }, b1: { box: 1, due: 101, first: 100 }, b2: { box: 1, due: 101, first: 100 } };
  assert.deepEqual(buildMistakeSession(list, done, 100, undefined, undefined, { gameId: "A" }), ["a3", "a2", "a1", "a0"]);
});

test("isAltCorrect: 勝率の差5%以内かつ評価値の差150cp以内のときだけ「それも正解」", () => {
  assert.equal(isAltCorrect({ rate: 0.6, cp: 100 }, { rate: 0.58, cp: 0 }), true);
  assert.equal(isAltCorrect({ rate: 0.6, cp: 100 }, { rate: 0.58, cp: -100 }), false); // cp 差 200
  assert.equal(isAltCorrect({ rate: 0.6, cp: 100 }, { rate: 0.54, cp: 90 }), false);   // 勝率差 6%
  // 大差の局面: 勝率はほとんど動かないが、600cp 悪い手は正解にしない
  assert.equal(isAltCorrect({ rate: 0.99, cp: 2000 }, { rate: 0.97, cp: 1400 }), false);
  assert.equal(isAltCorrect({ rate: 0.6, cp: 100 }, { rate: 0.7, cp: 300 }), true); // 最善より良く読めた
  assert.equal(isAltCorrect(null, { rate: 0.6, cp: 0 }), false);
  assert.equal(isAltCorrect({ rate: 0.6, cp: 0 }, { rate: null, cp: 0 }), false);
});

test("gradeMistake: ヒントあり正解は正解として数えるが、箱は上げない", () => {
  const prev = { box: 3, due: 90, correct: 2, wrong: 1 };
  const ok = gradeMistake(prev, "correct", 100);
  assert.equal(ok.box, 4);
  const hint = gradeMistake(prev, "hint", 100);
  assert.equal(hint.box, 3);
  assert.equal(hint.correct, 3);
  assert.equal(hint.due, 100 + INTERVALS[3]);
  assert.equal(gradeMistake(undefined, "hint", 100).box, 1); // 新しい問題は箱1
  const ng = gradeMistake(prev, "wrong", 100);
  assert.equal(ng.box, 1);
  assert.equal(ng.wrong, 2);
  assert.equal(ng.due, 101);
});
