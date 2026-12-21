/**
 * 新しい版が公開されていたら、自動で読み込み直す。
 * ホーム画面に追加したアプリは、閉じてもページを持ったままなので、放っておくと古い版のまま動き続ける。
 * 開いたとき・ほかのアプリから戻ったときに index.html を取り直し、読み込んでいるスクリプトの名前
 * （ビルドのたびに変わる）が違えば読み込み直す。開いていた画面は sessionStorage から戻る。
 *
 * GitHub Pages はページを10分間「控えを使ってよい」と返すので、ふつうに読み込み直すと古い控えが
 * 出ることがある（アプリを終了して開き直しても古いままだった）。なので URL に ?v=版の名前 を付けて、
 * 控えのない新しいページとして読み込む。それでも古いままなら、同じ版へは何度も読み込み直さない。
 */
const TRIED_KEY = 'jukucalendar:update-tried';
const SCRIPT_RE = /assets\/index-[\w-]+\.js/;

function currentScript(): string | null {
  for (const s of Array.from(document.scripts)) {
    const m = s.src.match(SCRIPT_RE);
    if (m) return m[0];
  }
  return null;
}

let checking = false;

async function check() {
  if (checking || document.visibilityState !== 'visible') return;
  const mine = currentScript();
  if (!mine) return;
  checking = true;
  try {
    const res = await fetch(`./index.html?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return;
    const latest = (await res.text()).match(SCRIPT_RE)?.[0];
    if (!latest || latest === mine) return;
    // 授業などの編集画面を開いている途中なら、入力が消えないように次の機会にする
    if (document.querySelector('.modal')) return;
    // 同じ版へ読み込み直しても変わらなかったときは、くり返さない（読み込みが止まらなくなるのを防ぐ）
    if (sessionStorage.getItem(TRIED_KEY) === latest) return;
    sessionStorage.setItem(TRIED_KEY, latest);
    const v = latest.replace(/^assets\/index-|\.js$/g, '');
    location.replace(`${location.pathname}?v=${v}${location.hash}`);
  } catch {
    // 電波がないときなどは何もしない
  } finally {
    checking = false;
  }
}

export function startAutoUpdate() {
  if (!import.meta.env.PROD) return;
  check();
  document.addEventListener('visibilitychange', check);
  window.addEventListener('pageshow', check);
}
