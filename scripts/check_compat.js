#!/usr/bin/env node
// 配合変化データと判定表示の自己チェック。実行: node scripts/check_compat.js
const assert = require('assert'), fs = require('fs'), path = require('path');
const dir = path.join(__dirname, '../web/compatibility-checker');
const { COMPAT_DATA: C, COMPAT_MASTER_META: meta } = require(path.join(dir, 'compat-master.js'));
const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
const judge = new Function(html.match(/function judge\(d\) \{[\s\S]*?\n\}/)[0] + ';return judge;')();
const fn = n => html.match(new RegExp(`function ${n}\\([^)]*\\) \\{[\\s\\S]*?\\n\\}`))[0];
const { resultCard, resultMini } = new Function('esc', fn('judge') + fn('resultCard') + fn('resultMini') + fn('verifiedLabel') + ';return { resultCard, resultMini };')(String);

// 添付文書の原文で確かめた判定。変えるときは、根拠を確かめてからここも直す
const FIXED = {
  c001: '⛔ 配合禁忌（推定）', c002: '⛔ 配合禁忌', c006: '⚠️ 注意（推定）', c007: '⚠️ 相互作用', c010: '⛔ 配合禁忌', c023: '⛔ 配合禁忌',
  c052: '⛔ 配合禁忌', c060: '⛔ 配合禁忌', c071: '⛔ 配合禁忌', c081: '⛔ 配合禁忌', c082: '⛔ 配合禁忌', c111: '⛔ 配合禁忌', c116: '⛔ 配合禁忌（推定）', c118: '⚠️ 注意（推定）',
};
for (const [id, txt] of Object.entries(FIXED)) assert.strictEqual(judge(C.find(d => d.id === id)).txt, txt, `${id}: 判定が変わった`);
for (const c of ['result-unk', 'rb-unk', 'rm-unk']) assert(!/--ok|green/.test(html.match(new RegExp(`\\.${c}\\s*\\{[^}]*\\}`))[0]), `${c}: 未確認の色が緑になる`);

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
  if (d.verified !== 'unverified') assert(/(添付文書|インタビューフォーム)\d|米国添付文書[^／]*\d{4}-\d\d-\d\d版/.test(d.source), `${d.id}: 根拠の項番がない`);
  const j = judge(d);
  const card = resultCard(d), green = d.result === 'ok' && d.verified === 'confirmed';
  assert(card.includes(`rb-${j.key}"`) && card.includes(j.txt) && card.includes(d.note) && resultMini(d).includes(`rm-${j.key}"`), `${d.id}: 判定と表示が合わない`);
  assert.strictEqual(/result-ok|rb-ok/.test(card) || resultMini(d).includes('rm-ok'), green, `${d.id}: 緑で出すのは根拠を確認した「問題なし」だけ`);
  if (d.verified === 'unverified') assert(j.txt.includes('未確認') && j.key !== 'ok', `${d.id}: 未確認の「問題なし」が緑になる`);
}
// 薬を選び直したら前の組の判定を残さない。A欄から消した薬は、開き直しても引き継ぎで戻らない（共通処理は本物を動かす）
{
  const page = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(t => t.includes('function checkCompat'));
  const shared = fs.readFileSync(path.join(dir, '../shared/context.js'), 'utf8'), saved = {};
  const store = { getItem: k => saved[k] ?? null, setItem: (k, v) => { saved[k] = v; }, removeItem: k => { delete saved[k]; } };
  const open = () => {
    const els = {}, banners = [], search = {};
    const make = () => ({ value: '', innerHTML: '', style: {}, on: {}, kids: [], addEventListener(t, f) { this.on[t] = f; }, appendChild(x) { this.kids.push(x); },
      insertBefore: x => banners.push(x), remove() { if (banners.includes(this)) banners.splice(banners.indexOf(this), 1); } });
    const el = id => (els[id] ??= make());
    const app = new Function('document', 'sessionStorage', 'COMPAT_DATA', 'COMPAT_MASTER_META', 'createDrugSearch', 'drugSearchEscapeHtml', shared + page + ';return { checkCompat, set: pharmacyContextSet, get: pharmacyContextGet };')(
      { getElementById: el, querySelector: el, querySelectorAll: () => [], createElement: make }, store, C, meta, o => { search[o.input] = o; }, String);
    return Object.assign(app, { banners, a: () => el('inputA').value, result: () => el('checkResult').innerHTML,
      pick: (x, label) => search['#input' + x].onSelect({ label }), type: (x, v) => { el('input' + x).value = v; el('input' + x).on.input(); } });
  };
  const [M, F, S] = ['メロペネム', 'フルコナゾール', 'セフトリアキソン'];
  for (const [how, change] of Object.entries({ 'Aに入力': p => p.type('A', 'セフ'), 'Bに入力': p => p.type('B', ''), 'Aの候補を選ぶ': p => p.pick('A', S), 'Bの候補を選ぶ': p => p.pick('B', S), '案内の×': p => p.banners[0].kids[1].on.click() })) {
    open().pick('A', M);
    const p = open(); p.pick('B', F); p.checkCompat();
    assert(p.result().includes('注意（推定）'), '判定が出ない');
    change(p);
    assert.strictEqual(p.result(), '', `${how}: 前の組の判定が残る`);
  }
  let p = open(); p.set({ ccr: 42 }); p.pick('A', M);
  p = open(); assert.deepStrictEqual([p.a(), p.banners.length], [M, 1], '引き継ぎが動かない');
  p.pick('B', F); p.type('B', ''); assert.deepStrictEqual([p.get().selectedDrug, p.banners.length], [M, 1], 'B欄を変えるとA欄の引き継ぎが消える');
  p.type('A', '');
  assert.deepStrictEqual([p.get().selectedDrug, p.get().ccr, p.banners.length], [null, 42, 0], 'A欄を消しても引き継ぎか案内が残る、またはCCrまで消える');
  p = open(); assert.deepStrictEqual([p.a(), p.banners.length], ['', 0], 'A欄から消した薬が、開き直すと戻る');
  p.pick('A', M); p = open(); p.pick('A', S);
  assert.deepStrictEqual([p.get().selectedDrug, p.banners.length], [S, 0], '選び直しても前の薬の案内が残る');
  p.set({ selectedDrug: 'この画面にない薬' }); p = open(); p.type('A', 'メロ');
  assert.strictEqual(p.get().selectedDrug, 'この画面にない薬', 'A欄に入れていない薬の引き継ぎまで消える');
}
console.log('OK 配合変化', C.length, '組');
