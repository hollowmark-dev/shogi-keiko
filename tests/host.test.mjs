// engine/host.js の evaluate を偽の session で確かめる
import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate, stopEvaluate } from "../docs/js/engine/host.js";
import { START_SFEN } from "../docs/js/engine/kif.js";
import { isStopped } from "../docs/js/engine/usi-session.js";

function fakeSession() {
  const s = {
    sent: [], opts: [], stops: 0,
    setOption(n, v) { s.opts.push([n, v]); },
    search(pos, go, o) {
      s.sent.push([pos, go, o]);
      return new Promise((res) => { s.finish = () => res({ bestmove: "7g7f", lines: [{ multipv: 1, score: 10, pv: ["7g7f"] }] }); });
    },
    stop() { s.stops++; s.finish?.(); },
  };
  return s;
}
const exclusive = (fn) => Promise.resolve().then(fn);
const tick = () => new Promise((r) => setTimeout(r, 5));

test("MultiPV とノード数を設定して読む", async () => {
  const s = fakeSession();
  const p = evaluate(START_SFEN, ["7g7f"], { session: s, exclusive, multipv: 4, nodes: 1000 });
  await tick();
  assert.deepEqual(s.opts, [["MultiPV", 4]]);
  assert.equal(s.sent[0][0], "position startpos moves 7g7f");
  assert.equal(s.sent[0][1], "go nodes 1000");
  s.finish();
  const r = await p;
  assert.equal(r.bestmove, "7g7f");
  assert.equal(r.lines.length, 1);
});

test("既定は MultiPV 4・150000 ノード", async () => {
  const s = fakeSession();
  const p = evaluate(START_SFEN, [], { session: s, exclusive });
  await tick();
  assert.deepEqual(s.opts, [["MultiPV", 4]]);
  assert.equal(s.sent[0][1], "go nodes 150000");
  s.finish();
  await p;
});

test("始まる前に取り消されたら探索しない", async () => {
  const s = fakeSession();
  await assert.rejects(evaluate(START_SFEN, [], { session: s, exclusive, cancelled: () => true }), isStopped);
  assert.equal(s.sent.length, 0);
  assert.equal(s.opts.length, 0);
});

test("順番待ちの間に取り消されたら探索しない", async () => {
  const s = fakeSession();
  let cancel = false;
  const later = (fn) => new Promise((r) => setTimeout(r, 10)).then(fn);
  const p = evaluate(START_SFEN, [], { session: s, exclusive: later, cancelled: () => cancel });
  cancel = true;
  await assert.rejects(p, isStopped);
  assert.equal(s.sent.length, 0);
});

test("実行中に取り消すと stopEvaluate で止まり、結果は捨てられる", async () => {
  const s = fakeSession();
  let cancel = false;
  const p = evaluate(START_SFEN, [], { session: s, exclusive, cancelled: () => cancel });
  await tick();
  cancel = true;
  stopEvaluate();
  assert.equal(s.stops, 1);
  await assert.rejects(p, isStopped);
  stopEvaluate(); // もう実行中ではないので何も送らない
  assert.equal(s.stops, 1);
});

// ---- 止められた読み・浅い読みは結果にしない ----
const line = (score, extra = {}) => ({ multipv: 1, depth: 10, score, pv: ["7g7f"], ...extra });
function scripted(results) {
  const s = { sent: [], opts: [], i: 0, setOption(n, v) { s.opts.push([n, v]); },
    search(pos, go) { s.sent.push([pos, go]); return Promise.resolve(results[Math.min(s.i++, results.length - 1)]); }, stop() {} };
  return s;
}

test("止められた読み（stopped）は使わず、読み直した結果を返す", async () => {
  const s = scripted([
    { bestmove: "7g7f", lines: [line(914, { depth: 3 })], stopped: true, depth: 3, nodes: 800 },
    { bestmove: "7g7f", lines: [line(385)], stopped: false, depth: 10, nodes: 150000 },
  ]);
  const r = await evaluate(START_SFEN, [], { session: s, exclusive });
  assert.equal(r.lines[0].score, 385);
  assert.equal(s.sent.length, 2);
});

test("止めていなくても、極端に浅い・ノード数が極端に少ない読みは読み直す", async () => {
  const s = scripted([
    { bestmove: "7g7f", lines: [line(914, { depth: 4 })], stopped: false, depth: 4, nodes: 150000 },
    { bestmove: "7g7f", lines: [line(700)], stopped: false, depth: 10, nodes: 5000 },
    { bestmove: "7g7f", lines: [line(385)], stopped: false, depth: 10, nodes: 140000 },
  ]);
  const r = await evaluate(START_SFEN, [], { session: s, exclusive });
  assert.equal(r.lines[0].score, 385);
  assert.equal(s.sent.length, 3);
});

test("詰みが出ている読みは浅くても使える", async () => {
  const s = scripted([{ bestmove: "7g7f", lines: [line(29990, { depth: 3 })], stopped: false, depth: 3, nodes: 400 }]);
  const r = await evaluate(START_SFEN, [], { session: s, exclusive });
  assert.equal(r.lines[0].score, 29990);
  assert.equal(s.sent.length, 1);
});

test("何度読んでも止められてしまうときは例外（結果を捨てる）", async () => {
  const s = scripted([{ bestmove: "7g7f", lines: [line(914, { depth: 3 })], stopped: true, depth: 3, nodes: 800 }]);
  await assert.rejects(evaluate(START_SFEN, [], { session: s, exclusive }), (e) => !isStopped(e) && /途中で止まりました/.test(e.message));
  assert.equal(s.sent.length, 3);
});

test("止められてはいないが浅いままの読み（合法手がほぼ無い局面など）は最後の結果を使う", async () => {
  const s = scripted([{ bestmove: "7g7f", lines: [line(50, { depth: 2 })], stopped: false, depth: 2, nodes: 30 }]);
  const r = await evaluate(START_SFEN, [], { session: s, exclusive });
  assert.equal(r.lines[0].score, 50);
});

test("読み直しの前に取り消されたら読み直さない", async () => {
  let cancel = false;
  const s = { sent: 0, setOption() {}, search() { s.sent++; cancel = true; return Promise.resolve({ bestmove: "x", lines: [line(1, { depth: 2 })], stopped: true, depth: 2, nodes: 10 }); } };
  await assert.rejects(evaluate(START_SFEN, [], { session: s, exclusive, cancelled: () => cancel }), isStopped);
  assert.equal(s.sent, 1);
});

test("searchmoves を指定するとその手だけを読む", async () => {
  const s = scripted([{ bestmove: "2g2f", lines: [line(100)], stopped: false, depth: 10, nodes: 140000 }]);
  await evaluate(START_SFEN, ["7g7f"], { session: s, exclusive, multipv: 1, nodes: 5000, searchmoves: ["3c3d", "2g2f"] });
  assert.equal(s.sent[0][1], "go nodes 5000 searchmoves 3c3d 2g2f");
  assert.deepEqual(s.opts, [["MultiPV", 1]]);
});
