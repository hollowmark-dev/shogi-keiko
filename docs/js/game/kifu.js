// 対局の棋譜: KIF 形式への変換・千日手の判定・再生用の局面列。画面には依存しない。
import { parseSfen, makeMove, toSfen, inCheck, SENTE, GOTE, pieceType, canPromoteMove, fileOf, rankOf } from "../engine/shogi.js";
import { PIECE_NAME, squareName, moveToKif } from "../engine/notation.js";
import { START_SFEN } from "../engine/kif.js";

export const RESULT_LABEL = { win: "勝", lose: "負", draw: "千日手" };
export const REASON_LABEL = {
  mate: "詰み", resign: "投了", repetition: "千日手", perpetual: "連続王手の千日手",
  declare: "入玉宣言", timeout: "時間切れ", illegal: "反則", impasse: "持将棋", abort: "中断", unknown: "不明",
};

// 同一局面の判定用。盤・持ち駒・手番がそろえば同じ文字列になる
export const positionKey = (pos) => toSfen(pos);

// 千日手の判定。
//   keys[j]   … j手指した後の局面（keys[0] は開始局面）
//   checks[j] … j手目で王手をかけたか（checks[0] は false）
//   startTurn … 開始局面の手番
// 最後の局面が4回目なら { type: "draw" } か { type: "perpetual", loser }（王手をかけ続けた側が負け）。まだなら null
export function judgeRepetition(keys, checks, startTurn = SENTE) {
  const n = keys.length - 1;
  const hits = [];
  for (let i = 0; i <= n; i++) if (keys[i] === keys[n]) hits.push(i);
  if (hits.length < 4) return null;
  const from = hits[hits.length - 4];
  const allCheck = [true, true];
  for (let j = from + 1; j <= n; j++) {
    const mover = (startTurn + j - 1) % 2;
    if (!checks[j]) allCheck[mover] = false;
  }
  if (allCheck[SENTE] && !allCheck[GOTE]) return { type: "perpetual", loser: SENTE };
  if (allCheck[GOTE] && !allCheck[SENTE]) return { type: "perpetual", loser: GOTE };
  return { type: "draw" };
}

// 手順を再生して [{ move, kif(▲７六歩 形式), pos(指した後), key, check(王手をかけたか) }] を返す
export function replay(startSfen, moves) {
  let pos = parseSfen(startSfen);
  let prevTo = -1;
  return moves.map((m) => {
    const kif = moveToKif(pos, m, prevTo);
    pos = makeMove(pos, m);
    prevTo = m.to;
    return { move: m, kif, pos, key: positionKey(pos), check: inCheck(pos, pos.turn) };
  });
}

// KIF の1手分。７六歩(77)・同　銀(31)・２二角成(88)・５五角打
export function kifMoveText(pos, m, prevTo = -1) {
  const dest = m.to === prevTo ? "同　" : squareName(m.to);
  if (m.drop) return `${dest}${PIECE_NAME[m.drop]}打`;
  const t = pieceType(pos.board[m.from]);
  const promo = m.promote ? "成" : canPromoteMove(pos, m) ? "不成" : "";
  return `${dest}${PIECE_NAME[t]}${promo}(${fileOf(m.from)}${rankOf(m.from)})`;
}

const pad2 = (n) => String(n).padStart(2, "0");
export function formatDateTime(date, withSeconds = false) {
  const d = `${date.getFullYear()}/${pad2(date.getMonth() + 1)}/${pad2(date.getDate())}`;
  const t = `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
  return `${d} ${t}${withSeconds ? ":" + pad2(date.getSeconds()) : ""}`;
}

export const isWars = (rec) => rec.source === "wars";
// 取り込んだ対局の相手の名前
export const opponentName = (rec) => (rec.players && (rec.me === SENTE ? rec.players.gote : rec.players.sente)) || "相手";
// 対局の相手の説明（一覧・再生画面用）。「CPU レベル3」「将棋ウォーズ・相手 名前」
export const opponentLabel = (rec) => (isWars(rec) ? `将棋ウォーズ・相手 ${opponentName(rec)}` : `レベル${rec.level}`);
export const playerName = (rec, color) => {
  if (isWars(rec)) return (color === SENTE ? rec.players?.sente : rec.players?.gote) || (color === rec.me ? "あなた" : "相手");
  return color === rec.me ? "あなた" : `CPU(Lv${rec.level})`;
};

// 「あなたの勝ち（詰み）」のような短い説明
export function resultText(rec) {
  if (rec.result === "draw") return `${REASON_LABEL[rec.reason] || "千日手"}（引き分け）`;
  const who = rec.result === "win" ? "あなたの勝ち" : "あなたの負け";
  if (rec.reason === "resign") return `${rec.result === "win" ? (isWars(rec) ? "相手が投了。" : "CPUが投了。") : "投了。"}${who}`;
  if (rec.reason === "perpetual") return `連続王手の千日手で${who}`;
  return `${REASON_LABEL[rec.reason] || ""}で${who}`;
}

const TIME = "( 0:00/00:00:00)";
const line = (n, text) => `${String(n).padStart(4)} ${text.padEnd(12, " ")}${TIME}`;

// rec: { startedAt, me, level, result, reason, startSfen, moves } → KIF テキスト
export function gameToKif(rec) {
  const hirate = rec.startSfen === START_SFEN;
  const out = [
    "# KIF version=2.0 encoding=UTF-8",
    `開始日時：${formatDateTime(new Date(rec.startedAt), true)}`,
    `手合割：${hirate ? "平手" : "その他"}`,
  ];
  if (!hirate) out.push(`# 開始局面 ${rec.startSfen}`);
  out.push(`先手：${playerName(rec, SENTE)}`, `後手：${playerName(rec, GOTE)}`, "手数----指手---------消費時間--");
  let pos = parseSfen(rec.startSfen);
  let prevTo = -1;
  rec.moves.forEach((m, i) => {
    out.push(line(i + 1, kifMoveText(pos, m, prevTo)));
    pos = makeMove(pos, m);
    prevTo = m.to;
  });
  const n = rec.moves.length;
  const END = { mate: "詰み", resign: "投了", repetition: "千日手", perpetual: "反則負け", timeout: "切れ負け", illegal: "反則負け", impasse: "持将棋", declare: "入玉勝ち" };
  out.push(line(n + 1, END[rec.reason] || "中断"));
  if (rec.result === "draw") out.push(`まで${n}手で${rec.reason === "impasse" ? "持将棋" : "千日手"}`);
  else {
    const winner = rec.result === "win" ? rec.me : rec.me ^ 1;
    out.push(`まで${n}手で${winner === SENTE ? "先手" : "後手"}の勝ち`);
  }
  return out.join("\n") + "\n";
}
