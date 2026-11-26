// 悪手ドリル・詰将棋・定跡ドリルで共通の部品（HTML 文字列を返す。CSS は style.css の「ドリル・詰将棋・定跡」）
import { esc, kifuText } from "./dom.js";

// 進み具合の細い線（朱で進んだ分）。上の帯の下に置く。done / total は問題数
export function progressBar(done, total) {
  const pct = total ? Math.min(100, Math.max(0, (done / total) * 100)) : 0;
  return `<div class="dr-progress" role="progressbar" aria-label="進み具合" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done}"><i style="width:${pct}%"></i></div>`;
}

// 文の中の棋譜（▲7六歩・△同銀・▲3三角成 など）を明朝の .t-kifu で包む。全体を esc してから包むので、そのまま HTML に入れてよい。
// 表記は kifuText でそろえる（全角数字→半角）。「△4四歩で角道を…」のように手のあとに続く言葉は包まない
const MOVE_RE = /[▲△☗☖](?:同|[0-9０-９][一二三四五六七八九])(?:成香|成桂|成銀|[歩香桂銀金角飛玉王と馬龍竜])[右左直]?[上引寄行]?(?:不成|成|打)?/g;
export function kifuInline(s) {
  return esc(s).replace(MOVE_RE, (m) => `<span class="t-kifu nb">${esc(kifuText(m))}</span>`);
}

// 問題文は2行: 注記（12px）と問い（明朝20px）。extra は問いの下に足す HTML（自分で esc すること）
export function question(note, title, extra = "") {
  return `<div class="dr-q">${note ? `<p class="t-note">${esc(note)}</p>` : ""}<h2 class="t-h">${esc(title)}</h2>${extra}</div>`;
}

// 結果の行（○／×＋文）。rows: [{ ok, html }]（html は自分で esc すること）
export function resultList(rows) {
  return `<ul class="row-list dr-results">${rows.map((r) =>
    `<li class="dr-res ${r.ok ? "ok" : "ng"}"><span class="dr-res-mark" role="img" aria-label="${r.ok ? "正解" : "不正解"}">${r.ok ? "○" : "×"}</span><span class="dr-res-text">${r.html}</span></li>`).join("")}</ul>`;
}

// 結果画面の本体。kicker: 小さい見出し、ok / n: 主役の数字、unit: 数字の右の言葉、note: 1行の補足（escされる）
export function endScreen({ kicker, ok, n, unit, note, rows }) {
  return `<section class="dr-end">
    <p class="t-note">${esc(kicker)}</p>
    <p class="t-num dr-score">${ok} / ${n}<span class="t-h dr-unit">${esc(unit)}</span></p>
    ${note ? `<p class="t-sub">${esc(note)}</p>` : ""}
    ${resultList(rows)}
  </section>`;
}
