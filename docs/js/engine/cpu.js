// CPU 対局相手。やねうら王WASMの候補手から、強さ（strength.js）に応じて手を選ぶ。
//
// createCpu() -> cpu
//   cpu.init(onProgress?: (text) => void): Promise<void>   エンジンの読み込み
//   cpu.bestMove(startSfen, moves /* 内部形式の手の配列 */, { level }): Promise<{ move: Move|null, resign: boolean, declare: boolean }>
//     resign: CPU の投了 / declare: 入玉宣言勝ち（CPU の勝ち）/ 3つとも空なら手を読めなかった異常
//   cpu.stop(): void      思考の中断（自分の bestMove は StoppedError で reject される。isStopped で判別）
//   cpu.dispose(): void
//
// エンジンは SharedArrayBuffer が必要。GitHub Pages ではヘッダを付けられないので、
// index.html で読む coi-serviceworker.js がページを crossOriginIsolated にする（初回だけ自動で再読み込みが入る）
import { UsiSession, StoppedError } from "./usi-session.js";
import { positionCommand, usiToMove, moveToUsi } from "./usi.js";
import { levelOf, pickLine } from "./strength.js";
import { parseSfen, makeMove } from "./shogi.js";
import { ensureThreads, CPU_THREADS } from "./threads.js";

const SCRIPT = "vendor/yaneuraou/yaneuraou.k-p.js";
let modulePromise = null; // エンジンは1つだけ作って使い回す（読み込みに数秒かかるため）
let running = Promise.resolve(); // 複数手順（setOption → search）を1つずつ。search 自体の直列化は UsiSession が持つ

function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (window.YaneuraOu_K_P) { resolve(); return; }
    const el = document.createElement("script");
    el.src = src;
    el.onload = () => resolve();
    el.onerror = () => reject(new Error("エンジンのファイルを読み込めませんでした。"));
    document.head.appendChild(el);
  });
}

export function engineSupported() {
  return typeof SharedArrayBuffer !== "undefined" && window.crossOriginIsolated === true;
}

// エンジンを使う処理は必ずこれを通して1つずつ実行する（CPUの思考と解析が同じエンジンを使うため）
export function runExclusive(fn) {
  const p = running.then(fn);
  running = p.catch(() => {});
  return p;
}

// 読み込み済みのエンジン（UsiSession）を返す。初回だけ読み込む
export function getSession(onProgress) {
  if (!modulePromise) modulePromise = loadSession(onProgress).catch((e) => { modulePromise = null; throw e; });
  return modulePromise;
}

async function loadSession(onProgress) {
  if (!engineSupported()) {
    throw new Error("このブラウザではCPUのエンジンを動かせません。ページを再読み込みしても直らない場合は、PCかAndroidのChromeで開いてください。");
  }
  onProgress?.("エンジンを読み込んでいます…");
  await loadScript(SCRIPT);
  const mod = await window.YaneuraOu_K_P();
  const session = new UsiSession(mod);
  onProgress?.("エンジンの準備をしています…");
  // スマホでも動くよう置換表は小さめ。定跡はアプリ側で持たない（序盤も候補から選ぶ）
  await session.init({ USI_Hash: 64, PvInterval: 0, USI_OwnBook: "false", Threads: CPU_THREADS });
  return session;
}

// エンジンの bestmove と選んだ候補から、CPU の結果を決める（純粋関数）
// line: pickLine の結果（無ければ null）。→ { move, resign, declare }
export function judgeBest(pos, bestmove, line) {
  if (bestmove === "resign") return { move: null, resign: true, declare: false };
  if (bestmove === "win") return { move: null, resign: false, declare: true };
  const move = usiToMove(pos, line ? line.pv[0] : bestmove);
  if (!move || typeof move === "string") return { move: null, resign: false, declare: false };
  return { move, resign: false, declare: false };
}

export function createCpu() {
  let session = null;
  let seq = 0; // bestMove ごとのトークン。stop() で進めると、それ以前の呼び出しは古い扱いになる
  let myRunning = false; // 自分の探索がエンジンで実行中か（他の画面の探索に stop を送らないため）
  return {
    async init(onProgress) {
      session = await getSession(onProgress);
      session.send("usinewgame");
    },

    async bestMove(startSfen, moves, { level }) {
      if (myRunning) session.stop(); // 前の呼び出しが残っていたら止める
      const my = ++seq;
      const cancelled = () => my !== seq;
      const cfg = levelOf(level);
      let pos = parseSfen(startSfen);
      for (const m of moves) pos = makeMove(pos, m);
      const t0 = Date.now();
      const r = await runExclusive(async () => {
        if (cancelled()) throw new StoppedError(); // 順番待ちの間に止められた
        await ensureThreads(session, CPU_THREADS); // 解析のあとなら1スレッドに戻す（強さの段階は1スレッドで合わせてある）
        if (cancelled()) throw new StoppedError();
        myRunning = true;
        session.setOption("MultiPV", cfg.multipv);
        return session.search(positionCommand(startSfen, moves.map(moveToUsi)), `go nodes ${cfg.nodes}`, { cancelled })
          .finally(() => { myRunning = false; });
      });
      if (cancelled()) throw new StoppedError();
      // 速すぎると指された感じがしないので、少しだけ間を置く
      const wait = 400 - (Date.now() - t0);
      if (wait > 0) await new Promise((res) => setTimeout(res, wait));
      if (cancelled()) throw new StoppedError();
      // CPUは投了しない（最後まで指して、寄せの練習になるように）が、エンジンが返したときはそのまま伝える
      const ended = r.bestmove === "resign" || r.bestmove === "win";
      const res = judgeBest(pos, r.bestmove, ended ? null : pickLine(r.lines, level));
      if (!res.move && !res.resign && !res.declare) console.error("CPUの手を合法手に直せませんでした", r.bestmove);
      return res;
    },

    stop() {
      seq++;
      if (myRunning) session?.stop();
    },

    // エンジンは次の対局でも使い回すので、ここでは止めるだけにする
    dispose() { this.stop(); },
  };
}
