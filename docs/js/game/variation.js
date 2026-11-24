// 検討モードの変化の状態遷移。本譜から分岐して別の手を指す・戻す・本譜に戻る。画面にもエンジンにも依存しない純粋関数
//
// state: { main: 本譜の手の配列, ply: 本譜の何手目の局面か（変化の中では分岐点）, branch: null | { moves: 変化の手順, i: 進めた手数 } }
// 状態は書き換えず、新しい state を返す。変化は保存しない（画面にいる間だけ）
import { sameMove } from "../engine/shogi.js";

export const createState = (main, ply = main.length) => ({ main, ply, branch: null });

export const inBranch = (s) => !!s.branch;

// 本譜に合う手か（変化の中では常に false。本譜の最後の局面から指す手も本譜の手ではない）
export const isMainMove = (s, m) => !s.branch && s.ply < s.main.length && sameMove(s.main[s.ply], m);

// 手を指す。本譜の手なら本譜を進め、違えば分岐する。変化の中では、変化の手と同じなら進めるだけ、違えば先を捨てて差し替える
export function playMove(s, m) {
  if (!s.branch) {
    if (isMainMove(s, m)) return { ...s, ply: s.ply + 1 };
    return { ...s, branch: { moves: [m], i: 1 } };
  }
  const { moves, i } = s.branch;
  if (i < moves.length && sameMove(moves[i], m)) return { ...s, branch: { moves, i: i + 1 } };
  return { ...s, branch: { moves: moves.slice(0, i).concat([m]), i: i + 1 } };
}

// 1手戻す。変化の最初の手を戻すと分岐点（本譜）に戻る
export function stepBack(s) {
  if (s.branch) return s.branch.i <= 1 ? { ...s, branch: null } : { ...s, branch: { ...s.branch, i: s.branch.i - 1 } };
  return { ...s, ply: Math.max(0, s.ply - 1) };
}

// 1手進める。変化の中では変化の最後まで
export function stepForward(s) {
  if (s.branch) return s.branch.i >= s.branch.moves.length ? s : { ...s, branch: { ...s.branch, i: s.branch.i + 1 } };
  return { ...s, ply: Math.min(s.main.length, s.ply + 1) };
}

// 本譜の p 手目へ（変化からは抜ける）
export const goPly = (s, p) => ({ ...s, ply: Math.max(0, Math.min(s.main.length, p)), branch: null });

// 変化の途中なら変化の1手目の前へ、そうでなければ初期局面へ
export const goFirst = (s) => goPly(s, 0);

// 変化の中なら変化の最後へ、そうでなければ本譜の最後へ
export const goLast = (s) => (s.branch ? { ...s, branch: { ...s.branch, i: s.branch.moves.length } } : goPly(s, s.main.length));

// 変化の中の n 手目（1始まり）へ
export const goBranch = (s, n) => (s.branch ? { ...s, branch: { ...s.branch, i: Math.max(1, Math.min(s.branch.moves.length, n)) } } : s);

// 本譜に戻る（分岐点の局面に）
export const backToMain = (s) => ({ ...s, branch: null });

// 今の局面までの手順（本譜の分岐点まで + 変化の手）
export const currentMoves = (s) => s.main.slice(0, s.ply).concat(s.branch ? s.branch.moves.slice(0, s.branch.i) : []);

// 変化の手順全体（いま進めた分より先も含む）。無ければ []
export const branchMoves = (s) => (s.branch ? s.branch.moves : []);
