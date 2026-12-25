// アプリとしてのインストール（ホーム画面への追加）の案内。
// Chrome 系は beforeinstallprompt を取っておき、ボタンからインストール画面を出す。iPhone にはその仕組みが無いので手順を見せる。
import { icon } from "./icons.js";

const HIDE_KEY = "shogi.ui.installHidden";
let promptEvent = null; // 取っておいた beforeinstallprompt
let installed = false; // このページを開いているあいだにインストールした
let listener = null;

// 案内の種類を決める（純粋関数）
// → "none"（アプリとして開いている・入れ方が無い） | "prompt"（ボタンで入れられる） | "ios" | "android"（メニューから入れる）
export function installKind({ ua = "", touch = 0, standalone = false, hasPrompt = false } = {}) {
  if (standalone) return "none";
  if (hasPrompt) return "prompt";
  // iPadOS は Mac を名乗るので、タッチの数で見分ける
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touch > 1)) return "ios";
  if (/Android/.test(ua)) return "android";
  return "none";
}

const isStandalone = () => navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;

export function currentInstallKind() {
  if (installed || typeof navigator === "undefined" || typeof matchMedia !== "function") return "none";
  return installKind({ ua: navigator.userAgent, touch: navigator.maxTouchPoints, standalone: isStandalone(), hasPrompt: !!promptEvent });
}

export function installHidden() { try { return localStorage.getItem(HIDE_KEY) === "1"; } catch { return false; } }
export function setInstallHidden(on) { try { if (on) localStorage.setItem(HIDE_KEY, "1"); else localStorage.removeItem(HIDE_KEY); } catch { /* 保存できなくても動く */ } }

// 起動時に1回呼ぶ。入れられるようになった・入れ終わったときに fn() を呼ぶ
export function watchInstall(fn) { listener = fn; }
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); promptEvent = e; listener?.(); });
  window.addEventListener("appinstalled", () => { promptEvent = null; installed = true; listener?.(); });
}

// ブラウザのインストール画面を出す。1つのイベントは1回しか使えない
export async function runInstall() {
  const ev = promptEvent;
  if (!ev) return;
  promptEvent = null;
  await ev.prompt();
  await ev.userChoice.catch(() => null);
  listener?.();
}

const STEPS = {
  ios: ["Safariの「共有」を押す（見えないときは「…」の中）", "「ホーム画面に追加」を選ぶ", "右上の「追加」を押す"],
  android: ["ブラウザの右上のメニューを開く", "「ホーム画面に追加」を選ぶ", "「インストール」を押す"],
};

// ホームに置く案内。出さないときは空文字
export function installHtml(kind = currentInstallKind(), hidden = installHidden()) {
  if (kind === "none" || hidden) return "";
  const steps = STEPS[kind];
  return `<section class="blk install" id="install">
    <img src="icons/icon-192.png" width="56" height="56" alt="">
    <div class="install-body">
      <h2 class="t-h">アプリとして使う</h2>
      <p class="t-sub">ホーム画面のアイコンから、すぐ開けます。</p>
      ${steps ? `<ol class="install-steps">${steps.map((s) => `<li>${s}</li>`).join("")}</ol>` : ""}
      ${kind === "ios" ? `<p class="t-note">今の記録は、アプリには移りません。残したいときは、先に「バックアップ」で書き出し、アプリで読み込んでください。</p>` : ""}
      <div class="install-actions">
        ${kind === "prompt" ? `<button type="button" class="btn" data-act="install">インストール</button>` : ""}
        <button type="button" class="btn-text" data-act="installLater">あとで</button>
      </div>
    </div></section>`;
}

// 「あとで」を押したあとに、道具の欄からもう一度出すためのボタン
export function installToolHtml(kind = currentInstallKind(), hidden = installHidden()) {
  return kind === "none" || !hidden ? "" : `<button type="button" class="tool" data-act="installShow">${icon("h-import")}<span>アプリとして使う</span></button>`;
}
