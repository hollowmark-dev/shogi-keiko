// 将棋ウォーズ取り込み: 記録の組み立て・重複判定・名前の比較のテスト
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLine, START_SFEN } from "../docs/js/engine/kif.js";
import { SENTE, GOTE } from "../docs/js/engine/shogi.js";
import { normalizeName, sameName, pickMe, resultFor, importKey, findDuplicate, buildRecord } from "../docs/js/game/wars.js";
import { gameToKif, resultText, opponentLabel, REASON_LABEL } from "../docs/js/game/kifu.js";

const moves = parseLine(["▲7六歩", "△3四歩", "▲2六歩"]).map((x) => x.move);
const parsed = { startSfen: START_SFEN, moves, players: { sente: "taro 3級", gote: "hanako 2級" },
  startedAt: "2026-10-20T12:00:00.000Z", event: "10分切れ負け", winner: SENTE, reason: "timeout" };

test("名前の比較は段級位を外す", () => {
  assert.equal(normalizeName("taro 3級"), "taro");
  assert.equal(normalizeName("Taro　初段"), "taro");
  assert.equal(normalizeName("taro(２級)"), "taro");
  assert.ok(sameName("taro 3級", "taro 2級"));
  assert.ok(sameName("taro", "taro 3級"));
  assert.ok(!sameName("taro", "hanako"));
  assert.ok(!sameName("", ""));
});

test("pickMe: 一致する側。決められなければ null", () => {
  assert.equal(pickMe(parsed.players, "taro"), SENTE);
  assert.equal(pickMe(parsed.players, "Hanako 5級"), GOTE);
  assert.equal(pickMe(parsed.players, ""), null);
  assert.equal(pickMe(parsed.players, "jiro"), null);
  assert.equal(pickMe({ sente: "a 3級", gote: "a 2級" }, "a"), null);
});

test("resultFor: me と winner から win/lose/draw", () => {
  assert.equal(resultFor(SENTE, SENTE), "win");
  assert.equal(resultFor(GOTE, SENTE), "lose");
  assert.equal(resultFor(GOTE, GOTE), "win");
  assert.equal(resultFor(SENTE, null), "draw");
});

test("buildRecord: CPU戦と同じ項目＋ウォーズ用の項目", () => {
  const rec = buildRecord(parsed, GOTE, { id: "x1" });
  assert.equal(rec.id, "x1");
  assert.equal(rec.startedAt, parsed.startedAt);
  assert.equal(rec.me, GOTE);
  assert.equal(rec.result, "lose");
  assert.equal(rec.reason, "timeout");
  assert.equal(rec.level, null);
  assert.equal(rec.source, "wars");
  assert.deepEqual(rec.players, parsed.players);
  assert.equal(rec.event, "10分切れ負け");
  assert.equal(rec.moves.length, 3);
  const now = new Date(2026, 0, 1);
  assert.equal(buildRecord({ ...parsed, startedAt: null }, SENTE, { now }).startedAt, now.toISOString());
  assert.equal(buildRecord({ ...parsed, winner: null }, SENTE).result, "draw");
});

test("重複判定: 開始局面・手・日時が同じなら取り込み済み", () => {
  const rec = buildRecord(parsed, SENTE);
  assert.equal(findDuplicate([rec], parsed), rec);
  assert.equal(findDuplicate([rec], { ...parsed, startedAt: "2026-10-21T00:00:00.000Z" }), null);
  assert.equal(findDuplicate([rec], { ...parsed, moves: moves.slice(0, 2) }), null);
  assert.equal(findDuplicate([{ ...rec, source: undefined }], parsed), null);
  assert.notEqual(importKey(parsed), importKey({ ...parsed, startSfen: "x" }));
});

test("表示: 理由ラベル・相手の表記・KIFの名前", () => {
  const rec = buildRecord(parsed, SENTE, { id: "x2" });
  assert.equal(REASON_LABEL.timeout, "時間切れ");
  assert.equal(opponentLabel(rec), "将棋ウォーズ・相手 hanako 2級");
  assert.equal(resultText(rec), "時間切れであなたの勝ち");
  const kif = gameToKif(rec).split("\n");
  assert.equal(kif[3], "先手：taro 3級");
  assert.equal(kif[4], "後手：hanako 2級");
  assert.equal(opponentLabel({ level: 3 }), "レベル3");
});

import { needsResult } from "../docs/js/game/wars.js";
import { newId } from "../docs/js/game/storage.js";

test("結果が分からない棋譜: 終局の記載なしだけが選択対象。千日手・持将棋は引き分けのまま", () => {
  assert.ok(needsResult({ winner: null, reason: "unknown" }));
  assert.ok(needsResult({ winner: null }));
  assert.ok(!needsResult({ winner: null, reason: "repetition" }));
  assert.ok(!needsResult({ winner: null, reason: "impasse" }));
  assert.ok(!needsResult({ winner: SENTE, reason: "resign" }));
  assert.equal(buildRecord({ ...parsed, winner: null, reason: "unknown" }, SENTE, { result: "lose" }).result, "lose");
  assert.equal(buildRecord({ ...parsed, winner: null, reason: "repetition" }, SENTE).result, "draw");
});

test("重複判定: 日時なしは名前と棋戦も見る。旧版で保存した日時なしの記録とも突き合わせる", () => {
  const nodate = { ...parsed, startedAt: null };
  const rec = buildRecord(nodate, SENTE);
  assert.equal(findDuplicate([rec], nodate), rec);
  assert.equal(findDuplicate([rec], { ...nodate, players: { sente: "x", gote: "hanako 2級" } }), null);
  assert.equal(findDuplicate([rec], { ...nodate, event: "3分" }), null);
  // 旧版の importKey（日時なしは 3つ組）で保存された記録
  const legacyKey = [nodate.startSfen, importKey(nodate).split("|")[1], ""].join("|");
  const old = { ...rec, importKey: legacyKey };
  assert.equal(findDuplicate([old], nodate), old);
  assert.equal(findDuplicate([old], { ...nodate, players: { sente: "x", gote: "y" } }), null);
  // 日時ありは今までのキーのまま
  assert.equal(importKey(parsed).split("|").length, 3);
});

test("newId / buildRecord: id が衝突しにくい", () => {
  const ids = new Set(Array.from({ length: 200 }, () => buildRecord(parsed, SENTE, { now: new Date(0) }).id));
  assert.equal(ids.size, 200);
  assert.equal(typeof newId(), "string");
});
