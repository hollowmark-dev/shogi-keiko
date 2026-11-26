// 定跡ドリル: 手順の一覧・見て覚える・練習する
import { parseSfen, makeMove, sameMove } from "../engine/shogi.js";
import { START_SFEN } from "../engine/kif.js";
import { boardHtml, lastOf, marksOf } from "./board.js";
import { createMoveInput } from "./board-input.js";
import { esc, announce, topbar, dock, kifuText as kd } from "./dom.js";
import { icon } from "./icons.js";
import { progressBar, kifuInline, question, endScreen } from "./practice-parts.js";
import { grade } from "../game/srs.js";
import { markDone } from "../game/plan.js";
import { meOf, drillStart, SIDE_LABEL } from "../game/joseki.js";

const STEP_MS = 550;

// 手順の ply 手目までを並べた局面
function posAt(line, ply) {
  let pos = parseSfen(START_SFEN);
  for (let i = 0; i < ply; i++) pos = makeMove(pos, line.moves[i]);
  return pos;
}
const lastAt = (line, ply) => (ply > 0 ? lastOf(line.moves[ply - 1]) : null);
const noteAt = (line, ply) => line.notes?.[String(ply)] || ""; // ply は1始まりの手数
const CONF_LABEL = { "確認済み": "", "出典1つ": "出典1つ", "推定": "要確認" };

function statusLabel(rec, day) {
  if (!rec) return { text: "未学習", cls: "new" };
  if (rec.box >= 4) return { text: "定着", cls: "ok" };
  const d = rec.due - day;
  return { text: d <= 0 ? "今日復習" : `${d}日後に復習`, cls: d <= 0 ? "due" : "" };
}

// ---- 一覧 ----
// 一覧の先頭の説明。章の side がそろっていればその側で、混ざっていれば章ごとに示す
function listIntro(chapters) {
  const sides = [...new Set(chapters.map((c) => c.side || "gote"))];
  const lead = sides.length === 1
    ? `あなたは<strong class="nb">${SIDE_LABEL[sides[0]]}の四間飛車</strong>です（盤は${SIDE_LABEL[sides[0]]}が手前）。`
    : "章ごとに、あなたの手番が変わります。";
  return `<p class="t-sub jo-intro">${lead}相手の作戦ごとに応じ方を覚えます。</p>`;
}

export function renderJosekiList(app, ctx) {
  const { joseki, jprogress, day } = ctx;
  const sides = new Set(joseki.chapters.map((c) => c.side || "gote"));
  app.onchange = null;
  app.innerHTML = `${topbar({ back: { label: "ホーム", act: "home" }, title: "四間飛車の定跡" })}
    ${listIntro(joseki.chapters)}
    <button type="button" class="btn-primary jo-today" data-act="today">今日の定跡（${ctx.settings.josekiCount}本）</button>
    ${joseki.chapters.map((ch) => `
      <section class="jo-ch">
        <h2 class="t-h">${esc(ch.title)}</h2>
        <p class="t-note">${sides.size > 1 ? `あなたは${SIDE_LABEL[ch.side || "gote"]}。` : ""}${esc(ch.summary)}</p>
        <ul class="row-list jo-list">
          ${ch.lines.map((l) => {
            const st = statusLabel(jprogress[l.id], day);
            const conf = CONF_LABEL[l.confidence];
            return `<li class="jo-row">
              <div class="jo-body"><span class="jo-name">${esc(l.name)}</span>
                <span class="jo-meta t-note"><span class="nb">${l.moves.length}手</span>${conf ? `<span class="badge warn">${conf}</span>` : ""}<span class="badge ${st.cls}">${st.text}</span></span></div>
              <div class="jo-btns">
                <button type="button" class="btn" data-learn="${l.id}">見る</button>
                <button type="button" class="btn" data-drill="${l.id}">練習</button>
              </div></li>`;
          }).join("")}
        </ul>
      </section>`).join("")}
    <p class="t-note">「出典1つ」「要確認」の手順は、複数の資料で突き合わせきれていません。本や棋書で確かめながら使ってください。</p>`;
  app.onclick = (e) => {
    const b = e.target.closest("button");
    if (!b || !app.contains(b)) return;
    if (b.dataset.act === "home") { app.onclick = null; ctx.goHome(); }
    else if (b.dataset.act === "today") { app.onclick = null; ctx.startJoseki(); }
    else if (b.dataset.learn) { app.onclick = null; startJosekiSession(app, ctx, [b.dataset.learn], { learnOnly: true }); }
    else if (b.dataset.drill) { app.onclick = null; startJosekiSession(app, ctx, [b.dataset.drill], { forceDrill: true }); }
  };
}

