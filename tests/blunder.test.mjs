// 悪手の理由（game/blunder.js）のテスト。局面は実際の合法手で組み立て、評価値は手で与える
import { test } from "node:test";
import assert from "node:assert/strict";
import { START_SFEN } from "../docs/js/engine/kif.js";
import { parseSfen, makeMove } from "../docs/js/engine/shogi.js";
import { usiToMove } from "../docs/js/engine/usi.js";
import { MATE_SCORE } from "../docs/js/engine/usi-session.js";
import { explainBlunder, pvLine, hintText, mateIn } from "../docs/js/game/blunder.js";

// 開始局面から usi の手を順に指した局面と、最後の手の移動先
function after(usis) {
  let pos = parseSfen(START_SFEN), prevTo = -1;
  for (const u of usis) {
    const m = usiToMove(pos, u);
    assert.ok(m && typeof m === "object", u);
    pos = makeMove(pos, m);
    prevTo = m.to;
  }
  return { pos, prevTo };
}

test("mateIn: 評価値から詰みの手数を戻す", () => {
  assert.equal(mateIn(MATE_SCORE - 5), 5);
  assert.equal(mateIn(MATE_SCORE - 999), 999);
  assert.equal(mateIn(1200), null);
  assert.equal(mateIn(-(MATE_SCORE - 3)), null); // 自分が詰まされる側の値は「詰み逃し」ではない
  assert.equal(mateIn(null), null);
});

test("詰み逃し: 指す前に自分の詰みがあって、別の手を指した", () => {
  const { pos } = after([]);
  const r = explainBlunder({ pos, played: "7g7f", before: { score: MATE_SCORE - 5, best: "2g2f" }, after: { score: 100 } });
  assert.deepEqual(r, { kind: "mate-missed", reason: "ここで5手詰がありました" });
  // 最善手そのものを指したなら詰み逃しではない
  const same = explainBlunder({ pos, played: "2g2f", before: { score: MATE_SCORE - 5, best: "2g2f" }, after: { score: 0, pv: ["8c8d"] } });
  assert.equal(same.kind, "other");
});

test("詰まされる形: 指した後の局面で相手に詰みがある（pv が無くても出る）", () => {
  const { pos } = after([]);
  const r = explainBlunder({ pos, played: "7g7f", before: { score: 0, best: "2g2f" }, after: { score: MATE_SCORE - 3 } });
  assert.deepEqual(r, { kind: "mated", reason: "この手で、相手に3手で詰まされる形になりました" });
});

test("駒損: 相手の狙いが大駒を取る手", () => {
  // 7六歩 3四歩のあと、8八の角で2二に成り込み、2二の角（馬）を3一の銀に取られる形
  const { pos } = after(["7g7f", "3c3d"]);
  const r = explainBlunder({ pos, played: "8h2b+", before: { score: 0, best: "2g2f" }, after: { score: 600, pv: ["3a2b", "B*4e"] }, prevTo: -1 });
  assert.deepEqual(r, { kind: "material", reason: "この手のあと、△同銀 で大駒の馬を取られます" });
});

test("歩を取られるだけなら駒損とは書かず、相手の狙いとして出す", () => {
  const { pos, prevTo } = after(["2g2f", "8c8d", "2f2e", "8d8e"]);
  const r = explainBlunder({ pos, played: "2e2d", before: { score: 0, best: "7g7f" }, after: { score: 300, pv: ["2c2d"] }, prevTo });
  assert.deepEqual(r, { kind: "other", reason: "相手の狙いは △同歩 です" });
});

test("それ以外: 相手の狙いの手を日本語で。pv が無ければ理由は出さない", () => {
  const { pos } = after([]);
  const r = explainBlunder({ pos, played: "7g7f", before: { score: 0, best: "2g2f" }, after: { score: 300, pv: ["8c8d", "7f7e"] } });
  assert.deepEqual(r, { kind: "other", reason: "相手の狙いは △８四歩 です" });
  assert.equal(explainBlunder({ pos, played: "7g7f", before: { score: 0, best: "2g2f" }, after: { score: 300 } }), null);
  assert.equal(explainBlunder({ pos, played: "7g7f", before: { score: 0, best: "2g2f" }, after: undefined }), null);
});

test("pvLine: 日本語表記で順に進め、合法でない手で打ち切る", () => {
  const { pos } = after(["7g7f", "3c3d"]);
  const line = pvLine(pos, ["8h2b+", "3a2b", "B*4e"]);
  assert.deepEqual(line.map((s) => s.text), ["▲２二角成", "△同銀", "▲４五角打"]);
  assert.equal(line[2].pos.turn, 1);
  assert.equal(pvLine(pos, ["8h2b+", "zz", "3a2b"]).length, 1);
  assert.deepEqual(pvLine(pos, undefined), []);
});

test("hintText: 1回目は駒の種類、2回目は移動元（打つなら筋）", () => {
  const { pos } = after(["7g7f", "3c3d"]);
  assert.equal(hintText(pos, "8h2b+", 1), "角を動かす");
  assert.equal(hintText(pos, "8h2b+", 2), "動かす駒は８八にいます");
  const { pos: p2 } = after(["7g7f", "3c3d", "8h2b+", "3a2b"]);
  assert.equal(hintText(p2, "B*4e", 1), "持ち駒の角を打つ");
  assert.equal(hintText(p2, "B*4e", 2), "打つ先は４筋");
  assert.equal(hintText(pos, "zz", 1), null);
});
