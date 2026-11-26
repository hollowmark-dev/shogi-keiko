import { icon } from "./icons.js";

export function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

// スクリーンリーダー向けの読み上げ
export function announce(text) {
  const el = document.getElementById("sr-status");
  if (el) { el.textContent = ""; setTimeout(() => { el.textContent = text; }, 30); }
}

// クリップボードへコピー。できなければ false（呼び出し側で文字を表示する）
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch { return false; }
}

// 保存に失敗したときの警告バナー（画面上部・閉じるボタン付き）。一度だけ出す
let storageBannerShown = false;
export function showStorageBanner() {
  if (storageBannerShown || typeof document === "undefined") return;
  storageBannerShown = true;
  const el = document.createElement("div");
  el.className = "msg ng storage-banner";
  el.setAttribute("role", "alert");
  el.style.cssText = "display:flex;gap:8px;align-items:flex-start;justify-content:space-between;margin:0;padding:10px 12px;";
  const text = document.createElement("span");
  text.textContent = "この端末に記録を保存できませんでした（容量不足かプライベートブラウズ）。記録が残らないことがあります";
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = "閉じる";
  close.setAttribute("aria-label", "警告を閉じる");
  close.addEventListener("click", () => el.remove());
  el.append(text, close);
  document.body.prepend(el);
}

// ---- 共通の部品（HTML 文字列を返す。CSS は style.css の「共通の部品」） ----

// 見出しの帯: 枠なしの戻るボタン（アイコン＋文字・44px）＋画面名（明朝）＋右の補足（14px・--muted）
//   topbar({ back: { label: "ホーム", act: "home", aria?: "ホームへ戻る" }, title: "傾向", aside: "11/22", center: false })
//   back・title・aside はどれも省略できる。aside は HTML 文字列（ボタンなどを入れてよい。自分で esc すること）
//   戻るボタンは <button class="back" data-act="..."> なので、今までの data-act の処理がそのまま使える
export function topbar({ back, title, aside, center } = {}) {
  const b = back
    ? `<button type="button" class="back" data-act="${esc(back.act)}"${back.aria ? ` aria-label="${esc(back.aria)}"` : ""}>${icon("back")}<span>${esc(back.label)}</span></button>`
    : "";
  const t = title != null ? `<h1 class="topbar-title">${esc(title)}</h1>` : `<span class="topbar-title"></span>`;
  const a = aside ? `<div class="topbar-aside">${aside}</div>` : "";
  return `<header class="topbar${center ? " center" : ""}">${b}${t}${a}</header>`;
}

// 下に固定する操作の帯。#app の直下の子として置く（本文の下の余白は CSS が自動で取る）
//   dock(`<button class="btn" data-act="hint">${icon("hint")}<span>ヒント</span></button>` + `<button class="btn-text" ...>`, "操作")
export function dock(inner, label = "操作") {
  return `<div class="dock" role="toolbar" aria-label="${esc(label)}">${inner}</div>`;
}

// 行全体を押せるリストの1行（高さ64px以上・右端に矢印）
//   rowLink({ act: "drill", title: "詰将棋の復習", meta: "約10分・2件", num: "一", done: false, arg: "..." })
//   <li> に入れるなら <ul class="row-list"> で包む。act は data-act、arg は data-arg に入る
export function rowLink({ act, title, meta, num, done, arg, aria } = {}) {
  const n = num ? `<span class="rl-num" aria-hidden="true">${esc(num)}</span>` : "";
  const m = meta ? `<span class="rl-meta">${esc(meta)}</span>` : "";
  return `<button type="button" class="row-link${done ? " done" : ""}" data-act="${esc(act)}"${arg != null ? ` data-arg="${esc(arg)}"` : ""}${aria ? ` aria-label="${esc(aria)}"` : ""}>${n}<span class="rl-body"><span class="rl-title">${esc(title)}</span>${m}</span></button>`;
}

// 画面が替わったときの 180ms のフェード（＋8px）。画面を描き終えたあとに #app を渡して呼ぶ。
// 内容は先に描かれ、操作は動きを待たない（アニメは見た目だけ）。再描画（同じ画面の中の更新）では呼ばない
export function enterScreen(app) {
  if (!app || typeof app.classList === "undefined") return;
  app.classList.remove("screen-in");
  void app.offsetWidth; // 付け直して、続けて呼んでもアニメを最初からやり直す
  app.classList.add("screen-in");
  clearTimeout(enterScreen._t);
  enterScreen._t = setTimeout(() => app.classList.remove("screen-in"), 260);
}

// 画面に出す棋譜の表記をそろえる（▲１四歩 → ▲1四歩、「同　銀」→「同銀」）。
// 筋は半角の算用数字、段は漢数字、間の空白は入れない。明朝のサブセットに全角数字が無いので、画面ではこれを必ず通す。
// KIF の書き出しには使わない（棋譜ファイルは全角のまま）。
export const kifuText = (t) =>
  String(t ?? "").replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[　\s]+/g, "");

// 朱の丸印（稽古帳の印）。正解・済んだ行・稽古した日に同じ印を使う。
// draw: true で 240ms かけて描く（初めて出すときだけ。再描画では false にして描き直さない）。size は px。
export function stamp({ draw = false, size = 24, label = "" } = {}) {
  const a = label ? `role="img" aria-label="${esc(label)}"` : `aria-hidden="true"`;
  return `<svg class="stamp${draw ? " draw" : ""}" width="${size}" height="${size}" viewBox="0 0 24 24" ${a}>` +
    `<circle cx="12" cy="12" r="9.2" pathLength="100"/></svg>`;
}
