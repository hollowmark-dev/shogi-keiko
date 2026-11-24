// 盤の操作（駒の選択→移動先→成り候補）の状態遷移。画面に依存しない純粋な関数
// input: { selected: null | {from} | {drop}, targets: Set<マス>, promo: null | [成る手, 成らない手] }
import { legalMoves, pieceColor } from "../engine/shogi.js";

export const emptyInput = () => ({ selected: null, targets: new Set(), promo: null });

const movesOf = (legal, sel) => legal.filter((m) => (sel.drop ? m.drop === sel.drop : !m.drop && m.from === sel.from));

function selectOf(legal, sel) {
  return { selected: sel, targets: new Set(sel ? movesOf(legal, sel).map((m) => m.to) : []), promo: null };
}

// 戻り値: { input: 次の状態, move?: 確定した手 }。何も変わらない操作は input をそのまま返す
export function pressSquare(pos, color, input, s, legal = legalMoves(pos)) {
  if (input.promo) return { input };
  if (input.selected && input.targets.has(s)) {
    const cands = movesOf(legal, input.selected).filter((m) => m.to === s);
    if (cands.length === 2) return { input: { ...input, promo: cands } }; // 成る・成らないの両方が指せるときだけ選ばせる
    return { input: emptyInput(), move: cands[0] }; // 行き所のない駒の強制成りは候補が1つだけ
  }
  const pc = pos.board[s];
  if (pc && pieceColor(pc) === color && !(input.selected && input.selected.from === s)) return { input: selectOf(legal, { from: s }) };
  return { input: selectOf(legal, null) };
}

export function pressHand(pos, input, t, legal = legalMoves(pos)) {
  if (input.promo) return { input };
  return { input: selectOf(legal, input.selected && input.selected.drop === t ? null : { drop: t }) };
}

// choice: "1"（成る）| "0"（成らない）| "x"（やめる）
export function pressPromo(input, choice) {
  if (!input.promo) return { input };
  if (choice === "x") return { input: emptyInput() };
  const move = input.promo.find((m) => m.promote === (choice === "1"));
  return move ? { input: emptyInput(), move } : { input };
}
