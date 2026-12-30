// pharmacy-tools 統合Service Worker
//
// 設計方針（弱点7対応、批評レビューを反映）:
// - install では軽量な共通シェルのみキャッシュする。各アプリの重量データ
//   ファイル（substitution-checker/zaiyaku-master.js は gzip後540KB超）を
//   無条件で全ユーザーに先読みさせない。
// - 実際にそのアプリへアクセスした時点でオンデマンドにキャッシュする
//   （fetchハンドラが兼ねる）。
// - network-first：用量などの修正が更新後の1回目から出るよう、先にネットワークを
//   確認する（変更がなければ304で済む）。つながらない・遅いときだけキャッシュを返す。
//
// キャッシュはシェル用・データ用の2系統に分離している（タブバー追加時に導入）。
// UI/ナビゲーションだけの変更でSHELL_CACHE_VERSIONを上げても、
// zaiyaku-master.js・drugs-master.js等の大容量データキャッシュは巻き添えで
// 破棄されない。network-firstなので、ふだんの更新でバージョンを上げる必要はない。
// 端末に残る古い内容（オフライン用）を消したいときだけ上げる。
// ロールバック時もSHELL_CACHE_VERSIONは常に単調増加させ、古い値を再利用しない。
const SHELL_CACHE_VERSION = 'v6';
const SHELL_CACHE = 'pharmacy-tools-shell-' + SHELL_CACHE_VERSION;
const DATA_CACHE_VERSION = 'v5';
const DATA_CACHE = 'pharmacy-tools-data-' + DATA_CACHE_VERSION;

// zaiyaku-master.js, drugs-master.js等の「-master.js」命名規則で大容量データを判定する
const DATA_FILE_PATTERN = /-master\.js$/;
function cacheNameFor(url) {
  return DATA_FILE_PATTERN.test(url.pathname) ? DATA_CACHE : SHELL_CACHE;
}

// installでキャッシュする最小限の共通シェルのみ（各アプリの重量データは含めない）
const CORE_ASSETS = ['/', '/index.html'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) =>
      Promise.allSettled(CORE_ASSETS.map((url) => cache.add(url)))
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== SHELL_CACHE && k !== DATA_CACHE)
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

const NETWORK_TIMEOUT_MS = 3000;

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== location.origin) return;

  const cachePromise = caches.open(cacheNameFor(url));
  const cachedPromise = cachePromise.then((cache) => cache.match(event.request)).catch(() => undefined);
  let copy;
  const networkFetch = fetch(event.request).then((res) => {
    if (res.status === 200) copy = res.clone(); // 本文が読まれる前に複製する
    return res;
  });
  // キャッシュを先に読み終えてから保存する。waitUntilで延命しないと、応答を
  // 返した直後にSWが休止して保存が完了しないことがある。
  event.waitUntil(
    Promise.all([networkFetch, cachePromise, cachedPromise])
      .then(([, cache]) => copy && cache.put(event.request, copy))
      .catch(() => {})
  );
  event.respondWith(respond(networkFetch, cachedPromise));
});

async function respond(networkFetch, cachedPromise) {
  const cached = await cachedPromise;
  if (!cached) return networkFetch;
  const timeout = new Promise((resolve) => setTimeout(resolve, NETWORK_TIMEOUT_MS));
  const res = await Promise.race([networkFetch.catch(() => null), timeout]);
  return res && res.status < 400 ? res : cached;
}
