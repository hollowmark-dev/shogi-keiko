// UsiSession の直列化・stop・タイムアウトのテスト。本物のエンジンの代わりに偽のモジュールを使う
import { test } from "node:test";
import assert from "node:assert/strict";
import { UsiSession, StoppedError, isStopped, scoreOf, searchTimeoutMs } from "../docs/js/engine/usi-session.js";
import { parseInfo } from "../docs/js/engine/usi.js";
import { judgeBest } from "../docs/js/engine/cpu.js";
import { parseSfen } from "../docs/js/engine/shogi.js";
import { START_SFEN } from "../docs/js/engine/kif.js";
import { LEVELS, levelOf, perceived } from "../docs/js/engine/strength.js";

// 偽のエンジン。go を受けると delay ms 後に、直前の position を名前にした info と bestmove を返す。
// delay が null なら bestmove を返さない（stop を受けたら返す stopReplies が true のとき）
function fakeMod({ delay = 5, stopReplies = true, extra = () => [] } = {}) {
  const listeners = new Set();
  const sent = [];
  let pos = "", timer = null, terminated = false;
  const emit = (l) => listeners.forEach((f) => f(l));
  const finish = () => {
    timer = null;
    emit(`info depth 1 score cp 10 multipv 1 pv ${pos}`);
    for (const l of extra(pos)) emit(l);
    emit(`bestmove ${pos}`);
  };
  return {
    sent,
    get terminated() { return terminated; },
    postMessage(cmd) {
      sent.push(cmd);
      if (cmd.startsWith("position")) pos = cmd.split(" ").pop();
      else if (cmd.startsWith("go")) { if (delay != null) timer = setTimeout(finish, delay); }
      else if (cmd === "stop" && timer) { clearTimeout(timer); finish(); }
      else if (cmd === "stop" && stopReplies && delay == null) setTimeout(finish, 1);
    },
    addMessageListener: (f) => listeners.add(f),
    removeMessageListener: (f) => listeners.delete(f),
    terminate() { terminated = true; },
  };
}

test("同時に2つ search しても結果が混ざらない", async () => {
  const mod = fakeMod({ delay: 10 });
  const s = new UsiSession(mod);
  const [a, b] = await Promise.all([s.search("position a", "go nodes 1"), s.search("position b", "go nodes 1")]);
  assert.equal(a.bestmove, "a");
  assert.equal(b.bestmove, "b");
  assert.equal(a.lines[0].pv[0], "a");
  assert.equal(b.lines[0].pv[0], "b");
  // 2つ目の position は1つ目の bestmove のあとに送られる
  assert.deepEqual(mod.sent, ["position a", "go nodes 1", "position b", "go nodes 1"]);
});

test("実行前に止められた呼び出しは探索しない", async () => {
  const mod = fakeMod({ delay: 10 });
  const s = new UsiSession(mod);
  let cancel = false;
  const first = s.search("position a", "go nodes 1");
  const second = s.search("position b", "go nodes 1", { cancelled: () => cancel });
  cancel = true;
  await assert.rejects(second, (e) => e instanceof StoppedError && isStopped(e));
  assert.equal((await first).bestmove, "a");
  assert.ok(!mod.sent.includes("position b"));
  // 止められたあとの呼び出しも普通に動く
  assert.equal((await s.search("position c", "go nodes 1")).bestmove, "c");
});

test("stop は探索の実行中だけ送られる", async () => {
  const mod = fakeMod({ delay: 50 });
  const s = new UsiSession(mod);
  s.stop();
  assert.ok(!mod.sent.includes("stop"));
  const p = s.search("position a", "go nodes 1");
  await new Promise((r) => setTimeout(r, 5));
  s.stop();
  assert.equal((await p).bestmove, "a");
  assert.equal(mod.sent.filter((c) => c === "stop").length, 1);
  s.stop();
  assert.equal(mod.sent.filter((c) => c === "stop").length, 1);
});

test("タイムアウトで stop を送り、それで返れば結果を返す", async () => {
  const mod = fakeMod({ delay: 500 });
  const s = new UsiSession(mod);
  const r = await s.search("position a", "go nodes 1", { timeoutMs: 20, graceMs: 200 });
  assert.equal(r.bestmove, "a");
  assert.ok(mod.sent.includes("stop"));
});

