// 将棋ウォーズの棋譜取り込み: 対局記録の組み立て・重複判定・名前の比較（画面には依存しない）
import { SENTE, GOTE } from "../engine/shogi.js";
import { newId } from "./storage.js";

// 名前の末尾の段級位（「3級」「初段」「五段」「(3級)」など）を外す
const RANK = "(?:初段|[0-9一二三四五六七八九十]+\\s*[級段])";
const RANK_TAIL = new RegExp(`[\\s]*[\\(\\[【]?[\\s]*${RANK}[\\s]*[\\)\\]】]?$`);
export function normalizeName(name) {
  let s = String(name ?? "").normalize("NFKC").trim();
  const t = s.replace(RANK_TAIL, "").trim();
  if (t) s = t; // 段級位だけの文字列は消さない
  return s.toLowerCase();
}
export const sameName = (a, b) => {
  const x = normalizeName(a);
  return x !== "" && x === normalizeName(b);
};

// 名前が一致する側を me（SENTE/GOTE）にする。決められなければ null（両方一致も null）
export function pickMe(players, warsName) {
  if (!warsName || !players) return null;
  const s = sameName(players.sente, warsName), g = sameName(players.gote, warsName);
  if (s === g) return null;
  return s ? SENTE : GOTE;
}

// me から見た結果。winner が null なら引き分け
export function resultFor(me, winner) {
  if (winner == null) return "draw";
  return winner === me ? "win" : "lose";
}

// 終局の記載がなく、勝敗が分からない棋譜か（千日手・持将棋などの本当の引き分けは含まない）。確認画面で結果を選ばせる
export const needsResult = (parsed) => parsed.winner == null && (parsed.reason || "unknown") === "unknown";

const moveKey = (m) => `${m.drop || 0}:${m.drop ? -1 : m.from}:${m.to}:${m.promote ? 1 : 0}`;
// 同じ棋譜かどうかの判定用。開始局面＋手の並び＋日時。
// 日時が無い棋譜は手の並びだけだと別の対局と取り違えるので、先手・後手の名前と棋戦も含める
export const importKey = (parsed) => {
  const base = [parsed.startSfen, parsed.moves.map(moveKey).join(","), parsed.startedAt || ""];
  if (parsed.startedAt) return base.join("|");
  return [...base, parsed.players?.sente || "", parsed.players?.gote || "", parsed.event || ""].join("|");
};
// 保存済みの記録の比較用キー。日時があれば importKey のまま。
// 旧版で保存した日時なしのキー（3つ組）は、記録の players / event から新しい形に作り直す
const recordKey = (g) => {
  const k = String(g.importKey ?? "");
  const parts = k.split("|");
  if (parts.length === 3 && parts[2] === "") {
    return [...parts, g.players?.sente || "", g.players?.gote || "", g.event || ""].join("|");
  }
  return k;
};
export const findDuplicate = (games, parsed) => {
  const k = importKey(parsed);
  return games.find((g) => g.source === "wars" && recordKey(g) === k) || null;
};

// 取り込んだ棋譜 → 対局記録（ui/game.js の finish と同じ項目＋ source / players / event / level:null）
export function buildRecord(parsed, me, { now = new Date(), id, result } = {}) {
  return {
    id: id || newId(),
    startedAt: parsed.startedAt || now.toISOString(),
    me, level: null, auto: false, // result は、結果が分からない棋譜で本人が選んだ値があればそれ
    result: result || resultFor(me, parsed.winner), reason: parsed.reason || "unknown",
    startSfen: parsed.startSfen, moves: parsed.moves.slice(),
    source: "wars",
    players: { sente: parsed.players?.sente || "", gote: parsed.players?.gote || "" },
    event: parsed.event || "",
    importKey: importKey(parsed),
  };
}
