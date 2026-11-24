// localStorage の読み書き（すべて try/catch。使えなくても動く）
import { settingOf } from "../engine/accuracy.js";

const PREFIX = "shogi.";

// 保存に失敗したかどうかの状態と、その購読（画面側がバナーを出すのに使う）
let saveFailed = false;
const failListeners = new Set();
function markFailed() {
  if (saveFailed) return;
  saveFailed = true;
  for (const fn of [...failListeners]) { try { fn(); } catch { /* 画面側の失敗は無視 */ } }
}
export const hasSaveFailed = () => saveFailed;
// 保存に失敗したとき fn() を呼ぶ。すでに失敗していればすぐ呼ぶ。購読をやめる関数を返す
export function onSaveFail(fn) {
  failListeners.add(fn);
  if (saveFailed) { try { fn(); } catch { /* 無視 */ } }
  return () => failListeners.delete(fn);
}
// 書き込みテスト（起動時に呼ぶ）。書けなければ失敗扱いにして false
export function probeStorage() {
  try {
    localStorage.setItem(PREFIX + "probe", "1");
    localStorage.removeItem(PREFIX + "probe");
    return true;
  } catch { markFailed(); return false; }
}
// ブラウザに「消さないで」と頼む（失敗は無視）
export function requestPersist() {
  try { Promise.resolve(navigator.storage?.persist?.()).catch(() => {}); } catch { /* 無視 */ }
}

// 対局記録などの id。crypto.randomUUID があればそれ、無ければ時刻＋乱数
export function newId() {
  try {
    if (typeof globalThis.crypto?.randomUUID === "function") return globalThis.crypto.randomUUID();
  } catch { /* 下へ */ }
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

const kindOf = (v) => (Array.isArray(v) ? "array" : v === null ? "null" : typeof v);
function get(key, fallback) {
  try {
    const v = localStorage.getItem(PREFIX + key);
    if (v == null) return fallback;
    const parsed = JSON.parse(v);
    // 型がフォールバックと違う（配列のはずが null など）なら、壊れた記録としてフォールバックを返す
    if (fallback !== null && kindOf(parsed) !== kindOf(fallback)) return fallback;
    return parsed;
  } catch { return fallback; }
}
function set(key, value) {
  try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); return true; } catch { markFailed(); return false; }
}

// 問題ごとの記録 { id: { box, due, correct, wrong, last } }
export const loadProgress = () => get("progress", {});
export const saveProgress = (p) => set("progress", p);

// 定跡の手順ごとの記録（詰将棋と同じ形）
export const loadJosekiProgress = () => get("joseki", {});
export const saveJosekiProgress = (p) => set("joseki", p);

export const DEFAULT_SETTINGS = { dailyCount: 10, allow3: false, josekiCount: 3, cpuLevel: 3, gameSide: "random",
  // CPUの強さの自動調整（game/autolevel.js）。cpuRating は小数のレベル、autoPlayed は自動で指した局数
  cpuAuto: true, cpuRating: 3, autoPlayed: 0,
  // CPU対局を四間飛車の練習モード（自分は後手・CPUは居飛車の定跡から指す）で始めるか
  gamePractice: false,
  // 将棋ウォーズの自分の名前（棋譜の取り込みで、どちらが自分かを自動で選ぶのに使う）
  warsName: "",
  // 解析の精度（engine/accuracy.js）: "auto" | "standard" | "deep"
  analysisLevel: "auto" };
// 保存された設定を今の形に直す。旧版で cpuLevel を固定していた人（cpuAuto が無い）は、固定のまま引き継ぐ。
// 数値・真偽値の項目は型を検査し、だめなら既定値
export function migrateSettings(stored) {
  const src = stored && typeof stored === "object" && !Array.isArray(stored) ? { ...stored } : {};
  if (src.cpuAuto === undefined && Number.isFinite(src.cpuLevel)) {
    src.cpuAuto = false;
    if (!Number.isFinite(src.cpuRating)) src.cpuRating = src.cpuLevel;
  }
  const out = { ...DEFAULT_SETTINGS, ...src };
  out.analysisLevel = settingOf(out.analysisLevel); // 旧設定・不正な値は auto
  for (const [k, d] of Object.entries(DEFAULT_SETTINGS)) {
    if (typeof d === "number" && !Number.isFinite(out[k])) out[k] = d;
    else if (typeof d === "boolean" && typeof out[k] !== "boolean") out[k] = d;
    else if (typeof d === "string" && typeof out[k] !== "string") out[k] = d;
  }
  return out;
}
export const loadSettings = () => migrateSettings(get("settings", {}));
export const saveSettings = (s) => set("settings", s);

// 日ごとの記録 { "2026-10-04": { tsume: true, solved, correct, menu: { kata: true, ... } } }
export const loadDays = () => get("days", {});
export const saveDays = (d) => set("days", d);

export function firstDay(today) {
  let d = get("firstDay", null);
  if (typeof d !== "string" || !d) { d = today; set("firstDay", d); }
  return d;
}

