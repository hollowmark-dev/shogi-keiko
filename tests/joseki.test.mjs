// 定跡データと出題のテスト
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseLine } from "../docs/js/engine/kif.js";
import { sameMove } from "../docs/js/engine/shogi.js";
import { flattenLines, drillStart, buildJosekiSession } from "../docs/js/game/joseki.js";

const src = JSON.parse(readFileSync(new URL("../content/joseki.json", import.meta.url), "utf8"));
const data = JSON.parse(readFileSync(new URL("../docs/data/joseki.json", import.meta.url), "utf8"));
const lines = flattenLines(data);

test("配信データが原稿と一致している（build-joseki の実行忘れ防止）", () => {
  assert.equal(data.chapters.length, src.chapters.length);
  data.chapters.forEach((ch, i) => {
    assert.equal(ch.lines.length, src.chapters[i].lines.length, ch.title);
    ch.lines.forEach((l, j) => {
      const parsed = parseLine(src.chapters[i].lines[j].moves);
      assert.equal(parsed.length, l.moves.length, `${ch.title} ${l.name}`);
      parsed.forEach((x, k) => assert.ok(sameMove(x.move, l.moves[k]), `${ch.title} ${l.name} ${k + 1}手目`));
      assert.deepEqual(l.notes, src.chapters[i].lines[j].notes || {});
    });
  });
});

test("どの手順も2手以上ある", () => {
  for (const l of lines) assert.ok(l.moves.length >= 2, l.name);
});

test("練習の開始位置は自分（後手）の手番か初手", () => {
  for (const l of lines) {
    const s = drillStart(l, lines[0]);
    assert.ok(s === 0 || s % 2 === 1, `${l.name}: ${s}`);
    assert.ok(s < l.moves.length);
  }
});

test("出題: 復習が先、新しい手順は1本まで", () => {
  const prog = {};
  const s1 = buildJosekiSession(lines, prog, 100, 3);
  assert.equal(s1.length, 1);
  assert.equal(s1[0], lines[0].id);
  prog[lines[0].id] = { box: 1, due: 100, correct: 0, wrong: 1 };
  const s2 = buildJosekiSession(lines, prog, 100, 3);
  assert.equal(s2[0], lines[0].id);
  if (lines.length > 1) assert.equal(s2[1], lines[1].id);
});

// ---- CPU対局の練習モード ----
import { josekiDeviation, bookMove, linesFollowing, deviationText } from "../docs/js/game/joseki.js";
import { parseSfen, legalMoves, makeMove } from "../docs/js/engine/shogi.js";
import { START_SFEN } from "../docs/js/engine/kif.js";

const kumi1 = lines.find((l) => l.id === "kumi-1");

test("練習モード: 定跡どおりなら外れなし、指し終えたら end", () => {
  assert.equal(josekiDeviation(lines, kumi1.moves.slice(0, 6)).status, "in");
  const all = josekiDeviation(lines, kumi1.moves);
  assert.ok(all.status === "in" || all.status === "end");
  assert.equal(josekiDeviation(lines, []).status, "in");
});

test("練習モード: 自分（後手）が外れた最初の手を拾う", () => {
  // 4手目に△４四歩ではなく別の合法手を指す
  let pos = parseSfen(START_SFEN);
  const head = kumi1.moves.slice(0, 3);
  for (const m of head) pos = makeMove(pos, m);
  const off = legalMoves(pos).find((m) => !lines.some((l) => l.moves.length > 3 && sameMove(l.moves[3], m)));
  const dev = josekiDeviation(lines, [...head, off, kumi1.moves[4]]);
  assert.equal(dev.status, "me");
  assert.equal(dev.ply, 4);
  assert.deepEqual(dev.expected, ["△４四歩"]);
  assert.equal(deviationText(dev), "4手目で定跡を外れました（定跡: △４四歩）");
  // 外れた局面は自分の手番。ドリルはここ（ply - 1 手まで並べた局面）から始められる
  assert.equal((dev.ply - 1) % 2, 1);
  assert.ok(linesFollowing(lines, head).some((l) => l.id === dev.lineId));
});

