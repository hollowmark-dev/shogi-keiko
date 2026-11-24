// 候補手（MultiPV の結果）の表示用の整形。評価値を「あなたから見た値」にそろえる・詰みは言葉で・本譜の手が候補の何番目か。
// 画面にもエンジンにも依存しない純粋関数
import { MATE_SCORE } from "../engine/usi-session.js";
import { winRate } from "./analysis.js";
import { pvLine } from "./blunder.js";

// これ以上の評価値は詰み（analysis.js と同じ基準）
const MATE_LINE = MATE_SCORE - 999;

// 手番側から見た評価値 → あなた（me の色）から見た値。読めなければ null
export const yourScore = (score, turn, me) => (score == null ? null : turn === me ? score : -score);

// ---- 評価値の整形（画面に出す評価値はすべてここを通す。勝率は画面に出さない） ----
const MINUS = "−";               // 負の符号（−）
export const EVAL_CLIP = 2000;          // グラフで頭打ちにする評価値

export const isMate = (s) => s != null && Math.abs(s) >= MATE_LINE;
// 数値 → "+327" / "−1500" / "0"（四捨五入）
export const signed = (v) => {
  const r = Math.round(v);
  return r > 0 ? `+${r}` : r < 0 ? `${MINUS}${-r}` : "0";
};
// グラフ用: 評価値を ±lim で頭打ちにする。詰みは ±lim に張り付ける。読めなければ null
export const clipEval = (s, lim = EVAL_CLIP) => (s == null ? null : isMate(s) ? (s > 0 ? lim : -lim) : Math.max(-lim, Math.min(lim, s)));
// 頭打ちにした評価値 → -1〜1（グラフの縦位置）
export const evalRatio = (s, lim = EVAL_CLIP) => (s == null ? null : clipEval(s, lim) / lim);

// あなたから見た評価値の表示。→ { main: 表示, sub: "" （互換のため残す）, mate: 詰みか }
//   通常: { main: "+210" }  詰み: { main: "詰みあり（あなたの勝ち・11手）" } / "詰まされる（7手）"
//   読めなければ main が "—"
export function evalParts(s) {
  if (s == null) return { main: "—", sub: "", mate: false };
  if (isMate(s)) {
    const n = MATE_SCORE - Math.abs(s);
    if (s > 0) return { main: `詰みあり（あなたの勝ち・${n}手）`, sub: "", mate: true };
    return { main: n <= 0 ? "詰まされています（あなたの負け）" : `詰まされる（${n}手）`, sub: "", mate: true };
  }
  return { main: signed(s), sub: "", mate: false };
}

// 短い表示（「+120 → −350」のような前後の並べ方用）。詰みは手数つきの短い言葉
export function evalShort(s) {
  if (s == null) return "—";
  if (!isMate(s)) return signed(s);
  const n = MATE_SCORE - Math.abs(s);
  return s > 0 ? `詰みあり（${n}手）` : n <= 0 ? "詰まされ済み" : `詰まされる（${n}手）`;
}
// グラフの札用: 数値はそのまま、詰みは言葉だけ
export const evalLabel = (s) => (s == null ? "" : isMate(s) ? (s > 0 ? "詰みあり" : "詰まされる") : signed(s));
// 前後の評価値 → "+120 → −350"。どちらも読めなければ ""
export const evalChange = (before, after) => (before == null && after == null ? "" : `${evalShort(before)} → ${evalShort(after)}`);

// 最善との評価値の差（手番側の値の差。最善より悪いと負）。詰みが絡むときと読めないときは null
export const evalDiff = (score, topScore) => (score == null || topScore == null || isMate(score) || isMate(topScore) ? null : score - topScore);
// 差の表示。null は ""。0 は "±0"
export const diffText = (d) => (d == null ? "" : Math.round(d) === 0 ? "±0" : signed(d));

// 評価の配列（analysis.evals。手番側から見た値）から、i 手目（0始まり）を指す前後の評価値を、指した側から見た値で返す
// → { before, after }（読めなければ null）
export function moveEvals(evals, i) {
  const b = evals?.[i]?.score, a = evals?.[i + 1]?.score;
  return { before: b ?? null, after: a == null ? null : -a };
}

// エンジンの候補（lines: usi-session の search の lines）を、表示用の行にする
// pos: 読んだ局面、me: あなたの色、prevTo: 直前の手の移動先（「同」の判定用）、maxPv: 読み筋に出す手数の上限
// → [{ rank, usi, text /* 例 "▲７六歩" */, score /* あなたから見た値 */, rate /* あなたの勝率 0〜1（内部用） */,
//      main /* 評価値の表示 */, sub, mate, diff /* 1位との評価値の差（手番側・負。1位は 0。詰みが絡めば null） */,
//      diffText /* 差の表示 */, loss /* 1位との勝率の差（内部用。1位は 0） */, pv: [{ usi, text }] }]
export function candidateRows(pos, lines, me, prevTo = -1, maxPv = 8) {
  const rows = [];
  let top = null, topScore = null;
  for (const l of lines || []) {
    const steps = pvLine(pos, (l.pv || []).slice(0, maxPv), prevTo);
    if (!steps.length) continue; // 合法でない手に当たった行は出さない
    const stm = winRate(l.score);
    if (top == null) { top = stm; topScore = l.score; }
    const score = yourScore(l.score, pos.turn, me);
    const p = evalParts(score);
    const diff = evalDiff(l.score, topScore);
    rows.push({
      rank: rows.length + 1, usi: steps[0].usi, text: steps[0].text, score,
      rate: winRate(score), main: p.main, sub: p.sub, mate: p.mate,
      diff, diffText: diffText(diff),
      loss: stm == null || top == null ? null : Math.max(0, top - stm),
      pv: steps.map((s) => ({ usi: s.usi, text: s.text })),
    });
  }
  return rows;
}

// 指された手（USI）が候補の何番目か。候補に無ければ null
export function playedRank(rows, playedUsi) {
  const r = rows.find((x) => x.usi === playedUsi);
  return r ? r.rank : null;
}

// 本譜の手の説明。playedText は「▲７六歩」のような表記
export const playedRankText = (rank, playedText) =>
  rank == null ? `本譜の手 ${playedText} は候補外です` : `本譜の手 ${playedText} は候補の${rank}番目です`;

// 候補の読み筋を、先頭の手を除いて max 手まで並べた文字列。切ったら「…」
export function pvTail(row, max = 4) {
  const rest = row.pv.slice(1);
  return rest.slice(0, max).map((s) => s.text).join(" ") + (rest.length > max ? " …" : "");
}
