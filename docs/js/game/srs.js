// 間隔反復（ライトナー方式）と、1日の出題の組み立て
//
// 正解するたびに箱が1つ上がり、次に出る日が延びる（1→3→7→14→30→60日後）。
// 間違えると箱1に戻り、翌日にまた出る。

export const INTERVALS = [0, 1, 3, 7, 14, 30, 60];
export const MAX_BOX = INTERVALS.length - 1;

export function todayStr(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export function dayNum(str) {
  const [y, m, d] = str.split("-").map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
}

export function grade(rec, correct, day) {
  const r = rec ? { ...rec } : { box: 0, due: day, correct: 0, wrong: 0 };
  if (correct) {
    r.box = Math.min(MAX_BOX, r.box + 1);
    r.correct++;
  } else {
    r.box = 1;
    r.wrong++;
  }
  r.due = day + INTERVALS[r.box];
  r.last = day;
  return r;
}

// 詰将棋の手数の段。手数を足すときはここに1行足す（出題・解禁・ホームの表・「◯手詰だけ」はこの表から回る）
//   unlock: from 手詰を solved 問以上解き、正答率 rate 以上になると混ざり始める（無ければ最初から）
//   share: 新しい問題を出すとき、この段を選ぶ割合（無ければ、ほかの段が無いときの穴埋め）
export const TIERS = [
  { plies: 1 },
  { plies: 3, unlock: { from: 1, solved: 40, rate: 0.8 }, share: 0.7 },
];
export const tierLabel = (t) => `${t.plies}手詰`;
// 問題データにある手数の段だけ（無い段は表示も出題もしない）
export const tiersIn = (problems, tiers = TIERS) => tiers.filter((t) => problems.some((p) => p.plies === t.plies));

// 3手詰を混ぜ始める条件（互換用の別名）
export const UNLOCK_SOLVED = TIERS[1].unlock.solved, UNLOCK_RATE = TIERS[1].unlock.rate;
export function stats(problems, progress, plies) {
  let seen = 0, correct = 0, wrong = 0, mastered = 0;
  for (const p of problems) {
    if (p.plies !== plies) continue;
    const r = progress[p.id];
    if (!r) continue;
    seen++; correct += r.correct; wrong += r.wrong;
    if (r.box >= 4) mastered++;
  }
  const total = problems.filter((p) => p.plies === plies).length;
  const rate = correct + wrong ? correct / (correct + wrong) : 0;
  return { total, seen, correct, wrong, rate, mastered };
}
// その段が出題に混ざる状態か。settings.allow3 は、解禁の条件がある段を前倒しする
export function tierUnlocked(tier, problems, progress, settings) {
  const u = tier.unlock;
  if (!u || settings.allow3) return true;
  const s = stats(problems, progress, u.from);
  return s.seen >= u.solved && s.rate >= u.rate;
}
export function threeUnlocked(problems, progress, settings) {
  return tierUnlocked(TIERS.find((t) => t.plies === 3), problems, progress, settings);
}

export function dueCount(problems, progress, day) {
  return problems.filter((p) => progress[p.id] && progress[p.id].due <= day).length;
}

// 今日の出題: 復習（期日が来たもの）→ 新しい問題の順
// only: 手数（1・3…）を渡すとその段だけ。tiers: 段の表（テストで差し替えられる）
export function buildSession(problems, progress, settings, day, only = 0, tiers = TIERS) {
  const size = settings.dailyCount;
  const pool = only ? problems.filter((p) => p.plies === only) : problems;
  const due = pool
    .filter((p) => progress[p.id] && progress[p.id].due <= day)
    .sort((a, b) => progress[a.id].due - progress[b.id].due || progress[a.id].box - progress[b.id].box);
  const ids = due.slice(0, size).map((p) => p.id);
  // 新しい問題の在庫（手数の段ごと）。only のときはその段だけ、そうでなければ解禁された段
  const stock = tiers
    .filter((t) => (only ? t.plies === only : tierUnlocked(t, problems, progress, settings)))
    .map((t) => ({ share: t.share, list: pool.filter((p) => p.plies === t.plies && !progress[p.id]), i: 0 }));
  while (ids.length < size) {
    const left = stock.filter((s) => s.i < s.list.length);
    if (!left.length) break;
    // 割合(share)のある段は、その割合で選ぶ（解禁された3手詰は 新規の 3手:1手 = 7:3）。選ばれなければ、割合のない段、無ければ残りの最後
    const r = rngLike(ids.length, day);
    const pick = [...left].reverse().find((s) => s.share != null && r < s.share)
      || left.find((s) => s.share == null) || left[left.length - 1];
    ids.push(pick.list[pick.i++].id);
  }
  return ids;
}

// 日付と位置から決まる疑似乱数（同じ日に開き直しても同じ並びになる）
function rngLike(i, day) {
  const x = Math.sin(day * 9301 + i * 49297) * 233280;
  return x - Math.floor(x);
}
