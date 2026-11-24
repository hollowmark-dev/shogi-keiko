import { test } from "node:test";
import assert from "node:assert/strict";
import { nextLevel, recentWinRate, FIRST_GAMES } from "../docs/js/game/autolevel.js";
import { levelOf, LEVELS } from "../docs/js/engine/strength.js";

test("勝つと上がり、負けると下がる。最初の数局は大きく動く", () => {
  assert.equal(nextLevel(3, "win", 0), 3.8);
  assert.equal(nextLevel(3, "lose", 0), 2.2);
  assert.equal(nextLevel(3, "win", FIRST_GAMES), 3.4);
  assert.equal(nextLevel(3, "draw", FIRST_GAMES), 3);
});

test("レベルは1〜10に収まる", () => {
  assert.equal(nextLevel(1.2, "lose", 9), 1);
  assert.equal(nextLevel(9.9, "win", 9), 10);
});

test("勝ち負けが交互なら元のレベルの近くにとどまる", () => {
  let lv = 4;
  for (let i = 0; i < 20; i++) lv = nextLevel(lv, i % 2 ? "lose" : "win", FIRST_GAMES + i);
  assert.equal(lv, 4);
});

test("直近の勝率は引き分けを除いて数える", () => {
  const games = [{ result: "win" }, { result: "draw" }, { result: "lose" }, { result: "win" }];
  assert.deepEqual(recentWinRate(games, 10), { rate: 2 / 3, count: 3 });
  assert.equal(recentWinRate([], 10), null);
});

test("小数のレベルは上下の段階の間になる", () => {
  assert.deepEqual(levelOf(3), LEVELS[3]);
  const m = levelOf(3.5);
  assert.ok(m.nodes > LEVELS[3].nodes && m.nodes < LEVELS[4].nodes);
  assert.ok(m.temp < LEVELS[3].temp && m.temp > LEVELS[4].temp);
  assert.deepEqual(levelOf(10.7), LEVELS[10]);
  assert.deepEqual(levelOf(0), LEVELS[1]);
});