// CPU との対局の記録（新しい順・直近 GAME_LIMIT 局まで）
// { id, startedAt, me, level, result: "win"|"lose"|"draw", reason, startSfen, moves,
//   取り込み分（将棋ウォーズ）は source: "wars", level: null, players: { sente, gote }, event, importKey も持つ
//   analysis?: { v: 1, nodes, evals, at } }  analysis は棋譜解析の結果（解析したときだけ付く）
export const GAME_LIMIT = 100;
export const loadGames = () => get("games", []);
// 日付の新しい順に並べ直してから上限で切る（古い日付の棋譜を取り込んでも、新しい対局が先に消えない）。
// startedAt は CPU戦が Z、取り込みが +09:00 と混在するので Date で比べる。読めない日付は最も古い扱い（同じなら今の順を保つ）
const timeOf = (g) => { const t = Date.parse(g?.startedAt); return Number.isNaN(t) ? -Infinity : t; };
export const saveGames = (list) => {
  const sorted = list.map((g, i) => [g, i]).sort((a, b) => {
    const x = timeOf(a[0]), y = timeOf(b[0]);
    return x === y ? a[1] - b[1] : y > x ? 1 : -1;
  }).map(([g]) => g);
  return set("games", sorted.slice(0, GAME_LIMIT));
};
// 同じ id の対局記録を置き換えて保存する（解析結果の追記など）。見つからなければ何もせず false
export function updateGame(rec) {
  const list = loadGames();
  const i = list.findIndex((g) => g.id === rec.id);
  if (i < 0) return false;
  list[i] = rec;
  return saveGames(list);
}

// 悪手ドリル（解析で見つかった自分の悪手）。問題は古い順に最大200件。
// 問題の形は game/mistakes.js、進み具合は詰将棋と同じ形 { id: { box, due, correct, wrong, last, first } }
export const loadMistakes = () => get("mistakes", []);
export const saveMistakes = (list) => set("mistakes", list);
export const loadMistakeProgress = () => get("mistakeProgress", {});
export const saveMistakeProgress = (p) => set("mistakeProgress", p);
// 問題への登録を済ませた対局の id（悪手が0件の対局も含む。上限で消えた問題を拾い直さないため）
export const loadMistakeGames = () => get("mistakeGames", []);
export const saveMistakeGames = (ids) => set("mistakeGames", ids);

// ---- バックアップ（shogi. で始まるキーをすべて1つのJSONにまとめる） ----
export const BACKUP_APP = "shogi-keiko";
export const BACKUP_VERSION = 1;
const isPlain = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

function ownKeys() {
  const keys = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (typeof k === "string" && k.startsWith(PREFIX) && k !== PREFIX + "probe") keys.push(k);
  }
  return keys;
}
// 書き出し用のオブジェクトを作る（純粋）。entries は { キー: 文字列 }。shogi. 以外のキーは入れない
export function buildBackup(entries, now = new Date()) {
  const data = {};
  for (const [k, v] of Object.entries(entries || {})) {
    if (k.startsWith(PREFIX) && k !== PREFIX + "probe" && typeof v === "string") data[k] = v;
  }
  return { app: BACKUP_APP, version: BACKUP_VERSION, exportedAt: now.toISOString(), data };
}
export function exportAll(now = new Date()) {
  const entries = {};
  for (const k of ownKeys()) { try { entries[k] = localStorage.getItem(k); } catch { /* 読めないキーは飛ばす */ } }
  return buildBackup(entries, now);
}
// 読み込むファイルの検査（純粋）。→ { ok: true, count } か { ok: false, error }
export function validateBackup(obj) {
  if (!isPlain(obj)) return { ok: false, error: "バックアップファイルの形式が違います。" };
  if (obj.app !== BACKUP_APP) return { ok: false, error: "将棋けいこ帳のバックアップファイルではありません。" };
  if (obj.version !== BACKUP_VERSION) return { ok: false, error: "このバージョンのバックアップは読み込めません。" };
  if (!isPlain(obj.data)) return { ok: false, error: "バックアップの中身が壊れています。" };
  const keys = Object.keys(obj.data);
  for (const k of keys) {
    if (!k.startsWith(PREFIX)) return { ok: false, error: "関係のないデータが含まれているため、読み込めません。" };
    const v = obj.data[k];
    if (typeof v !== "string") return { ok: false, error: "バックアップの中身が壊れています。" };
    try { JSON.parse(v); } catch { return { ok: false, error: "バックアップの中身が壊れています。" }; }
  }
  return { ok: true, count: keys.length };
}
// 今の記録をすべて置き換える。途中で書けなくなったら元に戻す。→ { ok } か { ok: false, error }
export function importAll(obj) {
  const v = validateBackup(obj);
  if (!v.ok) return v;
  const old = {};
  try {
    for (const k of ownKeys()) old[k] = localStorage.getItem(k);
    for (const k of Object.keys(old)) localStorage.removeItem(k);
    for (const [k, val] of Object.entries(obj.data)) localStorage.setItem(k, val);
    return { ok: true, count: v.count };
  } catch {
    try {
      for (const k of ownKeys()) localStorage.removeItem(k);
      for (const [k, val] of Object.entries(old)) localStorage.setItem(k, val);
    } catch { /* 戻せなければ諦める */ }
    return { ok: false, error: "保存できませんでした（ブラウザの保存領域が使えません）。今の記録はそのままです。" };
  }
}
// shogi-keiko-YYYYMMDD.json（ローカルの日付）
export function backupFileName(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `shogi-keiko-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}.json`;
}
