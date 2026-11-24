import { test } from "node:test";
import assert from "node:assert/strict";
import * as A from "../docs/js/engine/accuracy.js";
import { ensureThreads, CPU_THREADS } from "../docs/js/engine/threads.js";
import { measureNps, getAnalysisPlan, resetAnalysisPlan } from "../docs/js/engine/analysis-plan.js";
import { analyzeWithSession } from "../docs/js/engine/analyzer.js";
import { evaluate } from "../docs/js/engine/host.js";
import { migrateSettings, DEFAULT_SETTINGS } from "../docs/js/game/storage.js";

const START = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";

test("スレッド数: 論理コアの半分を 1〜4 に収める。不明は1", () => {
  const t = A.analysisThreads;
  assert.deepEqual([1, 2, 3, 4, 8, 16, 64].map(t), [1, 1, 1, 2, 4, 4, 4]);
  assert.equal(t(undefined), 1);
  assert.equal(t(0), 1);
  assert.equal(t(NaN), 1);
});

test("auto: 60万ノードが2秒以内なら標準、超えれば高速。測れていなければ高速", () => {
  assert.equal(A.levelForNps(300000), "standard"); // ちょうど2秒
  assert.equal(A.levelForNps(299999), "fast");
  assert.equal(A.levelForNps(2000000), "standard");
  assert.equal(A.levelForNps(50000), "fast");
  for (const bad of [0, -1, NaN, null, undefined]) assert.equal(A.levelForNps(bad), "fast");
});

test("設定→段階→ノード数", () => {
  assert.equal(A.resolveLevel("standard", null), "standard");
  assert.equal(A.resolveLevel("deep", "fast"), "deep");
  assert.equal(A.resolveLevel("auto", "standard"), "standard");
  assert.equal(A.resolveLevel("auto", "fast"), "fast");
  assert.equal(A.resolveLevel("auto", null), "fast");
  assert.equal(A.resolveLevel("???", "standard"), "standard"); // 不正な設定は auto 扱い
  assert.deepEqual(["fast", "standard", "deep"].map(A.nodesOf), [150000, 600000, 3000000]);
  assert.equal(A.nodesOf("x"), 150000);
  assert.equal(A.levelOfNodes(600000), "standard");
  assert.equal(A.levelOfNodes(12345), null);
});

test("表示と目安時間", () => {
  assert.equal(A.levelLabel("standard"), "標準（60万）");
  assert.equal(A.nodesLabel(150000), "高速（15万）");
  assert.equal(A.nodesLabel(3000000), "じっくり（300万）");
  assert.equal(A.nodesLabel(250000), "25万ノード");
  assert.equal(A.nodesLabel(undefined), "");
  assert.equal(A.gameSeconds(600000, 600000, 100), 101); // 101局面 × 1秒
  assert.equal(A.gameSeconds(0, 1, 100), null);
  assert.equal(A.durationLabel(101), "約2分");
  assert.equal(A.durationLabel(20), "約20秒");
  assert.equal(A.durationLabel(1), "約5秒");
  assert.equal(A.durationLabel(900), "約15分");
});

test("設定: 旧設定・不正な値は auto", () => {
  assert.equal(DEFAULT_SETTINGS.analysisLevel, "auto");
  assert.equal(migrateSettings({ dailyCount: 5 }).analysisLevel, "auto");
  assert.equal(migrateSettings({ analysisLevel: "deep" }).analysisLevel, "deep");
  assert.equal(migrateSettings({ analysisLevel: "fast" }).analysisLevel, "auto"); // fast は設定には無い
  assert.equal(migrateSettings({ analysisLevel: 3 }).analysisLevel, "auto");
});

// 偽の session: 送られたコマンドを順に記録する
function fake({ threads } = {}) {
  const log = [];
  const s = {
    log,
    setOption(n, v) { log.push(`setoption ${n} ${v}`); },
    async ready() { log.push("isready"); },
    async search(pos, go) { log.push(go); return { bestmove: "7g7f", lines: [{ multipv: 1, depth: 10, score: 30, scoreCp: 30, mate: null, pv: ["7g7f"] }], stopped: false, depth: 10, nodes: 200000 }; },
  };
  if (threads != null) s.threads = threads;
  return s;
}