// ---- セッション ----
// opts.learnOnly: 見るだけ（記録しない） / opts.forceDrill: 見て覚えるを飛ばす
// opts.startPly: 練習を始める手数（CPU対局で定跡を外れた局面から。1本目だけに使う）
export function startJosekiSession(app, ctx, ids, opts = {}) {
  const lines = ids.map((id) => ctx.lineById[id]);
  const baseOf = (line) => ctx.lineById[line.base]; // 共通部分を飛ばす基準の手順
  const results = [];
  let idx = 0;
  let st = null;
  let timer = null;
  const input = createMoveInput({
    getPos: () => st.pos, myColor: () => meOf(st.line), canMove: () => st.mode === "drill" && !st.done && !st.busy,
    onMove: (m) => tryMove(m), onChange: () => renderDrill(),
  });

  const back = () => { clearTimeout(timer); app.onclick = null; opts.learnOnly || opts.forceDrill ? renderJosekiList(app, ctx) : ctx.goHome(); };

  function beginLine() {
    const line = lines[idx];
    const learn = opts.learnOnly || (!opts.forceDrill && !ctx.jprogress[line.id]);
    if (learn) beginLearn(line); else beginDrill(line);
  }

  // ---- 見て覚える ----
  function beginLearn(line) {
    const start = drillStart(line, baseOf(line));
    st = { mode: "learn", line, ply: start, start };
    renderLearn();
  }
  function renderLearn() {
    const { line, ply } = st;
    const pos = posAt(line, ply);
    const note = noteAt(line, ply);
    const from = Math.max(0, ply - 8);
    const kifs = line.kif.slice(from, ply).map((k, i) => `<span class="t-kifu nb${from + i === ply - 1 ? " cur" : ""}">${esc(kd(k))}</span>`).join(" ");
    const atEnd = ply >= line.moves.length;
    const ic = (act, name, label, dis) => `<button type="button" class="btn dock-icon" data-act="${act}" aria-label="${label}" ${dis ? "disabled" : ""}>${icon(name)}</button>`;
    app.innerHTML = `${head(line, opts.learnOnly ? "見る" : "手順を見る", lines.length > 1 ? `${idx + 1} / ${lines.length}` : "")}
      <div class="dr-wrap">
        ${titleBlock(line)}
        <div class="dr-stage">
          ${boardHtml({ pos, last: lastAt(line, ply), interactive: false, me: meOf(line) })}
          <p class="jo-run t-sub">${ply ? `${ply}手目まで　` : "初期局面　"}${kifs}</p>
          <p class="jo-note ${note ? "" : "empty"}">${note ? kifuInline(note) : "この手の解説はありません"}</p>
          ${atEnd ? `<p class="dr-msg info"><span>${kifuInline(line.verdict || "")}</span></p>${sourcesHtml(line)}` : ""}
        </div>
      </div>
      ${dock(ic("first", "first", "最初へ", ply === 0) + ic("prev", "prev", "1手戻る", ply === 0) + ic("next", "step", "1手進む", atEnd)
        + `<button type="button" class="btn-primary" data-act="todrill">練習する</button>`, "操作")}`;
  }

  // ---- 練習 ----
  function beginDrill(line) {
    const start = opts.startPly != null && idx === 0 ? opts.startPly : drillStart(line, baseOf(line));
    st = {
      mode: "drill", line, ply: start, start, pos: posAt(line, start), last: lastAt(line, start),
      marks: null, mistakes: 0,
      msg: start ? `${start}手目まで進めました。ここから指してください。` : "初手から指してください。", msgType: "info",
      note: "", done: false, busy: false,
    };
    input.reset();
    renderDrill();
    autoPlay();
  }

  function playLineMove() {
    const m = st.line.moves[st.ply];
    st.pos = makeMove(st.pos, m);
    st.last = lastOf(m);
    st.ply++;
    st.note = noteAt(st.line, st.ply);
    st.marks = null;
    input.reset();
  }

  // 相手の手を自動で指す
  function autoPlay() {
    if (st.ply >= st.line.moves.length) { finishLine(); return; }
    if (st.pos.turn === meOf(st.line)) { renderDrill(); return; }
    st.busy = true;
    renderDrill();
    timer = setTimeout(() => {
      st.busy = false;
      playLineMove();
      st.msg = `相手は ${st.line.kif[st.ply - 1]}。`;
      st.msgType = "";
      autoPlay();
    }, STEP_MS);
  }

  function tryMove(m) {
    const expect = st.line.moves[st.ply];
    if (sameMove(m, expect)) {
      playLineMove();
      st.msg = st.marks ? "そうです。" : `○ ${st.line.kif[st.ply - 1]}`;
      st.msgType = "ok";
      autoPlay();
      return;
    }
    st.mistakes++;
    // 同じ局面までは同じで、この手を指す別の手順があるか
    const other = ctx.lines.find((l) => l.id !== st.line.id && l.moves.length > st.ply &&
      l.kif.slice(0, st.ply).join() === st.line.kif.slice(0, st.ply).join() && sameMove(l.moves[st.ply], m));
    const want = st.line.kif[st.ply];
    st.msg = other
      ? `それも定跡（「${other.name}」）ですが、今は「${st.line.name}」を練習中です。正解は ${want}。`
      : `定跡は ${want} です。光っているマスを確かめて、指し直してください。`;
    st.msgType = "ng";
    st.marks = marksOf(expect);
    st.note = noteAt(st.line, st.ply + 1);
    input.reset();
    renderDrill();
  }

  function finishLine() {
    st.done = true;
    const line = st.line;
    const perfect = st.mistakes === 0;
    if (!opts.learnOnly) {
      ctx.jprogress[line.id] = grade(ctx.jprogress[line.id], perfect, ctx.day);
      results.push({ id: line.id, perfect, mistakes: st.mistakes });
      ctx.save();
    }
    st.msg = perfect ? "最後まで間違えずに指せました。" : `最後まで指しました（間違い ${st.mistakes} 回）。明日もう一度出ます。`;
    st.msgType = perfect ? "ok" : "info";
    renderDrill();
    announce(st.msg);
  }

  function renderDrill() {
    const line = st.line;
    const isLast = idx + 1 >= lines.length;
    app.innerHTML = `${head(line, "練習", `${idx + 1} / ${lines.length}`)}
      <div class="dr-wrap">
        ${titleBlock(line)}
        <div class="dr-stage">
          ${boardHtml({ pos: st.pos, ...input.viewProps(), last: st.last, marks: st.marks, interactive: !st.done && !st.busy, me: meOf(line) })}
          ${input.promoHtml()}
          <p class="dr-msg ${st.msgType}" aria-live="polite"><span>${kifuInline(st.msg)}</span></p>
          <p class="jo-note ${st.note ? "" : "empty"}">${st.note ? kifuInline(st.note) : `${st.ply}手目`}</p>
          ${st.done ? `<p class="t-sub">${kifuInline(line.verdict || "")}</p>` : ""}
        </div>
      </div>
      ${dock(st.done
        ? `<button type="button" class="btn" data-act="relearn">手順を見直す</button><button type="button" class="btn-primary" data-act="nextline">${isLast ? "おわる" : "次の手順へ"}</button>`
        : `<button type="button" class="btn-text" data-act="showhint">正解を見る</button>`, "操作")}`;
  }

  // 上の帯（戻る・画面名・何本目）と進み具合の線
  function head(line, mode, aside) {
    return `${topbar({ back: { label: "戻る", act: "back" }, title: mode, aside: aside ? esc(aside) : "" })}
      ${progressBar(idx + (st && st.mode === "drill" && st.done ? 1 : 0), lines.length)}`;
  }
  // 問題文の2行: 章の名前（注記）と手順の名前（明朝20px）
  function titleBlock(line) {
    return question(line.chapter.title, line.name);
  }

  function sourcesHtml(line) {
    if (!line.sources?.length) return "";
    return `<p class="t-note jo-src">参考: ${line.sources.map((u, i) => `<a href="${esc(u)}" target="_blank" rel="noopener">資料${i + 1}</a>`).join("　")}</p>`;
  }

  function finishSession() {
    if (!opts.learnOnly && !opts.forceDrill) {
      markDone(ctx.days, ctx.today, "kata");
      ctx.save();
    }
    if (opts.learnOnly || opts.forceDrill) { back(); return; }
    const ok = results.filter((r) => r.perfect).length;
    app.innerHTML = `${topbar({ back: { label: "ホーム", act: "back" }, title: "今日の定跡" })}
      ${endScreen({
        kicker: "おわり", ok, n: results.length, unit: "本 ノーミス",
        note: "",
        rows: results.map((r) => ({ ok: r.perfect, html: `${esc(ctx.lineById[r.id].chapter.title)}　<span class="nb">${esc(ctx.lineById[r.id].name)}</span>` })),
      })}
      ${dock(`<button type="button" class="btn-primary" data-act="back">ホームへ</button>`)}`;
  }

  app.onclick = (e) => {
    const el = e.target.closest("button");
    if (!el || !app.contains(el) || el.disabled) return;
    const act = el.dataset.act;
    if (act === "back") { back(); return; }
    if (st.mode === "learn") {
      if (act === "first") st.ply = 0;
      else if (act === "prev") st.ply = Math.max(0, st.ply - 1);
      else if (act === "next") st.ply = Math.min(st.line.moves.length, st.ply + 1);
      else if (act === "todrill") { beginDrill(st.line); return; }
      renderLearn();
      return;
    }
    // 練習
    if (act === "nextline") {
      idx++;
      if (idx >= lines.length) finishSession(); else beginLine();
      return;
    }
    if (act === "relearn") { beginLearn(st.line); return; }
    if (st.done || st.busy) return;
    if (act === "showhint") {
      const expect = st.line.moves[st.ply];
      st.mistakes++;
      st.marks = marksOf(expect);
      st.msg = `正解は ${st.line.kif[st.ply]}。指してみてください。`;
      st.msgType = "info";
      st.note = noteAt(st.line, st.ply + 1);
      renderDrill();
      return;
    }
    input.handleClick(el);
  };

  beginLine();
}
