// 解析の精度（1局面あたりに読むノード数）とスレッド数の決め方。ブラウザにもエンジンにも依存しない純粋関数
//
// 段階: fast 15万 / standard 60万 / deep 300万。設定は "auto" | "standard" | "deep"。
// auto は、解析用のスレッドで短いベンチを取り、60万ノードの1局面が AUTO_LIMIT_SEC 秒以内なら standard、無理なら fast
export const LEVEL_NODES = Object.freeze({ fast: 150000, standard: 600000, deep: 3000000 });
export const LEVEL_NAMES = Object.freeze({ fast: "高速", standard: "標準", deep: "じっくり" });
export const SETTING_VALUES = Object.freeze(["auto", "standard", "deep"]);
export const AUTO_LIMIT_SEC = 2; // auto で標準にしてよい、1局面あたりの上限（秒）
export const MAX_ANALYSIS_THREADS = 4;
export const BENCH_NODES = 200000; // ベンチの1局面のノード数

// 解析系（解析・候補手・ドリル）のスレッド数。論理コアの半分（1〜4）。CPU対局は常に1
export function analysisThreads(hardwareConcurrency) {
  const n = Math.floor(Number(hardwareConcurrency) / 2);
  return Number.isFinite(n) ? Math.min(MAX_ANALYSIS_THREADS, Math.max(1, n)) : 1;
}

export const isSetting = (v) => SETTING_VALUES.includes(v);
export const settingOf = (v) => (isSetting(v) ? v : "auto");

// nps（1秒に読めるノード数）から auto の段階を選ぶ。測れていない・おかしい値は fast
export function levelForNps(nps, limitSec = AUTO_LIMIT_SEC) {
  if (!Number.isFinite(nps) || nps <= 0) return "fast";
  return LEVEL_NODES.standard / nps <= limitSec ? "standard" : "fast";
}

// 設定と auto の結果（無ければ null）から、使う段階を決める
export function resolveLevel(setting, autoLevel) {
  if (setting === "standard" || setting === "deep") return setting;
  return autoLevel === "standard" ? "standard" : "fast";
}

export const nodesOf = (level) => LEVEL_NODES[level] ?? LEVEL_NODES.fast;

// 解析結果に記録されたノード数から段階を逆引き（近い段階。範囲外・不明は null）
export function levelOfNodes(nodes) {
  for (const [k, v] of Object.entries(LEVEL_NODES)) if (v === nodes) return k;
  return null;
}

// 「標準（60万）」のような表示
export function levelLabel(level) {
  const n = LEVEL_NODES[level];
  return n ? `${LEVEL_NAMES[level]}（${n / 10000}万）` : "";
}
// 記録のノード数からの表示。段階に当たらない値（古い記録・手動指定）は「15万ノード」の形
export function nodesLabel(nodes) {
  if (!Number.isFinite(nodes) || nodes <= 0) return "";
  const lv = levelOfNodes(nodes);
  return lv ? levelLabel(lv) : `${Math.round(nodes / 10000)}万ノード`;
}

// 1局（plies 手）を解析する目安の秒数。局面は plies+1 個。nps が不明なら null
export function gameSeconds(nps, nodes, plies = 100) {
  if (!Number.isFinite(nps) || nps <= 0) return null;
  return ((plies + 1) * nodes) / nps;
}

// 秒数を「約30秒」「約2分」の形に
export function durationLabel(sec) {
  if (!Number.isFinite(sec)) return "";
  if (sec < 60) return `約${Math.max(5, Math.round(sec / 5) * 5)}秒`;
  const m = sec / 60;
  return m < 10 ? `約${Math.round(m)}分` : `約${Math.round(m / 5) * 5}分`;
}