test("ensureThreads: 変わるときだけ setoption Threads と isready を送る", async () => {
  const s = fake({ threads: CPU_THREADS });
  assert.equal(await ensureThreads(s, 1), false);
  assert.deepEqual(s.log, []);
  assert.equal(await ensureThreads(s, 4), true);
  assert.deepEqual(s.log, ["setoption Threads 4", "isready"]);
  assert.equal(await ensureThreads(s, 4), false); // 同じ用途が続く間は送らない
  assert.equal(s.log.length, 2);
  assert.equal(await ensureThreads(s, 1), true);
  assert.deepEqual(s.log.slice(2), ["setoption Threads 1", "isready"]);
  // threads が未設定の session は1スレッド扱い
  const u = fake();
  assert.equal(await ensureThreads(u, 1), false);
});

// exclusive の中でだけ切り替えているかを見る: 中にいる間だけ inside が true
function exclusiveTracker() {
  const st = { inside: false };
  st.run = async (fn) => { st.inside = true; try { return await fn(); } finally { st.inside = false; } };
  return st;
}

test("解析・候補手: Threads の切り替えは exclusive の中で、同じ用途が続けば1回だけ", async () => {
  const s = fake({ threads: 1 });
  const ex = exclusiveTracker();
  const orig = s.setOption;
  s.setOption = (n, v) => { assert.ok(ex.inside, "exclusive の外で setoption"); orig(n, v); };
  const rec = { startSfen: START, moves: [] };
  const rec2 = { startSfen: START, moves: [{ from: { x: 7, y: 7 }, to: { x: 7, y: 6 }, piece: "P", promote: false }] };
  await analyzeWithSession(s, rec, { threads: 4, nodes: 1000 }, ex.run);
  await analyzeWithSession(s, rec2, { threads: 4, nodes: 1000 }, ex.run);
  assert.equal(s.log.filter((l) => l === "setoption Threads 4").length, 1);
  assert.equal(s.log.filter((l) => l === "isready").length, 1);
  await evaluate(START, [], { session: s, exclusive: ex.run, threads: 4, nodes: 1000, multipv: 4 });
  assert.equal(s.log.filter((l) => l === "isready").length, 1); // 候補手も同じ4スレッドのまま
  // CPU対局へ戻す
  await ex.run(() => ensureThreads(s, CPU_THREADS));
  assert.equal(s.log.filter((l) => l === "setoption Threads 1").length, 1);
});

test("measureNps: 最初の1局面は含めず、読んだノード数÷時間で nps を出す", async () => {
  const s = fake({ threads: 1 });
  let t = 0;
  const now = () => t;
  const orig = s.search;
  s.search = async (...a) => { t += 100; return orig(...a); }; // 1局面0.1秒・20万ノード
  const nps = await measureNps(s, (fn) => fn(), 2, now);
  assert.equal(nps, 2000000);
  assert.ok(s.log.includes("setoption Threads 2"));
});

test("getAnalysisPlan: auto は初回だけ測って覚える。standard/deep は測らない", async () => {
  resetAnalysisPlan();
  const s = fake({ threads: 1 });
  // 偽の時計: 1局面の読みに1秒かかったことにする（20万ノード/秒 → 遅い端末）。本物の時計だと実行の速さで結果が変わる
  let t = 0;
  const orig = s.search;
  s.search = async (...a) => { t += 1000; return orig(...a); };
  const ex = (fn) => fn();
  const p1 = await getAnalysisPlan("auto", { session: s, exclusive: ex, now: () => t });
  assert.equal(p1.level, "fast");
  assert.equal(p1.nodes, 150000);
  const n = s.log.length;
  const p2 = await getAnalysisPlan("auto", { session: s, exclusive: ex, now: () => t });
  assert.equal(s.log.length, n); // 2回目は測らない
  assert.equal(p2.nps, p1.nps);
  assert.equal((await getAnalysisPlan("deep", { session: s })).nodes, 3000000);
  assert.equal((await getAnalysisPlan("standard", { session: s })).nodes, 600000);
  resetAnalysisPlan();
});
