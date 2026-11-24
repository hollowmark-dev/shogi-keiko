// 悪手ドリル: 解析で見つかった自分の悪手を問題にして、間隔反復で復習する。画面には依存しない純粋関数。
import { parseSfen, makeMove, toSfen } from "../engine/shogi.js";
import { moveToUsi } from "../engine/usi.js";
import { buildAnalysis, validAnalysis } from "./analysis.js";
import { explainBlunder } from "./blunder.js";
import { moveEvals } from "./candidates.js";
import { grade, INTERVALS } from "./srs.js";

export const MISTAKE_LIMIT = 200;   // 問題の上限（古いものから消す）
export const DRILL_SIZE = 5;        // 1回の出題数
export const NEW_PER_DAY = 3;       // 新しい問題は1日3問まで
export const MISTAKE_GRADES = ["悪手", "大悪手"]; // 疑問手は問題にしない

export const MASTERED_BOX = 4;      // 上限を超えたとき、これ以上の box（定着した問題）から先に消す

// 解析済みの対局 → 自分の悪手・大悪手を問題にしたもの（手順どおりの順）。未解析なら []
// 問題: { id, gameId, ply, sfen /* その手を指す前の局面（手番は自分） */, best, played, loss, grade, me, createdAt,
//         playedAt /* 対局の日時（表示用） */, prevTo /* 直前の手の移動先（「同」の表記用。なければ -1） */,
//         reason?, kind? /* 悪手の理由のひとこと（blunder.js）。古い問題・読み筋の無い解析には無い */,
//         evBefore, evAfter /* その手を指す前後の評価値（あなたから見た値。表示用。古い問題には無い） */,
//         pv? /* 最善の読み筋（USI・最大8手）。古い解析には無い */ }
export function extractMistakes(rec, createdAt = new Date().toISOString()) {
  if (!validAnalysis(rec)) return [];
  const an = buildAnalysis(rec, rec.analysis.evals);
  const out = [];
  let pos = parseSfen(rec.startSfen);
  let prevTo = -1;
  rec.moves.forEach((m, i) => {
    const a = an.moves[i];
    if (a.color === rec.me && MISTAKE_GRADES.includes(a.grade) && a.best) {
      const ev = rec.analysis.evals;
      const ex = explainBlunder({ pos, played: a.played, before: ev[i], after: ev[i + 1], prevTo });
      out.push({
        id: `${rec.id}-${a.ply}`, gameId: rec.id, ply: a.ply, sfen: toSfen(pos), best: a.best, played: a.played,
        loss: a.loss, grade: a.grade, me: rec.me, createdAt, playedAt: rec.startedAt, prevTo,
        evBefore: moveEvals(ev, i).before, evAfter: moveEvals(ev, i).after, // 指す前後の評価値（あなたから見た値・表示用）
        ...(ex ? { reason: ex.reason, kind: ex.kind } : {}),
        ...(ev[i].pv?.length ? { pv: ev[i].pv.slice() } : {}),
      });
    }
    pos = makeMove(pos, m);
    prevTo = m.to;
  });
  return out;
}

// 既存の問題（古い順）に新しい問題を足す。id が同じものは足さない。
// 上限を超えたら、progress があれば「定着した（box が MASTERED_BOX 以上）」ものを box の高い順に先に消し、
// それでも足りなければ古いものから消す（未着手・復習中の問題を残す）。progress が無ければ古いものから消す
// → { list, added: 足した件数 }
export function addMistakes(list, items, limit = MISTAKE_LIMIT, progress = null) {
  const have = new Set(list.map((p) => p.id));
  const fresh = [];
  for (const p of items) {
    if (have.has(p.id)) continue;
    have.add(p.id);
    fresh.push(p);
  }
  let all = list.concat(fresh);
  const over = all.length - limit;
  if (over > 0 && progress) {
    const mastered = all
      .map((p, i) => ({ id: p.id, i, box: progress[p.id]?.box ?? 0 }))
      .filter((x) => x.box >= MASTERED_BOX)
      .sort((a, b) => b.box - a.box || a.i - b.i)
      .slice(0, over);
    const drop = new Set(mastered.map((x) => x.id));
    all = all.filter((p) => !drop.has(p.id));
  }
  return { list: all.slice(-limit), added: fresh.length };
}

// ある対局の問題を、新しい解析結果で差し替える（再解析用）。
// その対局の問題をいったん外し、rec の解析から作り直す。同じ id の問題は createdAt を引き継ぎ、進み具合 progress も残る。
// 悪手でなくなった問題は消え、その進み具合も消える。rec が解析済みでなければ何も変えない。
// → { list, progress, found: その対局の悪手の数, added: 新しく増えた数, removed: 消えた数 }
export function replaceGameMistakes(list, progress, rec, now = new Date().toISOString(), limit = MISTAKE_LIMIT) {
  if (!validAnalysis(rec)) return { list, progress, found: 0, added: 0, removed: 0 };
  const old = new Map(list.filter((p) => p.gameId === rec.id).map((p) => [p.id, p]));
  const items = extractMistakes(rec, now).map((p) => (old.has(p.id) ? { ...p, createdAt: old.get(p.id).createdAt } : p));
  const rest = list.filter((p) => p.gameId !== rec.id);
  const r = addMistakes(rest, items, limit, progress);
  const newIds = new Set(items.map((p) => p.id));
  return {
    list: r.list, progress: pruneProgress(progress, r.list), found: items.length,
    added: items.filter((p) => !old.has(p.id)).length,
    removed: [...old.keys()].filter((id) => !newIds.has(id)).length,
  };
}

