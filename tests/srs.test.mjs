// 間隔反復（srs.js）: 箱の進み方・3手詰の解禁・出題の並び・出題数の上限のテスト
import { test } from "node:test";
import assert from "node:assert/strict";
import { grade, stats, threeUnlocked, buildSession, dueCount, INTERVALS, MAX_BOX, UNLOCK_SOLVED, UNLOCK_RATE, TIERS, tiersIn, tierUnlocked } from "../docs/js/game/srs.js";

const DAY = 20000; // 任意の基準日（日数）
const settings = (over = {}) => ({ dailyCount: 10, allow3: false, ...over });

// 1手詰を n 問作る（id は p1-0 ...）。3手詰は plies:3
const problems = (plies, n, prefix = "p") =>
  Array.from({ length: n }, (_, i) => ({ id: `${prefix}${plies}-${i}`, plies }));

test("grade: 正解で 1日→3日→1週間→2週間→1か月→2か月 と箱が上がる", () => {
  assert.deepEqual(INTERVALS, [0, 1, 3, 7, 14, 30, 60]);
  let rec;
  const gaps = [];
  for (let i = 0; i < 6; i++) {
    rec = grade(rec, true, DAY);
    gaps.push(rec.due - DAY);
  }
  assert.deepEqual(gaps, [1, 3, 7, 14, 30, 60]);
  assert.equal(rec.box, MAX_BOX);
  assert.equal(rec.correct, 6);
  assert.equal(rec.wrong, 0);
  // 最上段で正解しても箱は上がらず、2か月のまま
  rec = grade(rec, true, DAY + 60);
  assert.equal(rec.box, MAX_BOX);
  assert.equal(rec.due, DAY + 60 + 60);
});

test("grade: 間違えると箱1に戻り、翌日にまた出る", () => {
  let rec = grade(undefined, true, DAY); // box 1
  rec = grade(rec, true, DAY + 1); // box 2
  rec = grade(rec, true, DAY + 4); // box 3
  const wrong = grade(rec, false, DAY + 11);
  assert.equal(wrong.box, 1);
  assert.equal(wrong.due, DAY + 11 + 1);
  assert.equal(wrong.wrong, 1);
  assert.equal(wrong.correct, rec.correct);
  assert.equal(wrong.last, DAY + 11);
  // 最上段からの間違いも箱1
  const top = grade({ box: MAX_BOX, due: DAY, correct: 9, wrong: 0 }, false, DAY);
  assert.equal(top.box, 1);
  assert.equal(top.due, DAY + 1);
});

test("grade: 初見（記録なし）は箱0から始まり、入力の記録は書き換えない", () => {
  const first = grade(undefined, true, DAY);
  assert.deepEqual({ box: first.box, due: first.due, correct: first.correct, wrong: first.wrong, last: first.last },
    { box: 1, due: DAY + 1, correct: 1, wrong: 0, last: DAY });
  const old = { box: 2, due: DAY, correct: 1, wrong: 0 };
  grade(old, true, DAY);
  grade(old, false, DAY);
  assert.deepEqual(old, { box: 2, due: DAY, correct: 1, wrong: 0 });
});

test("stats: 手数で絞り、正答率と箱4以上（習得）を数える", () => {
  const ps = [...problems(1, 3), ...problems(3, 2)];
  const progress = {
    "p1-0": { box: 4, due: 0, correct: 3, wrong: 1 }, // 習得
    "p1-1": { box: 2, due: 0, correct: 1, wrong: 0 },
    // p1-2 は未出題
    "p3-0": { box: 5, due: 0, correct: 9, wrong: 9 }, // 3手詰は数えない
  };
  const s = stats(ps, progress, 1);
  assert.deepEqual(s, { total: 3, seen: 2, correct: 4, wrong: 1, rate: 0.8, mastered: 1 });
  const none = stats([], {}, 1);
  assert.deepEqual(none, { total: 0, seen: 0, correct: 0, wrong: 0, rate: 0, mastered: 0 });
});

