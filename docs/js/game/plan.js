// 学習プラン（振り飛車・1日30分・半年で将棋ウォーズ初段）
import { dayNum } from "./srs.js";

export const PHASES = [
  {
    name: "第1段階　勘を戻す", from: 0, to: 28,
    goals: ["1手詰・3手詰を毎日10問", "戦法を四間飛車＋美濃囲いに決める", "10分切れ負けを1日1局"],
  },
  {
    name: "第2段階　勝ち方を覚える", from: 28, to: 91,
    goals: ["3手詰・5手詰が中心", "寄せの手筋（頭金・腹銀・美濃崩し）", "四間飛車で、相手の主な作戦3〜4通りへの応じ方", "負けた将棋の振り返り"],
  },
  {
    name: "第3段階　初段の壁", from: 91, to: 183,
    goals: ["5〜7手詰", "中盤の手筋（歩の使い方・玉の早逃げ）", "対抗形での囲いの崩し方"],
  },
];

export function currentPhase(firstDay, today) {
  const d = dayNum(today) - dayNum(firstDay);
  const i = PHASES.findIndex((p) => d >= p.from && d < p.to);
  const idx = i < 0 ? PHASES.length - 1 : i;
  return { ...PHASES[idx], index: idx, day: d + 1, week: Math.floor(d / 7) + 1 };
}

// 毎日のメニュー（合計30分）。auto のものは、その練習を最後までやると自動でつく。act はホームの行の行き先
export const MENU = [
  { key: "tsume", label: "詰将棋", min: 10, note: "今日の問題を解く", auto: "tsume", act: "daily" },
  { key: "kata", label: "定跡", min: 5, note: "四間飛車の定跡ドリル", auto: "joseki", act: "joseki" },
  { key: "game", label: "対局", min: 10, note: "CPUと1局（ウォーズの棋譜の取り込みでもよい）", act: "game" },
  { key: "review", label: "振り返り", min: 5, note: "悪手ドリルを解く", act: "drill" },
];

// 行の番号（明朝で出す。収録字: 一〜四）
export const MENU_NUMS = ["一", "二", "三", "四", "五", "六"];

// ホームの行の1行の補足（目安の分・件数）。o: { dailyCount, josekiCount, due(詰将棋の復習の数), mistakeN(悪手の数), dueM(悪手の期限の数) }
export function menuMeta(m, o = {}) {
  const min = `${m.min}分`;
  if (m.key === "tsume") return `${min}・${o.dailyCount}問${o.due ? `・復習${o.due}` : ""}`;
  if (m.key === "kata") return `${min}・${o.josekiCount}本`;
  if (m.key === "game") return `${min}・1局`;
  if (m.key === "review") return o.mistakeN ? `${min}・${o.dueM ? `期限${o.dueM}問` : "期限なし"}` : `${min}・まず対局を解析`;
  return min;
}

// 「11月26日」（today は YYYY-MM-DD）
export function dateLabel(today) {
  const [, m, d] = String(today).split("-").map(Number);
  return m && d ? `${m}月${d}日` : "";
}

// 未完了の最初の行の番号（全部終わっていれば -1）
export function nextMenuIndex(menu, isDone) {
  const i = menu.findIndex((m) => !isDone(m));
  return i < 0 ? -1 : i;
}

// 取り込んだ対局の開始日時（ISO文字列）が、ローカルの today（YYYY-MM-DD）の日か
export function isPlayedOn(startedAt, today) {
  if (!startedAt) return false;
  const d = new Date(startedAt);
  if (Number.isNaN(d.getTime())) return false;
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}` === today;
}

// ---- 日ごとの記録（days[日付] = { solved, correct, menu, tsume?, joseki? }） ----
// 保存済みの形はそのまま: 自動でつく行（auto）は直下の d.tsume・d.joseki、手でつける行は d.menu[key]
// その日の記録を返す（なければ作る）
export function touchDay(days, today) {
  return (days[today] ||= { solved: 0, correct: 0, menu: {} });
}
// メニューの行 key（MENU の key）を完了にする。done に false を渡すと外す。その日の記録を返す
export function markDone(days, today, key, done = true) {
  const d = touchDay(days, today);
  const auto = MENU.find((m) => m.key === key)?.auto;
  if (auto) d[auto] = done;
  else d.menu = { ...(d.menu || {}), [key]: done };
  return d;
}
// その日の記録 day（無くてもよい）で、メニューの行 key が完了しているか
export function isDone(day, key) {
  const auto = MENU.find((m) => m.key === key)?.auto;
  return auto ? !!day?.[auto] : !!day?.menu?.[key];
}
// 今日の記録の「対局」にチェックを付ける（なければ作る）。その日の記録を返す
export const markGameDone = (days, today) => markDone(days, today, "game");

// 経過時間（自分の考えた時間）。ms は確定ぶん、since は今の手番の開始時刻（止まっているときは null）
export function thinkTotal(ms, since, now) {
  return (ms || 0) + (since == null ? 0 : Math.max(0, now - since));
}
// 3:12 の形。1時間を超えたら 1:02:03
export function formatClock(ms) {
  const t = Math.max(0, Math.floor((ms || 0) / 1000));
  const s = t % 60, m = Math.floor(t / 60) % 60, h = Math.floor(t / 3600);
  const ss = String(s).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}
// 自分の指した手数（先手なら 1・3・5手目…）
export function myMoveCount(totalMoves, isSente) {
  return isSente ? Math.ceil(totalMoves / 2) : Math.floor(totalMoves / 2);
}
// 1手あたりの平均（秒・小数1桁）。手数が0なら null
export function avgThinkSeconds(ms, count) {
  return count > 0 ? Math.round(((ms || 0) / count) / 100) / 10 : null;
}

// ---- 直近の稽古の列（ホームの題の下の丸の列） ----
// その日の記録に、メニューのどれか1つでも完了の印があるか（稽古した日）
export const isPracticeDay = (day) => MENU.some((m) => isDone(day, m.key));
// today（YYYY-MM-DD）までの直近 n 日（既定14）。古い日から今日の順。→ [{ date, done, today }]
export function recentDays(days, today, n = 14) {
  const base = dayNum(today);
  const key = (num) => new Date(num * 86400000).toISOString().slice(0, 10);
  return Array.from({ length: n }, (_, i) => {
    const date = key(base - (n - 1 - i));
    return { date, done: isPracticeDay(days?.[date]), today: date === today };
  });
}
