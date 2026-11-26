// インラインSVGのアイコン。24px枠・線幅1.75・currentColor（色は親の color に従う）。
//
// 使い方:
//   icon("back")                    飾りのアイコン。aria-hidden="true"（隣に文字がある場合はこちら）
//   icon("hint", "ヒント")           ラベル付き。role="img" と aria-label を付ける
//   アイコンだけのボタンは、ボタン側に aria-label を付け、中のアイコンは飾りにする:
//     `<button type="button" class="btn dock-icon" data-act="first" aria-label="最初へ">${icon("first")}</button>`
//   文字つきのボタンは `${icon("hint")}<span>ヒント</span>` のように並べる（ラベルは付けない）。
const PATHS = {
  back: '<path d="M15 5l-7 7 7 7"/>',
  next: '<path d="M9 5l7 7-7 7"/>', // 右向き矢印（行の右端など）
  first: '<path d="M6 5v14"/><path d="M18 5l-8 7 8 7"/>',
  prev: '<path d="M16 5l-8 7 8 7"/>',
  step: '<path d="M8 5l8 7-8 7"/>', // 1手先
  last: '<path d="M18 5v14"/><path d="M6 5l8 7-8 7"/>',
  "prev-mistake": '<path d="M9 6l-6 6 6 6"/><path d="M16 5.5v7"/><path d="M16 17.2v.3"/>',
  "next-mistake": '<path d="M15 6l6 6-6 6"/><path d="M8 5.5v7"/><path d="M8 17.2v.3"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>',
  hint: '<path d="M9 18h6"/><path d="M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
  answer: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.75"/>',
  resign: '<path d="M6 21V4"/><path d="M6 5h11l-2.5 4 2.5 4H6"/>',
  done: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  menu: '<circle cx="5.5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="18.5" cy="12" r="1.2"/>',
  // ホームの「道具」（第2段階で追記）
  "h-import": '<path d="M12 4v11"/><path d="M7.5 10.5L12 15l4.5-4.5"/><path d="M5 19.5h14"/>',
  "h-games": '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 9.5h16"/><path d="M9 9.5V20"/>',
  "h-stats": '<path d="M5 20V11"/><path d="M12 20V5"/><path d="M19 20v-6"/>',
  "h-joseki": '<path d="M5 5.5A1.5 1.5 0 0 1 6.5 4H19v14H6.5A1.5 1.5 0 0 0 5 19.5z"/><path d="M5 19.5A1.5 1.5 0 0 0 6.5 21H19v-3"/>',
  "h-tsume": '<path d="M12 3l7 3 1.5 15h-17L5 6z"/><path d="M10 12h4"/>',
  "h-backup": '<path d="M7 18a4 4 0 0 1-.5-7.97A5.5 5.5 0 0 1 17 8.5a4.75 4.75 0 0 1 .5 9.5z"/><path d="M12 12v5"/><path d="M9.8 14.2L12 12l2.2 2.2"/>',
  // 対局の棋譜の全手（第3回で追記）
  "kifu-list": '<path d="M9 6.5h11"/><path d="M9 12h11"/><path d="M9 17.5h11"/><path d="M4.5 6.5h.01"/><path d="M4.5 12h.01"/><path d="M4.5 17.5h.01"/>',
};

export const ICON_NAMES = Object.keys(PATHS);

export function icon(name, label) {
  const d = PATHS[name];
  if (!d) throw new Error(`icon: 知らない名前 ${name}`);
  const a11y = label ? `role="img" aria-label="${String(label).replace(/"/g, "&quot;")}"` : `aria-hidden="true" focusable="false"`;
  return `<svg class="ic" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" ${a11y}>${d}</svg>`;
}
