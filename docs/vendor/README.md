# vendor

このフォルダには外部のファイルを無改変で置いている。自分で書いたコードは含まない。

| ファイル | 出典 | 版 | ライセンス |
|---|---|---|---|
| `yaneuraou/yaneuraou.k-p.js` | `@mizarjp/yaneuraou.k-p`（YaneuraOu.wasm の mizar 版） https://github.com/mizar/YaneuraOu.wasm | 7.6.3-alpha.0 | GPLv3（`yaneuraou/LICENSE.md`） |
| `yaneuraou/yaneuraou.k-p.wasm` | 同上 | 同上 | 同上 |
| `yaneuraou/yaneuraou.k-p.worker.js` | 同上 | 同上 | 同上 |
| `yaneuraou/LICENSE.md` | GNU General Public License v3 | — | — |
| `yaneuraou/package.json` | 自分で置いたもの（Node.js から読むための `"type": "commonjs"`） | — | — |
| `coi-serviceworker.LICENSE` | `docs/coi-serviceworker.js` の同梱ライセンス。https://github.com/gzuidhof/coi-serviceworker | 0.1.7 | MIT |
| `../fonts/ShipporiMinchoB1-SemiBold-subset.woff2` | Shippori Mincho B1 SemiBold（Google Fonts の公式リポジトリ google/fonts の `ofl/shipporiminchob1/` から取得）を、画面に出る字（約570字）だけに絞った woff2（fonttools の pyftsubset で作成。字形は無改変） | 2021版 | SIL OFL 1.1（`../fonts/OFL.txt`） |

- エンジン本体の出典: YaneuraOu https://github.com/yaneurao/YaneuraOu 、Stockfish
- 評価関数: 水匠Petite（たややん、2021-11）。別ファイルとしては同梱していない
- `docs/coi-serviceworker.js` 本体はこのフォルダの外（`docs/` 直下）に置いている