test("threeUnlocked: 1手詰を40問以上解き、正答率80%以上で解禁", () => {
  assert.equal(UNLOCK_SOLVED, 40);
  assert.equal(UNLOCK_RATE, 0.8);
  const ps = problems(1, 60);
  const make = (n, correct, wrong) => {
    const p = {};
    ps.slice(0, n).forEach((x) => { p[x.id] = { box: 1, due: 0, correct, wrong }; });
    return p;
  };
  // 39問: 全部正解でも未解禁
  assert.equal(threeUnlocked(ps, make(39, 1, 0), settings()), false);
  // 40問・正答率ちょうど80%: 解禁
  assert.equal(threeUnlocked(ps, make(40, 4, 1), settings()), true);
  // 40問・正答率75%: 未解禁
  assert.equal(threeUnlocked(ps, make(40, 3, 1), settings()), false);
  // allow3 なら件数に関係なく解禁
  assert.equal(threeUnlocked(ps, {}, settings({ allow3: true })), true);
});

test("buildSession: 未解禁なら3手詰は出ない／allow3 で前倒しされる", () => {
  const ps = [...problems(1, 30), ...problems(3, 30)];
  const locked = buildSession(ps, {}, settings(), DAY);
  assert.equal(locked.length, 10);
  assert.ok(locked.every((id) => id.startsWith("p1-")));
  const early = buildSession(ps, {}, settings({ allow3: true }), DAY);
  assert.equal(early.length, 10);
  assert.ok(early.some((id) => id.startsWith("p3-")), "allow3 で3手詰が混ざる");
});

test("buildSession: 1手詰を40問・正答率80%で解くと3手詰が混ざる", () => {
  const ps = [...problems(1, 100), ...problems(3, 100)];
  const progress = {};
  // 40問それぞれ 4正解・1不正解 → 正答率 80%。due は未来なので今日の出題は新しい問題だけになる
  ps.slice(0, 40).forEach((p) => { progress[p.id] = { box: 1, due: DAY + 99, correct: 4, wrong: 1 }; });
  const s = stats(ps, progress, 1);
  assert.equal(s.seen, 40);
  assert.ok(Math.abs(s.rate - 0.8) < 1e-9, `正答率 ${s.rate}`);
  const ids = buildSession(ps, progress, settings({ dailyCount: 10 }), DAY);
  assert.equal(ids.length, 10);
  assert.ok(ids.some((id) => id.startsWith("p3-")), "3手詰が混ざる");
});

test("buildSession: only で手数を絞る（1 は1手詰だけ、3 は3手詰だけ）", () => {
  const ps = [...problems(1, 30), ...problems(3, 30)];
  const unlocked = { allow3: true };
  const only1 = buildSession(ps, {}, settings(unlocked), DAY, 1);
  assert.ok(only1.length > 0 && only1.every((id) => id.startsWith("p1-")));
  const only3 = buildSession(ps, {}, settings(), DAY, 3);
  assert.ok(only3.length > 0 && only3.every((id) => id.startsWith("p3-")));
  // 3手詰を絞っているとき、1手詰の在庫が無くても3手詰で埋まる
  const onlyThree = buildSession(problems(3, 4), {}, settings(), DAY, 3);
  assert.equal(onlyThree.length, 4);
});

test("buildSession: 出題数は dailyCount を超えない", () => {
  const ps = problems(1, 50);
  assert.equal(buildSession(ps, {}, settings({ dailyCount: 3 }), DAY).length, 3);
  assert.equal(buildSession(ps, {}, settings({ dailyCount: 0 }), DAY).length, 0);
  assert.equal(buildSession(problems(1, 2), {}, settings({ dailyCount: 10 }), DAY).length, 2);
});

