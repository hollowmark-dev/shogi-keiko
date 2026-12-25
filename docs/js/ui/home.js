// ホーム: 今日のメニュー・直近の一局・今の段階・詰将棋の進み具合
import { MENU, MENU_NUMS, menuMeta, dateLabel, currentPhase, nextMenuIndex, isDone as isDayDone, markDone, recentDays } from "../game/plan.js";
import { stats, tiersIn, tierUnlocked, tierLabel, dueCount, dayNum } from "../game/srs.js";
import { mistakeDueCount } from "../game/mistakes.js";
import { esc, rowLink, stamp, kifuText } from "./dom.js";
import { icon } from "./icons.js";
import { installHtml, installToolHtml, setInstallHidden, runInstall } from "./install.js";
import { renderGameReplay } from "./replay.js";
import { pickRecentGame, miniGraphHtml } from "./mini-graph.js";
import { SENTE } from "../engine/shogi.js";
import { phaseStats, weakestPhase } from "../game/phases.js";
import { RESULT_LABEL, isWars } from "../game/kifu.js";
import { loadGames } from "../game/storage.js";
import { validAnalysis } from "../game/analysis.js";
import { settingOf, resolveLevel, nodesOf, levelLabel, gameSeconds, durationLabel, LEVEL_NAMES } from "../engine/accuracy.js";
import { knownNps, knownAutoLevel } from "../engine/analysis-plan.js";

function streak(days, today) {
  let n = 0;
  let d = dayNum(today);
  const key = (num) => new Date(num * 86400000).toISOString().slice(0, 10);
  if (!isDayDone(days[today], "tsume")) d--; // 今日まだなら昨日から数える
  while (isDayDone(days[key(d)], "tsume")) { n++; d--; }
  return n;
}

// 解析の精度の説明。この端末の速さを測ってあれば、段階と1局（100手）の目安時間も添える
function accuracyNote(setting) {
  const s = settingOf(setting);
  const auto = knownAutoLevel();
  const level = resolveLevel(s, auto);
  const nps = knownNps();
  const parts = [];
  if (s === "auto") parts.push(auto ? `この端末では${LEVEL_NAMES[level]}になります。` : "初めて解析するときに、この端末の速さを測って決めます。");
  else parts.push(`${levelLabel(level)}で読みます。`);
  if (s === "deep") parts.push("時間がかかります。");
  const sec = gameSeconds(nps, nodesOf(level), 100);
  if (sec != null) parts.push(`1局（100手）で${durationLabel(sec)}の目安。`);
  else if (s !== "auto") parts.push("1局の時間は、一度解析すると目安が出ます。");
  parts.push("変えても解析済みの対局はそのまま。やり直すと新しい精度になります。");
  return parts.join("");
}

const RESULT_CLASS = { win: "ok", lose: "warn", draw: "" };
const md = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? "" : `${d.getMonth() + 1}/${d.getDate()}`; };

let graphDrawn = false; // 直近の一局の線を描く動きは、最初に出したときだけ

// 広い画面（1024px以上）の右の列に置く「直近の対局」3件
function recentListHtml(games) {
  if (!games.length) return "";
  return `<section class="blk"><h2 class="t-h blk-h">直近の対局</h2><div class="blk-body">
    <ul class="recent-list">${games.slice(0, 3).map((g) => `<li>
      <span class="nb t-sub">${md(g.startedAt)}</span>
      <span class="rc-name">${g.me === SENTE ? "先手" : "後手"}・${isWars(g) ? "ウォーズ" : `レベル${esc(g.level)}`}</span>
      <span class="badge ${RESULT_CLASS[g.result] || ""}">${RESULT_LABEL[g.result] || ""}</span>
      <span class="nb t-sub">${g.moves.length}手</span></li>`).join("")}</ul>
    <button type="button" class="btn-text" data-act="gameList">対局の一覧</button></div></section>`;
}

