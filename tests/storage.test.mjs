// storage.js: 壊れた記録・保存失敗・旧版の設定の移行・並び順のテスト（localStorage は偽物を globalThis に置く）
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

let store, failWrites;
beforeEach(() => {
  store = new Map(); failWrites = false;
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { if (failWrites) throw new Error("quota"); store.set(k, String(v)); },
    removeItem: (k) => store.delete(k),
  };
});
const S = await import("../docs/js/game/storage.js");

test("get: 型がフォールバックと違う記録はフォールバックを返す", () => {
  store.set("shogi.games", "null");
  store.set("shogi.progress", "[]");
  store.set("shogi.mistakes", "{}");
  store.set("shogi.settings", "5");
  store.set("shogi.mistakeGames", "{bad json");
  assert.deepEqual(S.loadGames(), []);
  assert.deepEqual(S.loadProgress(), {});
  assert.deepEqual(S.loadMistakes(), []);
  assert.deepEqual(S.loadSettings(), S.DEFAULT_SETTINGS);
  assert.deepEqual(S.loadMistakeGames(), []);
  store.set("shogi.games", JSON.stringify([{ id: "a" }]));
  assert.equal(S.loadGames()[0].id, "a");
  store.set("shogi.firstDay", JSON.stringify("2026-10-01"));
  assert.equal(S.firstDay("2026-10-21"), "2026-10-01");
  store.set("shogi.firstDay", "123");
  assert.equal(S.firstDay("2026-10-21"), "2026-10-21"); // 型が違えば取り直す
  store.set("shogi.firstDay", "null");
  store.delete("shogi.firstDay");
  assert.equal(S.firstDay("2026-10-21"), "2026-10-21");
});

test("保存の失敗: 状態と購読・書き込みテスト", () => {
  let n = 0;
  const off = S.onSaveFail(() => n++);
  assert.equal(S.probeStorage(), true);
  assert.equal(n, 0);
  failWrites = true;
  assert.equal(S.saveProgress({ a: 1 }), false);
  assert.equal(n, 1);
  assert.equal(S.saveDays({}), false);
  assert.equal(n, 1); // 通知は一度だけ
  assert.ok(S.hasSaveFailed());
  let late = 0;
  S.onSaveFail(() => late++); // すでに失敗していれば、登録時にすぐ呼ばれる
  assert.equal(late, 1);
  assert.equal(S.probeStorage(), false);
  off();
});

test("設定の移行: 旧版で cpuLevel を固定していた人は cpuAuto:false", () => {
  store.set("shogi.settings", JSON.stringify({ dailyCount: 10, cpuLevel: 5, gameSide: "random" }));
  const s = S.loadSettings();
  assert.equal(s.cpuAuto, false);
  assert.equal(s.cpuRating, 5);
  assert.equal(s.cpuLevel, 5);
  // 新版の保存値はそのまま
  store.set("shogi.settings", JSON.stringify({ cpuLevel: 5, cpuAuto: true, cpuRating: 4.5 }));
  assert.equal(S.loadSettings().cpuAuto, true);
  assert.equal(S.loadSettings().cpuRating, 4.5);
  // 保存が何も無ければ既定
  store.clear();
  assert.equal(S.loadSettings().cpuAuto, true);
});

test("設定の移行: 数値の項目が壊れていたら既定値", () => {
  store.set("shogi.settings", JSON.stringify({ dailyCount: "abc", josekiCount: null, cpuLevel: "x", cpuRating: "x", allow3: "yes", warsName: 5 }));
  const s = S.loadSettings();
  assert.equal(s.dailyCount, S.DEFAULT_SETTINGS.dailyCount);
  assert.equal(s.josekiCount, S.DEFAULT_SETTINGS.josekiCount);
  assert.equal(s.cpuLevel, S.DEFAULT_SETTINGS.cpuLevel);
  assert.equal(s.cpuRating, S.DEFAULT_SETTINGS.cpuRating);
  assert.equal(s.cpuAuto, true);
  assert.equal(s.allow3, false);
  assert.equal(s.warsName, "");
});

test("saveGames: 日付の新しい順に並べ直し、上限で古いほうを切る（Z と +09:00 の混在）", () => {
  const g = (id, startedAt) => ({ id, startedAt });
  const recs = [
    g("old-import", "2020-01-01T00:00:00+09:00"),
    g("cpu-new", "2026-10-20T03:00:00.000Z"),
    g("import-mid", "2026-10-20T11:30:00+09:00"), // = 02:30Z
    g("broken", "???"),
  ];
  assert.ok(S.saveGames(recs));
  assert.deepEqual(S.loadGames().map((x) => x.id), ["cpu-new", "import-mid", "old-import", "broken"]);
  const many = Array.from({ length: S.GAME_LIMIT + 5 }, (_, i) => g("g" + i, new Date(Date.UTC(2026, 0, 1 + i)).toISOString()));
  S.saveGames([...many.slice(-1), ...many.slice(0, -1)]);
  const saved = S.loadGames();
  assert.equal(saved.length, S.GAME_LIMIT);
  assert.equal(saved[0].id, "g" + (S.GAME_LIMIT + 4)); // 新しいものが残る
  assert.ok(!saved.some((x) => x.id === "g0"));
});

