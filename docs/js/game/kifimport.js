// 貼り付けられた棋譜テキスト（KIF / CSA / KI2）を読む純粋関数。画面には依存しない。
// 手は legalMoves の要素（{ from, to, drop, promote }）として返す。比較は sameMove。
import {
  parseSfen, makeMove, makePiece, legalMoves, sameMove, toSq, pieceType, pieceColor, baseType,
  emptyPosition, SENTE, GOTE, K, P, L, N, S, G, B, R, PROMOTED,
} from "../engine/shogi.js";
import { parseKifMove, START_SFEN } from "../engine/kif.js";

// 終局の語 → [reason, 勝者の決め方]。L=手番側が負け, W=手番側が勝ち, N=勝者なし
const TERMS = [
  ["投了", "resign", "L"], ["切れ負け", "timeout", "L"], ["時間切れ", "timeout", "L"], ["詰み", "mate", "L"],
  ["反則勝ち", "illegal", "W"], ["反則負け", "illegal", "L"], ["千日手", "repetition", "N"],
  ["持将棋", "impasse", "N"], ["入玉勝ち", "impasse", "W"], ["中断", "abort", "N"],
];
const CSA_TERMS = {
  "%TORYO": ["resign", "L"], "%TIME_UP": ["timeout", "L"], "%TSUMI": ["mate", "L"],
  "%SENNICHITE": ["repetition", "N"], "%ILLEGAL_MOVE": ["illegal", "L"], "%KACHI": ["impasse", "W"],
  "%CHUDAN": ["abort", "N"],
};
// 日本語の駒名（長いものを先に）→ 内部の駒種（成駒は +8）
const NAME_TYPE = [
  ["成香", L + PROMOTED], ["成桂", N + PROMOTED], ["成銀", S + PROMOTED],
  ["歩", P], ["香", L], ["桂", N], ["銀", S], ["金", G], ["角", B], ["飛", R], ["玉", K], ["王", K],
  ["と", P + PROMOTED], ["馬", B + PROMOTED], ["龍", R + PROMOTED], ["竜", R + PROMOTED],
  ["杏", L + PROMOTED], ["圭", N + PROMOTED], ["全", S + PROMOTED],
];
const CSA_TYPE = {
  FU: P, KY: L, KE: N, GI: S, KI: G, KA: B, HI: R, OU: K,
  TO: P + PROMOTED, NY: L + PROMOTED, NK: N + PROMOTED, NG: S + PROMOTED, UM: B + PROMOTED, RY: R + PROMOTED,
};
const MARK_SIDE = { "▲": SENTE, "☗": SENTE, "△": GOTE, "☖": GOTE };
const HEADER_KEYS = ["開始日時", "棋戦", "手合割", "先手", "後手", "下手", "上手"];
const KANJI_RANK = "一二三四五六七八九";

const z2h = (s) => s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));

function cleanLines(text) {
  return text.replace(/^﻿/, "").replace(/\r\n?/g, "\n").split("\n")
    .map((l) => l.replace(/　/g, " ").trim());
}

// 「taro 3級」「taro3級」→「taro」（末尾の段級を外す。名前が空になるときは外さない）
const RANK_TAIL = /\s*[(（]?\s*(?:初段|[0-9一二三四五六七八九十]+\s*[級段])\s*[)）]?$/;
function stripRank(s) {
  const t = s.replace(/\s+\S*[級段]$/, "").trim();
  if (t !== s) return t;
  return s.replace(RANK_TAIL, "").trim() || s;
}

// 開始日時: 「2026/10/20 21:03:11」「2026-10-20 21:03」「2026/10/20(火) 21:03:11」「2026年10月20日 21:03」
function parseDateTime(s) {
  const m = /(\d{4})\s*[\/\-.年]\s*(\d{1,2})\s*[\/\-.月]\s*(\d{1,2})日?(?:\s*[(（][^)）]*[)）])?[\sT]*(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(z2h(s));
  if (!m) return null;
  const y = +m[1], mo = +m[2], d = +m[3], h = +m[4], mi = +m[5], se = +(m[6] || 0);
  const dt = new Date(Date.UTC(y, mo - 1, d, h, mi, se));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d ||
      h > 23 || mi > 59 || se > 59) return null;
  const p = (n) => String(n).padStart(2, "0");
  return `${y}-${p(mo)}-${p(d)}T${p(h)}:${p(mi)}:${p(se)}+09:00`; // 棋譜は日本時間
}

