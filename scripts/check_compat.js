#!/usr/bin/env node
// 配合変化データと判定表示の自己チェック。実行: node scripts/check_compat.js
const assert = require('assert'), fs = require('fs'), path = require('path');
const dir = path.join(__dirname, '../web/compatibility-checker');
const { COMPAT_DATA: C, COMPAT_MASTER_META: meta } = require(path.join(dir, 'compat-master.js'));
const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
const judge = new Function(html.match(/function judge\(d\) \{[\s\S]*?\n\}/)[0] + ';return judge;')();

assert.strictEqual(meta.entryCount, C.length);
assert.strictEqual(new Set(C.map(d => d.id)).size, C.length, 'id重複');
const pair = d => [d.drugA, d.drugB].map(n => n.split('/').sort().join('/')).sort().join(' + ');
assert.strictEqual(new Set(C.map(pair)).size, C.length, '同じ組み合わせの重複');
for (const d of C) {
  assert(['ng', 'caution', 'ok'].includes(d.result), d.id);
  assert(['confirmed', 'inferred', 'unverified'].includes(d.verified), d.id);
  assert([undefined, 'interaction'].includes(d.kind), d.id);
  assert(d.note, `${d.id}: 注記がない`);
  assert(/添付文書|インタビューフォーム/.test(d.source) && /\d{4}-\d\d-\d\d照合/.test(d.source), `${d.id}: 文書名か照合日がない`);
  if (d.verified !== 'unverified') assert(/(添付文書|インタビューフォーム)\d/.test(d.source), `${d.id}: 根拠の項番がない`);
  const j = judge(d);
  if (d.verified === 'unverified') assert(j.txt.includes('未確認') && j.key !== 'ok', `${d.id}: 未確認の「問題なし」が緑になる`);
}
console.log('OK 配合変化', C.length, '組');
