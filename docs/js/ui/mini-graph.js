// ホームの「直近の一局」: 評価値の線（墨1色・±2000で頭打ち・いちばん大きい悪手だけ朱の丸）
// 値の取り出し・選び方は純粋関数（テストあり）。描画は HTML 文字列を返す
import { parseSfen } from "../engine/shogi.js";
import { validAnalysis, buildAnalysis } from "../game/analysis.js";
import { yourScore, clipEval, moveEvals, evalChange, EVAL_CLIP } from "../game/candidates.js";
import { replay } from "../game/kifu.js";

// 各局面の評価値を、あなた（rec.me）から見た値にして ±EVAL_CLIP で頭打ちにする。読めなければ null
export function evalSeries(rec) {
  const startTurn = parseSfen(rec.startSfen).turn;
  return rec.analysis.evals.map((e, j) => clipEval(yourScore(e?.score, (startTurn + j) % 2, rec.me)));
}

// 直近の解析済みの対局（games は新しい順）と、そのいちばん大きい悪手。解析済みが無ければ null
// → { rec, values, worst: { ply, grade, loss, kif, before, after, change } | null }
//   worst はあなたの手のうち、悪手・大悪手で落ち幅が最大のもの（無ければ null）
export function pickRecentGame(games) {
  const rec = (games || []).find((g) => validAnalysis(g) && g.moves.length >= 2);
  if (!rec) return null;
  const an = buildAnalysis(rec, rec.analysis.evals);
  let best = null;
  for (const m of an.moves) {
    if (m.color !== rec.me || (m.grade !== "悪手" && m.grade !== "大悪手")) continue;
    if (!best || m.loss > best.loss) best = m;
  }
  let worst = null;
  if (best) {
    const ev = moveEvals(rec.analysis.evals, best.ply - 1);
    worst = {
      ply: best.ply, grade: best.grade, loss: best.loss,
      kif: replay(rec.startSfen, rec.moves)[best.ply - 1]?.kif || "",
      ...ev, change: evalChange(ev.before, ev.after),
    };
  }
  return { rec, values: evalSeries(rec), worst };
}

const W = 320, H = 96, PAD = 8;
const xAt = (j, n) => (n <= 1 ? 0 : (j / (n - 1)) * W);
const yAt = (v) => H / 2 - (v / EVAL_CLIP) * (H / 2 - PAD);

// 線の path。読めない所（null）で途切れる
export function linePath(values) {
  let d = "", pen = false;
  values.forEach((v, j) => {
    if (v == null) { pen = false; return; }
    d += `${pen ? "L" : "M"}${xAt(j, values.length).toFixed(1)} ${yAt(v).toFixed(1)}`;
    pen = true;
  });
  return d;
}

// values: evalSeries の結果、dotAt: 朱の丸を置く局面の番号（無ければ -1）、draw: 線を描く動きを付けるか（初回だけ）
// 丸は SVG の外の HTML（縦横の伸び縮みで楕円にならないように割合で置く）
export function miniGraphHtml(values, dotAt = -1, { draw = false, label = "評価値の移り変わり" } = {}) {
  const n = values.length;
  const dv = dotAt >= 0 ? values[dotAt] : null;
  const dot = dv == null ? "" :
    `<span class="mg-dot${draw ? " draw" : ""}" style="left:${(xAt(dotAt, n) / W * 100).toFixed(2)}%;top:${(yAt(dv) / H * 100).toFixed(2)}%"></span>`;
  return `<div class="mg" role="img" aria-label="${label}">
    <div class="mg-in">
      <svg class="mg-svg${draw ? " draw" : ""}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
        <line class="mg-zero" x1="0" y1="${H / 2}" x2="${W}" y2="${H / 2}" vector-effect="non-scaling-stroke"/>
        <path class="mg-line" d="${linePath(values)}" fill="none" vector-effect="non-scaling-stroke"/>
      </svg>${dot}
    </div></div>`;
}
