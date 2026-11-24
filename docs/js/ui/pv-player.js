// 読み筋の再生。0.7秒ごとに1手ずつ進め、止める・元に戻すができる。画面ごとに1つ作って使う
// isAlive(): 画面がまだ生きているか。false になったらタイマーは何もせず止まる
// onTick(): 1手進むたびに呼ばれる（描き直し用）
import { lastOf } from "./board.js";

export const PV_INTERVAL_MS = 700;

// player.start(meta, base, steps) … meta は呼び出し側の自由な情報（kind・見出しなど）、steps は pvLine の結果
// player.view() … 再生中でなければ null。{ meta, pos, last, shown, running }
export function createPvPlayer({ isAlive, onTick, interval = PV_INTERVAL_MS }) {
  let cur = null; // { meta, base, steps, i, timer }

  function halt() {
    if (cur?.timer) { clearInterval(cur.timer); cur.timer = null; }
  }

  return {
    // 止める。clear なら再生そのものをやめて盤を元に戻す
    stop(clear = false) { halt(); if (clear) cur = null; },
    active: () => !!cur,
    start(meta, base, steps) {
      if (!steps.length) return false;
      halt();
      const me = { meta, base, steps, i: 0, timer: null };
      me.timer = setInterval(() => {
        if (cur !== me || !isAlive()) { clearInterval(me.timer); me.timer = null; return; }
        me.i++;
        if (me.i >= me.steps.length) { clearInterval(me.timer); me.timer = null; }
        onTick();
      }, interval);
      cur = me;
      onTick();
      return true;
    },
    // meta.last0: 1手も進めていないときに盤に示す直前の手（無ければ示さない）
    view() {
      if (!cur) return null;
      const shown = cur.steps.slice(0, cur.i);
      const lastStep = shown[shown.length - 1];
      return {
        meta: cur.meta, shown, running: !!cur.timer,
        pos: lastStep ? lastStep.pos : cur.base,
        last: lastStep ? lastOf(lastStep.move) : cur.meta?.last0 ?? null,
      };
    },
  };
}
