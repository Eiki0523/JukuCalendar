/**
 * 新しい版が公開されていたら、自動で読み込み直す。
 * ホーム画面に追加したアプリは、閉じてもページを持ったままなので、放っておくと古い版のまま動き続ける。
 * 開いたとき・ほかのアプリから戻ったときに index.html を取り直し、読み込んでいるスクリプトの名前
 * （ビルドのたびに変わる）が違えば読み込み直す。開いていた画面は sessionStorage から戻る。
 */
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
    location.reload();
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
