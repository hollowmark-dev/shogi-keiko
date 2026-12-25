// 画面に出る字がすべて同梱の明朝サブセットに入っているか。
// 入っていない字はシステム明朝で出て、見た目が混ざる。足りないときは docs/fonts のフォントを作り直す。
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { brotliDecompressSync } from "node:zlib";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const DOCS = fileURLToPath(new URL("../docs/", import.meta.url));

// WOFF2 の cmap から、収録している字の集合を取り出す（テーブル一覧と本体は1本の brotli。cmap は変換されない）
function woff2Chars(buf) {
  assert.equal(buf.toString("latin1", 0, 4), "wOF2");
  const numTables = buf.readUInt16BE(12), totalCompressed = buf.readUInt32BE(20);
  let pos = 48;
  const base128 = () => { let v = 0; for (let i = 0; i < 5; i++) { const b = buf[pos++]; v = v * 128 + (b & 0x7f); if (!(b & 0x80)) return v; } throw new Error("base128"); };
  const tables = [];
  for (let i = 0; i < numTables; i++) {
    const flags = buf[pos++];
    const tag = (flags & 0x3f) === 0x3f ? (pos += 4, buf.toString("latin1", pos - 4, pos)) : null;
    const known = ["cmap","head","hhea","hmtx","maxp","name","OS/2","post","cvt ","fpgm","glyf","loca","prep","CFF ","VORG","EBDT","EBLC","gasp","hdmx","kern","LTSH","PCLT","VDMX","vhea","vmtx","BASE","GDEF","GPOS","GSUB","EBSC","JSTF","MATH","CBDT","CBLC","COLR","CPAL","SVG ","sbix","acnt","avar","bdat","bloc","bsln","cvar","fdsc","feat","fmtx","fvar","gvar","hsty","just","lcar","mort","morx","opbd","prop","trak","Zapf","Silf","Glat","Gloc","Feat","Sill"];
    const name = tag ?? known[flags & 0x3f];
    const version = (flags >> 6) & 3;
    const origLength = base128();
    const transformed = name === "glyf" || name === "loca" ? version === 0 : version !== 0;
    const length = transformed ? base128() : origLength;
    tables.push({ name, length });
  }
  const data = brotliDecompressSync(buf.subarray(pos, pos + totalCompressed));
  let off = 0, cmap = null;
  for (const t of tables) { if (t.name === "cmap") cmap = data.subarray(off, off + t.length); off += t.length; }
  assert.ok(cmap, "cmap がある");
  const chars = new Set();
  const n = cmap.readUInt16BE(2);
  for (let i = 0; i < n; i++) {
    const o = cmap.readUInt32BE(4 + i * 8 + 4);
    const fmt = cmap.readUInt16BE(o);
    if (fmt === 4) {
      const segX2 = cmap.readUInt16BE(o + 6), endO = o + 14, startO = endO + segX2 + 2;
      for (let s = 0; s < segX2 / 2; s++) {
        const end = cmap.readUInt16BE(endO + s * 2), start = cmap.readUInt16BE(startO + s * 2);
        for (let c = start; c <= end && c < 0xffff; c++) chars.add(c);
      }
    } else if (fmt === 12) {
      const groups = cmap.readUInt32BE(o + 12);
      for (let g = 0; g < groups; g++) {
        const a = cmap.readUInt32BE(o + 16 + g * 12), b = cmap.readUInt32BE(o + 20 + g * 12);
        for (let c = a; c <= b; c++) chars.add(c);
      }
    }
  }
  return chars;
}

function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/<!--[\s\S]*?-->/g, "")
    .split(/\r?\n/).map((l) => l.replace(/(^|[^:"'`])\/\/.*$/, "$1")).join("\n");
}
function walk(dir, out = []) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p, out); else if (f.endsWith(".js")) out.push(p);
  }
  return out;
}

// 元のフォントに無い字（駒台の印など。明朝の見出しには使わない）
// 共: インストールの案内の「共有」（iPhone のボタンの名前）だけに出る。本文なのでゴシックで表示される
const EXEMPT = new Set(["☗", "☖", "共"]);

test("画面に出る字（U+2000 より上）がすべて同梱の明朝に入っている", () => {
  const have = woff2Chars(readFileSync(join(DOCS, "fonts", "ShipporiMinchoB1-SemiBold-subset.woff2")));
  assert.ok(have.size > 300 && have.has("明".codePointAt(0)), "収録字を読めている");
  const files = [join(DOCS, "index.html"), ...walk(join(DOCS, "js"))];
  const missing = new Map();
  for (const p of files) {
    let text = readFileSync(p, "utf8");
    text = p.endsWith(".js") ? stripComments(text) : text.replace(/<!--[\s\S]*?-->/g, "");
    for (const ch of text) {
      const c = ch.codePointAt(0);
      if (c > 0x2000 && !have.has(c) && !EXEMPT.has(ch)) missing.set(ch, (missing.get(ch) || new Set()).add(p.split(/[\\/]/).pop()));
    }
  }
  const list = [...missing].map(([ch, fs]) => `${ch}(U+${ch.codePointAt(0).toString(16).toUpperCase()}: ${[...fs].join(",")})`);
  assert.equal(list.length, 0, `収録されていない字: ${list.join(" ")}`);
});
