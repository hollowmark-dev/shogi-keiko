// Node.js からやねうら王WASM（docs/vendor に同梱したもの）を動かす。強さの調整や検証用
import { createRequire } from "node:module";
import { UsiSession } from "../docs/js/engine/usi-session.js";

const require = createRequire(import.meta.url);

export async function createNodeSession(options = {}) {
  const factory = require("../docs/vendor/yaneuraou/yaneuraou.k-p.js");
  const mod = await factory();
  const s = new UsiSession(mod);
  await s.init({ USI_Hash: 64, PvInterval: 0, USI_OwnBook: "false", ...options });
  return s;
}
