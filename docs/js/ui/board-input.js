// 盤の操作の画面側の部品。選択・移動先・成りダイアログを持ち、4画面（詰将棋・定跡・対局・悪手ドリル）で使う
import { pieceType, PROMOTED } from "../engine/shogi.js";
import { PIECE_NAME } from "../engine/notation.js";
import { emptyInput, pressSquare, pressHand, pressPromo } from "../game/move-input.js";

// getPos(): 今の局面 / myColor: 自分の色（値か関数） / canMove(): 今、盤を触ってよいか
// onMove(m): 手が決まったとき / onChange(): 選択や成り候補が変わって描き直すとき
export function createMoveInput({ getPos, myColor, canMove = () => true, onMove, onChange = () => {} }) {
  let input = emptyInput();
  const color = () => (typeof myColor === "function" ? myColor() : myColor);

  function apply(r) {
    const changed = r.input !== input;
    const hadPromo = !!input.promo;
    input = r.input;
    if (r.move) { onMove(r.move); return; }
    if (!changed) return;
    onChange();
    // 成りの選択が出たら、先頭のボタンにフォーカスを移す
    if (input.promo && !hadPromo && typeof document !== "undefined") document.querySelector(".promo button")?.focus();
  }

  return {
    // boardHtml に渡す selected / targets
    viewProps: () => ({ selected: input.selected, targets: input.targets }),
    promoHtml() {
      if (!input.promo) return "";
      const t = pieceType(getPos().board[input.promo[0].from]);
      return `<div class="promo" role="dialog" aria-label="成りますか">
        <button type="button" class="primary" data-promo="1">成る（${PIECE_NAME[t + PROMOTED]}）</button>
        <button type="button" data-promo="0">成らない（${PIECE_NAME[t]}）</button>
        <button type="button" class="ghost" data-promo="x">やめる</button></div>`;
    },
    // マス・持ち駒・成りボタンの押下を処理したら true
    handleClick(el) {
      const d = el.dataset;
      if (d.sq != null) { if (canMove()) apply(pressSquare(getPos(), color(), input, Number(d.sq))); return true; }
      if (d.hand != null) { if (canMove()) apply(pressHand(getPos(), input, Number(d.hand))); return true; }
      if (d.promo != null) { apply(pressPromo(input, d.promo)); return true; }
      return false;
    },
    reset() { input = emptyInput(); },
  };
}
