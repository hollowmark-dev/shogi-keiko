// CPUの強さの自動調整。勝ったら少し強く、負けたら少し弱くして、勝率50%前後に落ち着かせる
import { MAX_LEVEL } from "../engine/strength.js";

// 最初の数局は大きく動かして早く合わせ、その後は小刻みにする
export const FIRST_GAMES = 5;
export const STEP_FIRST = 0.8;
export const STEP = 0.4;

const clamp = (x) => Math.min(MAX_LEVEL, Math.max(1, x));
const round1 = (x) => Math.round(x * 10) / 10;

// level: いまのレベル（小数）、result: "win" | "lose" | "draw"、played: これまでに自動調整した局数
export function nextLevel(level, result, played = 0) {
  const step = played < FIRST_GAMES ? STEP_FIRST : STEP;
  const d = result === "win" ? step : result === "lose" ? -step : 0;
  return round1(clamp(level + d));
}

// 直近 n 局（引き分けを除く）の勝率。対局が無ければ null
export function recentWinRate(games, n = 10) {
  const g = games.filter((x) => x.source !== "wars" && (x.result === "win" || x.result === "lose")).slice(0, n);
  if (!g.length) return null;
  return { rate: g.filter((x) => x.result === "win").length / g.length, count: g.length };
}

// 表示用（3 → "3"、3.4 → "3.4"）
export const levelLabel = (level) => String(round1(level));
