#!/usr/bin/env node
// Service Workerの配信順の自己チェック。実行: node scripts/check_sw.js
const assert = require('assert'), fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '../web/service-worker.js'), 'utf8');

// 保存版 cached があり、ネットワークが net の状態で1回開いたときの応答と、その後の保存内容
async function open(cached, net) {
  const store = new Map(cached ? [['/shared/drugs-master.js', cached]] : []), on = {}, waits = [];
  const key = r => new URL(r.url).pathname;
  const cache = { match: async r => store.get(key(r)), put: async (r, res) => { store.set(key(r), res); }, add: async () => {} };
  const self = { addEventListener: (t, f) => { on[t] = f; }, skipWaiting() {}, clients: { claim() {} } };
  // 待ち時間は即座に過ぎたことにする
  const timer = f => setTimeout(f, 20);
  new Function('self', 'caches', 'fetch', 'location', 'setTimeout', src)(
    self, { open: async () => cache, keys: async () => [], delete: async () => {} }, net, { origin: 'https://x' }, timer);
  let out;
  on.fetch({ request: { method: 'GET', url: 'https://x/shared/drugs-master.js' }, respondWith: p => { out = p; }, waitUntil: p => waits.push(p) });
  const res = await out.catch(e => e);
  await Promise.all(waits);
  return { body: res && res.body, status: res && res.status, isError: res instanceof Error, saved: (store.get('/shared/drugs-master.js') || {}).body };
}
const res = (body, status = 200) => ({ body, status, clone() { return res(body, status); } });
const later = (v, ms) => new Promise(r => setTimeout(() => r(v), ms));

(async () => {
  const old = res('旧');
  let r = await open(old, async () => res('新'));
  assert.strictEqual(r.body, '新', '更新後の1回目に旧データが出る');
  assert.strictEqual(r.saved, '新');
  r = await open(old, async () => { throw new Error('offline'); });
  assert.strictEqual(r.body, '旧', 'オフラインで開けない');
  r = await open(old, () => later(res('新'), 80));
  assert.strictEqual(r.body, '旧', '遅い回線で待ち続ける');
  assert.strictEqual(r.saved, '新', '遅れて届いた新版が保存されない');
  for (const status of [403, 404, 503]) {
    r = await open(old, async () => res('障害', status));
    assert.strictEqual(r.body, '旧', `${status}のとき保存版を使わない`);
    assert.strictEqual(r.saved, '旧', 'エラー応答を保存してしまう');
  }
  r = await open(null, () => later(res('新'), 80));
  assert.strictEqual(r.body, '新', '保存版がないのに待たない');
  r = await open(null, async () => { throw new Error('offline'); });
  assert(r.isError, '保存版もないオフラインは失敗として返す');
  console.log('OK service-worker');
})().catch(e => { console.error(e.message); process.exit(1); });
