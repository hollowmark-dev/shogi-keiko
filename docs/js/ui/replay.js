// 過去の対局の再生・検討画面。1手ずつ進める・勝率グラフ・候補手（エンジン）・変化の検討・悪手の一覧と解析
// 領域（盤・帯・グラフ・局面パネル・候補手・悪手・棋譜・送りボタン）を別々に描き直す。エンジンの途中結果で全体を作り直さない
import { parseSfen, makeMove, toSfen, legalMoves, SENTE } from "../engine/shogi.js";
import { usiToMove, moveToUsi } from "../engine/usi.js";
import { moveToKif } from "../engine/notation.js";
import { analyzeGame } from "../engine/analyzer.js";
import { getAnalysisPlan, knownNps, knownAutoLevel } from "../engine/analysis-plan.js";
import { nodesLabel, resolveLevel, nodesOf, gameSeconds, durationLabel } from "../engine/accuracy.js";
import { engineSupported } from "../engine/cpu.js";
import { evaluate, stopEvaluate } from "../engine/host.js";
import { isStopped } from "../engine/usi-session.js";
import { buildAnalysis, summarize, validAnalysis, GRADES } from "../game/analysis.js";
import { pvLine, explainBlunder } from "../game/blunder.js";
import { gameDrillIds } from "../game/mistakes.js";
import { evalParts, yourScore, candidateRows, pvTail, evalRatio, evalLabel, evalChange, moveEvals, evalDiff, diffText, EVAL_CLIP } from "../game/candidates.js";
import * as V from "../game/variation.js";
import { updateGame } from "../game/storage.js";
import { replay, gameToKif, resultText, opponentLabel, RESULT_LABEL } from "../game/kifu.js";
import { boardHtml, lastOf } from "./board.js";
import { createMoveInput } from "./board-input.js";
import { createPvPlayer } from "./pv-player.js";
import { esc, copyText } from "./dom.js";

const GRADE_CLASS = { "大悪手": "g-big", "悪手": "g-bad", "疑問手": "g-q" };
const strip = (t) => t.replace(/　/g, "");
const WIDE = "(min-width: 900px)";

// 評価値グラフの寸法。広い画面は大きく目盛り付き、狭い画面は低く0の線だけ。縦軸は評価値 ±EVAL_CLIP で頭打ち（v は -1〜1）
function graphGeom(wide, n) {
  const g = wide ? { GW: 600, GH: 120, GL: 30, GR: 8, GT: 8, GB: 18 } : { GW: 340, GH: 56, GL: 4, GR: 4, GT: 4, GB: 4 };
  g.gx = (p) => g.GL + (n ? p / n : 0) * (g.GW - g.GL - g.GR);
  g.gy = (v) => g.GT + (1 - (v + 1) / 2) * (g.GH - g.GT - g.GB);
  g.n = n;
  return g;
}

// rates: 各局面のあなたの評価値を ±EVAL_CLIP で頭打ちにして -1〜1 にした値か null（詰みは ±1）。dots: あなたの悪い手、oppDots: 相手の悪い手（小さい白抜き）
function graphSvg(g, rates, dots, oppDots, wide) {
  const { GW, GH, GL, GR, GT, GB, gx, gy, n } = g;
  const pts = rates.map((r, p) => `${gx(p).toFixed(1)} ${gy(r ?? 0).toFixed(1)}`);
  let d = "", pen = false;
  rates.forEach((r, p) => {
    if (r == null) { pen = false; return; }
    d += `${pen ? "L" : "M"}${gx(p).toFixed(1)} ${gy(r).toFixed(1)}`;
    pen = true;
  });
  const mid = gy(0);
  const area = `M${gx(0)} ${mid}L${pts.join("L")}L${gx(n)} ${mid}Z`;
  const ticks = [];
  if (wide) for (let p = 0; p <= n; p += n > 100 ? 40 : 20) ticks.push(p);
  const dot = (m, r, cls) => `<circle class="wg-dot ${cls}" cx="${gx(m.ply).toFixed(1)}" cy="${gy(rates[m.ply] ?? 0).toFixed(1)}" r="${r}"/>`;
  return `<svg class="wgraph" viewBox="0 0 ${GW} ${GH}" role="img" aria-label="あなたから見た評価値の推移グラフ（上ほどあなたが有利、±${EVAL_CLIP}で頭打ち）。押すかなぞると、その手数へ移動します">
    <defs><clipPath id="wg-top"><rect x="${GL}" y="${GT}" width="${GW - GL - GR}" height="${mid - GT}"/></clipPath>
      <clipPath id="wg-bot"><rect x="${GL}" y="${mid}" width="${GW - GL - GR}" height="${GH - GB - mid}"/></clipPath></defs>
    <rect class="wg-bg" x="${GL}" y="${GT}" width="${GW - GL - GR}" height="${GH - GT - GB}"/>
    <path class="wg-fill-up" d="${area}" clip-path="url(#wg-top)"/>
    <path class="wg-fill-dn" d="${area}" clip-path="url(#wg-bot)"/>
    <line class="wg-mid" x1="${GL}" x2="${GW - GR}" y1="${mid}" y2="${mid}"/>
    ${wide ? `<line class="wg-axis" x1="${GL}" x2="${GL}" y1="${GT}" y2="${GH - GB}"/>
    <text x="${GL - 3}" y="${gy(1) + 3}" text-anchor="end">+${EVAL_CLIP}</text>
    <text x="${GL - 3}" y="${mid + 3}" text-anchor="end">0</text>
    <text x="${GL - 3}" y="${gy(-1) + 3}" text-anchor="end">−${EVAL_CLIP}</text>` : ""}
    ${ticks.map((p) => `<text x="${gx(p)}" y="${GH - 5}" text-anchor="middle">${p}</text>`).join("")}
    <path class="wg-line" d="${d}"/>
    ${oppDots.map((m) => dot(m, 3, "opp")).join("")}
    ${dots.map((m) => dot(m, m.grade === "大悪手" ? 6 : 4, GRADE_CLASS[m.grade])).join("")}
    <g class="wg-cursor"></g>
  </svg>`;
}