test("buildSession: 期限の来た復習が新しい問題より先に出る（期限の早い順）", () => {
  const ps = problems(1, 20);
  const progress = {
    "p1-5": { box: 2, due: DAY - 1, correct: 1, wrong: 0 },
    "p1-7": { box: 1, due: DAY - 3, correct: 0, wrong: 1 },
    "p1-9": { box: 1, due: DAY + 5, correct: 1, wrong: 0 }, // まだ先
  };
  const ids = buildSession(ps, progress, settings({ dailyCount: 4 }), DAY);
  assert.deepEqual(ids.slice(0, 2), ["p1-7", "p1-5"]);
  assert.ok(!ids.includes("p1-9"), "期限前の復習は出ない");
  assert.equal(ids.length, 4);
  assert.equal(dueCount(ps, progress, DAY), 2);
});

test("TIERS: 表の形（1手詰は最初から、3手詰は1手詰40問・80%で解禁・新規の7割）", () => {
  assert.deepEqual(TIERS, [{ plies: 1 }, { plies: 3, unlock: { from: 1, solved: 40, rate: 0.8 }, share: 0.7 }]);
  assert.deepEqual(tiersIn(problems(1, 2)).map((t) => t.plies), [1]); // データに無い段は出ない
  assert.deepEqual(tiersIn([...problems(1, 1), ...problems(3, 1)]).map((t) => t.plies), [1, 3]);
});

test("TIERS: 表に5手詰の段を足すだけで、解禁・only・allow3 が分岐なしで動く（仮の表で確認）", () => {
  const tiers = [...TIERS, { plies: 5, unlock: { from: 3, solved: 10, rate: 0.7 }, share: 0.5 }];
  const ps = [...problems(1, 60), ...problems(3, 60), ...problems(5, 60)];
  // 未解禁: 1手詰だけ
  assert.ok(buildSession(ps, {}, settings(), DAY, 0, tiers).every((id) => id.startsWith("p1-")));
  // 3手詰まで解禁（1手詰40問・80%）しても、5手詰は3手詰10問解くまで出ない
  const progress = {};
  ps.slice(0, 40).forEach((p) => { progress[p.id] = { box: 1, due: DAY + 99, correct: 4, wrong: 1 }; });
  const t5 = tiers[2];
  assert.equal(tierUnlocked(tiers[1], ps, progress, settings()), true);
  assert.equal(tierUnlocked(t5, ps, progress, settings()), false);
  const mid = buildSession(ps, progress, settings(), DAY, 0, tiers);
  assert.ok(mid.some((id) => id.startsWith("p3-")) && !mid.some((id) => id.startsWith("p5-")));
  // 3手詰を10問・70%以上で解くと 5手詰も混ざる
  ps.filter((p) => p.plies === 3).slice(0, 10).forEach((p) => { progress[p.id] = { box: 1, due: DAY + 99, correct: 7, wrong: 3 }; });
  assert.equal(tierUnlocked(t5, ps, progress, settings()), true);
  const high = buildSession(ps, progress, settings({ dailyCount: 20 }), DAY, 0, tiers);
  assert.ok(high.some((id) => id.startsWith("p5-")));
  assert.equal(new Set(high).size, high.length);
  // only 5 は未解禁でも5手詰だけ。allow3 は解禁条件のある段をすべて前倒しする
  assert.ok(buildSession(ps, {}, settings(), DAY, 5, tiers).every((id) => id.startsWith("p5-")));
  const early = buildSession(ps, {}, settings({ allow3: true, dailyCount: 30 }), DAY, 0, tiers);
  assert.ok(["p1-", "p3-", "p5-"].every((pre) => early.some((id) => id.startsWith(pre))));
});

test("TIERS: 在庫の無い段は飛ばして、ほかの段で埋まる（割合どおりでなくても出題数は満たす）", () => {
  const ps = [...problems(1, 3), ...problems(3, 30)];
  const ids = buildSession(ps, {}, settings({ allow3: true, dailyCount: 10 }), DAY);
  assert.equal(ids.length, 10);
  assert.equal(ids.filter((id) => id.startsWith("p1-")).length <= 3, true);
});
