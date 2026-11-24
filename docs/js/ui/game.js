// CPU と対局する画面: 設定 → 対局 → 結果
import {
  parseSfen, makeMove, legalMoves, inCheck, sameMove, SENTE, GOTE,
} from "../engine/shogi.js";
import { START_SFEN } from "../engine/kif.js";
import { moveToKif } from "../engine/notation.js";
import { createCpu } from "../engine/cpu.js";
import { isStopped } from "../engine/usi-session.js";
import { boardHtml, lastOf } from "./board.js";
import { createMoveInput } from "./board-input.js";
import { esc, announce, copyText } from "./dom.js";
import { loadGames, saveGames, newId } from "../game/storage.js";
import { renderGameReplay } from "./replay.js";
import { positionKey, judgeRepetition, gameToKif, resultText } from "../game/kifu.js";
import { nextLevel, recentWinRate, levelLabel } from "../game/autolevel.js";
import { markGameDone, thinkTotal, formatClock, myMoveCount, avgThinkSeconds } from "../game/plan.js";
import { josekiDeviation, deviationText, bookMove, linesForColor } from "../game/joseki.js";
import { startJosekiSession } from "./joseki.js";

const LEVELS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const SIDES = [["sente", "先手"], ["gote", "後手"], ["random", "ランダム"]];
const BOOK_MS = 400; // 練習モードでCPUが定跡の手を指すまでの間

let cpu = null; // 「もう一局」では読み込み済みのものを使い回す
const getCpu = () => (cpu ||= createCpu());
function releaseCpu() { if (cpu) { cpu.stop(); cpu.dispose(); cpu = null; } }

// ctx: { settings, days, today, save(), goHome(), gameList() }
export function renderGameSetup(app, ctx) {
  const { settings } = ctx;
  const games = loadGames();
  const n = games.length;
  const recent = recentWinRate(games);
  app.onchange = (e) => {
    const f = e.target.dataset.f;
    if (f === "mode") {
      settings.gamePractice = e.target.value === "practice";
      ctx.save();
      renderGameSetup(app, ctx);
      return;
    }
    if (f === "side") settings.gameSide = e.target.value;
    else if (f === "level") {
      settings.cpuAuto = e.target.value === "auto";
      if (!settings.cpuAuto) settings.cpuLevel = Number(e.target.value);
    }
    else return;
    ctx.save();
  };
  app.innerHTML = `
    <header class="play-head">
      <button type="button" class="ghost back" data-act="home">← ホーム</button>
      <span class="prog">CPUと対局</span>
    </header>
    <section class="card">
      <h2>対局の設定</h2>
      <label class="field">対局の種類
        <select data-f="mode">
          <option value="free" ${settings.gamePractice ? "" : "selected"}>ふつうの対局</option>
          <option value="practice" ${settings.gamePractice ? "selected" : ""}>四間飛車の練習</option>
        </select>
      </label>
      ${settings.gamePractice ? `<p class="note">あなたは後手の四間飛車、CPUは居飛車です。CPUは序盤を定跡の手順で指してきます。定跡を外れても対局は続き、終局後に外れた手を知らせます。</p>` : ""}
      <label class="field">あなたの手番
        <select data-f="side" ${settings.gamePractice ? "disabled" : ""}>${settings.gamePractice ? `<option selected>後手（練習モード）</option>` : SIDES.map(([v, l]) => `<option value="${v}" ${v === settings.gameSide ? "selected" : ""}>${l}</option>`).join("")}</select>
      </label>
      <label class="field">CPUの強さ
        <select data-f="level">
          <option value="auto" ${settings.cpuAuto ? "selected" : ""}>自動（いまレベル${levelLabel(settings.cpuRating)}）</option>
          ${LEVELS.map((v) => `<option value="${v}" ${!settings.cpuAuto && v === settings.cpuLevel ? "selected" : ""}>レベル${v}</option>`).join("")}
        </select>
      </label>
      <p class="note">自動: 勝つと少し強く、負けると少し弱くなります。${
        recent ? `直近${recent.count}局の勝率は${Math.round(recent.rate * 100)}%です。` : ""}</p>
      <p class="note">持ち時間なし・待ったなし。終わった対局は100局まで残ります。</p>
      <button type="button" class="primary wide" data-act="start">対局を始める</button>
    </section>
    <div class="row"><button type="button" data-act="list">過去の対局（${n}局）</button></div>`;
  app.onclick = (e) => {
    const b = e.target.closest("button[data-act]");
    if (!b || !app.contains(b)) return;
    const act = b.dataset.act;
    app.onclick = null;
    app.onchange = null;
    if (act === "home") { releaseCpu(); ctx.goHome(); }
    else if (act === "list") { releaseCpu(); ctx.gameList(); }
    else if (act === "start") {
      const practice = settings.gamePractice;
      const side = practice ? "gote" : settings.gameSide === "random" ? (Math.random() < 0.5 ? "sente" : "gote") : settings.gameSide;
      const auto = settings.cpuAuto;
      startGame(app, ctx, { me: side === "gote" ? GOTE : SENTE, level: auto ? settings.cpuRating : settings.cpuLevel, auto, practice });
    }
  };
}

