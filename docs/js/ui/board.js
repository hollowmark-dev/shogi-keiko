// 盤と持ち駒の描画。状態は持たず、呼ぶたびに描き直す
import { SENTE, GOTE, K, HAND_TYPES, pieceType, pieceColor } from "../engine/shogi.js";
import { PIECE_CHAR, PIECE_NAME } from "../engine/notation.js";
import { stamp } from "./dom.js";

const FILES = ["９", "８", "７", "６", "５", "４", "３", "２", "１"];
const RANKS = ["一", "二", "三", "四", "五", "六", "七", "八", "九"];
const PIECE_LABEL = { 1: "歩", 2: "香", 3: "桂", 4: "銀", 5: "金", 6: "角", 7: "飛" };

// 手を、盤の last（直前の手）・marks（正解の手）に渡す形にする。打つ手の from は -1
export const lastOf = (m) => ({ from: m.drop ? -1 : m.from, to: m.to });
export const marksOf = (m) => ({ from: m.drop ? -1 : m.from, to: m.to, drop: m.drop || 0 });

// view: {
//   pos, selected, targets:Set, last:{from,to}, marks:{from,to}（正解の手の表示）, interactive,
//   me: 手前に置く手番（既定は先手）, oppHand: "all" なら相手の持ち駒を「残り全部」と書く（詰将棋）,
//   anyColor: true なら手番側の持ち駒を上下どちらでも押せる（検討画面）,
//   stampSq: 正解の朱の丸印を重ねるマス（無ければ出さない）, stampDraw: true なら描いて出す（初回だけ）
//   arrows: [{ from, to, drop, kind:"played"|"best"|"cand" }] 盤に重ねる矢印（from が -1 か drop ありなら移動先に二重丸）
// }
export function boardHtml(view) {
  const { pos, selected, targets = new Set(), last, marks, interactive } = view;
  const me = view.me ?? SENTE, opp = me ^ 1;
  const flip = me === GOTE;
  const order = [...Array(81).keys()];
  if (flip) order.reverse();
  const cells = order.map((s) => {
    const pc = pos.board[s];
    const cls = ["sq"];
    if (last && (last.to === s || last.from === s)) cls.push(last.to === s ? "last-to" : "last-from");
    if (selected && selected.from === s) cls.push("sel");
    if (targets.has(s)) cls.push("target");
    if (marks && (marks.from === s || marks.to === s)) cls.push("mark");
    if (view.stampSq === s) cls.push("stamped"); // 正解の印のマス: 塗りは外し、枠と朱の丸だけ
    let inner = "", what = "空き";
    if (pc) {
      const t = pieceType(pc), color = pieceColor(pc);
      const ch = t === K ? (color === SENTE ? "王" : "玉") : PIECE_CHAR[t];
      what = `${color === SENTE ? "先手" : "後手"}の${PIECE_NAME[t]}`;
      inner = `<span class="pc ${color !== me ? "gote" : ""} ${t > K ? "prom" : ""}">${ch}</span>`;
    }
    const label = `${FILES[s % 9]}${RANKS[(s / 9) | 0]} ${what}${targets.has(s) ? " 移動できます" : ""}`;
    const pressed = selected && selected.from === s ? ` aria-pressed="true"` : "";
    return `<button type="button" class="${cls.join(" ")}" data-sq="${s}" ${interactive ? "" : "tabindex='-1'"} aria-label="${label}"${pressed}>${inner}</button>`;
  });
  const files = flip ? FILES.slice().reverse() : FILES;
  const ranks = flip ? RANKS.slice().reverse() : RANKS;
  const mark = (c) => (c === SENTE ? "▲" : "△");
  const ia = (c) => !!interactive && (!view.anyColor || pos.turn === c); // 持ち駒を押せるか
  const oppItems = view.oppHand === "all"
    ? `<span class="hand-rest">残り全部</span>`
    : view.anyColor ? handItems(pos, opp, me, ia(opp) ? selected : null, ia(opp), pos.turn === opp ? marks : null)
      : handItems(pos, opp, me, null, false, null);
  const meItems = handItems(pos, me, me, selected, ia(me), marks);
  return `
  <div class="kyokumen">
    <div class="hand hand-opp${emptyCls(oppItems)}"><span class="hand-label">${mark(opp)}持駒</span>${oppItems}</div>
    <div class="board-wrap">
      <div class="files">${files.map((f) => `<span>${f}</span>`).join("")}</div>
      <div class="board-row">
        <div class="board">${cells.join("")}${arrowsSvg(view.arrows, flip)}${stampOverlay(view.stampSq, view.stampDraw, flip)}</div>
        <div class="ranks">${ranks.map((r) => `<span>${r}</span>`).join("")}</div>
      </div>
    </div>
    <div class="hand hand-me${emptyCls(meItems)}"><span class="hand-label">${mark(me)}持駒</span>${meItems}</div>
  </div>`;
}