// 起動時の取りこぼし拾い: まだ問題にしていない（seen に無い）解析済みの対局を、古い順に登録する
// seen: 登録処理を済ませた対局の id の配列（悪手が0件の対局も入れる。上限で消えた問題を拾い直さないため）
// games: 新しい順の対局記録 → { list, seen, added }
// 壊れた記録で例外が出た対局は飛ばして「済み」に入れる（毎回の起動で落ちないように）
export function registerGames(list, seen, games, now = new Date().toISOString(), progress = null) {
  const done = new Set(seen);
  let added = 0;
  for (const rec of games.slice().reverse()) {
    try {
      if (!rec || done.has(rec.id) || !validAnalysis(rec)) continue;
      done.add(rec.id);
      const r = addMistakes(list, extractMistakes(rec, now), MISTAKE_LIMIT, progress);
      list = r.list;
      added += r.added;
    } catch {
      if (rec && rec.id != null) done.add(rec.id);
    }
  }
  return { list, seen: [...done].slice(-500), added };
}

// 進み具合の記録が残っている、今の問題だけに絞る（上限で消えた問題の記録を捨てる）
export function pruneProgress(progress, list) {
  const ids = new Set(list.map((p) => p.id));
  return Object.fromEntries(Object.entries(progress).filter(([id]) => ids.has(id)));
}

// 今日すでに新しく出した問題の数（記録の first が今日のもの）
const introducedToday = (progress, day) => Object.values(progress).filter((r) => r.first === day).length;

export const GAME_DRILL_MAX = 10;   // 「今すぐ復習する」で1回に出す上限

// ある対局の、今出せる問題の ID（未着手＋期限の来たもの。落ち幅の大きい順）。1日の新規上限は見ない
export function gameDrillIds(list, progress, gameId, day) {
  return list
    .filter((p) => p.gameId === gameId && (!progress[p.id] || progress[p.id].due <= day))
    .sort((a, b) => b.loss - a.loss)
    .map((p) => p.id);
}

// 今日の出題 ID: 期限の来た問題 → 新しい問題（落ち幅の大きい順・1日3問まで）。最大 size 問
// opts.gameId: その対局の問題を先に出す（1日の新規上限を超えてもよい。最大 GAME_DRILL_MAX 問）。残りの枠は通常どおり
export function buildMistakeSession(list, progress, day, size = DRILL_SIZE, newPerDay = NEW_PER_DAY, opts = {}) {
  const first = opts.gameId == null ? [] : gameDrillIds(list, progress, opts.gameId, day).slice(0, Math.max(size, GAME_DRILL_MAX));
  const have = new Set(first);
  const due = list
    .filter((p) => !have.has(p.id) && progress[p.id] && progress[p.id].due <= day)
    .sort((a, b) => progress[a.id].due - progress[b.id].due || progress[a.id].box - progress[b.id].box);
  const ids = first.concat(due.slice(0, Math.max(0, size - first.length)).map((p) => p.id));
  const room = Math.min(size - ids.length, newPerDay - introducedToday(progress, day));
  if (room > 0) {
    list.filter((p) => !progress[p.id] && !have.has(p.id)).sort((a, b) => b.loss - a.loss).slice(0, room).forEach((p) => ids.push(p.id));
  }
  return ids;
}

// 「それも正解」の判定: 最善手と比べて、勝率の差が5%以内で、評価値の差も150cp以内
// best / played: 指した後の局面を自分から見て読んだ { rate: 勝率 0〜1, cp: 評価値 }。どちらかが読めなければ false
export const ALT_RATE_MARGIN = 0.05;
export const ALT_CP_MARGIN = 150;
export function isAltCorrect(best, played) {
  if (!best || !played || best.rate == null || played.rate == null || best.cp == null || played.cp == null) return false;
  return best.rate - played.rate <= ALT_RATE_MARGIN && best.cp - played.cp <= ALT_CP_MARGIN;
}

// ドリルの結果を進み具合に反映する。outcome: "correct" | "hint"（ヒントあり正解）| "wrong"
// ヒントあり正解は正解として数えるが、箱は上げない（今の箱のまま。新しい問題は箱1）
export function gradeMistake(prev, outcome, day) {
  const r = grade(prev, outcome !== "wrong", day);
  if (outcome === "hint") {
    r.box = Math.max(1, prev ? prev.box : 1);
    r.due = day + INTERVALS[r.box];
  }
  return r;
}

// ホームに出す「期限 n 問」: 復習の期限が来たもの＋今日出せる新しい問題
export function mistakeDueCount(list, progress, day) {
  const due = list.filter((p) => progress[p.id] && progress[p.id].due <= day).length;
  const fresh = list.filter((p) => !progress[p.id]).length;
  return due + Math.max(0, Math.min(fresh, NEW_PER_DAY - introducedToday(progress, day)));
}

// 対局の日付（「10月18日」）。startedAt は ISO 文字列
export function playedDateLabel(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : `${d.getMonth() + 1}月${d.getDate()}日`;
}