// 見出し行「キー：値」。キーが既知でなくても返す（未知の見出しは呼び出し側で読み飛ばす）
function readHeader(line) {
  const m = /^([^\s：:▲△☗☖\d][^\s：:▲△☗☖]*)\s*[：:]\s*(.*)$/.exec(line);
  if (!m || m[1].length > 12) return null;
  return { key: m[1], value: m[2].trim(), known: HEADER_KEYS.includes(m[1]) };
}

// 消費時間か（「0:01/00:00:01」「 0:01 / 0:00:01」「 5」。2桁とも1〜9の数字だけのものは移動元なので除く）
const isTimeGroup = (c) => /[:\/]/.test(c) || (/^\s*\d+\s*$/.test(c) && !/^\s*[1-9]{2}\s*$/.test(c));
const isFromGroup = (c) => /^\s*[1-9]\s*[1-9]\s*$/.test(c);

// 行末の変化ありの印「+」・コメント・消費時間「( 0:01/ 0:00:01)」・移動元「(77)」を外す（全角括弧も可）
function splitTail(body) {
  let s = body.replace(/（/g, "(").replace(/）/g, ")").replace(/／/g, "/").replace(/：/g, ":")
    .replace(/\s*[*＊;；].*$/, "");
  const trimEnd = () => { s = s.replace(/[\s+＋]+$/, ""); };
  trimEnd();
  const groups = [];
  for (let i = 0; i < 2; i++) {
    const m = /\(([^()]*)\)$/.exec(s);
    if (!m) break;
    groups.unshift(m[1]);
    s = s.slice(0, m.index);
    trimEnd();
  }
  // 2つあれば（移動元, 時間）。1つなら中身で判定。どちらでもなければ手の一部として戻す
  let from = null;
  const kept = [];
  const takeFrom = (c) => { const d = c.replace(/\s/g, ""); from = toSq(+d[0], +d[1]); };
  if (groups.length === 2) {
    if (isFromGroup(groups[0])) takeFrom(groups[0]); else kept.push(groups[0]);
  } else if (groups.length === 1 && !isTimeGroup(groups[0])) {
    if (isFromGroup(groups[0])) takeFrom(groups[0]); else kept.push(groups[0]);
  }
  if (kept.length) s += kept.map((c) => `(${c})`).join("");
  return { text: s.trim(), from };
}

// 日本語の一手を合法手に直す。移動元があればそれで決め、無ければ kif.js の parseKifMove に任せる
function resolveJaMove(pos, text, from, prevTo) {
  let s = text.replace(/\s+/g, "");
  let to;
  if (s.startsWith("同")) {
    if (prevTo < 0) throw new Error("直前の手がありません");
    to = prevTo;
    s = s.slice(1);
  } else {
    const m = /^([1-9])([一二三四五六七八九])/.exec(s);
    if (!m) return parseKifMove(pos, text, prevTo);
    to = toSq(+m[1], KANJI_RANK.indexOf(m[2]) + 1);
    s = s.slice(2);
  }
  const hit = NAME_TYPE.find(([n]) => s.startsWith(n));
  if (!hit || from === null) return parseKifMove(pos, text, prevTo);
  const type = hit[1];
  const rest = s.slice(hit[0].length).replace(/[左右上引寄直]/g, "");
  let promote;
  if (rest === "成") promote = true;
  else if (rest === "不成") promote = false;
  else if (rest === "") promote = undefined;
  else return parseKifMove(pos, text, prevTo); // 打などは parseKifMove に任せる
  const pc = pos.board[from];
  if (!pc || pieceColor(pc) !== pos.turn || baseType(pieceType(pc)) !== baseType(type)) {
    throw new Error("移動元に指定の駒がありません");
  }
  const legal = legalMoves(pos);
  for (const p of promote === undefined ? [false, true] : [promote]) {
    const found = legal.find((x) => sameMove(x, { from, to, drop: 0, promote: p }));
    if (found) return found;
  }
  throw new Error("指せない手です");
}

// 勝者の決め方。手番 turn は終局時点で次に指す側
function winnerOf(rule, turn) {
  if (rule === "L") return turn ^ 1;
  if (rule === "W") return turn;
  return null;
}