// 直近の一局: 評価値の線（墨1色）といちばん大きい悪手の朱の丸。押すとその局面の検討へ。
// 空だった「形勢を損ねた割合」の箱はここに吸収（1行の添え書き）
function recentGameHtml(games, draw) {
  const pick = pickRecentGame(games);
  if (!pick) {
    return `<section class="blk recent-blk"><h2 class="t-h blk-h">直近の一局</h2>
      <div class="blk-body"><p class="t-sub">対局して解析すると、ここに一局が貼られます。</p>
        <div class="rg-actions"><button type="button" class="btn-text" data-act="game">CPUと対局する</button>${games.length ? `<button type="button" class="btn-text" data-act="gameList">過去の対局</button>` : ""}</div></div></section>`;
  }
  const { rec, values, worst } = pick;
  const meta = [md(rec.startedAt), rec.me === SENTE ? "先手" : "後手", isWars(rec) ? "ウォーズ" : `CPUレベル${rec.level}`, RESULT_LABEL[rec.result] || "", `${rec.moves.length}手`].filter(Boolean).join("・");
  const st = phaseStats(games.filter(validAnalysis).slice(0, 20));
  const weak = st.games >= 1 ? weakestPhase(st) : null;
  const loss = weak
    ? `<p class="t-sub rg-loss">形勢を損ねたのは <span class="nb t-h">${weak.phase} ${Math.round((st.byPhase[weak.phase].lossShare ?? 0) * 100)}%</span>${st.games < 3 ? `<span class="t-note nb"> 参考値（${st.games}局）</span>` : ""}
        <button type="button" class="btn-text" data-act="stats">傾向を見る</button></p>`
    : "";
  return `<section class="blk recent-blk"><h2 class="t-h blk-h">直近の一局</h2>
    <button type="button" class="recent-game" data-act="recentGame" data-game="${esc(rec.id)}" data-ply="${worst ? worst.ply : ""}"
      aria-label="直近の一局 ${esc(meta)}。${worst ? `いちばん大きい悪手は${worst.ply}手目 ${esc(kifuText(worst.kif))}。` : "大きな悪手はありません。"}検討を開く">
      <span class="t-note rg-meta">${esc(meta)}</span>
      ${miniGraphHtml(values, worst ? worst.ply : -1, { draw, label: "評価値の移り変わり（あなたから見た値）" })}
      ${worst
        ? `<span class="rg-title t-h"><span class="nb">${worst.ply}手目</span> <span class="nb t-kifu">${esc(kifuText(worst.kif))}</span></span>
           <span class="rg-eval t-note"><span class="nb">${esc(worst.change)}</span></span>`
        : `<span class="rg-title t-sub">大きな悪手はありませんでした</span>`}
    </button>${loss}</section>`;
}

