#!/usr/bin/env node
// Service Workerの配信順の自己チェック。実行: node scripts/check_sw.js
process.exitCode = 1; // 応答待ちのまま終わると、Nodeは成功扱いで終了するため
const assert = require('assert'), fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '../web/service-worker.js'), 'utf8');

// 保存版 cached があり、ネットワークが net の状態で1回開いたときの応答と、その後の保存内容
async function open(cached, net) {
  const store = new Map(cached ? [['/shared/drugs-master.js', cached]] : []), on = {}, waits = [], told = [];
  const key = r => new URL(r.url).pathname;
  const cache = { match: async r => store.get(key(r)), put: async (r, res) => { await res.arrayBuffer(); store.set(key(r), res); }, add: async () => {} };
  const self = { addEventListener: (t, f) => { on[t] = f; }, skipWaiting() {}, clients: { claim() {}, get: async id => ({ postMessage: m => told.push([id, m]) }) } };
  // 待ち時間は即座に過ぎたことにする
  const timer = f => setTimeout(f, 20);
  new Function('self', 'caches', 'fetch', 'location', 'setTimeout', src)(
    self, { open: async () => cache, keys: async () => [], delete: async () => {} }, net, { origin: 'https://x' }, timer);
  let out;
  on.fetch({ clientId: 'page', resultingClientId: '', request: { method: 'GET', url: 'https://x/shared/drugs-master.js' }, respondWith: p => { out = p; }, waitUntil: p => waits.push(p) });
  const res = await out.catch(e => e);
  await Promise.all(waits);
  return { body: res && res.body, status: res && res.status, isError: res instanceof Error, told, saved: (store.get('/shared/drugs-master.js') || {}).body };
}
// read は本文の受信。遅延や切断を再現できる
const res = (body, status = 200, read = async () => {}) => ({ body, status, arrayBuffer: read, clone() { return res(body, status, read); } });
const later = (v, ms) => new Promise(r => setTimeout(() => r(v), ms));

(async () => {
  const old = res('旧');
  let r = await open(old, async () => res('新'));
  assert.strictEqual(r.body, '新', '更新後の1回目に旧データが出る');
  assert.strictEqual(r.saved, '新');
  assert.deepStrictEqual(r.told, [], '最新版なのに「保存した内容」と知らせる');
  r = await open(old, async () => { throw new Error('offline'); });
  assert.strictEqual(r.body, '旧', 'オフラインで開けない');
  assert.deepStrictEqual(r.told, [['page', 'showing-saved-copy']], '保存版を出したことを画面に知らせない');
  r = await open(old, () => later(res('新'), 80));
  assert.strictEqual(r.body, '旧', '遅い回線で待ち続ける');
  assert.strictEqual(r.saved, '新', '遅れて届いた新版が保存されない');
  r = await open(old, async () => res('新', 200, () => later(null, 80)));
  assert.strictEqual(r.body, '旧', '本文の受信が遅いとき待ち続ける');
  assert.strictEqual(r.told.length, 1, '遅い回線で保存版を出したことを知らせない');
  assert.strictEqual(r.saved, '新', '遅れて受信し終えた新版が保存されない');
  r = await open(old, async () => res('新', 200, async () => { throw new Error('切断'); }));
  assert.strictEqual(r.body, '旧', '本文が途中で切れたとき保存版を使わない');
  assert.strictEqual(r.saved, '旧', '途中で切れた応答を保存してしまう');
  for (const status of [403, 404, 503]) {
    r = await open(old, async () => res('障害', status));
    assert.strictEqual(r.body, '旧', `${status}のとき保存版を使わない`);
    assert.strictEqual(r.saved, '旧', 'エラー応答を保存してしまう');
  }
  r = await open(null, () => later(res('新'), 80));
  assert.strictEqual(r.body, '新', '保存版がないのに待たない');
  r = await open(null, async () => { throw new Error('offline'); });
  assert(r.isError, '保存版もないオフラインは失敗として返す');
  // 画面側: 知らせを受けたら、何度届いても1つだけ表示する
  const bars = [], on = {};
  new Function('navigator', 'document', fs.readFileSync(path.join(__dirname, '../web/shared/sw-unregister-legacy.js'), 'utf8'))(
    { serviceWorker: { getRegistrations: async () => [], addEventListener: (t, f) => { on[t] = f; } } },
    { getElementById: id => bars.find(b => b.id === id) || null, createElement: () => ({ style: {}, setAttribute() {} }), body: { prepend: b => bars.push(b) } });
  assert(on.message, '画面が知らせを受け取らない');
  on.message({ data: '別の知らせ' });
  assert.strictEqual(bars.length, 0);
  on.message({ data: 'showing-saved-copy' });
  on.message({ data: 'showing-saved-copy' });
  assert.strictEqual(bars.length, 1);
  assert(bars[0].textContent.includes('最新でない可能性'));
  process.exitCode = 0;
  console.log('OK service-worker');
})().catch(e => { console.error(e.message); process.exit(1); });
