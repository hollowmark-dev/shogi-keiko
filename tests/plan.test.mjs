// plan.js: 「次はこれ」の選び方・取り込みの今日判定・経過時間の集計
import { test } from "node:test";
import assert from "node:assert/strict";
import { MENU, nextMenuIndex, isPlayedOn, markGameDone, touchDay, markDone, isDone, thinkTotal, formatClock, myMoveCount, avgThinkSeconds } from "../docs/js/game/plan.js";

test("nextMenuIndex: 未完了の最初の行。全部終わりなら -1", () => {
  const done = (keys) => (m) => keys.includes(m.key);
  assert.equal(nextMenuIndex(MENU, done([])), 0);
  assert.equal(nextMenuIndex(MENU, done(["tsume"])), 1);
  assert.equal(nextMenuIndex(MENU, done(["tsume", "game"])), 1); // 飛ばした行が先
  assert.equal(nextMenuIndex(MENU, done(["tsume", "kata", "game"])), 3);
  assert.equal(nextMenuIndex(MENU, done(["tsume", "kata", "game", "review"])), -1);
});

test("MENU: すべての行に始めるボタンの行き先がある", () => {
  assert.deepEqual(MENU.map((m) => m.act), ["daily", "joseki", "game", "drill"]);
});

test("isPlayedOn: ローカルの今日の日時だけ true", () => {
  const d = new Date(2026, 9, 21, 9, 30); // ローカル 2026-10-21 09:30
  assert.equal(isPlayedOn(d.toISOString(), "2026-10-21"), true);
  assert.equal(isPlayedOn(d.toISOString(), "2026-10-20"), false);
  assert.equal(isPlayedOn(new Date(2026, 9, 21, 23, 59).toISOString(), "2026-10-21"), true);
  assert.equal(isPlayedOn(null, "2026-10-21"), false);
  assert.equal(isPlayedOn("not a date", "2026-10-21"), false);
});

test("markGameDone: 記録がなくても作り、他のチェックは残す", () => {
  const days = {};
  markGameDone(days, "2026-10-21");
  assert.equal(days["2026-10-21"].menu.game, true);
  const d2 = { "2026-10-21": { solved: 3, correct: 2, tsume: true, menu: { review: true } } };
  markGameDone(d2, "2026-10-21");
  assert.deepEqual(d2["2026-10-21"].menu, { review: true, game: true });
  assert.equal(d2["2026-10-21"].solved, 3);
});

test("経過時間: 確定ぶん＋進行中。止まっていれば確定ぶんだけ", () => {
  assert.equal(thinkTotal(5000, null, 99999), 5000);
  assert.equal(thinkTotal(5000, 1000, 4000), 8000);
  assert.equal(thinkTotal(0, 5000, 4000), 0); // 時計が戻っても負にならない
  assert.equal(formatClock(192000), "3:12");
  assert.equal(formatClock(0), "0:00");
  assert.equal(formatClock(59999), "0:59");
  assert.equal(formatClock(3723000), "1:02:03");
});

test("myMoveCount / avgThinkSeconds", () => {
  assert.equal(myMoveCount(5, true), 3);
  assert.equal(myMoveCount(5, false), 2);
  assert.equal(myMoveCount(0, true), 0);
  assert.equal(avgThinkSeconds(30000, 3), 10);
  assert.equal(avgThinkSeconds(1000, 3), 0.3);
  assert.equal(avgThinkSeconds(1000, 0), null);
});

test("touchDay: なければ作り、あれば同じものを返す", () => {
  const days = {};
  const d = touchDay(days, "2026-11-01");
  assert.deepEqual(d, { solved: 0, correct: 0, menu: {} });
  d.solved = 2;
  assert.equal(touchDay(days, "2026-11-01").solved, 2);
});

test("markDone / isDone: 保存の形は今まで通り（auto の行は直下、ほかは menu の中）", () => {
  const days = {};
  markDone(days, "2026-11-01", "tsume");
  markDone(days, "2026-11-01", "kata");
  markDone(days, "2026-11-01", "game");
  markDone(days, "2026-11-01", "review");
  assert.deepEqual(days["2026-11-01"], { solved: 0, correct: 0, menu: { game: true, review: true }, tsume: true, joseki: true });
  for (const m of MENU) assert.equal(isDone(days["2026-11-01"], m.key), true, m.key);
  markDone(days, "2026-11-01", "game", false);
  assert.equal(isDone(days["2026-11-01"], "game"), false);
  assert.equal(isDone(days["2026-11-01"], "review"), true);
  // 記録がない日・古い形の記録でも読める
  assert.equal(isDone(undefined, "tsume"), false);
  assert.equal(isDone({ solved: 1, correct: 1, tsume: true }, "tsume"), true);
  assert.equal(isDone({ solved: 1, correct: 1 }, "review"), false);
});