// KIF と KI2 の共通処理（手の行・まで…の行・ヘッダ）
function readJapanese(lines, format) {
  const head = {};
  let pos = parseSfen(START_SFEN);
  let prevTo = -1;
  const moves = [];
  let reason = "unknown", rule = "N", termFound = false, lineWinner = null;

  const noteTerm = (text) => {
    if (termFound) return;
    const t = TERMS.find(([w]) => text.includes(w));
    if (t) { termFound = true; reason = t[1]; rule = t[2]; }
  };

  const doMove = (rawBody, marker, rawLine) => {
    const orig = rawLine === undefined ? "" : `（元の行: ${rawLine}）`;
    const { text, from } = splitTail(rawBody);
    const body = text.replace(/\s+\d+\.?$/, "").trim();
    if (!body) return;
    if (TERMS.some(([w]) => body.includes(w))) { noteTerm(body); return; }
    const n = moves.length + 1;
    if (marker !== undefined && MARK_SIDE[marker] !== pos.turn) {
      throw new Error(`${n}手目「${body}」: ${marker}の手番ではありません${orig}`);
    }
    let m;
    try {
      m = resolveJaMove(pos, body, from, prevTo);
    } catch (e) {
      throw new Error(`${n}手目「${body}」は読めません: ${e.message}${orig}`);
    }
    moves.push(m);
    pos = makeMove(pos, m);
    prevTo = m.to;
  };

  for (const line of lines) {
    if (!line || line.startsWith("*") || line.startsWith("&")) continue;
    if (/^変化[：:]/.test(line)) break;
    const h = readHeader(line);
    if (h) {
      if (!h.known) continue; // 「先手の囲い：」「後手の戦型：」などの未知の見出しは読み飛ばす
      if (h.key === "手合割" && h.value.replace(/\s/g, "") !== "平手") {
        throw new Error(`手合割「${h.value}」は平手以外のため読めません`);
      }
      head[h.key === "下手" ? "先手" : h.key === "上手" ? "後手" : h.key] = h.value;
      continue;
    }
    const text = z2h(line);
    if (text.startsWith("まで")) {
      const w = /(先手|後手)の.*?(勝ち|負け)/.exec(text);
      if (w) lineWinner = ((w[1] === "先手") === (w[2] === "勝ち")) ? SENTE : GOTE;
      noteTerm(text);
      continue;
    }
    if (format === "kif") {
      const m = /^(\d+)\s+(.*)$/.exec(text);
      if (m) doMove(m[2], undefined, line);
      continue;
    }
    // KI2: 行内の ▲△☗☖ ごとに手を切る
    if (!/[▲△☗☖]/.test(text)) { noteTerm(text); continue; }
    for (const seg of text.split(/(?=[▲△☗☖])/)) {
      if (!/^[▲△☗☖]/.test(seg)) continue;
      doMove(seg.slice(1), seg[0], line);
    }
  }

  const winner = lineWinner !== null ? lineWinner : winnerOf(rule, pos.turn);
  return { moves, head, reason: termFound ? reason : "unknown", winner };
}

// ---- CSA ----
function resolveCsa(pos, ff, fr, tf, tr, code) {
  const type = CSA_TYPE[code];
  if (!type) throw new Error(`駒の記号 ${code} が分かりません`);
  const legal = legalMoves(pos);
  const to = toSq(tf, tr);
  if (ff === 0 && fr === 0) {
    if (type > K) throw new Error(`成駒は打てません（${code}）`);
    const found = legal.find((x) => sameMove(x, { from: -1, to, drop: type, promote: false }));
    if (!found) throw new Error("打てません");
    return found;
  }
  const from = toSq(ff, fr);
  const pc = pos.board[from];
  if (!pc || pieceColor(pc) !== pos.turn || baseType(pieceType(pc)) !== baseType(type)) {
    throw new Error("移動元に指定の駒がありません");
  }
  const promote = type > K && pieceType(pc) <= K; // 成る前の駒が成り駒で動いたとき
  const found = legal.find((x) => sameMove(x, { from, to, drop: 0, promote }));
  if (!found) throw new Error("指せない手です");
  return found;
}

function sameStart(a, b) {
  if (a.board.some((v, i) => v !== b.board[i])) return false;
  return [SENTE, GOTE].every((c) => b.hands[c].every((n, t) => a.hands[c][t] === n));
}

