// 傾向: 解析済みの対局をまとめて、序盤・中盤・終盤のどこで崩れやすいかを出す。未解析の対局はここでまとめて解析できる
import { esc } from "./dom.js";
import { renderGameReplay } from "./replay.js";
import { loadGames, updateGame } from "../game/storage.js";
import { analyzeGame } from "../engine/analyzer.js";
import { getAnalysisPlan } from "../engine/analysis-plan.js";
import { replay } from "../game/kifu.js";
import { PHASES, phaseStats, weakestPhase } from "../game/phases.js";
import { validAnalysis } from "../game/analysis.js";
import { evalChange } from "../game/candidates.js";

const MIN_GAMES = 3;   // これ未満なら結論を出さない
const RECENT = 20;     // 「直近」の局数
const SOURCES = [["all", "すべて"], ["cpu", "CPU戦"], ["wars", "将棋ウォーズ"]];
const RANGES = [["recent", `直近${RECENT}局`], ["all", "すべて"]];
// 崩れやすい区分に応じた次の練習の提案
const SUGGEST = {
  "序盤": { text: "序盤で失いやすいので、定跡ドリルを優先しましょう", act: "joseki", label: "今日の定跡を始める" },
  "中盤": { text: "中盤の悪手が多いので、悪手ドリルで同じ形を復習しましょう", act: "drill", label: "悪手ドリルを始める" },
  "終盤": { text: "終盤で失いやすいので、詰将棋を多めに（3手詰）", act: "tsume3", label: "3手詰を解く" },
};
const PHASE_CLASS = { "序盤": "p-open", "中盤": "p-mid", "終盤": "p-end" };

const isWars = (rec) => rec.source === "wars";
const srcName = (rec) => (isWars(rec) ? "ウォーズ" : "CPU戦");
const dateText = (rec) => {
  const d = new Date(rec.startedAt);
  return Number.isNaN(d.getTime()) ? "" : `${d.getMonth() + 1}月${d.getDate()}日`;
};
const pct1 = (r) => (r == null ? "–" : `${(r * 100).toFixed(1)}%`);

