import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { installKind, installHtml, installToolHtml } from "../docs/js/ui/install.js";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 Version/18.5 Mobile/15E148 Safari/604.1";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.5 Safari/605.1.15";
const ANDROID = "Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 Chrome/142.0 Mobile Safari/537.36";

test("installKind: 端末ごとに案内を出し分ける", () => {
  assert.equal(installKind({ ua: IPHONE, touch: 5 }), "ios");
  assert.equal(installKind({ ua: MAC, touch: 5 }), "ios"); // iPad
  assert.equal(installKind({ ua: MAC, touch: 0 }), "none");
  assert.equal(installKind({ ua: ANDROID }), "android");
  assert.equal(installKind({ ua: ANDROID, hasPrompt: true }), "prompt");
});

test("installKind: アプリとして開いているときは出さない", () => {
  assert.equal(installKind({ ua: IPHONE, standalone: true }), "none");
  assert.equal(installKind({ ua: ANDROID, standalone: true, hasPrompt: true }), "none");
});

test("案内: ボタンは prompt だけ、手順は ios と android、あとでを押したら道具の欄へ", () => {
  assert.match(installHtml("prompt", false), /data-act="install"/);
  assert.doesNotMatch(installHtml("ios", false), /data-act="install"/);
  assert.match(installHtml("ios", false), /バックアップ/);
  assert.match(installHtml("android", false), /<ol/);
  assert.equal(installHtml("ios", true), "");
  assert.equal(installToolHtml("ios", false), "");
  assert.match(installToolHtml("ios", true), /installShow/);
  assert.equal(installToolHtml("none", true), "");
});

test("マニフェスト: アイコンの実物があり、書いてある大きさと合う", () => {
  const m = JSON.parse(readFileSync(new URL("../docs/manifest.webmanifest", import.meta.url), "utf8"));
  assert.equal(m.display, "standalone");
  for (const i of m.icons) {
    const u = new URL(`../docs/${i.src}`, import.meta.url);
    assert.ok(existsSync(u), i.src);
    const b = readFileSync(u);
    assert.equal(`${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`, i.sizes, i.src);
  }
  assert.ok(m.icons.some((i) => i.purpose === "maskable" && i.sizes === "512x512"));
});
