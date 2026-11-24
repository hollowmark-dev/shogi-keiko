// 悪手の理由のひとこと・読み筋の日本語表記・ドリルのヒント。画面にもエンジンにも依存しない純粋関数。
import { MATE_SCORE } from "../engine/usi-session.js";
import { makeMove, pieceType, pieceColor } from "../engine/shogi.js";
import { usiToMove } from "../engine/usi.js";
import { moveToKif, squareName, PIECE_NAME } from "../engine/notation.js";

// これ以上の評価値は詰み（analysis.js と同じ基準）
const MATE_LINE = MATE_SCORE - 999;
// 大駒（飛・角と、その成り駒）
const BIG = new Set([6, 7, 14, 15]);

// 詰みの評価値 → 詰みまでの手数。詰みでなければ null
export const mateIn = (score) => (score != null && score >= MATE_LINE ? Math.max(1, MATE_SCORE - score) : null);

// 読み筋（USI の配列）を、pos から順に指した結果にする。合法でない手に当たったらそこで打ち切る
// prevTo: 直前の手の移動先（最初の「同」の判定用）
// → [{ usi, move, text /* 例: "▲３三角成" "△同銀" */, pos /* その手を指した後の局面 */ }]
export function pvLine(pos, pv, prevTo = -1) {
  const out = [];
  let cur = pos, pt = prevTo;
  for (const usi of pv || []) {
    const m = usiToMove(cur, usi);
    if (!m || typeof m !== "object") break;
    const next = makeMove(cur, m);
    out.push({ usi, move: m, text: moveToKif(cur, m, pt).replace(/　/g, ""), pos: next });
    cur = next;
    pt = m.to;
  }
  return out;
}

// 悪手1手の理由を機械的に分類する。
// pos: 指す前の局面（手番は指した側）、played: 指した手（USI）、
// before: evals[i]（指す前の読み）、after: evals[i+1]（指した後の読み。手番は相手）、prevTo: 直前の手の移動先
// → { kind: "mate-missed"|"mated"|"material"|"other", reason } か、分類できなければ null
export function explainBlunder({ pos, played, before, after, prevTo = -1 }) {
  const mine = mateIn(before?.score);
  if (mine != null && played !== before.best) return { kind: "mate-missed", reason: `ここで${mine}手詰がありました` };
  const theirs = mateIn(after?.score);
  if (theirs != null) return { kind: "mated", reason: `この手で、相手に${theirs}手で詰まされる形になりました` };

  const my = played ? usiToMove(pos, played) : null;
  const reply = after?.pv?.[0];
  if (!my || typeof my !== "object" || !reply) return null;
  const posAfter = makeMove(pos, my);
  const line = pvLine(posAfter, [reply], my.to)[0];
  if (!line) return null;
  const cap = line.move.drop ? 0 : posAfter.board[line.move.to];
  // 歩1枚を取られるだけなら「駒損」とは書かない（3級の悪手の理由としては的外れなことが多い）。相手の狙いとして出す
  if (cap && pieceColor(cap) === pos.turn && pieceType(cap) !== 1) {
    const t = pieceType(cap);
    const name = BIG.has(t) ? `大駒の${PIECE_NAME[t]}` : PIECE_NAME[t];
    return { kind: "material", reason: `この手のあと、${line.text} で${name}を取られます` };
  }
  return { kind: "other", reason: `相手の狙いは ${line.text} です` };
}

// ドリルのヒント。level 1: 動かす駒の種類、level 2: 移動元のマス（打つなら移動先の筋）
export function hintText(pos, bestUsi, level) {
  const m = bestUsi ? usiToMove(pos, bestUsi) : null;
  if (!m || typeof m !== "object") return null;
  if (m.drop) {
    return level === 1 ? `持ち駒の${PIECE_NAME[m.drop]}を打つ` : `打つ先は${squareName(m.to)[0]}筋`;
  }
  return level === 1 ? `${PIECE_NAME[pieceType(pos.board[m.from])]}を動かす` : `動かす駒は${squareName(m.from)}にいます`;
}
