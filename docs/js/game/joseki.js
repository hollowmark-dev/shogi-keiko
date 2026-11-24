// 定跡ドリルの出題（手順1本 = 1問として間隔反復する）
import { SENTE, GOTE, sameMove } from "../engine/shogi.js";

export const ME = GOTE; // CPU対局の練習モードの自分（後手四間飛車）。定跡ドリルは手順ごとの side を使う
export const NEW_PER_SESSION = 1; // 新しい手順は1回に1本まで（まず「見て覚える」から入る）

// 手順の自分の手番（side: "sente" | "gote"。無ければ後手）
export const SIDE_COLOR = { sente: SENTE, gote: GOTE };
export const SIDE_LABEL = { sente: "先手", gote: "後手" };
export const meOf = (line) => SIDE_COLOR[line.side] ?? GOTE;
// 自分の手番がこの色の手順だけ
export const linesForColor = (lines, color) => lines.filter((l) => meOf(l) === color);

// data: docs/data/joseki.json → 手順の一覧（章の順・章内の順）。各手順に章の side と base（共通部分の基準にする手順の id）を付ける
export function flattenLines(data) {
  const out = [];
  for (const ch of data.chapters) {
    const side = ch.side || "gote";
    const base = ch.base || ch.lines[0]?.id;
    for (const line of ch.lines) out.push({ ...line, chapter: ch, side, base });
  }
  return out;
}

// 練習を始める手数: 基準の手順（base）と同じ部分は飛ばし、分かれる4手前の自分の手番から
export function drillStart(line, base) {
  if (!base || line.id === base.id) return 0;
  let i = 0;
  while (i < line.moves.length && i < base.moves.length && line.kif[i] === base.kif[i]) i++;
  let start = Math.max(0, i - 4);
  const mine = meOf(line) === SENTE ? 0 : 1; // 0始まりで偶数 = 先手の手、奇数 = 後手の手
  if (start > 0 && start % 2 !== mine) start--; // 自分の手から始める
  return start;
}

export function buildJosekiSession(lines, progress, day, size = 3) {
  const due = lines
    .filter((l) => progress[l.id] && progress[l.id].due <= day)
    .sort((a, b) => progress[a.id].due - progress[b.id].due);
  const ids = due.slice(0, size).map((l) => l.id);
  let fresh = 0;
  for (const l of lines) {
    if (ids.length >= size || fresh >= NEW_PER_SESSION) break;
    if (!progress[l.id]) { ids.push(l.id); fresh++; }
  }
  // 新しい手順を使い切り、復習もまだなら、いちばん前に練習した手順を前倒しで出す
  if (!ids.length) {
    const any = lines.filter((l) => progress[l.id]).sort((a, b) => progress[a.id].due - progress[b.id].due);
    ids.push(...any.slice(0, size).map((l) => l.id));
  }
  return ids;
}

// ---- CPU対局の練習モード（自分が後手四間飛車・CPUが居飛車） ----

// moves の頭からすべて同じ順に指している手順
export function linesFollowing(lines, moves) {
  return lines.filter((l) => moves.every((m, i) => i < l.moves.length && sameMove(l.moves[i], m)));
}

// 指した手を定跡の手順と突き合わせる。手順の入れ替え（同じ局面への別の順）は外れとして扱う。
// → { status: "in"（まだ定跡の中）| "end"（手順を指し終えた）| "me"（自分が外れた）| "cpu"（相手が外れた）,
//     ply: 外れた手（1始まり）, lineId, expected: その局面での定跡の手（重複なし） }
export function josekiDeviation(lines, moves, me = ME) {
  let cands = lines;
  for (let i = 0; i < moves.length; i++) {
    const live = cands.filter((l) => l.moves.length > i);
    if (!live.length) return { status: "end", ply: i };
    const next = live.filter((l) => sameMove(l.moves[i], moves[i]));
    if (!next.length) {
      const expected = [...new Set(live.map((l) => l.kif[i]))];
      return { status: i % 2 === me ? "me" : "cpu", ply: i + 1, lineId: live[0].id, expected };
    }
    cands = next;
  }
  return { status: cands.some((l) => l.moves.length > moves.length) ? "in" : "end", ply: moves.length };
}

// CPU（居飛車側）の序盤の手を定跡から選ぶ。続く手順が無ければ null（エンジンに任せる）
export function bookMove(lines, moves, rand = Math.random) {
  const live = linesFollowing(lines, moves).filter((l) => l.moves.length > moves.length);
  if (!live.length) return null;
  return live[Math.floor(rand() * live.length)].moves[moves.length];
}

// 終局後の1行。定跡を外れていなければ null
export function deviationText(dev) {
  if (!dev || dev.status !== "me") return null;
  const [first, ...rest] = dev.expected;
  return `${dev.ply}手目で定跡を外れました（定跡: ${first}${rest.length ? " など" : ""}）`;
}
