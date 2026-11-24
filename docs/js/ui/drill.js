// 悪手ドリル: 解析で見つかった自分の悪手の局面を出して、もっと良い手を指す
import { parseSfen, makeMove, legalMoves } from "../engine/shogi.js";
import { positionCommand, usiToMove, moveToUsi } from "../engine/usi.js";
import { moveToKif } from "../engine/notation.js";
import { getSession, runExclusive, engineSupported } from "../engine/cpu.js";
import { getAnalysisPlan } from "../engine/analysis-plan.js";
import { ensureThreads } from "../engine/threads.js";
import { MATE_SCORE, StoppedError, isStopped } from "../engine/usi-session.js";
import { winRate } from "../game/analysis.js";
import { evalChange } from "../game/candidates.js";
import { markDone } from "../game/plan.js";
import { buildMistakeSession, playedDateLabel, gradeMistake, isAltCorrect } from "../game/mistakes.js";
import { pvLine, hintText } from "../game/blunder.js";
import { boardHtml, lastOf, marksOf } from "./board.js";
import { createMoveInput } from "./board-input.js";
import { esc, announce } from "./dom.js";

// 出してから、この間は「答えを見る」「ヒント」などを無視する（ms）
const READY_MS = 400;

// ctx: { mistakes, mprogress, days, today, day, save(), goHome() }
// opts.gameId: その対局の問題を先に出す
export function startDrill(app, ctx, opts = {}) {
  const byId = Object.fromEntries(ctx.mistakes.map((p) => [p.id, p]));
  const ids = buildMistakeSession(ctx.mistakes, ctx.mprogress, ctx.day, undefined, undefined, { gameId: opts.gameId });
  const results = []; // { id, correct }
  const canEngine = engineSupported();
  let idx = 0;
  let st = null;
  let busy = false;
  let readyAt = 0;      // この時刻までは「答えを見る」などを無視する
  let finished = false; // 結果画面を出したか

  // 画面を離れると別の画面が app.onclick を差し替えるので、それで判定する
  const alive = () => app.onclick === handler;
  const input = createMoveInput({
    getPos: () => st.pos, myColor: () => st.me, canMove: () => st.phase === "play" && !busy,
    onMove: (m) => commit(m), onChange: () => render(),
  });

  if (!ids.length) {
    app.onclick = (e) => { if (e.target.closest("[data-act=home]")) { app.onclick = null; ctx.goHome(); } };
    app.innerHTML = `
      <section class="card result">
        <h2>悪手ドリル</h2>
        <p>${ctx.mistakes.length ? "今日出せる問題はもうありません。また明日、復習の期限が来ます。" : "まだ問題がありません。CPUと対局して解析すると、悪手がここに問題として入ります。"}</p>
        <button type="button" class="primary" data-act="home">ホームへ</button>
      </section>`;
    return;
  }

  // USI の手を、その局面での日本語表記と内部形式にする
  function kifOf(pos, usi, prevTo) {
    const m = usi ? usiToMove(pos, usi) : null;
    return m && typeof m === "object" ? { m, text: moveToKif(pos, m, prevTo) } : null;
  }

  function load() {
    stopPvp();
    const p = byId[ids[idx]];
    const pos = parseSfen(p.sfen);
    st = {
      p, pos, me: p.me, phase: "play", attempt: 0, hints: 0, hintLines: [],
      played: kifOf(pos, p.played, p.prevTo), best: kifOf(pos, p.best, p.prevTo), mine: null,
      marks: null, msg: "", msgType: "", bestRead: undefined, replyView: null, pvp: null,
    };
    readyAt = Date.now() + READY_MS;
    input.reset();
    render();
  }

  // 出してすぐの誤操作（「次へ」のダブルタップなど）を無視する
  const tooSoon = () => Date.now() < readyAt;

  // outcome: "correct" | "hint"（ヒントあり正解）| "wrong"（やり直しで正解した場合も含む）
  function record(outcome, note = "") {
    const id = st.p.id;
    const prev = ctx.mprogress[id];
    const r = gradeMistake(prev, outcome, ctx.day);
    if (!prev) r.first = ctx.day; // 新しい問題を出した日（1日3問までの数え方に使う）
    ctx.mprogress[id] = r;
    results.push({ id, correct: outcome !== "wrong", note });
    ctx.save();
  }

  function finishJudge(outcome, msg, type, note = "") {
    record(outcome, note);
    const b = st.best;
    st.marks = b ? marksOf(b.m) : null;
    st.phase = "done";
    st.msg = msg;
    st.msgType = type;
    st.replyView = null;
    input.reset();
    render();
    announce(msg);
  }

  // 指した後の局面を読み、自分から見た { rate: 勝率, cp: 評価値, reply: 相手の応手（USI） } にする。読めなければ null
  async function readAfter(cur, usi) {
    const m = usiToMove(cur.pos, usi);
    if (!m || typeof m !== "object") return null;
    if (!legalMoves(makeMove(cur.pos, m)).length) return { rate: 1, cp: MATE_SCORE, reply: null }; // 相手が詰み
    if (!alive()) throw new StoppedError(); // 画面を離れていたら探索しない
    const session = await getSession();
    const plan = await getAnalysisPlan(ctx.settings?.analysisLevel);
    const r = await runExclusive(async () => {
      if (!alive() || st !== cur) throw new StoppedError(); // 順番待ちの間に離れた
      await ensureThreads(session, plan.threads);
      session.setOption("MultiPV", 1);
      return session.search(positionCommand(cur.p.sfen, [usi]), `go nodes ${plan.nodes}`, { cancelled: () => !alive() });
    });
    const top = r.lines[0];
    if (!top) return null;
    const w = winRate(top.score); // 相手の手番から見た値なので反転する
    return w == null ? null : { rate: 1 - w, cp: -top.score, reply: top.pv[0] ?? null };
  }

  // 正解のとき。kind: "exact"（最善手）| "alt"（それも正解）
  function solved(kind) {
    const base = kind === "exact" ? "最善手です。" : `それも正解です（最善は ${st.best ? st.best.text : "なし"}）。`;
    if (st.attempt === 1) finishJudge("wrong", "できました（明日もう一度出ます）。", "ok", "やり直しで正解");
    else if (st.hints > 0) finishJudge("hint", `ヒントあり正解。${base}`, "ok", "ヒントあり");
    else finishJudge("correct", kind === "exact" ? "正解！ 最善手です。" : base, "ok");
  }

  // 不正解のとき。1回目は答えを出さず、相手の応手を見せて「もう一度」へ。2回目は答え合わせ
  function missed(read, errored) {
    if (st.attempt === 1) {
      finishJudge("wrong", errored ? "エンジンで確かめられませんでした。最善手とは違います。" : "最善手より評価値が下がります。", "ng");
      return;
    }
    const mine = st.mine.m;
    const after = makeMove(st.pos, mine);
    const rep = read?.reply ? pvLine(after, [read.reply], mine.to)[0] : null;
    const lm = rep ? rep.move : mine;
    st.replyView = { pos: rep ? rep.pos : after, last: lastOf(lm) };
    st.phase = "retry";
    st.msgType = "ng";
    st.msg = `最善手ではありません。${rep ? `その手には ${rep.text} と応じられます。` : ""}もう一度考えてみましょう。`;
    render();
    announce(st.msg);
  }

  async function commit(m) {
    const usi = moveToUsi(m);
    st.mine = kifOf(st.pos, usi, st.p.prevTo);
    input.reset();
    if (usi === st.p.best) { solved("exact"); return; }
    if (!canEngine) { missed(null, false); return; }
    st.phase = "judging";
    st.msg = "確かめています…";
    st.msgType = "info";
    busy = true;
    render();
    const cur = st;
    let ok = false, errored = false, played = null;
    try {
      // 記録の値と読み直しの値を混ぜないため、最善手側もここで読み直す
      if (cur.bestRead === undefined) cur.bestRead = await readAfter(cur, cur.p.best);
      played = await readAfter(cur, usi);
      ok = isAltCorrect(cur.bestRead, played);
    } catch (e) {
      if (isStopped(e)) { busy = false; return; }
      errored = true;
    }
    busy = false;
    if (!alive() || st !== cur) return;
    if (ok) solved("alt"); else missed(played, errored);
  }

  function giveUp() {
    if ((st.phase !== "play" && st.phase !== "retry") || tooSoon()) return;
    input.reset();
    finishJudge("wrong", "答えを見ました。", "info");
  }

  // ヒント: 1回目は動かす駒の種類、2回目は移動元（打つなら移動先の筋）
  function hint() {
    if (st.phase !== "play" || st.hints >= 2 || tooSoon()) return;
    const t = hintText(st.pos, st.p.best, st.hints + 1);
    if (!t) return;
    st.hints++;
    st.hintLines.push(t);
    render();
    announce(`ヒント: ${t}`);
  }

  function retry() {
    if (st.phase !== "retry" || tooSoon()) return;
    st.attempt = 1;
    st.phase = "play";
    st.mine = null; st.replyView = null; st.msg = ""; st.msgType = "";
    render();
  }

  // 最善手の読み筋を盤で動かす（答え合わせのあと）
  function stopPvp(clear = false) {
    if (st?.pvp?.timer) { clearInterval(st.pvp.timer); st.pvp.timer = null; }
    if (clear && st) st.pvp = null;
  }
  function playPv() {
    const line = pvLine(st.pos, st.p.pv, st.p.prevTo);
    if (st.phase !== "done" || !line.length) return;
    stopPvp(true);
    const me = { steps: line, i: 0, timer: null };
    me.timer = setInterval(() => {
      if (st.pvp !== me || !alive()) { clearInterval(me.timer); me.timer = null; return; }
      me.i++;
      if (me.i >= me.steps.length) { clearInterval(me.timer); me.timer = null; }
      render();
    }, 700);
    st.pvp = me;
    render();
  }

  function next() {
    if (tooSoon()) return;
    stopPvp(true);
    idx++;
    if (idx >= ids.length) finish(); else load();
  }

  function finish() {
    markDone(ctx.days, ctx.today, "review"); // 今日のメニューの「振り返り」
    ctx.save();
    finished = true;
    readyAt = Date.now() + READY_MS; // 「結果を見る」のダブルタップで、結果を飛ばしてホームへ戻らないように
    const ok = results.filter((r) => r.correct).length;
    app.innerHTML = `
      <section class="card result">
        <h2>悪手ドリル　おわり</h2>
        <p class="big">${ok} / ${results.length} 問 正解</p>
        <p>間違えた問題は明日もう一度出ます。正解を重ねると、間隔を空けて出ます。今日のメニューの「振り返り」にチェックを付けました。</p>
        <ul class="res-list">${results.map((r) => {
          const p = byId[r.id];
          return `<li class="${r.correct ? "ok" : "ng"}">${r.correct ? "○" : "×"} ${esc(playedDateLabel(p.playedAt))}の対局 ${p.ply}手目${r.note ? `（${esc(r.note)}）` : ""}</li>`;
        }).join("")}</ul>
        <button type="button" class="primary" data-act="home">ホームへ</button>
      </section>`;
    announce(`${results.length}問中${ok}問正解`);
  }

  function render() {
    const p = st.p;
    let bpos = st.pos, last = null, marks = st.marks, interactive = st.phase === "play";
    if (st.phase === "retry" && st.replyView) { bpos = st.replyView.pos; last = st.replyView.last; interactive = false; }
    let pvHtml = "";
    if (st.pvp) {
      const shown = st.pvp.steps.slice(0, st.pvp.i);
      const ls = shown[shown.length - 1];
      bpos = ls ? ls.pos : st.pos;
      last = ls ? lastOf(ls.move) : null;
      marks = null; interactive = false;
      pvHtml = `<div class="pv-box" role="group" aria-label="読み筋の再生">
        <p class="pv-run" aria-live="polite"><strong>最善手の読み筋</strong>　${shown.map((s) => esc(s.text)).join("　") || "…"}</p>
        <div class="actions"><button type="button" data-act="pv-stop" ${st.pvp.timer ? "" : "disabled"}>止める</button>
          <button type="button" data-act="pv-reset">元に戻す</button></div></div>`;
    }
    const view = { pos: bpos, ...input.viewProps(), last, marks, me: st.me, interactive };
    const buttons = [];
    if (st.phase === "play") {
      if (st.hints < 2) buttons.push(`<button type="button" data-act="hint">ヒント${st.hints ? `（あと${2 - st.hints}回）` : ""}</button>`);
      buttons.push(`<button type="button" class="ghost" data-act="giveup">答えを見る</button>`);
    }
    if (st.phase === "retry") {
      buttons.push(`<button type="button" class="primary" data-act="retry">もう一度</button>`);
      buttons.push(`<button type="button" class="ghost" data-act="giveup">答えを見る</button>`);
    }
    if (st.phase === "done") {
      if (!st.pvp && p.pv?.length) buttons.push(`<button type="button" data-act="pv-best">最善手の読み筋を見る</button>`);
      buttons.push(`<button type="button" class="primary" data-act="next">${idx + 1 >= ids.length ? "結果を見る" : "次へ"}</button>`);
    }
    const date = playedDateLabel(p.playedAt);
    const played = st.played ? esc(st.played.text) : "（不明）";
    const chg = p.evBefore != null || p.evAfter != null ? evalChange(p.evBefore, p.evAfter) : "";
    const detail = st.phase === "done" ? `
      <div class="explain"><ul>
        <li>対局で指した手: <strong>${played}</strong>（${chg ? `評価値 ${esc(chg)}・` : ""}${esc(p.grade)}）</li>
        ${p.reason ? `<li class="reason">${esc(p.reason)}</li>` : ""}
        ${st.mine && st.mine.text !== (st.played && st.played.text) ? `<li>今回指した手: <strong>${esc(st.mine.text)}</strong></li>` : ""}
        <li>最善: <strong>${st.best ? esc(st.best.text) : "なし"}</strong>（青い枠）</li></ul>
        ${p.pv?.length ? "" : `<p class="note">読み筋は、この対局を再解析すると見られます。</p>`}</div>` : "";
    const hints = st.hintLines.length ? `<p class="hint-note">ヒント: ${st.hintLines.map(esc).join("　→　")}</p>` : "";
    app.innerHTML = `
      <header class="play-head">
        <button type="button" class="ghost back" data-act="home" aria-label="ホームへ戻る">← ホーム</button>
        <span class="prog">悪手ドリル　${idx + 1} / ${ids.length}${st.attempt ? "　やり直し" : ""}</span>
      </header>
      <p class="task">${date ? `${esc(date)}の` : ""}対局・<strong>${p.ply}手目</strong>（あなたの番）。この局面でいちばん良い手は？</p>
      ${canEngine ? "" : `<p class="note">このブラウザではエンジンが使えないため、最善手と同じ手だけを正解にしています。</p>`}
      ${boardHtml(view)}
      ${input.promoHtml()}
      ${hints}
      <p class="msg ${st.msgType}" aria-live="polite">${esc(st.msg) || "&nbsp;"}</p>
      ${detail}
      ${pvHtml}
      <div class="actions">${buttons.join("")}</div>`;
  }

  async function handler(e) {
    const el = e.target.closest("button");
    if (!el || !app.contains(el) || el.disabled) return;
    if (finished) {
      if (el.dataset.act === "home" && !tooSoon()) { app.onclick = null; ctx.goHome(); }
      return;
    }
    if (input.handleClick(el)) return;
    const act = el.dataset.act;
    if (act === "home") { stopPvp(true); app.onclick = null; ctx.goHome(); }
    else if (busy) return;
    else if (act === "giveup") giveUp();
    else if (act === "hint") hint();
    else if (act === "retry") retry();
    else if (act === "next") next();
    else if (act === "pv-best") playPv();
    else if (act === "pv-stop") { stopPvp(); render(); }
    else if (act === "pv-reset") { stopPvp(true); render(); }
  }
  app.onclick = handler;
  load();
}