// ctx: { goHome(), statsView(), registerMistakes(rec) }
export function renderStats(app, ctx) {
  let source = "all", range = "recent";
  let games = loadGames();      // 新しい順
  let running = null;           // まとめて解析中: { text, done, total, game, games }
  let runId = 0;                // 解析の世代。やめる・画面を離れるで進める
  let msg = "";
  const kifCache = new Map();   // 対局 id → 各手の棋譜表記

  // 画面を離れると別の画面が app.onclick を差し替えるので、それで判定する
  const alive = () => app.onclick === handler;
  const filtered = () => {
    const list = games.filter((g) => (source === "all" ? true : source === "wars" ? isWars(g) : !isWars(g)));
    return range === "recent" ? list.slice(0, RECENT) : list;
  };
  const kifOf = (rec, ply) => {
    if (!kifCache.has(rec.id)) kifCache.set(rec.id, replay(rec.startSfen, rec.moves).map((s) => s.kif));
    return kifCache.get(rec.id)[ply - 1] || "";
  };

  async function startBatch() {
    if (running) return;
    const todo = filtered().filter((g) => g.moves.length && !validAnalysis(g)).reverse(); // 古い順
    if (!todo.length) return;
    const id = ++runId;
    running = { text: "エンジンを準備しています…", done: 0, total: 1, game: 0, games: todo.length };
    msg = "";
    render();
    const setProg = () => {
      if (id !== runId || !running) return;
      const el = app.querySelector("[data-prog]");
      if (el) el.textContent = running.text;
      const bar = app.querySelector(".prog-bar i");
      if (bar) bar.style.width = `${(running.done / running.total) * 100}%`;
    };
    let finished = 0, drill = 0, failed = "", plan = null;
    try {
      plan = await getAnalysisPlan(ctx.settings?.analysisLevel, { onLoading: (t) => { if (id === runId && running) { running.text = t; setProg(); } } });
    } catch (e) {
      failed = e?.message || "解析できませんでした。";
    }
    for (let k = 0; !failed && k < todo.length; k++) {
      const rec = todo[k];
      Object.assign(running, { game: k + 1, done: 0, total: rec.moves.length + 1, text: `${k + 1}/${todo.length}局目 準備中…` });
      setProg();
      let evals = null;
      try {
        evals = await analyzeGame(rec, {
          nodes: plan.nodes, threads: plan.threads,
          onLoading: (t) => { if (id !== runId) return; if (running) { running.text = t; setProg(); } },
          onProgress: (done, total) => {
            if (id !== runId) return;
            if (running) { Object.assign(running, { done, total, text: `${k + 1}/${todo.length}局目 ${done}/${total}` }); setProg(); }
          },
          isCancelled: () => id !== runId || !alive(),
        });
      } catch (e) {
        failed = e?.message || "解析できませんでした。";
        break;
      }
      if (id !== runId || !evals) break; // やめた・画面を離れた
      rec.analysis = { v: 1, nodes: plan.nodes, evals, at: new Date().toISOString() };
      updateGame(rec);
      const r = ctx.registerMistakes?.(rec);
      if (r) drill += r.added;
      finished++;
      if (alive()) { games = loadGames(); render(); } // 1局ごとに集計を更新
    }
    if (id !== runId) return;
    running = null;
    msg = failed ? `${failed}（${finished}局は解析できました）` : `${finished}局を解析しました。${drill ? `悪手 ${drill} 問をドリルに追加しました。` : ""}`;
    if (alive()) { games = loadGames(); render(); }
  }

  function phaseCard(p, s) {
    return `<div class="ph-card ${PHASE_CLASS[p]}"><h3>${p}</h3>
      <dl>
        <div><dt>形勢を損ねた割合</dt><dd>${s.lossShare == null ? "—" : `${Math.round(s.lossShare * 100)}%`}</dd></div>
        <div><dt>1手あたりの平均ロス</dt><dd>${pct1(s.avgLoss)}</dd></div>
        <div><dt>悪手/局</dt><dd>${s.perGame.toFixed(1)}</dd></div>
        <div><dt>疑問手/局</dt><dd>${s.dubiousPerGame.toFixed(1)}</dd></div>
        <div><dt>自分の手</dt><dd>${s.moves}</dd></div>
      </dl></div>`;
  }

  function barsHtml(st) {
    const max = Math.max(0.01, ...PHASES.map((p) => st.byPhase[p].lossShare ?? 0));
    return `<div class="ph-bars" role="img" aria-label="形勢を損ねた分を、どの区分で損ねたかの割合">${PHASES.map((p) => {
      const v = st.byPhase[p].lossShare;
      return `<div class="ph-bar"><span class="ph-name">${p}</span>
        <span class="ph-track"><i class="${PHASE_CLASS[p]}" style="width:${v == null ? 0 : Math.max(2, (v / max) * 100)}%"></i></span>
        <span class="ph-val">${pct1(v)}</span></div>`;
    }).join("")}</div>`;
  }

  function worstHtml(st) {
    return PHASES.map((p) => {
      const items = st.byPhase[p].worst.map((w) => {
        const rec = games.find((g) => g.id === w.gameId);
        if (!rec) return "";
        return `<li><button type="button" data-game="${esc(w.gameId)}" data-ply="${w.ply}">
          ${esc(dateText(rec))} ${srcName(rec)} ${w.ply}手目 ${esc(kifOf(rec, w.ply))}
          <span class="badge ${w.grade === "大悪手" ? "g-big" : "g-bad"}">${w.grade}</span> 評価値 ${esc(evalChange(w.before, w.after))}</button></li>`;
      }).join("");
      return `<h3>${p}</h3>${items ? `<ul class="mistakes">${items}</ul>` : `<p class="note">この区分に大きな悪手はありません。</p>`}`;
    }).join("");
  }

  function render() {
    const list = filtered();
    const done = list.filter(validAnalysis);
    const todo = list.filter((g) => g.moves.length && !validAnalysis(g));
    const st = phaseStats(list);
    const weak = st.games >= MIN_GAMES ? weakestPhase(st) : null;
    let headline;
    if (st.games < MIN_GAMES) headline = "もう少し対局を解析すると傾向が出ます";
    else if (!weak) headline = "区分ごとの手の数が足りず、まだ比べられません";
    else headline = `いちばん崩れやすいのは ${weak.phase}（${weak.reason}）`;
    const seg = (name, items, cur) => `<div class="seg" role="group" aria-label="${name === "source" ? "対局の種類" : "期間"}">${items.map(([v, t]) =>
      `<button type="button" class="${v === cur ? "on" : ""}" data-${name}="${v}" aria-pressed="${v === cur}">${t}</button>`).join("")}</div>`;
    const progress = running
      ? `<p class="msg info" data-prog aria-live="polite">${esc(running.text)}</p>
         <div class="prog-bar"><i style="width:${(running.done / running.total) * 100}%"></i></div>
         <button type="button" data-act="cancel">やめる</button>`
      : todo.length
        ? `<button type="button" class="primary wide" data-act="batch">未解析の${todo.length}局をまとめて解析（1局30秒〜1分）</button>`
        : `<p class="note">未解析の対局はありません。</p>`;
    app.innerHTML = `
      <header class="play-head">
        <button type="button" class="ghost back" data-act="home">← ホーム</button>
        <span class="prog">傾向（解析済み ${done.length}局）</span>
      </header>
      <section class="card">
        ${seg("source", SOURCES, source)}
        ${seg("range", RANGES, range)}
        <p class="stat-headline ${weak ? "" : "muted"}" aria-live="polite">${esc(headline)}</p>
        ${weak && SUGGEST[weak.phase] ? `<div class="next-step"><p>${esc(SUGGEST[weak.phase].text)}</p>
          <button type="button" class="primary wide" data-act="${SUGGEST[weak.phase].act}">${SUGGEST[weak.phase].label}</button></div>` : ""}
        ${st.games ? `<div class="ph-cards">${PHASES.map((p) => phaseCard(p, st.byPhase[p])).join("")}</div>
          <h3>形勢を損ねたのは、どこか</h3>${barsHtml(st)}` : ""}
      </section>
      ${st.games ? `<section class="card"><h2>大きかった悪手</h2>${worstHtml(st)}
        <p class="note">押すと、その手の局面で対局を再生します。</p></section>` : ""}
      <section class="card"><h2>まとめて解析</h2>
        ${msg ? `<p class="msg ok">${esc(msg)}</p>` : ""}${progress}</section>
      <details class="card more"><summary>数え方の注記</summary>
        <p class="note">評価値は1局面0.3秒ほどの読みによる目安です。区分の決め方: 序盤は最初に駒が取られる手まで（40手を超えたら中盤）。
        終盤は、序盤が終わったあとで最初に王手がかかった手から後ろすべて。中盤はその間。
        あなたの手だけを集計し、悪手は悪手と大悪手（勝ちやすさが15ポイント以上下がった手。同じ評価値の落ち幅でも、互角のときのほうが大きく数えます）、疑問手は8ポイント以上です。</p></details>`;
  }

  function handler(e) {
    const b = e.target.closest("button");
    if (!b || !app.contains(b)) return;
    if (b.dataset.source) { source = b.dataset.source; render(); }
    else if (b.dataset.range) { range = b.dataset.range; render(); }
    else if (b.dataset.game) {
      const rec = games.find((g) => g.id === b.dataset.game);
      if (!rec) return;
      runId++; running = null;
      app.onclick = null;
      renderGameReplay(app, ctx, rec, {
        focusPly: Number(b.dataset.ply),
        backLabel: "← 傾向",
        onBack: () => ctx.statsView(),
      });
      window.scrollTo(0, 0);
    } else if (b.dataset.act === "joseki" || b.dataset.act === "drill" || b.dataset.act === "tsume3") {
      const act = b.dataset.act;
      runId++; running = null; app.onclick = null;
      if (act === "joseki") ctx.startJoseki();
      else if (act === "drill") ctx.startDrill();
      else ctx.start(3);
    } else if (b.dataset.act === "batch") startBatch();
    else if (b.dataset.act === "cancel") { runId++; running = null; msg = "解析をやめました。"; games = loadGames(); render(); }
    else if (b.dataset.act === "home") { runId++; app.onclick = null; ctx.goHome(); }
  }
  app.onchange = null;
  app.onclick = handler;
  render();
}
