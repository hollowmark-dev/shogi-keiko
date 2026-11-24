// ホーム: 今日のメニュー・今の段階・詰将棋の進み具合
import { MENU, currentPhase, nextMenuIndex, isDone as isDayDone, markDone } from "../game/plan.js";
import { stats, tiersIn, tierUnlocked, tierLabel, dueCount, dayNum } from "../game/srs.js";
import { mistakeDueCount } from "../game/mistakes.js";
import { esc } from "./dom.js";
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

const MORE_KEY = "shogi.ui.moreOpen";
function readMoreOpen() { try { return localStorage.getItem(MORE_KEY) === "1"; } catch { return false; } }
function writeMoreOpen(v) { try { localStorage.setItem(MORE_KEY, v ? "1" : "0"); } catch { /* 覚えられなくても動く */ } }

// 解析の精度の説明。この端末の速さを測ってあれば、段階と1局（100手）の目安時間も添える
function accuracyNote(setting) {
  const s = settingOf(setting);
  const auto = knownAutoLevel();
  const level = resolveLevel(s, auto);
  const nps = knownNps();
  const parts = [];
  if (s === "auto") parts.push(auto ? `この端末では${LEVEL_NAMES[level]}になります。` : "初めて解析するときに、この端末の速さを測って決めます。");
  else parts.push(`${levelLabel(level)}で読みます。`);
  const sec = gameSeconds(nps, nodesOf(level), 100);
  if (sec != null) parts.push(`1局（100手）で${durationLabel(sec)}の目安。`);
  else if (s !== "auto") parts.push("1局の時間は、一度解析すると目安が出ます。");
  parts.push("精度を変えても、解析済みの対局はそのままです（やり直すと新しい精度になります）。");
  return parts.join("");
}