test("stop でも返らなければ reject し、あとから来た bestmove は次の探索を壊さない", async () => {
  let release;
  const mod = fakeMod({ delay: null, stopReplies: false });
  const s = new UsiSession(mod);
  await assert.rejects(s.search("position a", "go nodes 1", { timeoutMs: 20, graceMs: 20 }), /応答がありません/);
  assert.equal(s.waiters.length, 0);
  // 遅れて a の bestmove が届く（無視される）。続けて次の探索
  const p = s.search("position b", "go nodes 1", { timeoutMs: 500 });
  await new Promise((r) => setTimeout(r, 5));
  mod.sent.length = 0;
  // 諦めた探索の bestmove
  s.listener("bestmove a");
  s.listener("info depth 1 score cp 5 multipv 1 pv b");
  s.listener("bestmove b");
  assert.equal((await p).bestmove, "b");
  void release;
});

test("terminate で待っている呼び出しが reject される", async () => {
  const mod = fakeMod({ delay: null });
  const s = new UsiSession(mod);
  const p = s.search("position a", "go nodes 1", { timeoutMs: 5000 });
  await new Promise((r) => setTimeout(r, 5));
  s.terminate();
  await assert.rejects(p, /終了/);
  assert.ok(mod.terminated);
});

test("bestmove resign のときは lines が空（mate -0 の行を残さない）", async () => {
  const mod = fakeMod({
    delay: 1,
    extra: () => ["info depth 2 score mate -0 multipv 1 pv resign"],
  });
  const s = new UsiSession(mod);
  // fake は bestmove を position の最後の語にするので、resign を指す
  const r = await s.search("position resign", "go nodes 1");
  assert.equal(r.bestmove, "resign");
  assert.deepEqual(r.lines, []);
});

test("parseInfo: cp も mate も読めない score 行は null / mate -0 は負け扱い", () => {
  assert.equal(parseInfo("info depth 3 score multipv 1 pv 7g7f"), null);
  assert.equal(parseInfo("info depth 3 score cp x pv 7g7f"), null);
  const l = parseInfo("info depth 3 score mate -0 pv 7g7f");
  assert.ok(Object.is(l.mate, -0));
  assert.equal(scoreOf(l), -30000);
  assert.equal(scoreOf({ mate: 3 }), 30000 - 3);
});

test("searchTimeoutMs: ノード数に応じて延びる", () => {
  assert.equal(searchTimeoutMs("go nodes 3000"), 15000);
  assert.equal(searchTimeoutMs("go nodes 800000"), 120000);
  assert.equal(searchTimeoutMs("go depth 5"), 15000);
});

test("judgeBest: resign / win(入玉宣言) / 異常 / 通常の手", () => {
  const pos = parseSfen(START_SFEN);
  assert.deepEqual(judgeBest(pos, "resign", null), { move: null, resign: true, declare: false });
  assert.deepEqual(judgeBest(pos, "win", null), { move: null, resign: false, declare: true });
  assert.deepEqual(judgeBest(pos, "zzzz", null), { move: null, resign: false, declare: false });
  assert.deepEqual(judgeBest(pos, "5e5d", null), { move: null, resign: false, declare: false }); // 非合法
  const r = judgeBest(pos, "7g7f", null);
  assert.ok(r.move && !r.resign && !r.declare);
});

test("strength: LEVELS は凍結、mateSee は整数、mate -0 は負けに見える", () => {
  assert.ok(LEVELS.slice(1).every((l) => Object.isFrozen(l)));
  for (let x = 1; x <= 10; x += 0.1) assert.ok(Number.isInteger(levelOf(x).mateSee));
  assert.equal(perceived({ mate: -0, score: -30000 }, levelOf(1)), -30000);
});

test("探索の結果に stopped・depth・nodes が付く。stop を送った探索だけ stopped", async () => {
  const mod = fakeMod({ delay: 10, extra: (pos) => [`info depth 8 score cp 5 multipv 1 nodes 1234 pv ${pos}`] });
  const s = new UsiSession(mod);
  const a = await s.search("position a", "go nodes 1");
  assert.equal(a.stopped, false);
  assert.equal(a.depth, 8);
  assert.equal(a.nodes, 1234);
  const p = s.search("position b", "go nodes 1");
  await new Promise((r) => setTimeout(r, 2));
  s.stop();
  const b = await p;
  assert.equal(b.stopped, true);
  // 次の探索には持ち越さない
  const c = await s.search("position c", "go nodes 1");
  assert.equal(c.stopped, false);
});

test("時間切れで stop を送った探索も stopped になる", async () => {
  const mod = fakeMod({ delay: 200 });
  const s = new UsiSession(mod);
  const r = await s.search("position a", "go nodes 1", { timeoutMs: 20 });
  assert.equal(r.stopped, true);
});
