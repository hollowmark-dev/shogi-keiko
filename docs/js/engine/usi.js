// USI プロトコルとの変換（手・position コマンド・info / bestmove の解析）。依存なし。
//
// 内部の手形式は shogi.js に従う: 盤上の移動 { from, to, promote }、打つ手 { drop, to }。
// USI の筋は数字（1〜9）、段は a〜i（一段目 = a）。例: 7g7f、8h2b+、P*5e。

import { P, L, N, S, G, B, R, toSq, fileOf, rankOf, legalMoves, sameMove } from "./shogi.js";
import { START_SFEN } from "./kif.js";

const DROP_CHAR = { [P]: "P", [L]: "L", [N]: "N", [S]: "S", [G]: "G", [B]: "B", [R]: "R" };
const DROP_TYPE = { P, L, N, S, G, B, R };
const RANK_LETTERS = "abcdefghi";

const sqToUsi = (s) => `${fileOf(s)}${RANK_LETTERS[rankOf(s) - 1]}`;

// 内部の手 → USI 文字列。例: { from, to, promote: true } → "8h2b+", { drop: P, to } → "P*5e"
export function moveToUsi(m) {
  if (m.drop) return `${DROP_CHAR[m.drop]}*${sqToUsi(m.to)}`;
  return sqToUsi(m.from) + sqToUsi(m.to) + (m.promote ? "+" : "");
}

// USI 文字列 → 合法手（legalMoves(pos) の要素そのもの）。
// 返り値は次のいずれか:
//   - 合法手オブジェクト（内部形式）
//   - "resign" / "win"（入力をそのまま文字列で返す。呼び出し側で手と区別すること）
//   - null（形式が不正、または pos で合法でない手）
export function usiToMove(pos, usi) {
  if (usi === "resign" || usi === "win") return usi;

  const drop = /^([PLNSGBR])\*([1-9])([a-i])$/.exec(usi);
  if (drop) {
    const candidate = {
      from: -1,
      to: toSq(Number(drop[2]), RANK_LETTERS.indexOf(drop[3]) + 1),
      drop: DROP_TYPE[drop[1]],
    };
    return legalMoves(pos).find((x) => sameMove(candidate, x)) ?? null;
  }

  const board = /^([1-9])([a-i])([1-9])([a-i])(\+?)$/.exec(usi);
  if (board) {
    const candidate = {
      from: toSq(Number(board[1]), RANK_LETTERS.indexOf(board[2]) + 1),
      to: toSq(Number(board[3]), RANK_LETTERS.indexOf(board[4]) + 1),
      drop: 0,
      promote: board[5] === "+",
    };
    return legalMoves(pos).find((x) => sameMove(candidate, x)) ?? null;
  }

  return null;
}

// position コマンドを作る。
//   startSfen が平手初期局面（START_SFEN）なら "position startpos moves ..."
//   それ以外は "position sfen <sfen> 1 moves ..."（手数フィールドが無い3フィールドのSFENには " 1" を足す）
//   moves が空なら moves 以下は付けない。moves は USI 文字列の配列。
export function positionCommand(startSfen, moves = []) {
  const fields = startSfen.trim().split(/\s+/);
  const isStart = fields.slice(0, 3).join(" ") === START_SFEN.split(/\s+/).slice(0, 3).join(" ");
  const head = isStart
    ? "position startpos"
    : "position sfen " + (fields.length === 3 ? [...fields, "1"] : fields).join(" ");
  return moves.length ? `${head} moves ${moves.join(" ")}` : head;
}

// エンジンの info 行を解析する。
//   "info depth 10 seldepth 12 score cp 123 multipv 2 nodes 1000 pv 7g7f 3c3d"
//   → { depth: 10, multipv: 2, scoreCp: 123, mate: null, nodes: 1000, pv: ["7g7f", "3c3d"] }
// - score mate N は mate に N、scoreCp は null。"mate +" は Infinity、"mate -" は -Infinity。
// - multipv が無い行は 1（USI の既定値）。depth / nodes が無い行は null。
// - "info string" やスコアの無い info 行、score が読めない行、info 以外の行は null。
// - mate 0 は -0 になりうる（すでに詰まされている）。呼び出し側は 0 も負け扱いにする。
export function parseInfo(line) {
  const t = line.trim().split(/\s+/);
  if (t[0] !== "info" || t[1] === "string") return null;
  const out = { depth: null, multipv: 1, scoreCp: null, mate: null, nodes: null, pv: [] };
  let hasScore = false;
  for (let i = 1; i < t.length; i++) {
    switch (t[i]) {
      case "depth": out.depth = Number(t[++i]); break;
      case "multipv": out.multipv = Number(t[++i]); break;
      case "nodes": out.nodes = Number(t[++i]); break;
      case "score": {
        const kind = t[++i];
        hasScore = true;
        if (kind === "cp") out.scoreCp = Number(t[++i]);
        else if (kind === "mate") {
          const v = t[++i];
          out.mate = v === "+" ? Infinity : v === "-" ? -Infinity : Number(v);
        }
        break;
      }
      case "pv":
        out.pv = t.slice(i + 1);
        i = t.length;
        break;
      default: // seldepth・lowerbound・hashfull など、扱わないものは読み飛ばす
    }
  }
  // score の中身が読めなかった行（cp も mate も無い）は捨てる
  if (Number.isNaN(out.scoreCp)) out.scoreCp = null;
  if (Number.isNaN(out.mate)) out.mate = null;
  return hasScore && (out.scoreCp != null || out.mate != null) ? out : null;
}

// bestmove 行を解析する。
//   "bestmove 7g7f ponder 3c3d" → { move: "7g7f", ponder: "3c3d" }
//   "bestmove resign"           → { move: "resign" }（ponder キーは付かない）
// bestmove 以外の行は null。
export function parseBestMove(line) {
  const t = line.trim().split(/\s+/);
  if (t[0] !== "bestmove" || !t[1]) return null;
  return t[2] === "ponder" && t[3] ? { move: t[1], ponder: t[3] } : { move: t[1] };
}