// ctx: { problems, progress, settings, days, today, day, firstDay, save(), start(mode) ... }
// opts.drawKey: いま済みにした行の key（その印だけ描く動きを付ける）
export function renderHome(app, ctx, opts = {}) {
  const { problems, progress, settings, days, today, day } = ctx;
  const todayRec = days[today] || { menu: {} };
  const phase = currentPhase(ctx.firstDay, today);
  const tiers = tiersIn(problems).map((t) => ({
    ...t, label: tierLabel(t), s: stats(problems, progress, t.plies), unlocked: tierUnlocked(t, problems, progress, settings),
  }));
  const gated = tiers.filter((t) => t.unlock); // 解禁の条件がある段
  const due = dueCount(problems, progress, day);
  const pct = (x) => `${Math.round(x * 100)}%`;
  const isDone = (m) => isDayDone(todayRec, m.key);
  const menuDone = MENU.filter(isDone).length;

  const mistakeN = ctx.mistakes.length;
  const dueM = mistakeDueCount(ctx.mistakes, ctx.mprogress, day);
  const nextIdx = nextMenuIndex(MENU, isDone);
  // 各行の行き先。悪手がまだ無いときの「振り返り」は、先に対局へ
  const actOf = (m) => (m.act === "drill" && !mistakeN ? "game" : m.act);
  const metaOf = (m) => menuMeta(m, { dailyCount: settings.dailyCount, josekiCount: settings.josekiCount, due, mistakeN, dueM });
  const wide = typeof matchMedia === "function" && matchMedia("(min-width: 1024px)").matches;
  const games = loadGames();

  // 題の横の4つの丸: 項目の位置で塗る（済んだ所は行の右端と同じ stamp）。読み上げは数と項目名の両方
  const doneNames = MENU.filter(isDone).map((m) => m.label).join("・");
  const dots = `<span class="home-dots" role="img" aria-label="今日 ${menuDone}/${MENU.length}${doneNames ? `（${esc(doneNames)}が済み）` : ""}">${MENU.map((m) => `<i class="${isDone(m) ? "on" : ""}">${isDone(m) ? stamp({ size: 12 }) : ""}</i>`).join("")}</span>`;
  const run = recentDays(days, today, 14);
  const trained = run.filter((d) => d.done).length;
  const streakN = streak(days, today);
  const daysRow = `<div class="home-days" role="img" aria-label="直近14日で稽古した日は${trained}日。連続${streakN}日" title="連続 ${streakN}日">${run.map((d) =>
    `<i class="dy${d.today ? " today" : ""}${d.done ? " on" : ""}">${d.done ? stamp({ size: 12 }) : ""}</i>`).join("")}</div>`;

  const rows = MENU.map((m, i) => {
    const done = isDone(m);
    const isNext = i === nextIdx;
    const meta = metaOf(m);
    const link = rowLink({
      act: actOf(m), title: m.label, meta, num: MENU_NUMS[i], done,
      aria: `${m.label} ${meta}${done ? " 済み" : ""}${isNext ? " 次はこれ" : ""}`,
    });
    const seal = done ? stamp({ draw: opts.drawKey === m.key, size: 24 }) : "";
    // 自動で付く行は、済んだら印だけ。押せる丸は手動の「対局」だけ
    const mark = m.auto
      ? `<span class="mark static" aria-hidden="true">${seal}</span>`
      : `<button type="button" class="mark${done ? " on" : ""}" data-menu="${m.key}" role="checkbox" aria-checked="${done}" aria-label="${esc(m.label)}をやった">${done ? seal : `<span class="mark-dot"></span>`}</button>`;
    return `<li class="menu-row${done ? " done" : ""}${isNext ? " next" : ""}">${link}${mark}</li>`;
  }).join("");
  const tools = [
    ["import", "h-import", "棋譜を取り込む"],
    ["gameList", "h-games", "過去の対局"],
    ["stats", "h-stats", "傾向を見る"],
    ["josekiList", "h-joseki", "定跡の一覧"],
    ...tiers.map((t) => [`only${t.plies}`, "h-tsume", `${t.label}だけ解く`]),
    ["backup", "h-backup", "バックアップ"],
  ].map(([act, ic, name]) => `<button type="button" class="tool" data-act="${act}">${icon(ic)}<span>${esc(name)}</span></button>`).join("");
  const sel = (key, items, cur) => `<select data-set="${key}">${items.map(([v, t]) => `<option value="${v}" ${v === cur ? "selected" : ""}>${t}</option>`).join("")}</select>`;

  const menuBlk = `<section class="blk">
          <h2 class="t-h blk-h">今日のメニュー</h2>
          ${nextIdx < 0 ? `<p class="t-sub blk-sub">今日のメニューは完了です。</p>` : ""}
          <ul class="row-list menu-list">${rows}</ul>
        </section>`;
  const recentBlk = recentGameHtml(games, !graphDrawn);
  const toolsBlk = `<section class="blk">
          <h2 class="t-h blk-h">道具</h2>
          <div class="tool-grid">${tools}${installToolHtml()}</div>
        </section>`;
  const phaseBlk = `<section class="blk phase-blk">
          <h2 class="t-h blk-h">${esc(phase.name)}</h2>
          <div class="blk-body">
            <p class="t-sub blk-sub"><span class="nb">${phase.day}日目</span></p>
            <ul class="goals">${phase.goals.map((g) => `<li>${esc(g)}</li>`).join("")}</ul>
          </div>
        </section>`;
  const progressBlk = `<section class="blk">
          <h2 class="t-h blk-h">詰将棋の進み具合</h2>
          <div class="blk-body">
            <table class="progress-table">
              <thead><tr><th scope="col"></th><th scope="col">解いた</th><th scope="col">正答率</th><th scope="col">定着</th></tr></thead>
              <tbody>
                ${tiers.map((t) => `<tr><th scope="row">${t.label}</th><td class="t-num-20"><span class="nb">${t.s.seen} / ${t.s.total}</span></td><td class="t-num-20">${t.s.seen ? pct(t.s.rate) : "–"}</td><td class="t-num-20">${t.s.mastered}</td></tr>`).join("")}
              </tbody>
            </table>
            <p class="t-note">定着は、ほぼ覚えた問題（4回連続正解）です。</p>
            ${gated.map((t) => `<p class="t-note">${t.unlocked
              ? `今日から${t.label}も出ます。`
              : `${t.unlock.from}手詰を${t.unlock.solved}問解いて正答率${pct(t.unlock.rate)}以上になると、${t.label}が混ざり始めます。`}</p>`).join("")}
          </div>
        </section>`;
  const settingsBlk = `<section class="blk">
          <h2 class="t-h blk-h">設定</h2>
          <div class="set-list">
            <label class="set-row"><span>1日の問題数</span>${sel("dailyCount", [5, 10, 15, 20].map((n) => [n, `${n}問`]), settings.dailyCount)}</label>
            <label class="set-row"><span>1日の定跡の本数</span>${sel("josekiCount", [1, 2, 3, 5].map((n) => [n, `${n}本`]), settings.josekiCount)}</label>
            <label class="set-row"><span>条件を待たずに${esc(gated.map((t) => t.label).join("・") || "次の手数")}を混ぜる</span><input type="checkbox" data-set="allow3" ${settings.allow3 ? "checked" : ""}></label>
            <label class="set-row"><span>解析の精度</span>${sel("analysisLevel", [["auto", "自動（おすすめ）"], ["standard", "標準"], ["deep", "じっくり（PC向け）"]], settings.analysisLevel)}</label>
          </div>
          <p class="t-note">${esc(accuracyNote(settings.analysisLevel))}</p>
          <p class="t-note">記録はこの端末のブラウザにだけ保存されます。</p>
        </section>`;

  // 広い画面: 左は今日のメニューと道具だけ。右は直近の一局・直近の対局・段階の節。狭い画面は1列（直近の一局はメニューの下）
  const main = wide ? menuBlk + installHtml() + toolsBlk : menuBlk + installHtml() + recentBlk + toolsBlk + phaseBlk + progressBlk + settingsBlk;
  const side = wide ? `<aside class="home-side">${recentBlk}${recentListHtml(games)}${phaseBlk}${progressBlk}${settingsBlk}</aside>` : "";

  app.innerHTML = `<div class="home">
    <header class="home-head">
      <div class="home-head-main">
        <div class="home-titlebar"><h1 class="t-title">将棋けいこ帳</h1>${dots}</div>
        ${daysRow}
      </div>
      <p class="home-aside t-sub"><span class="nb">${dateLabel(today)}</span></p>
    </header>
    <div class="home-grid">
      <div class="home-main">${main}</div>
      ${side}
    </div>
  </div>`;
  if (games.some((g) => validAnalysis(g) && g.moves.length >= 2)) graphDrawn = true;

  app.onclick = (e) => {
    const mk = e.target.closest("button[data-menu]");
    if (mk && app.contains(mk)) {
      const key = mk.dataset.menu;
      const nowDone = !isDayDone(days[today], key);
      markDone(days, today, key, nowDone);
      ctx.save();
      renderHome(app, ctx, { drawKey: nowDone ? key : null });
      return;
    }
    const b = e.target.closest("button[data-act]");
    if (!b || !app.contains(b)) return; // 画面を描き直した直後に届いた古いクリックは無視
    const act = b.dataset.act;
    if (act === "recentGame") {
      const rec = games.find((g) => g.id === b.dataset.game);
      if (!rec) return;
      app.onclick = null;
      app.onchange = null;
      renderGameReplay(app, ctx, rec, { focusPly: Number(b.dataset.ply) || undefined, backLabel: "ホーム", onBack: () => ctx.goHome() });
      window.scrollTo(0, 0);
      return;
    }
    if (act === "install") { runInstall(); return; }
    if (act === "installLater" || act === "installShow") {
      setInstallHidden(act === "installLater");
      renderHome(app, ctx);
      if (act === "installShow") document.getElementById("install")?.scrollIntoView({ block: "center" });
      return;
    }
    const only = /^only(\d+)$/.test(act) ? Number(act.slice(4)) : 0; // 「◯手詰だけ解く」
    if (only ? !tiers.some((t) => t.plies === only) : !["daily", "joseki", "josekiList", "game", "gameList", "drill", "import", "stats", "backup"].includes(act)) return;
    app.onclick = null;
    app.onchange = null;
    if (act === "joseki") ctx.startJoseki();
    else if (act === "josekiList") ctx.josekiList();
    else if (act === "game") ctx.startGame();
    else if (act === "gameList") ctx.gameList();
    else if (act === "import") ctx.startImport();
    else if (act === "drill") ctx.startDrill();
    else if (act === "stats") ctx.statsView();
    else if (act === "backup") ctx.startBackup();
    else ctx.start(only);
  };
  app.onchange = (e) => {
    const el = e.target;
    const k = el.dataset.set;
    if (!k) return;
    if (k === "dailyCount" || k === "josekiCount") settings[k] = Number(el.value);
    else if (k === "analysisLevel") settings.analysisLevel = settingOf(el.value);
    else if (k === "allow3") settings.allow3 = el.checked;
    else return;
    ctx.save();
    renderHome(app, ctx);
  };
}
