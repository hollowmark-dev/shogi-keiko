import { test } from "node:test";
import assert from "node:assert/strict";
import { graphGeom, graphTicks } from "../docs/js/game/graph-geom.js";

test("グラフの目盛り: 右端で切れる数字は右端に揃える", () => {
  const g = graphGeom(260, 161);
  const t = graphTicks(g);
  assert.deepEqual(t.map((x) => x.p), [0, 40, 80, 120, 160]);
  const last = t[t.length - 1];
  assert.equal(last.anchor, "end");
  assert.ok(last.x <= g.GW);
  assert.equal(t[0].anchor, "middle");
});

test("グラフの目盛り: 切れない所は中央揃えのまま・どの目盛りも幅の中に収まる", () => {
  for (const [w, n] of [[340, 60], [340, 165], [600, 120], [260, 200], [1000, 81]]) {
    const g = graphGeom(w, n);
    for (const k of graphTicks(g)) {
      const half = String(k.p).length * 3.7 + 2;
      const right = k.anchor === "end" ? k.x : k.x + half;
      assert.ok(right <= g.GW, `${w}/${n}/${k.p}`);
    }
  }
  assert.ok(graphTicks(graphGeom(340, 60)).every((k) => k.anchor === "middle"));
});

test("グラフの寸法: 評価値 0 は縦の真ん中・±1 は上下の端", () => {
  const g = graphGeom(340, 100);
  assert.equal(g.gy(1), g.GT);
  assert.equal(g.gy(-1), g.GH - g.GB);
  assert.equal(g.gx(0), g.GL);
  assert.equal(g.gx(100), g.GW - g.GR);
});
