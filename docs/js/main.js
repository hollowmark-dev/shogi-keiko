import { renderHome } from "./ui/home.js";
import { watchInstall } from "./ui/install.js";
import { startSession } from "./ui/play.js";
import { renderJosekiList, startJosekiSession } from "./ui/joseki.js";
import { renderGameSetup } from "./ui/game.js";
import { renderGameList } from "./ui/games.js";
import { renderStats } from "./ui/stats.js";
import { renderImport } from "./ui/import.js";
import { renderBackup } from "./ui/backup.js";
import { startDrill } from "./ui/drill.js";
import { extractMistakes, addMistakes, replaceGameMistakes, registerGames, pruneProgress } from "./game/mistakes.js";
import { showStorageBanner, enterScreen } from "./ui/dom.js";
import { flattenLines, buildJosekiSession } from "./game/joseki.js";
import { buildSession, todayStr, dayNum } from "./game/srs.js";
import {
  loadProgress, saveProgress, loadSettings, saveSettings, loadDays, saveDays, firstDay,
  loadJosekiProgress, saveJosekiProgress, loadGames,
  loadMistakes, saveMistakes, loadMistakeProgress, saveMistakeProgress, loadMistakeGames, saveMistakeGames,
  onSaveFail, probeStorage, requestPersist,
} from "./game/storage.js";

const app = document.getElementById("app");
// 画面を替えたあとの共通の後始末: 先頭へスクロールして、180ms のフェードで入れる
function go() { window.scrollTo(0, 0); enterScreen(app); }

async function main() {
  // 保存できないときは画面上部に知らせる。起動時に書き込みテストをして、事前に気づけるようにする
  onSaveFail(showStorageBanner);
  probeStorage();
  requestPersist();
  let data, joseki;
  try {
    [data, joseki] = await Promise.all(["data/tsume.json", "data/joseki.json"].map((u) => fetch(u).then((r) => r.json())));
  } catch {
    app.innerHTML = `<p class="msg ng">問題データを読み込めませんでした。再読み込みしてください。</p>`;
    return;
  }
  const problems = data.problems;
  const byId = Object.fromEntries(problems.map((p) => [p.id, p]));
  const lines = flattenLines(joseki);
  const today = todayStr();
  const ctx = {
    problems, byId, today, day: dayNum(today), firstDay: firstDay(today),
    progress: loadProgress(), settings: loadSettings(), days: loadDays(),
    joseki, lines, lineById: Object.fromEntries(lines.map((l) => [l.id, l])), jprogress: loadJosekiProgress(),
    mistakes: loadMistakes(), mprogress: loadMistakeProgress(), mgames: loadMistakeGames(),
    save() {
      saveProgress(ctx.progress); saveSettings(ctx.settings); saveDays(ctx.days); saveJosekiProgress(ctx.jprogress);
      saveMistakes(ctx.mistakes); saveMistakeProgress(ctx.mprogress); saveMistakeGames(ctx.mgames);
    },
    // 解析が終わった対局の悪手を問題にする。→ { found: その対局の悪手の数, added: 新しく足した数 }
    // replace を true にすると、その対局の問題を新しい解析結果で差し替える（再解析用。進み具合は同じ id なら残る）
    registerMistakes(rec, replace = false) {
      if (replace) {
        const r = replaceGameMistakes(ctx.mistakes, ctx.mprogress, rec);
        ctx.mistakes = r.list;
        ctx.mprogress = r.progress;
        if (!ctx.mgames.includes(rec.id)) ctx.mgames = ctx.mgames.concat(rec.id).slice(-500);
        ctx.save();
        return { found: r.found, added: r.added, removed: r.removed };
      }
      const items = extractMistakes(rec);
      const r = addMistakes(ctx.mistakes, items, undefined, ctx.mprogress);
      ctx.mistakes = r.list;
      ctx.mprogress = pruneProgress(ctx.mprogress, ctx.mistakes);
      if (!ctx.mgames.includes(rec.id)) ctx.mgames = ctx.mgames.concat(rec.id).slice(-500);
      ctx.save();
      return { found: items.length, added: r.added };
    },
    // opts.gameId: その対局の問題を先に出す（解析のあとの「今すぐ復習する」）
    startDrill(opts = {}) {
      app.onchange = null;
      startDrill(app, ctx, opts && typeof opts === "object" && !(opts instanceof Event) ? opts : {});
      go();
    },
    startJoseki() {
      const ids = buildJosekiSession(lines, ctx.jprogress, ctx.day, ctx.settings.josekiCount);
      app.onchange = null;
      startJosekiSession(app, ctx, ids);
      go();
    },
    josekiList() { renderJosekiList(app, ctx); go(); },
    startGame() { renderGameSetup(app, ctx); go(); },
    gameList() { renderGameList(app, ctx); go(); },
    startImport() { renderImport(app, ctx); go(); },
    startBackup() { renderBackup(app, ctx); go(); },
    statsView() { renderStats(app, ctx); go(); },
    goHome,
    start(only) {
      const ids = buildSession(problems, ctx.progress, ctx.settings, ctx.day, only);
      if (!ids.length) { alert("出せる問題がありません。"); goHome(); return; }
      app.onchange = null;
      ctx.title = only ? `${only}手詰` : "今日の詰将棋";
      startSession(app, ctx, ids);
      go();
    },
  };
  // 日付をまたいでも古い日付のままにならないよう、取り直す
  function refreshDay() {
    const t = todayStr();
    if (t === ctx.today) return;
    ctx.today = t;
    ctx.day = dayNum(t);
    ctx.firstDay = firstDay(t);
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshDay(); });
  function goHome() {
    refreshDay();
    renderHome(app, ctx);
    go();
  }
  // 解析済みで、まだ問題にしていない対局を拾う（解析後に画面を離れた場合など）。壊れた記録があっても起動は止めない
  try {
    const reg = registerGames(ctx.mistakes, ctx.mgames, loadGames(), undefined, ctx.mprogress);
    if (reg.added || reg.seen.length !== ctx.mgames.length) {
      ctx.mistakes = reg.list;
      ctx.mgames = reg.seen;
      ctx.mprogress = pruneProgress(ctx.mprogress, ctx.mistakes);
      ctx.save();
    }
  } catch { /* 取りこぼし拾いに失敗しても、ホームは出す */ }
  goHome();
  watchInstall(() => { if (app.querySelector(".home")) renderHome(app, ctx); });
}

main().catch(() => {
  app.innerHTML = `<p class="msg ng">記録の読み込みで問題が起きました。再読み込みしてください。直らないときはブラウザの保存データを確認してください。</p>`;
});