// 過去の対局を再生・検討する。解析済みなら勝率グラフ・悪手の一覧・悪手の局面の矢印も出す
// opts.analyze: true なら、未解析のときそのまま解析を始める
// opts.focusPly: 解析済みなら、その手を指す前の局面を最初から出す
// opts.onBack / opts.backLabel: 戻るボタンの行き先と表示（既定は一覧）
export function renderGameReplay(app, ctx, rec, opts = {}) {
  const steps = replay(rec.startSfen, rec.moves);
  const startPos = parseSfen(rec.startSfen);
  const me = rec.me;
  const canEngine = engineSupported();
  const mq = window.matchMedia(WIDE);
  let vs = V.createState(rec.moves);   // 本譜と変化の状態（保存しない）
  let lv = null;                       // いまの局面 { pos, prevTo, last, texts: 変化の手の表記, text: 直前の手の表記 }
  let tab = "mist";                    // 狭い画面の下のタブ
  let copyMsg = "", showText = "";
  let running = null;                  // 解析中: { text, done, total }
  let runId = 0;                       // 解析の世代。やめる・やり直すで進める
  let errMsg = "", drillMsg = "";
  let an = null;                       // buildAnalysis の結果（解析済みのとき）
  let wide = mq.matches;
  let candSel = null;                  // 盤に矢印を出している候補手の順位
  let lastPvReq = null;                // 直前に始めた読み筋の再生（Space で再開する用）
  const cands = new Map();             // 局面(SFEN) → 候補手の読み { bestmove, lines }。画面にいる間だけ覚える
  const playedEv = new Map();          // 「局面|本譜の手」→ その手だけを候補手と同じ読み方で読んだ評価値（手番側の値）。読めなければ null
  const failed = new Map();            // 局面 → 読めなかった理由
  let reading = null, candRun = 0, candTimer = null;
  let shown = [];                      // 直近に出した候補手の行（読み中は薄くして残す）
  let repTimer = null, repInt = null, repFired = false; // 長押しの連続送り
  let dragging = false;                // グラフをなぞり中

  const R = (n) => app.querySelector(`[data-r="${n}"]`);
  const posAtMain = (p) => (p ? steps[p - 1].pos : startPos);
  const prevToAt = (p) => (p ? steps[p - 1].move.to : -1);
  const loadAn = () => { an = validAnalysis(rec) ? buildAnalysis(rec, rec.analysis.evals) : null; };
  loadAn();
  if (opts.focusPly && an && an.moves[opts.focusPly - 1]) vs = V.goPly(vs, opts.focusPly - 1);

  // 画面を離れると別の画面が app.onclick を差し替えるので、それで判定する
  const alive = () => app.onclick === handler;

  const pv = createPvPlayer({ isAlive: alive, onTick: () => { renderBoard(); renderBand(); } });
  const input = createMoveInput({
    getPos: () => lv.pos, myColor: () => lv.pos.turn, canMove: () => !pv.active(),
    onMove: (m) => apply(V.playMove(vs, m)), onChange: () => renderBoard(),
  });

  // ---- いまの局面の計算 ----
  function calc() {
    let pos = posAtMain(vs.ply), prevTo = prevToAt(vs.ply);
    let last = vs.ply ? lastOf(steps[vs.ply - 1].move) : null;
    const texts = [];
    const posList = [pos];
    for (const m of V.branchMoves(vs)) {
      texts.push(strip(moveToKif(pos, m, prevTo)));
      pos = makeMove(pos, m);
      prevTo = m.to;
      posList.push(pos);
    }
    if (vs.branch) { pos = posList[vs.branch.i]; const bm = vs.branch.moves[vs.branch.i - 1]; prevTo = bm.to; last = lastOf(bm); }
    else { pos = posAtMain(vs.ply); prevTo = prevToAt(vs.ply); }
    lv = { pos, prevTo, last, texts, text: vs.branch ? texts[vs.branch.i - 1] : vs.ply ? strip(steps[vs.ply - 1].kif) : "" };
  }
  calc();

  // 本譜の次の手があなたの疑問手以上なら、その解析（どこから来ても同じ表示にする）
  const mistakeNow = () => {
    if (vs.branch || !an) return null;
    const m = an.moves[vs.ply];
    return m && m.color === me && m.grade ? m : null;
  };
  const mistakePlies = () => (an ? an.moves.filter((m) => m.color === me && m.grade).map((m) => m.ply - 1) : []);

  // 悪手1手の理由のひとこと。分類できなければ ""
  function reasonOf(m) {
    const ev = rec.analysis.evals;
    try {
      return explainBlunder({ pos: posAtMain(m.ply - 1), played: m.played, before: ev[m.ply - 1], after: ev[m.ply], prevTo: prevToAt(m.ply - 1) })?.reason ?? "";
    } catch { return ""; }
  }

  // USI の手を、その局面での日本語表記と内部形式にする
  function kifOf(pos, usi, prevTo) {
    const m = usi ? usiToMove(pos, usi) : null;
    return m && typeof m === "object" ? { m, text: moveToKif(pos, m, prevTo) } : null;
  }

  // 局面パネルの評価値（手番側の値）。解析済みの本譜は解析の値（グラフと同じ）、なければ候補手の1位。候補手の欄は候補手の読みの値
  function scoreNow() {
    if (!vs.branch && an) { const s = rec.analysis.evals[vs.ply]?.score; if (s != null) return s; }
    return cands.get(toSfen(lv.pos))?.lines?.[0]?.score ?? null;
  }

  const candRows = () => {
    const c = cands.get(toSfen(lv.pos));
    return c ? candidateRows(lv.pos, c.lines, me, lv.prevTo) : [];
  };

  // ---- 状態を変える入口（棋譜・グラフ・悪手・← → のどれもここを通る） ----
  function apply(next) {
    const hadMist = !!mistakeNow();
    pv.stop(true); lastPvReq = null;
    input.reset();
    candSel = null;
    vs = next;
    calc();
    if (mistakeNow() && !hadMist) tab = "cands"; // 悪手の局面に来たら候補手へ
    refreshAll();
  }
  const go = (p) => apply(V.goPly(vs, p));

  // ---- 描画 ----
  function arrowsNow() {
    if (pv.active()) return [];
    const mk = (usi, kind) => {
      const x = kifOf(lv.pos, usi, lv.prevTo);
      return x ? { from: x.m.drop ? -1 : x.m.from, to: x.m.to, drop: x.m.drop || 0, kind } : null;
    };
    if (candSel) {
      const row = candRows()[candSel - 1];
      const a = row && mk(row.usi, "cand");
      return a ? [a] : [];
    }
    const m = mistakeNow();
    if (!m) return [];
    return [mk(m.played, "played"), mk(m.best, "best")].filter(Boolean);
  }

  function renderBoard() {
    const v = pv.view();
    R("board").innerHTML = boardHtml({
      pos: v ? v.pos : lv.pos, last: v ? v.last : lv.last, interactive: !v, me, anyColor: true,
      arrows: v ? [] : arrowsNow(), ...input.viewProps(),
    }) + (v ? "" : input.promoHtml());
    R("boardbox").classList.toggle("var", !!vs.branch);
  }

  function renderBand() {
    const v = pv.view();
    const el = R("band");
    if (v) {
      el.className = "rp-band pv-box";
      el.innerHTML = `<p class="pv-run" aria-live="polite"><strong>${esc(v.meta.label)}</strong>　${v.shown.map((s) => esc(s.text)).join("　") || "…"}</p>
        <div class="actions"><button type="button" data-act="pv-stop" ${v.running ? "" : "disabled"}>止める</button>
          <button type="button" data-act="pv-reset">元に戻す</button></div>`;
    } else if (vs.branch) {
      el.className = "rp-band var-band";
      el.innerHTML = `<p class="pv-run"><strong>変化 ${vs.branch.i}手目</strong>（本譜${vs.ply}手目から分岐）</p>
        <div class="actions"><button type="button" data-act="tomain">本譜に戻る</button></div>`;
    } else { el.className = "rp-band"; el.innerHTML = ""; }
  }

  function renderCtl() {
    const first = !vs.branch && vs.ply === 0;
    const end = vs.branch ? vs.branch.i >= vs.branch.moves.length : vs.ply >= steps.length;
    const mp = mistakePlies();
    const hasPrev = mp.some((p) => (vs.branch ? p <= vs.ply : p < vs.ply)), hasNext = mp.some((p) => p > vs.ply);
    R("ctl").innerHTML = `
      <button type="button" data-act="first" aria-label="最初へ" ${first ? "disabled" : ""}>|◀</button>
      <button type="button" data-act="back" data-rep="1" aria-label="1手戻る" ${first ? "disabled" : ""}>◀</button>
      <button type="button" data-act="fwd" data-rep="1" aria-label="1手進む" ${end ? "disabled" : ""}>▶</button>
      <button type="button" data-act="last" aria-label="最後へ" ${end ? "disabled" : ""}>▶|</button>
      ${an ? `<button type="button" class="m-prev" data-act="prev-mist" ${hasPrev ? "" : "disabled"}>▲前の悪手</button>
      <button type="button" class="m-next" data-act="next-mist" ${hasNext ? "" : "disabled"}>次の悪手▼</button>` : ""}`;
  }

  function renderGraph() {
    const el = R("graph");
    el._g = null;
    // 「解析を消してやり直す」は広い画面では見出しの右、狭い画面では棋譜タブの下
    R("headact").innerHTML = an && !running ? `<button type="button" class="ghost tiny only-wide" data-act="reanalyze">解析を消してやり直す</button>` : "";
    if (running) {
      el.innerHTML = `<div class="rp-gbox"><p class="msg info" data-prog aria-live="polite">${esc(running.text)}</p>
        <div class="prog-bar"><i style="width:${(running.done / running.total) * 100}%"></i></div>
        <button type="button" class="tiny" data-act="cancel">やめる</button></div>`;
      return;
    }
    if (!an) {
      el.innerHTML = `<div class="rp-gbox">${errMsg ? `<p class="msg ng">${esc(errMsg)}</p>` : ""}
        <p class="note">解析すると、評価値のグラフと悪手の一覧が表示されます。</p>
        <button type="button" class="primary" data-act="analyze">この対局を解析する（${esc(analyzeTimeText())}）</button></div>`;
      return;
    }
    // 各局面のあなたから見た評価値（グラフと局面パネルはこの値。候補手の読みとは別）
    const evs = rec.analysis.evals;
    const scores = evs.map((e, p) => yourScore(e?.score ?? null, (startPos.turn + p) % 2, me));
    const rates = scores.map((v) => evalRatio(v));
    const dots = an.moves.filter((m) => m.color === me && m.grade);
    const oppDots = an.moves.filter((m) => m.color !== me && m.grade);
    const g = graphGeom(wide, steps.length);
    const accLabel = nodesLabel(rec.analysis.nodes);
    el.innerHTML = graphSvg(g, rates, dots, oppDots, wide) + (accLabel ? `<p class="note acc-note">解析の精度: ${esc(accLabel)}</p>` : "");
    el._g = { g, rates, scores, dots };
    updateCursor();
  }

  // グラフの現在位置だけを描き直す（なぞっている最中も svg を作り直さない）
  function updateCursor() {
    const el = R("graph"), info = el._g;
    const c = el.querySelector(".wg-cursor");
    if (!info || !c) return;
    const { g, rates, scores } = info;
    const p = vs.ply, x = g.gx(p), r = rates[p];
    const label = `${p}手${r == null ? "" : ` ${evalLabel(scores[p])}`}`;
    const left = p < g.n / 2;
    c.innerHTML = `<line class="wg-cur ${vs.branch ? "var" : ""}" x1="${x}" x2="${x}" y1="${g.GT}" y2="${g.GH - g.GB}"/>
      ${r == null ? "" : `<circle class="wg-now" cx="${x}" cy="${g.gy(r)}" r="4"/>`}
      <text class="wg-lab" x="${left ? x + 5 : x - 5}" y="${g.GT + 9}" text-anchor="${left ? "start" : "end"}">${esc(label)}</text>`;
  }

  function renderInfo() {
    const key = toSfen(lv.pos);
    const parts = evalParts(yourScore(scoreNow(), lv.pos.turn, me));
    const wait = parts.main === "—" && reading === key;
    const where = vs.branch ? `変化 ${vs.branch.i}手目 ${lv.text}` : vs.ply ? `${vs.ply}手目 ${lv.text}` : "初期局面";
    const turnName = lv.pos.turn === me ? "あなたの番" : "相手の番";
    const evHtml = parts.mate ? `<strong class="ev-main mate">${esc(parts.main)}</strong>`
      : `<strong class="ev-main">${wait ? "評価を読んでいます…" : parts.main === "—" ? "評価なし" : `評価値 ${esc(parts.main)}`}</strong>`;
    let mist = "";
    const m = mistakeNow();
    if (m) {
      const ev = rec.analysis.evals, ply = vs.ply;
      const b = kifOf(lv.pos, m.best, lv.prevTo);
      const reason = reasonOf(m);
      const me2 = moveEvals(ev, ply);
      const canBest = !!ev[ply]?.pv?.length, canAfter = !!ev[ply + 1]?.pv?.length;
      mist = `<div class="rp-mist-note"><p class="reason-note"><span class="badge ${GRADE_CLASS[m.grade]}">${m.grade}</span>
          次の ${esc(steps[ply].kif)} で評価値 ${esc(evalChange(me2.before, me2.after))}${reason ? `。${esc(reason)}` : ""}</p>
        <p class="rp-mv">指した手 <b class="c-played">${esc(steps[ply].kif)}</b>（橙の矢印）／最善 <b class="c-best">${b ? esc(b.text) : "なし"}</b>（青の矢印）</p>
        ${canBest || canAfter ? `<div class="pv-btns">${canBest ? `<button type="button" class="tiny" data-act="pv-best">最善手の読み筋</button>` : ""}
          ${canAfter ? `<button type="button" class="tiny" data-act="pv-after">あなたの手のあとの相手の狙い</button>` : ""}</div>` : `<p class="note">読み筋は再解析すると見られます。</p>`}</div>`;
    }
    R("info").innerHTML = `<p class="rp-eval">${evHtml}<span class="rp-where${vs.branch ? " var" : ""}">${esc(where)}・${turnName}</span></p>${mist}`;
  }

  function renderCands() {
    const el = R("cands");
    const key = toSfen(lv.pos);
    const ended = !legalMoves(lv.pos).length;
    const title = lv.pos.turn === me ? "候補手" : "相手の候補手";
    let body = "";
    const rows = candRows();
    const busy = reading === key || (!!candTimer && !cands.has(key));
    if (ended) body = `<p class="note">詰みの局面です。</p>`;
    else if (!canEngine) body = `<p class="note">この環境では候補手を出せません。</p>`;
    else if (failed.has(key)) body = `<p class="msg ng">${esc(failed.get(key))}</p><button type="button" class="tiny" data-act="retry-cand">もう一度読む</button>`;
    else {
      if (rows.length) shown = rows;
      const use = rows.length ? rows : shown;
      const mainUsi = mainUsiNow();
      const dim = !rows.length;
      body = `<ol class="cand-list ${dim ? "dim" : ""}">${[0, 1, 2, 3].map((i) => {
        const r = use[i];
        if (!r) return `<li class="empty"></li>`;
        return `<li class="${candSel === r.rank && !dim ? "sel" : ""}"><button type="button" data-cand="${r.rank}" ${dim ? "disabled" : ""}>
          <span class="c-top"><i>${r.rank}</i><b>${esc(r.text)}</b><span class="c-ev">${esc(r.main)}</span>
            <span class="c-diff">${r.rank > 1 ? esc(r.diffText) : ""}</span>
            ${!dim && mainUsi && r.usi === mainUsi ? `<span class="badge info">本譜</span>` : ""}</span>
          <span class="c-pv">${esc(pvTail(r, 4))}</span></button></li>`;
      }).join("")}</ol>`;
      if (rows.length && mainUsi && !rows.some((r) => r.usi === mainUsi)) {
        // 本譜の手が候補の外のときは、その手だけを候補手と同じ読み方で読んだ値（解析の値とは混ぜない）
        const pk = `${key}|${mainUsi}`;
        let tail = busy || playedNeeded(key) ? "読み中…" : "（候補外）";
        if (playedEv.get(pk) != null) {
          const ps = playedEv.get(pk);
          const d = evalDiff(ps, cands.get(key).lines[0]?.score);
          tail = `${evalParts(yourScore(ps, lv.pos.turn, me)).main}${d != null ? `（最善より ${diffText(d)}）` : ""}`;
        }
        body += `<p class="cand-main c-played">本譜 <b>${esc(steps[vs.ply].kif)}</b> ${esc(tail)}</p>`;
      }
    }
    el.innerHTML = `<h2 class="rp-h">${title}${busy && !ended ? `<span class="reading">読み中…</span>` : ""}</h2>${body}`;
  }

  function renderMist() {
    const el = R("mist");
    const old = el.querySelector(".mistakes")?.scrollTop ?? 0;
    if (!an) { el.innerHTML = `<h2 class="rp-h">あなたの悪手</h2><p class="note">解析すると表示されます。</p>`; return; }
    const sum = summarize(an, me);
    const dots = an.moves.filter((m) => m.color === me && m.grade);
    const worst = new Set(sum.worst.map((m) => m.ply));
    const cur = mistakeNow()?.ply;
    const items = dots.map((m) => {
      const b = kifOf(posAtMain(m.ply - 1), m.best, prevToAt(m.ply - 1));
      const reason = reasonOf(m);
      const me3 = moveEvals(rec.analysis.evals, m.ply - 1);
      return `<li class="${cur === m.ply ? "cur" : ""}"><button type="button" data-go="${m.ply - 1}">
        ${m.ply}手目 ${esc(steps[m.ply - 1].kif)}
        <span class="badge ${GRADE_CLASS[m.grade]}">${m.grade}</span>${worst.has(m.ply) ? `<span class="badge">特に大きい</span>` : ""}
        （評価値 ${esc(evalChange(me3.before, me3.after))}）${b ? `<span class="best">　最善 ${esc(b.text)}</span>` : ""}
        ${reason ? `<span class="reason">${esc(reason)}</span>` : ""}</button></li>`;
    });
    const head = GRADES.map((g) => `${g.name}${sum.count[g.name]}`).join("・");
    const n = ctx.mistakes ? gameDrillIds(ctx.mistakes, ctx.mprogress || {}, rec.id, ctx.day).length : 0;
    el.innerHTML = `<h2 class="rp-h rp-h-row">あなたの悪手${n ? `<button type="button" class="tiny" data-act="drill-now">今すぐ復習する（${n}問）</button>` : ""}</h2>
      ${drillMsg ? `<p class="msg ok">${esc(drillMsg)}</p>` : ""}
      <p class="note rp-sum">${esc(head)}</p>
      ${items.length ? `<ul class="mistakes">${items.join("")}</ul>` : `<p class="note">目立った悪手はありませんでした。</p>`}
      <p class="note">評価値は1局面0.3秒ほどの読みによる目安です。</p>`;
    const ul = el.querySelector(".mistakes");
    if (ul) ul.scrollTop = old;
  }

  function renderKif() {
    const el = R("kif");
    const varBlock = () => {
      if (!vs.branch) return "";
      return `<div class="kif-var"><span>変化:</span>${lv.texts.map((t, i) =>
        `<button type="button" class="${i === vs.branch.i - 1 ? "cur" : ""}" data-vi="${i + 1}">${esc(t)}</button>`).join("")}</div>`;
    };
    const mi = vs.ply;
    el.innerHTML = `<h2 class="rp-h">棋譜</h2><div class="kif-list" aria-label="棋譜">${mi === 0 ? varBlock() : ""}${steps.map((s, i) =>
      `<button type="button" class="kif-step ${i === mi - 1 ? "cur" : ""}" data-go="${i + 1}"><i>${i + 1}</i>${esc(s.kif)}</button>${i === mi - 1 ? varBlock() : ""}`).join("")}</div>
      ${copyMsg ? `<p class="note">${esc(copyMsg)}</p>` : ""}
      ${showText ? `<textarea class="kif-text" readonly rows="6" aria-label="KIF形式の棋譜">${esc(showText)}</textarea>` : ""}
      <div class="actions only-narrow"><button type="button" class="tiny" data-act="copy">棋譜をコピー</button>
        ${an ? `<button type="button" class="ghost tiny" data-act="reanalyze">解析を消してやり直す</button>` : ""}</div>`;
    const cur = el.querySelector(".kif-step.cur"), list = el.querySelector(".kif-list");
    if (cur && list) list.scrollTop = cur.offsetTop - list.offsetTop - list.clientHeight / 2;
    if (showText) el.querySelector(".kif-text")?.select();
  }

  function setTab(t) {
    tab = t;
    app.querySelectorAll("[data-tab]").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
    app.querySelectorAll("[data-pane]").forEach((p) => p.classList.toggle("on", p.dataset.pane === tab));
  }

  function refreshAll() {
    renderBoard(); renderBand(); renderCtl(); updateCursor(); renderInfo(); renderCands(); renderMist(); renderKif();
    setTab(tab);
    ensureCands();
  }

  // ---- 候補手（エンジン）。局面ごとに読み、結果は覚える。局面を移ったら前の読みは取り消す ----
  function cancelRead() {
    clearTimeout(candTimer); candTimer = null;
    if (reading) { candRun++; reading = null; stopEvaluate(); }
  }

  // 本譜の手（本譜の局面にいるときだけ）
  const mainUsiNow = () => (!vs.branch && vs.ply < steps.length ? moveToUsi(steps[vs.ply].move) : null);
  // 候補手が出ているのに本譜の手が候補に無く、その手の読みもまだ無い
  function playedNeeded(key) {
    const u = mainUsiNow();
    if (!u || !cands.has(key) || playedEv.has(`${key}|${u}`)) return false;
    return !candRows().some((r) => r.usi === u);
  }

  function ensureCands() {
    const key = toSfen(lv.pos);
    const canRead = canEngine && !failed.has(key) && legalMoves(lv.pos).length > 0;
    const need = canRead && (!cands.has(key) || playedNeeded(key));
    if (!need) { cancelRead(); return; }
    if (reading === key) return;
    cancelRead();
    // 矢印キーで素早く動かすときは読まない（0.3秒止まってから）。変化の中はさらに待つ
    candTimer = setTimeout(() => {
      candTimer = null;
      if (!alive() || document.hidden || toSfen(lv.pos) !== key) return;
      const id = ++candRun;
      reading = key;
      renderCands(); renderInfo();
      const usi = V.currentMoves(vs).map(moveToUsi);
      const pu = mainUsiNow();
      const cancelled = () => id !== candRun || !alive();
      (async () => {
        // 結果を使うのは、指定ノード数を読み切った読みだけ（止めた読みは evaluate が捨てて、読み直すか例外にする）
        const plan = await getAnalysisPlan(ctx.settings?.analysisLevel);
        if (id !== candRun) return;
        if (!cands.has(key)) {
          const r = await evaluate(rec.startSfen, usi, { nodes: plan.nodes, threads: plan.threads, multipv: 4, cancelled });
          if (id !== candRun) return;
          cands.set(key, r);
          if (alive()) { renderInfo(); renderCands(); if (candSel) renderBoard(); }
        }
        // 本譜の手が候補に無いとき: その手だけを同じノード数で読む（searchmoves・MultiPV 1）
        if (pu && playedNeeded(key)) {
          let ps = null;
          try {
            const r2 = await evaluate(rec.startSfen, usi, { nodes: plan.nodes, threads: plan.threads, multipv: 1, searchmoves: [pu], cancelled });
            ps = r2.lines[0]?.score ?? null;
          } catch (e) {
            if (id !== candRun || isStopped(e)) return;
          }
          if (id !== candRun) return;
          playedEv.set(`${key}|${pu}`, ps);
        }
        reading = null;
        if (alive()) { renderInfo(); renderCands(); }
      })().catch((e) => {
        if (id !== candRun || isStopped(e)) return;
        reading = null;
        failed.set(key, e?.message || "候補手を読めませんでした。");
        if (alive()) { renderCands(); renderInfo(); }
      });
    }, vs.branch ? 500 : 300);
    renderCands();
  }

  // ---- 読み筋の再生 ----
  function startPv(kind, row) {
    const evs = rec.analysis?.evals;
    let base, usis, prevTo, label, last0 = null;
    if (kind === "cand") {
      base = lv.pos; usis = row.pv.map((s) => s.usi); prevTo = lv.prevTo; label = `候補${row.rank}の読み筋`;
    } else if (kind === "best") {
      base = posAtMain(vs.ply); usis = evs?.[vs.ply]?.pv; prevTo = prevToAt(vs.ply); label = "最善手の読み筋";
    } else {
      base = posAtMain(vs.ply + 1); usis = evs?.[vs.ply + 1]?.pv; prevTo = steps[vs.ply].move.to;
      label = `あなたの手 ${steps[vs.ply].kif} のあと`; last0 = lastOf(steps[vs.ply].move);
    }
    const line = pvLine(base, usis, prevTo);
    if (!line.length) return;
    lastPvReq = () => startPv(kind, row);
    input.reset();
    pv.start({ kind, label, last0 }, base, line);
  }

  // ---- 解析 ----
  // 解析にかかる目安。この端末の速さを測ってあればそこから、まだなら固定の言い方
  function analyzeTimeText() {
    const nps = knownNps();
    if (!nps) return "30秒〜数分";
    const sec = gameSeconds(nps, nodesOf(resolveLevel(ctx.settings?.analysisLevel, knownAutoLevel())), rec.moves.length);
    return durationLabel(sec);
  }
  async function startAnalysis(replace = false) {
    if (running) return;
    const id = ++runId;
    running = { text: "エンジンを準備しています…", done: 0, total: rec.moves.length + 1 };
    errMsg = "";
    renderGraph();
    const setProg = () => {
      if (id !== runId || !running) return;
      const el = app.querySelector("[data-prog]");
      if (el) el.textContent = running.text;
      const bar = app.querySelector(".prog-bar i");
      if (bar) bar.style.width = `${(running.done / running.total) * 100}%`;
    };
    let evals = null, plan = null;
    try {
      plan = await getAnalysisPlan(ctx.settings?.analysisLevel, { onLoading: (t) => { if (id === runId && running) { running.text = t; setProg(); } } });
      if (id !== runId) return;
      evals = await analyzeGame(rec, {
        nodes: plan.nodes, threads: plan.threads,
        onLoading: (t) => { if (id !== runId) return; if (running) { running.text = t; setProg(); } },
        onProgress: (done, total) => { if (id !== runId) return; if (running) { Object.assign(running, { done, total, text: `解析中 ${done}/${total}` }); setProg(); } },
        isCancelled: () => id !== runId || !alive(),
      });
    } catch (e) {
      if (id === runId) { running = null; if (alive()) { errMsg = e?.message || "解析できませんでした。"; renderGraph(); } }
      return;
    }
    if (id !== runId) return; // やめた・やり直した
    running = null;
    if (evals) {
      rec.analysis = { v: 1, nodes: plan.nodes, evals, at: new Date().toISOString() };
      updateGame(rec);
      loadAn();
      const r = ctx.registerMistakes?.(rec, replace);
      if (r && r.found) setTimeout(() => { drillMsg = ""; if (alive()) renderMist(); }, 5000);
      if (r && r.found) drillMsg = r.added ? `この対局の悪手 ${r.found} 問をドリルに追加しました` : replace ? `この対局の悪手 ${r.found} 問を、ドリルに反映しました` : `この対局の悪手 ${r.found} 問は、ドリルに追加済みです`;
    }
    if (alive()) { calc(); if (mistakeNow()) tab = "cands"; renderGraph(); refreshAll(); }
  }

  // ---- 操作 ----
  function stopRepeat() { clearTimeout(repTimer); clearInterval(repInt); repTimer = repInt = null; }

  function leave(fn) {
    runId++; cancelRead(); pv.stop(true); stopRepeat();
    app.onclick = app.onpointerdown = app.onpointermove = app.onpointerup = app.onpointercancel = null;
    app.onmouseover = null;
    document.removeEventListener("keydown", onKey);
    mq.removeEventListener?.("change", onMq);
    fn();
  }

  function mistakeJump(dir) {
    const mp = mistakePlies();
    const p = dir < 0 ? [...mp].reverse().find((x) => (vs.branch ? x <= vs.ply : x < vs.ply)) : mp.find((x) => x > vs.ply);
    if (p != null) go(p);
  }
  const step = (dir) => apply(dir < 0 ? V.stepBack(vs) : V.stepForward(vs));

  function togglePv() {
    if (pv.active() && pv.view().running) { pv.stop(); renderBoard(); renderBand(); return; }
    if (lastPvReq) { lastPvReq(); return; }
    const r = candRows()[0];
    if (r) startPv("cand", r);
  }

  function playCand(n) {
    const r = candRows()[n - 1];
    if (!r) return;
    candSel = r.rank;
    startPv("cand", r);
    renderCands();
  }

  function onKey(e) {
    if (!alive()) { document.removeEventListener("keydown", onKey); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
    const k = e.key;
    if ((k === " " || k === "Enter") && t && t.tagName === "BUTTON") return; // ボタンの標準の動きに任せる
    let used = true;
    if (k === "ArrowLeft") step(-1);
    else if (k === "ArrowRight") step(1);
    else if (k === "Home") apply(V.goFirst(vs));
    else if (k === "End") apply(V.goLast(vs));
    else if (k === "ArrowUp") mistakeJump(-1);
    else if (k === "ArrowDown") mistakeJump(1);
    else if (k >= "1" && k <= "4") playCand(Number(k));
    else if (k === " ") togglePv();
    else if (k === "Escape") {
      if (pv.active()) { pv.stop(true); renderBoard(); renderBand(); } else if (vs.branch) apply(V.backToMain(vs)); else used = false;
    } else used = false;
    if (used) e.preventDefault();
  }

  function graphGo(e, svg) {
    const info = R("graph")._g;
    if (!info) return;
    const r = svg.getBoundingClientRect();
    const { g, dots } = info;
    const vx = ((e.clientX - r.left) / r.width) * g.GW;
    const near = dots.find((m) => Math.abs(g.gx(m.ply) - vx) * (r.width / g.GW) <= 12); // 悪手の点の近くは点に吸着
    const p = near ? near.ply - 1 : Math.round(((vx - g.GL) / (g.GW - g.GL - g.GR)) * steps.length);
    if (p !== vs.ply || vs.branch) go(p);
  }

  app.onpointerdown = (e) => {
    if (!alive()) return;
    const svg = e.target.closest("svg.wgraph");
    if (svg && app.contains(svg)) {
      dragging = true;
      try { svg.setPointerCapture(e.pointerId); } catch { /* 取れなくてもなぞれる */ }
      graphGo(e, svg);
      return;
    }
    const b = e.target.closest("button[data-rep]");
    if (b && !b.disabled) {
      const dir = b.dataset.act === "back" ? -1 : 1;
      repFired = false;
      repTimer = setTimeout(() => { repFired = true; repInt = setInterval(() => step(dir), 110); }, 400);
    }
  };
  app.onpointermove = (e) => {
    if (!dragging || !alive()) return;
    const svg = app.querySelector("svg.wgraph");
    if (svg) graphGo(e, svg);
  };
  app.onpointerup = app.onpointercancel = () => { dragging = false; stopRepeat(); };
  // 候補手の行に乗せると、その手の矢印を盤に出す（PC）
  app.onmouseover = (e) => {
    if (!alive()) return;
    const b = e.target.closest("[data-cand]");
    const n = b && !b.disabled ? Number(b.dataset.cand) : null;
    if (n && n !== candSel) { candSel = n; renderBoard(); }
  };

  function onMq() {
    if (!alive()) { mq.removeEventListener?.("change", onMq); return; }
    wide = mq.matches;
    renderGraph();
  }
  mq.addEventListener?.("change", onMq);
  document.addEventListener("keydown", onKey);

  async function handler(e) {
    if (e.target.closest("svg.wgraph")) return; // グラフは pointerdown で処理済み
    if (repFired) { repFired = false; return; }  // 長押しの連続送りのあとのクリックは無視
    const b = e.target.closest("button");
    if (!b || !app.contains(b)) return;
    if (input.handleClick(b)) return;
    const d = b.dataset;
    if (d.go != null) go(Number(d.go));
    else if (d.vi != null) apply(V.goBranch(vs, Number(d.vi)));
    else if (d.tab) { setTab(d.tab); if (!wide) app.querySelector(".rp-tabs")?.scrollIntoView({ block: "start" }); }
    else if (d.cand) playCand(Number(d.cand));
    else switch (d.act) {
      case "list": leave(() => (opts.onBack ? opts.onBack() : ctx.gameList())); break;
      case "first": apply(V.goFirst(vs)); break;
      case "back": step(-1); break;
      case "fwd": step(1); break;
      case "last": apply(V.goLast(vs)); break;
      case "prev-mist": mistakeJump(-1); break;
      case "next-mist": mistakeJump(1); break;
      case "tomain": apply(V.backToMain(vs)); break;
      case "analyze": startAnalysis(); break;
      case "pv-best": startPv("best"); break;
      case "pv-after": startPv("after"); break;
      case "pv-stop": pv.stop(); renderBoard(); renderBand(); break;
      case "pv-reset": pv.stop(true); renderBoard(); renderBand(); break;
      case "retry-cand": failed.delete(toSfen(lv.pos)); ensureCands(); break;
      case "drill-now": leave(() => ctx.startDrill({ gameId: rec.id })); break;
      case "cancel": runId++; running = null; renderGraph(); break;
      case "reanalyze":
        if (!confirm("解析結果を消して、もう一度解析しますか？")) return;
        delete rec.analysis;
        updateGame(rec);
        an = null; drillMsg = ""; pv.stop(true);
        refreshAll();
        startAnalysis(true);
        break;
      case "copy": {
        const text = gameToKif(rec);
        const ok = await copyText(text);
        copyMsg = ok ? "棋譜をコピーしました。" : "コピーできませんでした。下の文字をコピーしてください。";
        showText = ok ? "" : text;
        if (!ok) tab = "kif";
        renderKif(); setTab(tab);
        break;
      }
      default:
    }
  }
  app.onclick = handler;
  app.onchange = null;

  app.innerHTML = `<div class="replay">
    <header class="play-head rp-head">
      <button type="button" class="ghost back" data-act="list">${esc(opts.backLabel || "← 一覧")}</button>
      <span class="prog rp-title" title="${esc(resultText(rec))}">${me === SENTE ? "先手" : "後手"}・${esc(RESULT_LABEL[rec.result] || "")}（${rec.moves.length}手）　${esc(opponentLabel(rec).replace(/^将棋ウォーズ・相手 /, ""))}　${new Date(rec.startedAt).getMonth() + 1}/${new Date(rec.startedAt).getDate()}</span>
      <span class="rp-headact" data-r="headact"></span>
      <button type="button" class="ghost tiny only-wide" data-act="copy">棋譜をコピー</button>
    </header>
    <div class="rp-left">
      <div class="rp-boardbox" data-r="boardbox"><div data-r="board"></div></div>
      <div class="rp-band" data-r="band"></div>
      <div class="rp-ctl" data-r="ctl"></div>
    </div>
    <div class="rp-right">
      <section class="rp-graph" data-r="graph"></section>
      <section class="rp-info" data-r="info" aria-live="polite"></section>
      <div class="rp-tabs" role="tablist">
        <button type="button" role="tab" data-tab="cands">候補手</button>
        <button type="button" role="tab" data-tab="mist">悪手</button>
        <button type="button" role="tab" data-tab="kif">棋譜</button>
      </div>
      <div class="rp-panes">
        <section class="rp-pane" data-pane="cands" data-r="cands"></section>
        <section class="rp-pane" data-pane="mist" data-r="mist"></section>
        <section class="rp-pane" data-pane="kif" data-r="kif"></section>
      </div>
    </div>
  </div>`;
  if (mistakeNow()) tab = "cands";
  renderGraph();
  refreshAll();
  if (opts.analyze && !an) startAnalysis();
}
