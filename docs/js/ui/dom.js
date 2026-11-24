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
