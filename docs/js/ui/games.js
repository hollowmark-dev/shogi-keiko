// 過去の対局の一覧（再生・検討の画面は replay.js）
import { SENTE } from "../engine/shogi.js";
import { renderGameReplay } from "./replay.js";
import { esc, topbar } from "./dom.js";
import { loadGames } from "../game/storage.js";
import { opponentLabel, isWars, RESULT_LABEL, REASON_LABEL } from "../game/kifu.js";

const RESULT_CLASS = { win: "ok", lose: "warn", draw: "" };
const p2 = (n) => String(n).padStart(2, "0");
const when = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : `${d.getMonth() + 1}/${d.getDate()} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
};

// ctx: { goHome(), startGame(), gameList() }
export function renderGameList(app, ctx) {
  const games = loadGames();
  app.onchange = null;
  app.innerHTML = `
    ${topbar({ back: { label: "ホーム", act: "home" }, title: "過去の対局", aside: `<span class="nb">${games.length}局</span>` })}
    <div class="list-actions">
      <button type="button" class="btn" data-act="new">CPUと対局する</button>
      <button type="button" class="btn" data-act="import">棋譜を取り込む</button>
    </div>
    ${games.length ? `<ul class="row-list game-list">${games.map((g) => `
      <li><button type="button" class="row-link" data-view="${esc(g.id)}">
        <span class="rl-body">
          <span class="rl-title"><span class="nb">${esc(when(g.startedAt))}</span>
            <span class="badge ${RESULT_CLASS[g.result] || ""}">${RESULT_LABEL[g.result] || ""}</span>${isWars(g) ? `<span class="badge info">ウォーズ</span>` : ""}</span>
          <span class="rl-meta"><span class="nb">${g.me === SENTE ? "先手" : "後手"}</span>・${esc(opponentLabel(g))}・<span class="nb">${g.moves.length}手</span>${REASON_LABEL[g.reason] ? `・<span class="nb">${esc(REASON_LABEL[g.reason])}</span>` : ""}</span>
        </span></button></li>`).join("")}</ul>`
      : `<div class="empty-box"><p class="t-sub">まだ対局がありません。</p></div>`}
    <p class="t-note list-foot">新しい順に最大100局まで、この端末に残ります。</p>`;
  app.onclick = (e) => {
    const b = e.target.closest("button");
    if (!b || !app.contains(b)) return;
    if (b.dataset.act === "home") { app.onclick = null; ctx.goHome(); }
    else if (b.dataset.act === "new") { app.onclick = null; ctx.startGame(); }
    else if (b.dataset.act === "import") { app.onclick = null; ctx.startImport(); }
    else if (b.dataset.view) {
      const rec = games.find((g) => g.id === b.dataset.view);
      if (rec) { app.onclick = null; renderGameReplay(app, ctx, rec); window.scrollTo(0, 0); }
    }
  };
}
