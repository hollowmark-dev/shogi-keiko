// バックアップ: 検査・書き出し・置き換え（localStorage は偽物）
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

let store, failAfter;
beforeEach(() => {
  store = new Map(); failAfter = Infinity;
  globalThis.localStorage = {
    get length() { return store.size; },
    key: (i) => [...store.keys()][i] ?? null,
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { if (failAfter === 0) { failAfter = Infinity; throw new Error("quota"); } failAfter--; store.set(k, String(v)); },
    removeItem: (k) => store.delete(k),
  };
});
const S = await import("../docs/js/game/storage.js");
const good = (data = { "shogi.games": "[]" }) => ({ app: "shogi-keiko", version: 1, exportedAt: "2026-10-21T00:00:00Z", data });

test("validateBackup: 正しい形は通る", () => {
  assert.deepEqual(S.validateBackup(good({ "shogi.games": "[]", "shogi.settings": "{}" })), { ok: true, count: 2 });
  assert.equal(S.validateBackup(good({})).ok, true);
});

test("validateBackup: app名・version・data の型・shogi. 以外のキーを拒否", () => {
  assert.equal(S.validateBackup(null).ok, false);
  assert.equal(S.validateBackup([]).ok, false);
  assert.equal(S.validateBackup({ ...good(), app: "other" }).ok, false);
  assert.equal(S.validateBackup({ ...good(), version: 2 }).ok, false);
  assert.equal(S.validateBackup({ ...good(), version: undefined }).ok, false);
  assert.equal(S.validateBackup({ ...good(), data: [] }).ok, false);
  assert.equal(S.validateBackup({ ...good(), data: null }).ok, false);
  assert.equal(S.validateBackup(good({ "other.key": "1" })).ok, false);
  assert.equal(S.validateBackup(good({ "shogi.games": 5 })).ok, false);
  assert.equal(S.validateBackup(good({ "shogi.games": "{broken" })).ok, false);
  assert.match(S.validateBackup({ app: "x" }).error, /バックアップ/);
});

test("exportAll: shogi. のキーだけを入れる（probe も除く）", () => {
  store.set("shogi.games", "[1]");
  store.set("shogi.progress", "{}");
  store.set("shogi.probe", "1");
  store.set("other", "x");
  const b = S.exportAll(new Date("2026-10-21T01:02:03Z"));
  assert.equal(b.app, "shogi-keiko");
  assert.equal(b.version, 1);
  assert.equal(b.exportedAt, "2026-10-21T01:02:03.000Z");
  assert.deepEqual(b.data, { "shogi.games": "[1]", "shogi.progress": "{}" });
  assert.equal(S.validateBackup(b).ok, true);
});

test("importAll: 今の shogi. をすべて置き換え、他のキーは触らない", () => {
  store.set("shogi.games", "[1]");
  store.set("shogi.old", "1");
  store.set("other", "keep");
  const r = S.importAll(good({ "shogi.games": "[2]", "shogi.settings": "{}" }));
  assert.equal(r.ok, true);
  assert.equal(store.get("shogi.games"), "[2]");
  assert.equal(store.has("shogi.old"), false);
  assert.equal(store.get("other"), "keep");
});

test("importAll: 不正なファイルは何も変えない／書けなければ元に戻す", () => {
  store.set("shogi.games", "[1]");
  assert.equal(S.importAll({ app: "x" }).ok, false);
  assert.equal(store.get("shogi.games"), "[1]");
  failAfter = 1; // 2件目の書き込みで1回だけ失敗
  const r = S.importAll(good({ "shogi.a": "1", "shogi.b": "2" }));
  assert.equal(r.ok, false);
  failAfter = Infinity;
  assert.equal(store.get("shogi.games"), "[1]");
  assert.equal(store.has("shogi.a"), false);
});

test("backupFileName: shogi-keiko-YYYYMMDD.json", () => {
  assert.equal(S.backupFileName(new Date(2026, 9, 5)), "shogi-keiko-20261005.json");
});