// opts: { me, level, auto /* 強さを自動調整する対局か */, practice /* 四間飛車の練習モード（me は後手） */ }
export function startGame(app, ctx, opts) {
  const { me, level, auto = false, practice = false } = opts;
  const practiceLines = linesForColor(ctx.lines, me); // 練習モード: 自分の手番と同じ側の手順だけを定跡にする
  const startSfen = START_SFEN;
  const pos0 = parseSfen(startSfen);
  const st = {
    me, level, startSfen, startedAt: new Date().toISOString(),
    pos: pos0, legal: legalMoves(pos0), moves: [], kifs: [], keys: [positionKey(pos0)], checks: [false],
    last: null,
    loading: true, thinking: false, over: null, rec: null,
    msg: "エンジンを準備しています…", copyMsg: "", showText: "",
    myMs: 0, since: null, // 自分の考えた時間の合計（確定ぶん）と、今の手番の開始時刻
  };
  let alive = true;
  const engine = getCpu();

  const leave = (fn) => { alive = false; stopClock(); app.onclick = null; releaseCpu(); fn(); };
  // 経過時間: 自分の手番で、画面が見えているあいだだけ進める。CPUの番・終局・画面を離れたら止める（切れ負けにはしない）
  let timer = null;
  const clockText = () => formatClock(thinkTotal(st.myMs, st.since, Date.now()));
  function syncClock() {
    const run = alive && myTurn() && !(typeof document !== "undefined" && document.hidden);
    if (run && st.since == null) st.since = Date.now();
    else if (!run && st.since != null) { st.myMs += Date.now() - st.since; st.since = null; }
    if (run && !timer) {
      timer = setInterval(() => {
        const el = app.querySelector("[data-clock]");
        if (!alive || !el) { if (!alive) stopClock(); return; }
        el.textContent = clockText();
      }, 1000);
    } else if (!run && timer) { clearInterval(timer); timer = null; }
  }
  function stopClock() {
    if (st.since != null) { st.myMs += Date.now() - st.since; st.since = null; }
    if (timer) { clearInterval(timer); timer = null; }
    document.removeEventListener("visibilitychange", syncClock);
  }
  document.addEventListener("visibilitychange", syncClock);
  const myTurn = () => !st.over && !st.loading && !st.thinking && st.pos.turn === me;

  const input = createMoveInput({
    getPos: () => st.pos, myColor: me, canMove: myTurn,
    onMove: (m) => applyMove(m), onChange: () => render(),
  });

  // 1手指して、終局かどうかを調べる。CPU の番ならそのまま考えさせる
  function applyMove(m) {
    const prevTo = st.last ? st.last.to : -1;
    st.kifs.push(moveToKif(st.pos, m, prevTo));
    st.moves.push({ from: m.drop ? -1 : m.from, to: m.to, drop: m.drop || 0, promote: !!m.promote });
    st.pos = makeMove(st.pos, m);
    st.last = lastOf(m);
    input.reset();
    st.legal = legalMoves(st.pos);
    st.keys.push(positionKey(st.pos));
    st.checks.push(inCheck(st.pos, st.pos.turn));

    const mover = st.pos.turn ^ 1;
    if (!st.legal.length) { finish(mover === me ? "win" : "lose", "mate"); return; }
    const rep = judgeRepetition(st.keys, st.checks, SENTE);
    if (rep?.type === "draw") { finish("draw", "repetition"); return; }
    if (rep?.type === "perpetual") { finish(rep.loser === me ? "lose" : "win", "perpetual"); return; }
    render();
    if (st.pos.turn !== me) cpuMove();
  }

  async function cpuMove() {
    st.thinking = true;
    render();
    // 練習モード: 双方が定跡の手順にいるあいだは、居飛車側の手を定跡から選ぶ
    const book = practice ? bookMove(practiceLines, st.moves) : null;
    if (book) {
      await new Promise((res) => setTimeout(res, BOOK_MS));
      if (!alive || st.over) return;
      st.thinking = false;
      const m = st.legal.find((x) => sameMove(x, book));
      if (m) { applyMove(m); return; }
      st.thinking = true; // 定跡データの手が指せない局面（来ないはず）はエンジンに任せる
    }
    let r;
    try {
      r = await engine.bestMove(startSfen, st.moves, { level });
    } catch (e) {
      if (isStopped(e)) return; // stop() で止められた（投了・退出）
      if (!alive || st.over) return;
      st.thinking = false;
      st.msg = "エンジンが止まりました。ホームに戻って再読み込みしてください。";
      st.broken = true;
      render();
      return;
    }
    if (!alive || st.over) return;
    st.thinking = false;
    if (r.resign) { finish("win", "resign"); return; }
    if (r.declare) { finish("lose", "declare"); return; } // 入玉宣言勝ちはCPUの勝ち
    const m = r.move ? st.legal.find((x) => sameMove(x, r.move)) : null;
    if (!m) {
      // 手を読めない異常。勝ちにも負けにもせず、記録しないで終える
      st.over = { result: "abort", reason: "unknown" };
      st.msg = "エンジンの手を読めませんでした。この対局は記録されません。";
      render();
      return;
    }
    applyMove(m);
  }

  function finish(result, reason) {
    st.thinking = false;
    st.over = { result, reason };
    syncClock();
    st.rec = {
      id: newId(), startedAt: st.startedAt, me, level, auto, result, reason,
      startSfen, moves: st.moves.slice(), myTimeMs: st.myMs,
    };
    if (practice) {
      const d = josekiDeviation(practiceLines, st.moves, me);
      st.dev = d;
      st.rec.practice = { status: d.status, ply: d.ply, ...(d.lineId ? { lineId: d.lineId, expected: d.expected } : {}) };
    }
    if (auto && result !== "draw") {
      const s = ctx.settings;
      s.cpuRating = nextLevel(level, result, s.autoPlayed);
      s.autoPlayed = (s.autoPlayed || 0) + 1;
      st.nextLevel = s.cpuRating;
    }
    saveGames([st.rec, ...loadGames()]);
    markGameDone(ctx.days, ctx.today); // 今日のメニューの「対局を1局」
    ctx.save();
    render();
    announce(resultText(st.rec));
  }

  function resign() {
    if (st.over || st.loading) return;
    if (!confirm("投了しますか？")) return;
    engine.stop();
    // 0手の投了は対局にならないので記録せず、設定画面に戻す
    if (!st.moves.length) { leave(() => renderGameSetup(app, ctx)); window.scrollTo(0, 0); return; }
    finish("lose", "resign");
  }

  async function copyKif() {
    const text = gameToKif(st.rec);
    const ok = await copyText(text);
    st.copyMsg = ok ? "棋譜をコピーしました。" : "コピーできませんでした。下の文字をコピーしてください。";
    st.showText = ok ? "" : text;
    render();
  }

  // 練習モードの終局後: 定跡を外れた手と、その局面から定跡ドリルへ
  function practiceHtml() {
    const d = st.dev;
    const text = deviationText(d);
    if (text) {
      return `<p class="msg info">${esc(text)}</p>
        <button type="button" class="wide" data-act="joseki">この局面から定跡を練習する</button>`;
    }
    const line = d.status === "cpu" ? `CPUが${d.ply}手目で定跡を離れました。あなたはそこまで定跡どおりでした。`
      : d.status === "end" ? "定跡の手順を最後まで指せました。"
      : "定跡の途中で対局が終わりました。外れた手はありません。";
    return `<p class="msg ok">${esc(line)}</p>`;
  }

  function render() {
    const turnMe = myTurn();
    const view = { pos: st.pos, ...input.viewProps(), last: st.last, interactive: turnMe, me };
    let msg, msgType = "";
    if (st.over && !st.rec) { msg = st.msg; msgType = "ng"; }
    else if (st.over) {
      msg = resultText(st.rec);
      if (st.nextLevel != null) msg += `　次の自動の強さはレベル${levelLabel(st.nextLevel)}です。`;
      msgType = st.over.result === "lose" ? "ng" : st.over.result === "win" ? "ok" : "info";
    }
    else if (st.broken) { msg = st.msg; msgType = "ng"; }
    else if (st.loading) msg = st.msg;
    else if (st.thinking) { msg = "考え中…"; msgType = "info"; }
    else msg = inCheck(st.pos, me) ? "あなたの番です。王手されています。" : "あなたの番です。";
    const n = st.kifs.length;
    const mine = myMoveCount(n, me === SENTE);
    const avg = st.over && st.rec ? avgThinkSeconds(st.myMs, mine) : null;
    const clockLine = st.loading ? "" : `<p class="clock">あなた <span data-clock>${clockText()}</span>${avg != null ? `　1手あたり平均 ${avg}秒` : ""}</p>`;
    const kifs = st.kifs.map((k, i) => `<span class="${i === n - 1 ? "cur" : ""}"><i>${i + 1}</i>${esc(k)}</span>`).join("");
    const buttons = st.over && !st.rec
      ? `<button type="button" data-act="again">設定に戻る</button>
         <button type="button" class="ghost" data-act="home">ホームへ</button>`
      : st.over
      ? `${practice ? practiceHtml() : ""}
         <button type="button" class="primary wide" data-act="analyze">この対局を解析する</button>
         <p class="note after-note">悪手が見つかると、悪手ドリルの問題になります</p>
         <button type="button" class="wide" data-act="again">もう一局</button>
         <div class="sub-actions">
           <button type="button" data-act="copy">棋譜をコピー</button>
           <button type="button" data-act="list">対局の一覧</button>
           <button type="button" class="ghost" data-act="home">ホームへ</button>
         </div>`
      : `<button type="button" class="ghost" data-act="resign" ${st.loading ? "disabled" : ""}>投了</button>`;
    app.innerHTML = `
      <header class="play-head">
        <button type="button" class="ghost back" data-act="home" aria-label="ホームへ戻る">← ホーム</button>
        <span class="prog">${practice ? "四間飛車の練習" : "CPUと対局"}　レベル${levelLabel(level)}${auto ? "（自動）" : ""}　${me === SENTE ? "先手" : "後手"}</span>
      </header>
      ${boardHtml(view)}
      ${input.promoHtml()}
      <p class="msg ${msgType}" aria-live="polite">${esc(msg)}</p>
      ${clockLine}
      <div class="kif-list" aria-label="棋譜">${kifs || `<span class="empty">まだ指していません</span>`}</div>
      ${st.copyMsg ? `<p class="note">${esc(st.copyMsg)}</p>` : ""}
      ${st.showText ? `<textarea class="kif-text" readonly rows="8" aria-label="KIF形式の棋譜">${esc(st.showText)}</textarea>` : ""}
      <div class="${st.over && st.rec ? "after-game" : "actions"}">${buttons}</div>`;
    const list = app.querySelector(".kif-list");
    if (list) list.scrollTop = list.scrollHeight;
    if (st.showText) app.querySelector(".kif-text")?.select();
    syncClock();
  }

  app.onchange = null;
  app.onclick = (e) => {
    const el = e.target.closest("button");
    if (!el || !app.contains(el)) return;
    if (input.handleClick(el)) return;
    const act = el.dataset.act;
    if (act === "home") {
      if (!st.over && st.moves.length && !confirm("対局をやめてホームへ戻ります。この対局は記録されません。")) return;
      leave(ctx.goHome);
    } else if (act === "resign") resign();
    else if (act === "copy") copyKif();
    else if (act === "list") leave(ctx.gameList);
    else if (act === "analyze") {
      // 保存済みの記録で再生画面を開き、そのまま解析を始める
      const rec = loadGames().find((g) => g.id === st.rec.id) || st.rec;
      alive = false; stopClock(); app.onclick = null;
      renderGameReplay(app, ctx, rec, { analyze: true });
      window.scrollTo(0, 0);
    } else if (act === "joseki") {
      // 外れた局面（自分の手番）から、その手順の練習を始める
      alive = false; stopClock(); app.onclick = null; releaseCpu();
      startJosekiSession(app, ctx, [st.dev.lineId], { forceDrill: true, startPly: st.dev.ply - 1 });
      window.scrollTo(0, 0);
    } else if (act === "again") { alive = false; stopClock(); app.onclick = null; renderGameSetup(app, ctx); window.scrollTo(0, 0); }
  };

  render();
  engine.init((text) => { if (alive && st.loading) { st.msg = text; render(); } })
    .then(() => {
      if (!alive) return;
      st.loading = false;
      render();
      if (st.pos.turn !== me) cpuMove();
    })
    .catch((e) => { if (alive) { st.msg = e?.message || "エンジンを読み込めませんでした。ホームに戻って再読み込みしてください。"; render(); } });
}