test("newId: 文字列で、続けて作っても重ならない", () => {
  const ids = new Set(Array.from({ length: 500 }, () => S.newId()));
  assert.equal(ids.size, 500);
  const saved = Object.getOwnPropertyDescriptor(globalThis, "crypto");
  Object.defineProperty(globalThis, "crypto", { value: undefined, configurable: true });
  try {
    assert.match(S.newId(), /^[0-9a-z]+$/);
  } finally {
    if (saved) Object.defineProperty(globalThis, "crypto", saved); else delete globalThis.crypto;
  }
});

test("migrateSettings: cpuLevel だけある旧設定は固定のまま、cpuRating は cpuLevel で初期化", () => {
  const old = S.migrateSettings({ cpuLevel: 5 });
  assert.equal(old.cpuAuto, false);
  assert.equal(old.cpuRating, 5);
  assert.equal(old.cpuLevel, 5);
  // cpuRating が既にあれば、その値を使う
  const both = S.migrateSettings({ cpuLevel: 5, cpuRating: 2.5 });
  assert.equal(both.cpuAuto, false);
  assert.equal(both.cpuRating, 2.5);
  // cpuLevel が数値でなければ、固定とは見なさず既定の自動調整のまま
  const bad = S.migrateSettings({ cpuLevel: "5" });
  assert.equal(bad.cpuAuto, true);
  assert.equal(bad.cpuLevel, S.DEFAULT_SETTINGS.cpuLevel);
  assert.equal(S.migrateSettings({ cpuLevel: NaN }).cpuAuto, true);
  assert.equal(S.migrateSettings({ cpuLevel: null }).cpuAuto, true);
  // cpuAuto がある新版は cpuLevel があっても触らない
  const modern = S.migrateSettings({ cpuLevel: 5, cpuAuto: true });
  assert.equal(modern.cpuAuto, true);
  assert.equal(modern.cpuRating, S.DEFAULT_SETTINGS.cpuRating);
});

test("migrateSettings: 数値の項目が NaN・null・文字列・Infinity なら既定値", () => {
  const d = S.DEFAULT_SETTINGS;
  for (const bad of [NaN, null, "5", Infinity, true, []]) {
    const s = S.migrateSettings({ dailyCount: bad, josekiCount: bad, cpuRating: bad });
    assert.equal(s.dailyCount, d.dailyCount, `dailyCount=${String(bad)}`);
    assert.equal(s.josekiCount, d.josekiCount, `josekiCount=${String(bad)}`);
    assert.equal(s.cpuRating, d.cpuRating, `cpuRating=${String(bad)}`);
  }
  // 正しい数値（0 や小数を含む）はそのまま
  const ok = S.migrateSettings({ dailyCount: 0, cpuRating: 4.5 });
  assert.equal(ok.dailyCount, 0);
  assert.equal(ok.cpuRating, 4.5);
});

test("migrateSettings: 真偽値・文字列の型違いは既定値", () => {
  const d = S.DEFAULT_SETTINGS;
  const s = S.migrateSettings({ allow3: 1, gamePractice: "true", cpuAuto: "yes", gameSide: 3, warsName: null });
  assert.equal(s.allow3, d.allow3);
  assert.equal(s.gamePractice, d.gamePractice);
  assert.equal(s.cpuAuto, d.cpuAuto);
  assert.equal(s.gameSide, d.gameSide);
  assert.equal(s.warsName, d.warsName);
  // 正しい型の値は採用される
  const t = S.migrateSettings({ allow3: true, gamePractice: true, warsName: "abc", gameSide: "gote" });
  assert.equal(t.allow3, true);
  assert.equal(t.gamePractice, true);
  assert.equal(t.warsName, "abc");
  assert.equal(t.gameSide, "gote");
});

test("migrateSettings: null・配列・文字列・数値が来たら既定値一式（入力は変えない）", () => {
  const d = S.DEFAULT_SETTINGS;
  for (const junk of [null, undefined, [], [1, 2], "abc", 5, true]) {
    assert.deepEqual(S.migrateSettings(junk), d, `入力 ${JSON.stringify(junk)}`);
  }
  const back = S.migrateSettings(null);
  assert.notEqual(back, d); // 既定値の本体を渡さない（呼び出し側が書き換えても壊れない）
  const input = { dailyCount: 7, cpuLevel: 2 };
  S.migrateSettings(input);
  assert.deepEqual(input, { dailyCount: 7, cpuLevel: 2 });
});

test("migrateSettings: 余計な項目は残り、保存されていない項目は既定値で埋まる", () => {
  const s = S.migrateSettings({ dailyCount: 4, extra: "x" });
  assert.equal(s.dailyCount, 4);
  assert.equal(s.extra, "x");
  assert.equal(s.josekiCount, S.DEFAULT_SETTINGS.josekiCount);
  assert.equal(s.cpuAuto, true);
});

test("migrateSettings: 旧設定の cpuRating が null でも、固定していた cpuLevel を引き継ぐ", () => {
  const s = S.migrateSettings({ cpuLevel: 5, cpuRating: null });
  assert.equal(s.cpuAuto, false);
  assert.equal(s.cpuRating, 5);
});
