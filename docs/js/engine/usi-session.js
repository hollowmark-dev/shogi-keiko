// USIエンジン（やねうら王WASM）との対話。ブラウザでもNode.jsでも同じものを使う
// mod: { postMessage(cmd), addMessageListener(fn), removeMessageListener(fn), terminate() }
import { parseInfo, parseBestMove } from "./usi.js";

// エンジン内部の詰みの点数を評価値に直すときの基準（詰みまでの手数が短いほど大きい）
export const MATE_SCORE = 30000;
// mate 0（-0 を含む）は「すでに詰まされている」ので負け扱い
export const scoreOf = (line) =>
  line.mate == null ? line.scoreCp : (line.mate > 0 ? 1 : -1) * (MATE_SCORE - Math.min(Math.abs(line.mate), 999));

// stop() や古い呼び出しで探索を取りやめたときの reject 用。呼び出し側は isStopped で見分ける
export class StoppedError extends Error {
  constructor(msg = "stopped") { super(msg); this.name = "StoppedError"; }
}
export const isStopped = (e) => e?.name === "StoppedError";

// 探索の上限時間（ms）。ノード数に応じて延ばす: max(15秒, nodes/20000 秒 ×3)
export function searchTimeoutMs(goCmd) {
  const n = Number(/\bnodes\s+(\d+)/.exec(goCmd)?.[1]) || 0;
  return Math.max(15000, (n / 20000) * 3 * 1000);
}

export class UsiSession {
  constructor(mod) {
    this.mod = mod;
    this.waiters = [];
    this.queue = Promise.resolve(); // search を1つずつ流す列
    this.active = false; // 探索の実行中か
    this.stopSent = false; // いまの（または直前の）探索に stop を送ったか。送った探索の結果は途中打ち切りなので、呼び出し側が捨てる
    this.stale = 0; // 諦めた探索の bestmove がこれから届く数（次の探索の待ちを解決させない）
    this.threads = 1; // いまエンジンに設定してあるスレッド数（threads.js が切り替える）
    this.onLine = null; // デバッグ用に生の出力を見たいとき
    this.listener = (line) => {
      if (this.onLine) this.onLine(line);
      if (this.stale > 0 && line.startsWith("bestmove")) { this.stale--; return; }
      // 待っている順に1つだけ解決する（止めた探索の bestmove が、次の探索の待ちを解決しないように）
      const i = this.waiters.findIndex((w) => line.startsWith(w.prefix));
      if (i >= 0) {
        const w = this.waiters.splice(i, 1)[0];
        clearTimeout(w.timer);
        w.resolve(line);
      }
      if (this.collect) this.collect(line);
    };
    mod.addMessageListener(this.listener);
  }

  send(cmd) { this.mod.postMessage(cmd); }

  // cmd を送り（空なら送らず待つだけ）、prefix で始まる行を待つ。timeoutMs を過ぎたら reject
  wait(cmd, prefix, timeoutMs = 60000) {
    return new Promise((resolve, reject) => {
      const w = { prefix, resolve, reject };
      w.timer = setTimeout(() => {
        const i = this.waiters.indexOf(w);
        if (i >= 0) this.waiters.splice(i, 1);
        reject(new Error(`エンジンの応答がありません（${prefix}）`));
      }, timeoutMs);
      this.waiters.push(w);
      if (cmd) this.send(cmd);
    });
  }

  // options: { name: value }
  async init(options = {}) {
    await this.wait("usi", "usiok");
    for (const [k, v] of Object.entries(options)) this.send(`setoption name ${k} value ${v}`);
    await this.wait("isready", "readyok");
    if (options.Threads != null) this.threads = Number(options.Threads) || 1;
  }

  // 設定の反映を待つ（Threads など、変更に準備が要るオプションの後）
  async ready() { await this.wait("isready", "readyok"); }

  setOption(name, value) { this.send(`setoption name ${name} value ${value}`); }

  // fn を1つずつ順に実行する（前のが失敗しても次は走る）
  runExclusive(fn) {
    const p = this.queue.then(fn);
    this.queue = p.catch(() => {});
    return p;
  }

  // 探索して、候補手（multipv順）と最善手を返す。呼び出しが重なっても1つずつ実行される
  // → { bestmove, lines: [{ multipv, depth, scoreCp, mate, score, pv }],
  //      stopped /* この探索の間に stop を送った（途中打ち切りの結果。使わない） */,
  //      depth /* lines の深さ */, nodes /* 読んだノード数（info の最大） */ }
  // opts: { cancelled?: () => boolean  実行が始まる前に true なら探索せず StoppedError で reject,
  //         timeoutMs?, graceMs?  上限時間と、stop を送ってから待つ時間 }
  search(positionCmd, goCmd, opts = {}) {
    return this.runExclusive(() => this._search(positionCmd, goCmd, opts));
  }

  // 候補は「全部の候補が出そろった最も深い深さ」のものを使う。
  // 探索の打ち切りが深さの途中だと、2番目以降の候補が1つ浅い深さのまま残るため
  async _search(positionCmd, goCmd, { cancelled, timeoutMs = searchTimeoutMs(goCmd), graceMs = 3000 } = {}) {
    if (cancelled?.()) throw new StoppedError();
    const byDepth = new Map(); // depth -> Map(multipv -> info)
    let maxNodes = 0;
    const collect = (line) => {
      const info = parseInfo(line);
      if (!info || !info.pv.length || info.depth == null) return;
      if (info.nodes != null && info.nodes > maxNodes) maxNodes = info.nodes;
      if (!byDepth.has(info.depth)) byDepth.set(info.depth, new Map());
      byDepth.get(info.depth).set(info.multipv, info);
    };
    this.collect = collect;
    this.active = true;
    this.stopSent = false;
    let last;
    try {
      this.send(positionCmd);
      try {
        last = await this.wait(goCmd, "bestmove", timeoutMs);
      } catch (e) {
        // 時間切れ: stop を送って少し待ち、それでも返らなければ諦める
        const grace = this.wait("", "bestmove", graceMs); // 先に待ちを置いてから stop を送る
        this.stopSent = true;
        this.send("stop");
        try {
          last = await grace;
        } catch {
          this.stale++;
          throw e;
        }
      }
    } finally {
      this.active = false;
      if (this.collect === collect) this.collect = null;
    }
    const bestmove = parseBestMove(last)?.move ?? null;
    const full = Math.max(0, ...[...byDepth.values()].map((m) => m.size));
    const depths = [...byDepth.keys()].filter((d) => byDepth.get(d).size === full).sort((a, b) => b - a);
    // 投了のときは、mate -0 の行が score 0 として残るので候補を捨てる
    const lines = depths.length && bestmove !== "resign"
      ? [...byDepth.get(depths[0]).values()].sort((a, b) => a.multipv - b.multipv).map((l) => ({ ...l, score: scoreOf(l) }))
      : [];
    return { bestmove, lines, stopped: this.stopSent, depth: depths.length ? depths[0] : 0, nodes: maxNodes };
  }

  // 探索の実行中だけ stop を送る（送った探索の結果には stopped が付く）
  stop() { if (this.active) { this.stopSent = true; this.send("stop"); } }

  terminate() {
    this.mod.removeMessageListener?.(this.listener);
    for (const w of this.waiters.splice(0)) {
      clearTimeout(w.timer);
      w.reject(new Error("エンジンを終了しました"));
    }
    this.mod.terminate();
  }
}
