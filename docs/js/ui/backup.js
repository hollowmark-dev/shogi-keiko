// 記録のバックアップ: 書き出し（JSONファイル）と読み込み（今の記録をすべて置き換え）
import { topbar } from "./dom.js";
import { exportAll, importAll, validateBackup, backupFileName } from "../game/storage.js";

const MAX_BYTES = 20 * 1024 * 1024; // これより大きいファイルは読まない

// ctx: { goHome() }
export function renderBackup(app, ctx) {
  let msg = "", msgType = "";
  const html = () => `
    ${topbar({ back: { label: "ホーム", act: "home" }, title: "バックアップ" })}
    <section class="blk">
      <h2 class="t-h blk-h">記録を書き出す</h2>
      <div class="blk-body">
        <p class="t-sub">詰将棋・定跡・対局・悪手ドリルなど、この端末の記録を1つのファイルに保存します。機種変更やブラウザのデータ削除に備えて、ときどき書き出してください。</p>
        <button type="button" class="btn-primary w-full" data-act="export">記録を書き出す</button>
      </div>
    </section>
    <section class="blk">
      <h2 class="t-h blk-h">記録を読み込む</h2>
      <div class="blk-body">
        <p class="t-sub">書き出したファイルを選ぶと、今の記録をすべて置き換えます。</p>
        <label class="btn w-full file-btn"><span>ファイルを選んで読み込む</span><input type="file" class="sr-only" accept="application/json,.json" data-file aria-label="バックアップファイル"></label>
      </div>
    </section>
    <p class="msg ${msgType}" aria-live="polite">${msg}</p>`;
  const render = () => { app.innerHTML = html(); };
  const say = (t, type) => {
    msg = t; msgType = type;
    const el = app.querySelector(".msg");
    if (el) { el.textContent = t; el.className = `msg ${type}`; }
  };

  function doExport() {
    try {
      const obj = exportAll();
      const n = Object.keys(obj.data).length;
      const blob = new Blob([JSON.stringify(obj)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = backupFileName();
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      say(`${n}件の記録を書き出しました（${a.download}）。`, "ok");
    } catch {
      say("書き出せませんでした。", "ng");
    }
  }

  async function doImport(file) {
    if (!file) return;
    if (file.size > MAX_BYTES) { say("ファイルが大きすぎます。バックアップファイルではないようです。", "ng"); return; }
    let obj;
    try { obj = JSON.parse(await file.text()); } catch { say("ファイルを読めませんでした。バックアップのJSONファイルを選んでください。", "ng"); return; }
    const v = validateBackup(obj);
    if (!v.ok) { say(v.error, "ng"); return; }
    const when = typeof obj.exportedAt === "string" ? `（${obj.exportedAt.slice(0, 10)} に書き出したもの）` : "";
    if (!confirm(`今の記録はすべて置き換わります。${when}\nよろしいですか？`)) { say("読み込みをやめました。", "info"); return; }
    const r = importAll(obj);
    if (!r.ok) { say(r.error, "ng"); return; }
    say("読み込みました。画面を更新します…", "ok");
    setTimeout(() => location.reload(), 300);
  }

  app.onchange = (e) => {
    if (e.target.matches("[data-file]")) { const f = e.target.files?.[0]; e.target.value = ""; doImport(f); }
  };
  app.onclick = (e) => {
    const b = e.target.closest("button[data-act]");
    if (!b || !app.contains(b)) return;
    if (b.dataset.act === "home") { app.onclick = null; app.onchange = null; ctx.goHome(); }
    else if (b.dataset.act === "export") doExport();
  };
  render();
}
