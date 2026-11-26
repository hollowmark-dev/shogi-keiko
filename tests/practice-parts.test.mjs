import { test } from "node:test";
import assert from "node:assert/strict";
import { progressBar, kifuInline, question, endScreen } from "../docs/js/ui/practice-parts.js";

test("進み具合の線: 0〜100% に収める", () => {
  assert.match(progressBar(1, 4), /width:25%/);
  assert.match(progressBar(9, 4), /width:100%/);
  assert.match(progressBar(0, 0), /width:0%/);
});

test("文の中の棋譜は明朝の .t-kifu で包み、半角の数字にそろえる", () => {
  const h = kifuInline("相手の狙いは △８五桂 です。▲同銀引と △4四歩で止める");
  assert.match(h, /<span class="t-kifu nb">△8五桂<\/span> です/);
  assert.match(h, /▲同銀引<\/span>と/);
  assert.match(h, /△4四歩<\/span>で止める/);
  assert.match(kifuInline("<b>▲３三角成</b>"), /&lt;b&gt;<span class="t-kifu nb">▲3三角成<\/span>&lt;\/b&gt;/);
});

test("問題文は注記と問いの2行。HTML は escape される", () => {
  const h = question("11月22日の対局・81手目", "いちばん良い手は？<b>");
  assert.match(h, /t-note/);
  assert.match(h, /&lt;b&gt;/);
});

test("結果画面: 数字と○×の行", () => {
  const h = endScreen({ kicker: "おわり", ok: 2, n: 3, unit: "問 正解", note: "", rows: [{ ok: true, html: "a" }, { ok: false, html: "b" }] });
  assert.match(h, /2 \/ 3/);
  assert.equal((h.match(/dr-res /g) || []).length, 2);
  assert.match(h, /○/);
  assert.match(h, /×/);
});
