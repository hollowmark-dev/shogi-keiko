// 過去の対局の一覧（再生・検討の画面は replay.js）
import { SENTE } from "../engine/shogi.js";
import { renderGameReplay } from "./replay.js";
import { esc } from "./dom.js";
import { loadGames } from "../game/storage.js";
import { formatDateTime, opponentLabel, isWars, RESULT_LABEL, REASON_LABEL } from "../game/kifu.js";

const RESULT_CLASS = { win: "ok", lose: "warn", draw: "" };

// ctx: { goHome(), startGame(), gameList() }
export function renderGameList(app, ctx) {
  const games = loadGames();
  app.onchange = null;
  app.innerHTML = `
    <header class="play-head">
      <button type="button" class="ghost back" data-act="home">← ホーム</button>
      <span class="prog">過去の対局</span>
    </header>
    <div class="row">
      <button type="button" class="primary" data-act="new">CPUと対局する</button>
      <button type="button" data-act="import">棋譜を取り込む</button>
    </div>
    <section class="card">
      ${games.length ? `<ul class="lines">${games.map((g) => `
        <li>
          <div class="l-name">${esc(formatDateTime(new Date(g.startedAt)))}
            <span class="badge ${RESULT_CLASS[g.result]}">${RESULT_LABEL[g.result]}</span>${isWars(g) ? `<span class="badge info">ウォーズ</span>` : ""}
            <div class="note">${g.me === SENTE ? "先手" : "後手"}・${esc(opponentLabel(g))}・${g.moves.length}手・${esc(REASON_LABEL[g.reason] || "")}</div>
          </div>
          <div class="l-btns"><button type="button" data-view="${esc(g.id)}">見る</button></div>
        </li>`).join("")}</ul>`
        : `<p class="note">まだ対局がありません。</p>`}
    </section>
    <p class="note">新しい順に最大100局まで、この端末に残ります。</p>`;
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