function readCsa(lines) {
  const players = { sente: "", gote: "" };
  let startedAt = null, event = "", turnLine = null;
  const pLines = [], seq = [];
  for (const line of lines) {
    if (!line || line.startsWith("'")) continue;
    if (/^V\d/.test(line)) continue;
    if (line.startsWith("N+")) { players.sente = line.slice(2).trim(); continue; }
    if (line.startsWith("N-")) { players.gote = line.slice(2).trim(); continue; }
    if (line.startsWith("$START_TIME:")) { startedAt = parseDateTime(line.slice(12)); continue; }
    if (line.startsWith("$EVENT:")) { event = line.slice(7).trim(); continue; }
    if (line.startsWith("$")) continue;
    if (/^PI/.test(line)) {
      if (line !== "PI") throw new Error("駒落ちの初期配置（PI+駒指定）は読めません");
      continue;
    }
    if (/^P[1-9]/.test(line) || /^P[+-]/.test(line)) { pLines.push(line); continue; }
    if (line === "+" || line === "-") { turnLine = line; continue; }
    for (const part of line.split(",")) {
      const t = part.trim();
      if (/^[+-]\d{4}[A-Z]{2}$/.test(t) || t.startsWith("%")) seq.push(t);
    }
  }

  // 初期局面（PI なら平手の初期配置）
  let pos = emptyPosition();
  for (const l of pLines) {
    if (/^P[+-]/.test(l)) {
      const color = l[1] === "+" ? SENTE : GOTE;
      for (let i = 2; i + 4 <= l.length; i += 4) {
        if (l.slice(i, i + 2) !== "00") throw new Error("持ち駒の行を読めません");
        const t = CSA_TYPE[l.slice(i + 2, i + 4)];
        if (!t) throw new Error("持ち駒の行を読めません");
        pos.hands[color][baseType(t)]++;
      }
    } else {
      const rank = +l[1];
      for (let i = 0; i < 9; i++) {
        const cell = l.slice(2 + i * 3, 5 + i * 3);
        if (!cell.trim() || cell.trim() === "*") continue;
        const color = cell[0] === "+" ? SENTE : cell[0] === "-" ? GOTE : null;
        const t = CSA_TYPE[cell.slice(1, 3)];
        if (color === null || !t) throw new Error(`P${rank} の行を読めません`);
        pos.board[(rank - 1) * 9 + i] = makePiece(t, color);
      }
    }
  }
  if (pLines.length === 0) pos = parseSfen(START_SFEN);
  else if (!sameStart(pos, parseSfen(START_SFEN))) throw new Error("平手の初期配置以外は読めません");
  if (turnLine === "-") throw new Error("後手番から始まる棋譜は読めません");
  pos.turn = SENTE;

  const moves = [];
  let reason = "unknown", rule = "N", termFound = false, explicitWinner = null;
  for (const tok of seq) {
    if (tok.startsWith("%")) {
      const il = /^%([+-])ILLEGAL/.exec(tok);
      if (il) {
        if (!termFound) { termFound = true; reason = "illegal"; }
        explicitWinner = il[1] === "+" ? GOTE : SENTE; // 符号の側が反則で負け
        continue;
      }
      const t = CSA_TERMS[tok];
      if (t && !termFound) { termFound = true; reason = t[0]; rule = t[1]; }
      continue;
    }
    const mm = /^([+-])(\d)(\d)(\d)(\d)([A-Z]{2})$/.exec(tok);
    const n = moves.length + 1;
    if ((mm[1] === "+" ? SENTE : GOTE) !== pos.turn) throw new Error(`${n}手目「${tok}」: 手番の符号が合いません`);
    let m;
    try {
      m = resolveCsa(pos, +mm[2], +mm[3], +mm[4], +mm[5], mm[6]);
    } catch (e) {
      throw new Error(`${n}手目「${tok}」は読めません: ${e.message}`);
    }
    moves.push(m);
    pos = makeMove(pos, m);
  }
  const winner = explicitWinner !== null ? explicitWinner : winnerOf(rule, pos.turn);
  return { moves, players, startedAt, event, reason: termFound ? reason : "unknown", winner: termFound ? winner : null };
}

// ---- 入口 ----
function detectFormat(lines, text) {
  if (lines.some((l) => /^手数----指手/.test(l))) return "kif";
  if (lines.some((l) => /^(V\d|N[+-]|PI|P\d|[+-]\d{4}[A-Z]{2})/.test(l))) return "csa";
  if (/[▲△☗☖]/.test(text)) return "ki2";
  return null;
}

export function parseGameText(text) {
  try {
    if (typeof text !== "string" || !text.trim()) throw new Error("棋譜が空です");
    const lines = cleanLines(text);
    const format = detectFormat(lines, text);
    if (!format) throw new Error("KIF / CSA / KI2 のいずれの形式か判定できません");

    if (format === "csa") {
      const r = readCsa(lines);
      return {
        ok: true, format, startSfen: START_SFEN, moves: r.moves, players: r.players,
        startedAt: r.startedAt, event: r.event, winner: r.winner, reason: r.reason,
      };
    }
    const r = readJapanese(lines, format);
    return {
      ok: true, format, startSfen: START_SFEN, moves: r.moves,
      players: { sente: stripRank(r.head["先手"] || ""), gote: stripRank(r.head["後手"] || "") },
      startedAt: r.head["開始日時"] ? parseDateTime(r.head["開始日時"]) : null,
      event: r.head["棋戦"] || "",
      winner: r.winner, reason: r.reason,
    };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}
