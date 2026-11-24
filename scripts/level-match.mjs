// 段階どうしを対局させて「段階が上がるほど強い」はしごになっているか確かめる
// 使い方: node scripts/level-match.mjs <levelA> <levelB> <games>
import { createNodeSession } from "./engine-node.mjs";
import { levelOf, pickLine } from "../docs/js/engine/strength.js";
import { moveToUsi, usiToMove, positionCommand } from "../docs/js/engine/usi.js";
import { parseSfen, makeMove, legalMoves, inCheck, toSfen, SENTE } from "../docs/js/engine/shogi.js";
import { START_SFEN } from "../docs/js/engine/kif.js";

const [la, lb, games = 10] = process.argv.slice(2).map(Number);
if (!la || !lb) { console.log("usage: node scripts/level-match.mjs <levelA> <levelB> <games>"); process.exit(1); }
const MAX_PLIES = 256;

const s = await createNodeSession();

// 1局。levels[0]=先手の段階, levels[1]=後手の段階 → { winner: 0|1|null, reason, moves, plies, secs: [先手, 後手], n: [..] }
async function play(levels) {
  let pos = parseSfen(START_SFEN);
  const moves = [], seen = new Map(), checks = [];
  const secs = [0, 0], cnt = [0, 0];
  const key = (p) => toSfen(p);
  seen.set(key(pos), [0]);
  s.send("usinewgame");
  while (true) {
    const side = pos.turn === SENTE ? 0 : 1;
    if (legalMoves(pos).length === 0) return { winner: side ^ 1, reason: "詰み", moves, plies: moves.length, secs, cnt };
    if (moves.length >= MAX_PLIES) return { winner: null, reason: "256手", moves, plies: moves.length, secs, cnt };
    const cfg = levelOf(levels[side]);
    s.setOption("MultiPV", cfg.multipv);
    const t0 = Date.now();
    const r = await s.search(positionCommand(START_SFEN, moves), `go nodes ${cfg.nodes}`);
    secs[side] += (Date.now() - t0) / 1000; cnt[side]++;
    const line = pickLine(r.lines, levels[side]);
    const usi = line ? line.pv[0] : r.bestmove;
    const m = usi && usiToMove(pos, usi);
    if (!m || typeof m === "string") {
      // 投了・不正手: 手番側の負け
      return { winner: side ^ 1, reason: "投了/不正:" + usi, moves, plies: moves.length, secs, cnt };
    }
    moves.push(moveToUsi(m));
    pos = makeMove(pos, m);
    checks.push(inCheck(pos, pos.turn));
    const k = key(pos), list = seen.get(k) ?? [];
    list.push(moves.length);
    seen.set(k, list);
    if (list.length >= 4) {
      // 繰り返しの間の各側の手がすべて王手なら、その側の負け
      const from = list[0];
      const perp = [true, true];
      for (let i = from; i < moves.length; i++) {
        const mover = (i % 2); // i手目(0始まり)を指した側 0=先手
        if (!checks[i]) perp[mover] = false;
      }
      if (perp[0] !== perp[1]) return { winner: perp[0] ? 1 : 0, reason: "連続王手の千日手", moves, plies: moves.length, secs, cnt };
      return { winner: null, reason: "千日手", moves, plies: moves.length, secs, cnt };
    }
  }
}

let w = 0, l = 0, d = 0;
const tot = { [la]: [0, 0], [lb]: [0, 0] };
for (let g = 0; g < games; g++) {
  const aSente = g % 2 === 0;
  const levels = aSente ? [la, lb] : [lb, la];
  const r = await play(levels);
  const aSide = aSente ? 0 : 1;
  const res = r.winner == null ? "分" : r.winner === aSide ? "A勝" : "A負";
  if (res === "A勝") w++; else if (res === "A負") l++; else d++;
  const a = aSente ? 0 : 1, b = a ^ 1;
  tot[la][0] += r.secs[a]; tot[la][1] += r.cnt[a];
  tot[lb][0] += r.secs[b]; tot[lb][1] += r.cnt[b];
  console.log(`L${la}v${lb} game ${g + 1}/${games} A=${aSente ? "先" : "後"} ${r.plies}手 ${res}(${r.reason}) ` +
    `${r.secs[0].toFixed(0)}s/${r.secs[1].toFixed(0)}s`);
  console.log(`  KIF ${r.moves.join(" ")}`);
}
console.log(`RESULT L${la}(A) vs L${lb}(B): A ${w}勝 ${l}敗 ${d}分 / ${games}局`);
for (const L of new Set([la, lb])) console.log(`  L${L} 平均 ${(tot[L][0] / Math.max(1, tot[L][1])).toFixed(2)} 秒/手 (${tot[L][1]}手)`);
s.terminate();
process.exit(0);
