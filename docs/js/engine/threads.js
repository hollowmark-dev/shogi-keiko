// エンジンのスレッド数の切り替え。CPU対局は1スレッド（強さの段階を1スレッドで合わせてあるため）、
// 解析系は複数スレッド（analysisThreads）。切り替えには setoption と isready が要るので、
// 用途が変わるときだけ送る。必ず runExclusive の中（探索が動いていないとき）で呼ぶこと
export const CPU_THREADS = 1;

// session: { threads, setOption(name, value), ready() }。送ったら true
export async function ensureThreads(session, n) {
  if ((session.threads ?? CPU_THREADS) === n) return false;
  session.setOption("Threads", n);
  await session.ready();
  session.threads = n;
  return true;
}
