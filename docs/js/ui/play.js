// 詰将棋を解く画面（1セッション = 数問）
import {
  parseSfen, makeMove, inCheck, isCheckmate, sameMove, pieceType, SENTE, GOTE,
} from "../engine/shogi.js";
import { chooseDefense } from "../engine/mate.js";
import { moveToKif, PIECE_NAME } from "../engine/notation.js";
import { boardHtml, lastOf } from "./board.js";
import { createMoveInput } from "./board-input.js";
import { explainMate } from "./explain.js";
import { grade } from "../game/srs.js";
import { touchDay, markDone } from "../game/plan.js";
import { esc, announce, topbar, dock, kifuText as kd } from "./dom.js";
import { icon } from "./icons.js";
import { progressBar, kifuInline, question, endScreen } from "./practice-parts.js";

const STEP_MS = 650;
let introShown = false; // 「先手番です…」の長い説明は、開いてから最初の1問だけ

// ctx: { byId, progress, days, today, day, save(), goHome(), title }
export function startSession(app, ctx, ids) {
  const session = { ids: ids.slice(), i: 0, results: [], retry: [], inRetry: false };
  let st = null; // 今の問題の状態
  let busy = false;
  // 画面を離れたら（別の画面が app.onclick を差し替えたら）、残っているタイマーは何もしない。
  // 答えを並べている途中や相手の応手を待つ間にホームへ戻ると、ホームの上にこの画面が描き直されていた
  const alive = () => app.onclick === handler;
  const later = (fn, ms) => setTimeout(() => { if (alive()) fn(); }, ms);
  const input = createMoveInput({
    getPos: () => st.pos, myColor: SENTE, canMove: () => st.phase === "play" && !busy,
    onMove: (m) => commit(m), onChange: () => render(),
  });

  function load(id) {
    const p = ctx.byId[id];
    const start = parseSfen(p.sfen);
    st = {
      p, start, pos: start, ply: 0, last: null,
      phase: "play", firstTry: true, hinted: false, graded: session.inRetry,
      msg: "", msgType: "", explain: [], kif: [], hintSq: -1, hintDrop: 0, intro: st && st.p === p ? st.intro : !introShown,
    };
    introShown = true;
    input.reset();
    render();
  }

  function recordResult(correct) {
    if (st.graded) return;
    st.graded = true;
    const id = st.p.id;
    ctx.progress[id] = grade(ctx.progress[id], correct, ctx.day);
    const d = touchDay(ctx.days, ctx.today);
    d.solved++;
    if (correct) d.correct++;
    session.results.push({ id, correct });
    if (!correct) session.retry.push(id);
    ctx.save();
  }

  function lastTo() { return st.last ? st.last.to : -1; }

  function play(m) {
    st.kif.push(moveToKif(st.pos, m, lastTo()).replace(/　/g, ""));
    st.pos = makeMove(st.pos, m);
    st.last = lastOf(m);
    input.reset();
    st.hintSq = -1; st.hintDrop = 0;
  }

  function commit(m) {
    play(m);
    const final = st.ply + 1 === st.p.plies;
    const correct = final ? isCheckmate(st.pos) : sameMove(m, st.p.moves[st.ply]);
    if (correct && final) {
      st.phase = "done";
      st.msg = st.firstTry && !st.hinted ? "正解！ 詰みです。" : "詰みました。";
      st.msgType = "ok";
      st.explain = explainMate(st.pos);
      recordResult(st.firstTry && !st.hinted);
      render();
      announce(st.msg);
      return;
    }
    if (correct) {
      st.ply++;
      st.msg = "正解。相手の応手を待っています…";
      st.msgType = "";
      render();
      busy = true;
      later(() => {
        busy = false;
        play(st.p.moves[st.ply]);
        st.ply++;
        st.msg = `相手は ${st.kif[st.kif.length - 1]}。次の一手で詰ませてください。`;
        render();
      }, STEP_MS);
      return;
    }
    // 不正解
    st.firstTry = false;
    recordResult(false);
    st.phase = "wrong";
    st.msgType = "ng";
    if (!inCheck(st.pos, GOTE)) {
      st.msg = "王手になっていません。詰将棋では毎回王手をかけます。";
      render();
      return;
    }
    const rest = st.p.plies - st.ply - 1;
    const def = chooseDefense(st.pos, rest);
    st.msg = "その手では詰みません。";
    render();
    if (def) {
      busy = true;
      later(() => {
        busy = false;
        play(def.move);
        st.msg = `${st.kif[st.kif.length - 1]} と応じられて、詰みません。`;
        render();
      }, STEP_MS);
    }
  }

  function retryProblem() {
    const keepGraded = st.graded;
    load(st.p.id);
    st.graded = keepGraded;
    st.firstTry = false;
    render();
  }

  function showAnswer() {
    const keepGraded = st.graded;
    load(st.p.id);
    st.graded = keepGraded;
    st.firstTry = false;
    recordResult(false);
    st.phase = "showing";
    st.msg = "答えを並べています…";
    render();
    busy = true;
    const step = (k) => {
      if (k >= st.p.moves.length) {
        busy = false;
        st.phase = "done";
        st.msgType = "info";
        st.msg = "これが正解手順です。";
        st.explain = explainMate(st.pos);
        render();
        return;
      }
      play(st.p.moves[k]);
      render();
      later(() => step(k + 1), STEP_MS);
    };
    later(() => step(0), 300);
  }

  function hint() {
    const m = st.p.moves[st.ply];
    st.hinted = true;
    if (m.drop) st.msg = `ヒント: 持ち駒の${PIECE_NAME[m.drop]}を使います。`;
    else st.msg = `ヒント: 光っている${PIECE_NAME[pieceType(st.pos.board[m.from])]}を動かします。`;
    st.msgType = "info";
    input.reset();
    st.hintSq = m.drop ? -1 : m.from;
    st.hintDrop = m.drop || 0;
    render();
  }

  function next() {
    session.i++;
    if (session.i >= session.ids.length && !session.inRetry && session.retry.length) {
      session.inRetry = true;
      session.ids = session.ids.concat(session.retry);
    }
    if (session.i >= session.ids.length) { finish(); return; }
    load(session.ids[session.i]);
  }

  function finish() {
    app.onclick = null;
    markDone(ctx.days, ctx.today, "tsume");
    ctx.save();
    const n = session.results.length;
    const ok = session.results.filter((r) => r.correct).length;
    app.innerHTML = `${topbar({ back: { label: "ホーム", act: "home", aria: "ホームへ戻る" }, title: ctx.title })}
      ${endScreen({
        kicker: "おつかれさまでした", ok, n, unit: "問 正解",
        note: "間違えた問題は明日もう一度出ます。",
        rows: session.results.map((r) => ({ ok: r.correct, html: ctx.byId[r.id].line.map((k) => `<span class="t-kifu nb">${esc(kd(k))}</span>`).join(" ") })),
      })}
      ${dock(`<button type="button" class="btn-primary" data-act="home">ホームへ</button>`)}`;
    app.onclick = (e) => { if (e.target.closest("[data-act=home]")) { app.onclick = null; ctx.goHome(); } };
    announce(`${n}問中${ok}問正解`);
  }

  function render() {
    const p = st.p;
    const total = session.ids.length;
    const label = session.inRetry ? "もう一度" : `${session.i + 1} / ${total}`;
    const view = {
      pos: st.pos, ...input.viewProps(), last: st.last,
      interactive: st.phase === "play", oppHand: "all",
    };
    const buttons = [];
    if (st.phase === "play") buttons.push(`<button type="button" class="btn" data-act="hint">${icon("hint")}<span>ヒント</span></button>`, `<button type="button" class="btn-text" data-act="answer">答えを見る</button>`);
    if (st.phase === "wrong") buttons.push(`<button type="button" class="btn-primary" data-act="retry">もう一度</button>`, `<button type="button" class="btn" data-act="answer">答えを見る</button>`, `<button type="button" class="btn-text" data-act="next">次へ</button>`);
    if (st.phase === "done") buttons.push(`<button type="button" class="btn-primary" data-act="next">次へ</button>`);
    const ok = st.phase === "done" && st.msgType === "ok";
    // 正解の朱の丸印は、詰ませた手の移動先のマスの上に重ねる（初めて出すときだけ描く）
    const stampNow = ok && st.last;
    if (stampNow) view.stampSq = st.last.to, view.stampDraw = !st.stamped;
    if (stampNow) st.stamped = true;
    app.innerHTML = `${topbar({ back: { label: "ホーム", act: "home", aria: "ホームへ戻る" }, title: ctx.title, aside: esc(label) })}
      ${progressBar(session.i + (st.phase === "done" ? 1 : 0), total)}
      <div class="dr-wrap">
        ${question("", `${p.plies}手詰`, st.intro ? `<p class="t-note">先手番です。王手の連続で玉を詰ませます。</p>` : "")}
        <div class="dr-stage">
          ${boardHtml(view)}
          ${input.promoHtml()}
          <p class="dr-msg ${st.msgType}" aria-live="polite"><span>${kifuInline(st.msg)}</span></p>
          ${st.kif.length ? `<p class="dr-kif t-sub">${st.kif.map((k) => `<span class="t-kifu nb">${esc(kd(k))}</span>`).join("　")}</p>` : ""}
          ${st.explain.length ? `<div class="dr-detail"><p class="t-note">なぜ詰んでいるか</p><ul>${st.explain.map((l) => `<li>${esc(l.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)))}</li>`).join("")}</ul></div>` : ""}
        </div>
      </div>
      ${dock(buttons.join(""), "操作")}`;
    if (st.hintSq >= 0 && st.phase === "play") app.querySelector(`[data-sq="${st.hintSq}"]`)?.classList.add("hint");
    if (st.hintDrop && st.phase === "play") app.querySelector(`[data-hand="${st.hintDrop}"]`)?.classList.add("hint");
  }

  function handler(e) {
    const el = e.target.closest("button");
    if (!el || !app.contains(el)) return;
    if (input.handleClick(el)) return;
    const act = el.dataset.act;
    if (busy && act !== "home") return;
    if (act === "home") { app.onclick = null; ctx.goHome(); }
    else if (act === "hint") hint();
    else if (act === "answer") showAnswer();
    else if (act === "retry") retryProblem();
    else if (act === "next") next();
  }
  app.onclick = handler;

  load(session.ids[0]);
}