test("練習モード: 相手が外れたら自分の外れは記録しない", () => {
  let pos = parseSfen(START_SFEN);
  const off = legalMoves(pos).find((m) => !lines.some((l) => sameMove(l.moves[0], m)));
  const dev = josekiDeviation(lines, [off]);
  assert.equal(dev.status, "cpu");
  assert.equal(deviationText(dev), null);
});

test("練習モード: 自分の手で定跡が分かれる局面では候補を全部挙げ、文言は「など」", () => {
  // 後手の手で手順が分かれるところを探し、そこで定跡にない手を指したことにする
  let found = null;
  for (const l of lines) {
    for (let i = 1; i < l.moves.length && !found; i += 2) {
      const live = linesFollowing(lines, l.moves.slice(0, i)).filter((x) => x.moves.length > i);
      const kifs = new Set(live.map((x) => x.kif[i]));
      if (kifs.size > 1) found = { prefix: l.moves.slice(0, i), kifs };
    }
  }
  assert.ok(found, "後手の手で分かれる手順がある");
  let pos = parseSfen(START_SFEN);
  for (const m of found.prefix) pos = makeMove(pos, m);
  const off = legalMoves(pos).find((m) => !linesFollowing(lines, [...found.prefix, m]).length);
  const dev = josekiDeviation(lines, [...found.prefix, off]);
  assert.equal(dev.status, "me");
  assert.deepEqual(new Set(dev.expected), found.kifs);
  assert.match(deviationText(dev), /^\d+手目で定跡を外れました（定跡: \S+ など）$/);
});

test("練習モード: CPUの定跡の手は、どれかの手順の次の手", () => {
  const seq = [];
  for (let i = 0; i < 40; i++) {
    const m = bookMove(lines, seq, () => (i * 0.37) % 1);
    if (!m) break;
    assert.ok(linesFollowing(lines, [...seq, m]).length > 0, `${i + 1}手目`);
    seq.push(m);
  }
  assert.ok(seq.length >= 14);
  assert.equal(bookMove(lines, [{ from: 0, to: 0 }]), null); // 定跡にない手のあとはエンジンに任せる
});

test("side・base: 章ごとに持ち、各手順に付く（今ある章はすべて後手・基準は kumi-1）", () => {
  for (const ch of data.chapters) {
    assert.equal(ch.side, "gote", ch.title);
    assert.equal(ch.base, "kumi-1", ch.title);
  }
  for (const l of lines) {
    assert.equal(l.side, "gote");
    assert.equal(l.base, "kumi-1");
  }
  assert.ok(lines.some((l) => l.id === lines[0].base));
});

test("flattenLines: side・base を省いた章は、後手・章の最初の手順になる", () => {
  const ls = flattenLines({ chapters: [{ key: "x", title: "x", lines: [{ id: "x-1", moves: [], kif: [] }, { id: "x-2", moves: [], kif: [] }] }] });
  assert.deepEqual(ls.map((l) => [l.side, l.base]), [["gote", "x-1"], ["gote", "x-1"]]);
});

test("drillStart: 先手の手順は自分（先手）の偶数手目から始める", () => {
  const mk = (id, side, kif) => ({ id, side, kif, moves: kif });
  const base = mk("b", "sente", ["a", "b", "c", "d", "e", "f", "g", "h", "i"]);
  const line = mk("l", "sente", ["a", "b", "c", "d", "e", "f", "g", "X", "Y"]); // 7手目（0始まりで7）で分かれる
  assert.equal(drillStart(line, base) % 2, 0); // 7-4=3 → 先手の手に合わせて2
  assert.equal(drillStart(line, base), 2);
  assert.equal(drillStart({ ...line, side: "gote" }, base), 3); // 後手なら奇数のまま
});
