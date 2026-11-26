// 傾向: 解析済みの対局をまとめて、序盤・中盤・終盤のどこで崩れやすいかを出す。未解析の対局はここでまとめて解析できる
import { esc, topbar, kifuText } from "./dom.js";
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
const SOURCES = [["all", "すべて"], ["cpu", "CPU戦"], ["wars", "ウォーズ"]];
const RANGES = [["recent", `直近${RECENT}局`], ["all", "全期間"]];
// 崩れやすい区分に応じた次の練習の提案
const SUGGEST = {
  "序盤": { text: "序盤の悪手を定跡ドリルで復習", act: "joseki", label: "今日の定跡を始める" },
  "中盤": { text: "中盤の悪手を悪手ドリルで復習", act: "drill", label: "悪手ドリルを始める" },
  "終盤": { text: "終盤の悪手を3手詰で復習", act: "tsume3", label: "3手詰を解く" },
};

const isWars = (rec) => rec.source === "wars";
const srcName = (rec) => (isWars(rec) ? "ウォーズ" : "CPU戦");
const dateText = (rec) => {
  const d = new Date(rec.startedAt);
  return Number.isNaN(d.getTime()) ? "" : `${d.getMonth() + 1}/${d.getDate()}`;
};
const pct0 = (r) => (r == null ? "–" : `${Math.round(r * 100)}%`);
const pct1 = (r) => (r == null ? "–" : `${(r * 100).toFixed(1)}%`);
// 1局あたりの回数: 整数ならそのまま（1局だけのとき「4.0」と出さない）、そうでなければ小数1桁
const count1 = (v) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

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

  // 区分ごとの数字の表。行: 平均ロス・悪手・疑問手・自分の手 / 列: 序盤・中盤・終盤。いちばん崩れやすい列だけ朱
  function tableHtml(st, weak) {
    const rows = [
      ["平均ロス", (s) => pct1(s.avgLoss)],
      ["悪手", (s) => count1(s.perGame)],
      ["疑問手", (s) => count1(s.dubiousPerGame)],
      ["自分の手", (s) => String(s.moves)],
    ];
    const cls = (p) => (weak && weak.phase === p ? " worst" : "");
    return `<table class="phase-table">
      <thead><tr><th scope="col"></th>${PHASES.map((p) => `<th scope="col" class="${cls(p).trim()}">${p}</th>`).join("")}</tr></thead>
      <tbody>${rows.map(([name, f]) => `<tr><th scope="row">${name}</th>${PHASES.map((p) => `<td class="t-num-20${cls(p)}">${f(st.byPhase[p])}</td>`).join("")}</tr>`).join("")}</tbody>
    </table>
    <p class="t-note">平均ロスは1手あたり。悪手と疑問手は1局あたりの回数。</p>`;
  }

  // 棒グラフ。棒の数字は整数（見出しと同じ丸め）。いちばん崩れやすい棒の数字は朱
  function barsHtml(st, weak) {
    const max = Math.max(0.01, ...PHASES.map((p) => st.byPhase[p].lossShare ?? 0));
    return `<div class="ph-bars" role="img" aria-label="形勢を損ねた分を、どの区分で損ねたかの割合">${PHASES.map((p) => {
      const v = st.byPhase[p].lossShare;
      const isWeak = weak && weak.phase === p;
      return `<div class="ph-bar"><span class="ph-name">${p}</span>
        <span class="ph-track"><i class="${isWeak ? "worst" : ""}" style="width:${v == null ? 0 : Math.max(2, (v / max) * 100)}%"></i></span>
        <span class="ph-val${isWeak ? " worst" : ""}">${pct0(v)}</span></div>`;
    }).join("")}</div>`;
  }

  // 大きかった悪手。2行の行（1行目: 日付・種類・手数・手＋札 / 2行目: 評価値の変化）。空の区分は見出しごと出さない
  function worstHtml(st) {
    const groups = PHASES.map((p) => {
      const items = st.byPhase[p].worst.map((w) => {
        const rec = games.find((g) => g.id === w.gameId);
        if (!rec) return "";
        const ev = evalChange(w.before, w.after);
        return `<li><button type="button" class="row-link" data-game="${esc(w.gameId)}" data-ply="${w.ply}">
          <span class="rl-body">
            <span class="rl-title"><span class="nb">${esc(dateText(rec))}</span> <span class="nb">${srcName(rec)}</span> <span class="nb">${w.ply}手目</span> <span class="nb t-kifu">${esc(kifuText(kifOf(rec, w.ply)))}</span><span class="badge accent">${w.grade}</span></span>
            ${ev ? `<span class="rl-meta">評価値 <span class="nb">${esc(ev)}</span></span>` : ""}
          </span></button></li>`;
      }).join("");
      return items ? `<h3 class="sub-h">${p}</h3><ul class="row-list">${items}</ul>` : "";
    }).join("");
    return groups || `<p class="t-sub">大きな悪手はありません。</p>`;
  }

  function render() {
    const list = filtered();
    const done = list.filter(validAnalysis);
    const todo = list.filter((g) => g.moves.length && !validAnalysis(g));
    const st = phaseStats(list);
    const weak = st.games >= 1 ? weakestPhase(st) : null; // 1局でも見出しは出す（3局未満は参考値）
    const rough = st.games < MIN_GAMES;
    const seg = (name, items, cur) => `<div class="seg" role="group" aria-label="${name === "source" ? "対局の種類" : "期間"}">${items.map(([v, t]) =>
      `<button type="button" class="${v === cur ? "on" : ""}" data-${name}="${v}" aria-pressed="${v === cur}">${t}</button>`).join("")}</div>`;
    const progress = running
      ? `<p class="t-body" data-prog aria-live="polite">${esc(running.text)}</p>
         <div class="prog-bar"><i style="width:${(running.done / running.total) * 100}%"></i></div>
         <button type="button" class="btn-text" data-act="cancel">やめる</button>`
      : todo.length
        ? `<button type="button" class="btn w-full" data-act="batch">未解析の${todo.length}局をまとめて解析</button>
           <p class="t-note">1局30秒〜1分かかります。</p>`
        : `<p class="t-sub">未解析の対局はありません。</p>`;
    let head = "";
    if (weak) {
      const s = st.byPhase[weak.phase];
      head = `<p class="t-note stat-lead">形勢を損ねた割合がいちばん多いのは</p>
        <p class="t-num stat-hero">${weak.phase} <span class="nb">${Math.round((s.lossShare ?? 0) * 100)}%</span></p>
        ${rough ? `<p class="t-note stat-rough">${st.games}局だけの参考値。${MIN_GAMES}局たまると傾向になります</p>` : ""}
        ${SUGGEST[weak.phase] ? `<p class="t-sub stat-line" aria-live="polite">${esc(SUGGEST[weak.phase].text)}</p>
          <button type="button" class="btn" data-act="${SUGGEST[weak.phase].act}">${SUGGEST[weak.phase].label}</button>` : ""}`;
    } else {
      head = `<p class="t-note" aria-live="polite">${st.games ? "区分ごとの手の数が足りず、まだ比べられません。" : "解析した対局がまだありません。解析すると、ここに傾向が出ます。"}</p>`;
    }
    app.innerHTML = `<div class="stats-screen">
      ${topbar({ back: { label: "ホーム", act: "home" }, title: "傾向", aside: `<span class="nb">解析済み ${done.length}局</span>` })}
      <div class="seg-row">${seg("source", SOURCES, source)}${seg("range", RANGES, range)}</div>
      <section class="blk stat-main">
        ${head}
        ${st.games ? `<div class="stat-chart">${barsHtml(st, weak)}</div>
          ${tableHtml(st, weak)}` : ""}
      </section>
      ${st.games ? `<section class="blk"><h2 class="t-h blk-h">大きかった悪手</h2>${worstHtml(st)}
        <p class="t-note">押すと、その手の局面で対局を再生します。</p></section>` : ""}
      <section class="blk"><h2 class="t-h blk-h">まとめて解析</h2>
        ${msg ? `<p class="t-body">${esc(msg)}</p>` : ""}${progress}</section>
      <details class="fold"><summary>数え方</summary>
        <p class="t-note">評価値は1局面0.3秒ほどの読みによる目安です。区分の決め方: 序盤は最初に駒が取られる手まで（40手を超えたら中盤）。
        終盤は、序盤が終わったあとで最初に王手がかかった手から後ろすべて。中盤はその間。
        あなたの手だけを集計し、悪手は悪手と大悪手（勝ちやすさが15ポイント以上下がった手。同じ評価値の落ち幅でも、互角のときのほうが大きく数えます）、疑問手は8ポイント以上です。</p></details>
    </div>`;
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
        backLabel: "傾向",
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