// ctx: { problems, progress, settings, days, today, day, firstDay, save(), start(mode) }
export function renderHome(app, ctx) {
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
  // 各行の「始める」ボタン。{ act, label, note? }
  const stepOf = (m, done) => {
    if (m.act === "daily") return { act: "daily", label: `${done ? "もう一度　" : ""}今日の詰将棋（${settings.dailyCount}問）` };
    if (m.act === "joseki") return { act: "joseki", label: `${done ? "もう一度　" : ""}今日の定跡（${settings.josekiCount}本）` };
    if (m.act === "game") return { act: "game", label: done ? "もう一局　CPUと対局" : "CPUと対局" };
    if (!mistakeN) return { act: "game", label: "CPUと対局", note: "まずCPUと対局して、解析しましょう" };
    return { act: "drill", label: `悪手ドリル（期限 ${dueM} 問）` };
  };
  const moreOpen = readMoreOpen();

  app.innerHTML = `
    <header class="home-head">
      <h1>将棋けいこ帳</h1>
      <p class="sub">四間飛車で将棋ウォーズ初段へ</p>
    </header>

    <section class="card">
      <div class="card-head"><h2>今日のメニュー</h2><span class="pill">${menuDone} / ${MENU.length}</span></div>
      ${nextIdx < 0 ? `<p class="msg ok menu-done">今日のメニューは完了です</p>` : ""}
      <ul class="menu">
        ${MENU.map((m, i) => {
          const done = isDone(m);
          const step = stepOf(m, done);
          const isNext = i === nextIdx;
          const control = m.auto
            ? `<span class="check ${done ? "on" : ""}" aria-hidden="true">${done ? "✓" : ""}</span>`
            : `<input type="checkbox" class="check-input" data-menu="${m.key}" ${done ? "checked" : ""} aria-label="${esc(m.label)}をやった">`;
          const note = step.note || m.note;
          return `<li class="${done ? "done" : ""} ${isNext ? "next" : ""}">${control}
            <div class="m-body">
              <div class="m-title">${esc(m.label)}<span class="min">${m.min}分</span>${isNext ? `<span class="next-pill">次はこれ</span>` : ""}</div>
              <div class="m-note">${esc(note)}</div>
              <button type="button" class="${isNext ? "primary" : ""} m-btn" data-act="${step.act}" ${step.act === "drill" && !mistakeN ? "disabled" : ""}>${esc(step.label)}</button>
            </div></li>`;
        }).join("")}
      </ul>
      <p class="hint-line">${due ? `詰将棋の復習 ${due} 問が待っています。先に出ます。` : "詰将棋の復習はありません。新しい問題が出ます。"}　連続 ${streak(days, today)} 日</p>
    </section>

    <details class="card more" data-more ${moreOpen ? "open" : ""}>
      <summary>その他</summary>
      <div class="row">
        <button type="button" data-act="import">棋譜を取り込む</button>
        <button type="button" data-act="gameList">過去の対局</button>
      </div>
      <div class="row">
        <button type="button" data-act="stats">傾向を見る（解析済み ${loadGames().filter(validAnalysis).length}局）</button>
        <button type="button" data-act="josekiList">定跡の一覧</button>
      </div>
      <div class="row">
        ${tiers.map((t) => `<button type="button" data-act="only${t.plies}">${t.label}だけ解く</button>`).join("")}
      </div>
      <div class="row">
        <button type="button" data-act="backup">記録のバックアップ</button>
      </div>
    </details>

    <section class="card">
      <div class="card-head"><h2>${esc(phase.name)}</h2><span class="pill">${phase.day}日目</span></div>
      <ul class="goals">${phase.goals.map((g) => `<li>${esc(g)}</li>`).join("")}</ul>
    </section>

    <section class="card">
      <h2>詰将棋の進み具合</h2>
      <table class="stats">
        <thead><tr><th></th><th>解いた</th><th>正答率</th><th>定着</th></tr></thead>
        <tbody>
          ${tiers.map((t) => `<tr><th>${t.label}</th><td>${t.s.seen} / ${t.s.total}</td><td>${t.s.seen ? pct(t.s.rate) : "-"}</td><td>${t.s.mastered}</td></tr>`).join("")}
        </tbody>
      </table>
      <p class="note">定着: ほぼ覚えた問題（4回連続正解）</p>
      ${gated.map((t) => `<p class="note">${t.unlocked
        ? `今日から${t.label}も出ます。`
        : `${t.unlock.from}手詰を${t.unlock.solved}問解いて正答率${pct(t.unlock.rate)}以上になると、${t.label}が混ざり始めます。`}</p>`).join("")}
    </section>

    <section class="card">
      <h2>設定</h2>
      <label class="field">1日の問題数
        <select data-set="dailyCount">${[5, 10, 15, 20].map((n) => `<option value="${n}" ${n === settings.dailyCount ? "selected" : ""}>${n}問</option>`).join("")}</select>
      </label>
      <label class="field">1日の定跡の本数
        <select data-set="josekiCount">${[1, 2, 3, 5].map((n) => `<option value="${n}" ${n === settings.josekiCount ? "selected" : ""}>${n}本</option>`).join("")}</select>
      </label>
      <label class="field check-field"><input type="checkbox" data-set="allow3" ${settings.allow3 ? "checked" : ""}> 条件を待たずに${gated.map((t) => t.label).join("・") || "次の手数"}を混ぜる</label>
      <label class="field">解析の精度
        <select data-set="analysisLevel">${[["auto", "自動（おすすめ）"], ["standard", "標準"], ["deep", "じっくり（PC向け・時間がかかります）"]].map(([v, t]) => `<option value="${v}" ${v === settings.analysisLevel ? "selected" : ""}>${t}</option>`).join("")}</select>
      </label>
      <p class="note">${esc(accuracyNote(settings.analysisLevel))}</p>
      <p class="note">記録はこの端末のブラウザにだけ保存されます。</p>
    </section>`;

  app.onclick = (e) => {
    const b = e.target.closest("button[data-act]");
    if (!b || !app.contains(b)) return; // 画面を描き直した直後に届いた古いクリックは無視
    const act = b.dataset.act;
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
  app.querySelector("[data-more]")?.addEventListener("toggle", (e) => writeMoreOpen(e.target.open));
  app.onchange = (e) => {
    const el = e.target;
    if (el.dataset.menu) {
      markDone(days, today, el.dataset.menu, el.checked);
      ctx.save();
      renderHome(app, ctx);
    } else if (el.dataset.set === "dailyCount") {
      settings.dailyCount = Number(el.value);
      ctx.save();
      renderHome(app, ctx);
    } else if (el.dataset.set === "josekiCount") {
      settings.josekiCount = Number(el.value);
      ctx.save();
      renderHome(app, ctx);
    } else if (el.dataset.set === "analysisLevel") {
      settings.analysisLevel = settingOf(el.value);
      ctx.save();
      renderHome(app, ctx);
    } else if (el.dataset.set === "allow3") {
      settings.allow3 = el.checked;
      ctx.save();
      renderHome(app, ctx);
    }
  };
}
