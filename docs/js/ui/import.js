// 棋譜の取り込み: 将棋ウォーズなどの棋譜を貼り付けて、CPU戦と同じ対局記録として保存する
import { SENTE, GOTE } from "../engine/shogi.js";
import { esc } from "./dom.js";
import { parseGameText } from "../game/kifimport.js";
import { loadGames, saveGames } from "../game/storage.js";
import { formatDateTime, REASON_LABEL } from "../game/kifu.js";
import { pickMe, findDuplicate, buildRecord, sameName, needsResult } from "../game/wars.js";
import { renderGameReplay } from "./replay.js";
import { isPlayedOn, markGameDone } from "../game/plan.js";

const RESULT_TEXT = { win: "あなたの勝ち", lose: "あなたの負け", draw: "引き分け" };

// ctx: { settings, save(), goHome(), gameList() }
export function renderImport(app, ctx) {
  const st = { stage: "input", text: "", error: "", parsed: null, me: null, dup: null, saved: null, result: null, todayCounted: false };

  function resultLine(p) {
    if (needsResult(p)) return "結果の記載なし";
    const w = p.winner === SENTE ? "先手の勝ち" : p.winner === GOTE ? "後手の勝ち" : "引き分け";
    return `${w}（${REASON_LABEL[p.reason] || "不明"}）`;
  }

  function header(back) {
    return `<header class="play-head">
      <button type="button" class="ghost back" data-act="${back}">← ${back === "home" ? "ホーム" : "戻る"}</button>
      <span class="prog">棋譜を取り込む</span></header>`;
  }

  function render() {
    if (st.stage === "input") {
      app.innerHTML = `${header("home")}
        <section class="card">
          <h2>棋譜を貼り付ける</h2>
          <p class="note">将棋ウォーズで指した対局の棋譜を、KIF形式でコピーして貼り付けます。KIF・CSA・「▲７六歩△３四歩…」の形式に対応しています。</p>
          <textarea class="import-text" rows="10" data-text aria-label="棋譜" placeholder="ここに棋譜を貼り付け">${esc(st.text)}</textarea>
          ${st.error ? `<p class="msg ng">${esc(st.error)}</p>` : ""}
          <button type="button" class="primary wide" data-act="read">読み込む</button>
        </section>`;
      return;
    }
    const p = st.parsed;
    if (st.stage === "confirm") {
      const sel = (c) => (st.me === c ? "checked" : "");
      app.innerHTML = `${header("back")}
        <section class="card">
          <h2>この棋譜を取り込みますか</h2>
          <div class="import-info">
            <div>先手: <strong>${esc(p.players.sente || "（名前なし）")}</strong></div>
            <div>後手: <strong>${esc(p.players.gote || "（名前なし）")}</strong></div>
            <div>${p.moves.length}手　${esc(resultLine(p))}</div>
            <div>日時: ${p.startedAt ? esc(formatDateTime(new Date(p.startedAt))) : "不明（保存した時刻になります）"}</div>
            ${p.event ? `<div>種類: ${esc(p.event)}</div>` : ""}
          </div>
          ${st.dup ? `<p class="msg info">取り込み済みです。</p>
            <button type="button" class="primary wide" data-act="viewdup">対局を見る</button>` : `
          <h3>あなたはどちら？</h3>
          <div class="side-pick">
            <label><input type="radio" name="me" value="0" ${sel(SENTE)}> 先手（${esc(p.players.sente || "名前なし")}）</label>
            <label><input type="radio" name="me" value="1" ${sel(GOTE)}> 後手（${esc(p.players.gote || "名前なし")}）</label>
          </div>
          ${needsResult(p) ? `<h3>結果は？</h3>
          <div class="side-pick">
            ${[["win", "勝ち"], ["lose", "負け"], ["draw", "引き分け"]].map(([v, l]) =>
              `<label><input type="radio" name="res" value="${v}" ${st.result === v ? "checked" : ""}> あなたの${l}</label>`).join("")}
          </div>
          <p class="note">棋譜に終局の記載がないため、結果を選んでください。</p>` : ""}
          <p class="note">${ctx.settings.warsName
            ? `自分のウォーズ名「${esc(ctx.settings.warsName)}」は、選んだ側の名前に合わせて覚え直します。`
            : "選んだ側の名前を自分のウォーズ名として覚え、次回から自動で選びます。"}</p>
          ${st.error ? `<p class="msg ng">${esc(st.error)}</p>` : ""}
          <button type="button" class="primary wide" data-act="save" ${st.me == null || (needsResult(p) && !st.result) ? "disabled" : ""}>保存する</button>`}
        </section>`;
      return;
    }
    const r = st.saved;
    app.innerHTML = `${header("home")}
      <section class="card">
        <h2>取り込みました</h2>
        <p class="msg ok">${r.moves.length}手・${esc(RESULT_TEXT[r.result])}（${esc(REASON_LABEL[r.reason] || "")}）</p>
        ${st.todayCounted ? `<p class="msg ok">今日のメニューの「対局」にチェックを付けました。</p>` : ""}
        <p class="note">CPU戦の強さの自動調整には数えません。</p>
        <button type="button" class="primary wide" data-act="analyze">解析する</button>
        <div class="row">
          <button type="button" data-act="next">続けて取り込む</button>
          <button type="button" data-act="list">対局の一覧</button>
        </div>
      </section>`;
  }

  function read() {
    st.text = app.querySelector("[data-text]")?.value ?? st.text;
    if (!st.text.trim()) { st.error = "棋譜を貼り付けてください。"; render(); return; }
    let r;
    try { r = parseGameText(st.text); } catch (e) { r = { ok: false, error: e?.message }; }
    if (!r || !r.ok) { st.error = r?.error || "棋譜を読み取れませんでした。"; render(); return; }
    if (!r.moves.length) { st.error = "指し手がありません。"; render(); return; }
    st.error = "";
    st.parsed = r;
    st.dup = findDuplicate(loadGames(), r);
    st.me = pickMe(r.players, ctx.settings.warsName);
    st.result = null;
    st.stage = "confirm";
    render();
  }

  function save() {
    const p = st.parsed;
    if (st.me == null || (needsResult(p) && !st.result)) return;
    const games = loadGames();
    const dup = findDuplicate(games, p);
    if (dup) { st.dup = dup; render(); return; }
    const rec = buildRecord(p, st.me, needsResult(p) ? { result: st.result } : {});
    if (!saveGames([rec, ...games])) { st.error = "保存できませんでした（ブラウザの保存領域が使えません）。"; render(); return; }
    const myName = st.me === SENTE ? p.players.sente : p.players.gote;
    if (myName && !sameName(myName, ctx.settings.warsName)) { ctx.settings.warsName = myName; ctx.save(); }
    st.todayCounted = isPlayedOn(rec.startedAt, ctx.today);
    if (st.todayCounted) { markGameDone(ctx.days, ctx.today); ctx.save(); } // 今日指した対局なら、今日のメニューの「対局」にチェック
    st.saved = rec;
    st.stage = "saved";
    render();
  }

  const leave = () => { app.onclick = null; app.onchange = null; };
  app.onchange = (e) => {
    if (e.target.name === "me") { st.me = Number(e.target.value); render(); }
    else if (e.target.name === "res") { st.result = e.target.value; render(); }
  };
  app.onclick = (e) => {
    const b = e.target.closest("button[data-act]");
    if (!b || !app.contains(b)) return;
    const act = b.dataset.act;
    if (act === "home") { leave(); ctx.goHome(); }
    else if (act === "back") { st.stage = "input"; st.error = ""; render(); }
    else if (act === "read") read();
    else if (act === "save") save();
    else if (act === "viewdup") { leave(); renderGameReplay(app, ctx, st.dup); window.scrollTo(0, 0); }
    else if (act === "analyze") { leave(); renderGameReplay(app, ctx, st.saved, { analyze: true }); window.scrollTo(0, 0); }
    else if (act === "next") { st.stage = "input"; st.text = ""; st.parsed = null; st.saved = null; st.result = null; st.error = ""; render(); }
    else if (act === "list") { leave(); ctx.gameList(); }
  };
  render();
}