// 持ち駒が無い駒台には hand-empty を付ける（検討画面で薄くするため）
const emptyCls = (items) => (items.includes("hand-pc") ? "" : " hand-empty");

function handItems(pos, color, me, selected, interactive, marks) {
  const items = HAND_TYPES.filter((t) => pos.hands[color][t] > 0).map((t) => {
    const n = pos.hands[color][t];
    const sel = selected && selected.drop === t ? " sel" : "";
    const mk = marks && marks.drop === t ? " mark" : "";
    const label = `${color === SENTE ? "先手" : "後手"}の持ち駒 ${PIECE_LABEL[t]} ${n}枚`;
    const pressed = sel ? ` aria-pressed="true"` : "";
    return `<button type="button" class="hand-pc${n > 1 ? " multi" : ""}${sel}${mk}" data-hand="${t}" ${interactive ? "" : "disabled"} aria-label="${label}"${pressed}>
      <span class="pc ${color !== me ? "gote" : ""}">${PIECE_LABEL[t]}</span>${n > 1 ? `<span class="n">${n}</span>` : ""}</button>`;
  });
  return items.length ? items.join("") : `<span class="hand-rest">なし</span>`;
}

// 矢印の重ね描き。盤は 9 × 9.72（段は幅の 1.08 倍）の比で、viewBox は 900 × 972
const AW = 100, AH = 108;
function arrowsSvg(arrows, flip) {
  if (!arrows || !arrows.length) return "";
  const xy = (s) => {
    let c = s % 9, r = (s / 9) | 0;
    if (flip) { c = 8 - c; r = 8 - r; }
    return [(c + 0.5) * AW, (r + 0.5) * AH];
  };
  const body = arrows.map((a) => {
    const [tx, ty] = xy(a.to);
    if (a.drop || a.from < 0) return `<circle class="ar ar-${a.kind}" cx="${tx}" cy="${ty}" r="40" fill="none"/><circle class="ar ar-${a.kind}" cx="${tx}" cy="${ty}" r="26" fill="none"/>`;
    const [fx, fy] = xy(a.from);
    const dx = tx - fx, dy = ty - fy, len = Math.hypot(dx, dy) || 1;
    const ux = dx / len, uy = dy / len;
    const head = 34, hw = 24;
    const bx = tx - ux * head, by = ty - uy * head; // 矢じりの付け根
    const sx = fx + ux * 30, sy = fy + uy * 30; // 根元は駒の字を隠さないよう、中心から 0.3 マスずらす
    return `<line class="ar-under" x1="${sx}" y1="${sy}" x2="${bx}" y2="${by}" stroke-linecap="round"/>
      <line class="ar ar-${a.kind}" x1="${sx}" y1="${sy}" x2="${bx}" y2="${by}" stroke-linecap="round"/>
      <polygon class="ar-head ar-${a.kind}" points="${tx - ux * 6},${ty - uy * 6} ${bx - uy * hw},${by + ux * hw} ${bx + uy * hw},${by - ux * hw}"/>`;
  }).join("");
  return `<svg class="arrows" viewBox="0 0 ${AW * 9} ${AH * 9}" preserveAspectRatio="none" aria-hidden="true">${body}</svg>`;
}

// 正解のマスの上に重ねる朱の丸印（押せない・操作を待たせない）。盤の中の位置は % で決める
function stampOverlay(sq, draw, flip) {
  if (sq == null || sq < 0) return "";
  let c = sq % 9, r = (sq / 9) | 0;
  if (flip) { c = 8 - c; r = 8 - r; }
  return `<span class="board-stamp" style="left:${(c * 100 / 9).toFixed(3)}%;top:${(r * 100 / 9).toFixed(3)}%">${stamp({ draw: !!draw, size: 40, label: "正解" })}</span>`;
}
