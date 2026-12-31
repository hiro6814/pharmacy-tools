#!/usr/bin/env node
// 薬剤マスタと、腎機能画面の「◀ 現在」判定の自己チェック。実行: node scripts/check_master.js
const assert = require('assert'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const { DRUG_MASTER: M, DRUG_MASTER_META: meta } = require(path.join(root, 'web/shared/drugs-master.js'));
const html = fs.readFileSync(path.join(root, 'web/renal/index.html'), 'utf8');
const src = html.match(/function offLabel[\s\S]*?function isHL\(adj, all\)\{[\s\S]*?\n\}/)[0];
const isHL = (ccr, a, all) => new Function('currentCCr', 'dialysis', 'a', 'all', src + ';return isHL(a, all);')(ccr, 'none', a, all);

const V = ['confirmed', 'inferred', 'unverified'];
assert.strictEqual(meta.entryCount, M.length);
assert.strictEqual(new Set(M.map(d => d.id)).size, M.length, 'id重複');
for (const d of M) {
  assert(V.includes(d.verified), d.id);
  if (d.features.includes('crush')) {
    for (const k of ['crush', 'susp']) assert(['ok', 'ng', 'cond', 'unknown'].includes(d[k]), `${d.id}: ${k}=${d[k]}`);
    assert(d.source, `${d.id}: 出典または未確認の理由がない`);
  }
  if (!d.features.includes('renal')) continue;
  assert(V.includes(d.renalVerified), `${d.id}: renalVerifiedがない（画面が粉砕側のverifiedを使ってしまう）`);
  for (const k of ['adj', 'hd']) assert(d[k], `${d.id}: ${k}がない`);
  for (const a of d.adj) assert(a.lo <= a.hi, `${d.id}: ${a.r}`);
}
const hl = (id, ccr) => { const d = M.find(x => x.id === id); return d.adj.filter(a => isHL(ccr, a, d.adj)).map(a => a.r); };
assert.deepStrictEqual(hl('su001', 90), []);                       // 数値基準のない「禁忌」を強調しない
assert.deepStrictEqual(hl('bgu002', 40), []);                      // eGFR基準をCCrで判定しない
assert.deepStrictEqual(hl('aed006', 59.5), ['CCr 30〜59']);        // 小数の隙間に落ちない
assert.deepStrictEqual(hl('azl001', 50), ['CCr ≤ 50（透析患者を除く）']);
assert.deepStrictEqual(hl('azl001', 50.1), ['CCr > 50']);
// 適応ごとに禁忌のCCrが違うDOAC
assert.deepStrictEqual(hl('doac002', 10), ['心房細動: CCr < 15', '静脈血栓塞栓症の治療: CCr < 30']);
assert.deepStrictEqual(hl('doac002', 14.9), ['心房細動: CCr < 15', '静脈血栓塞栓症の治療: CCr < 30']);
assert.deepStrictEqual(hl('doac002', 15), ['心房細動: CCr ≥ 15', '静脈血栓塞栓症の治療: CCr < 30']);
assert.deepStrictEqual(hl('doac001', 29.9), ['心房細動: CCr 15〜29', '静脈血栓塞栓症の治療: CCr < 30']);
assert.deepStrictEqual(hl('doac004', 50), ['CCr 30〜50']);
assert.deepStrictEqual(hl('otv', 30), ['10 < CCr ≤ 30']);
assert.deepStrictEqual(hl('bgu001', 90), []);                      // eGFR基準
assert.deepStrictEqual(hl('gout001', 5), []);                      // 添付文書にない用量を「現在」として強調しない
assert.deepStrictEqual(hl('digi001', 30), []);
// 添付文書の用量表の境界
assert.deepStrictEqual(hl('doac003', 50), ['心房細動・静脈血栓塞栓症等: CCr 30〜50', '下肢整形外科手術後: CCr ≥ 50']);
assert.deepStrictEqual(hl('doac003', 20), ['心房細動・静脈血栓塞栓症等: CCr 15〜29', '下肢整形外科手術後: CCr < 30']);
assert.deepStrictEqual(hl('dpp4002', 50), ['CCr ≥ 50']);
assert.deepStrictEqual(hl('dpp4002', 49.9), ['CCr 30〜49']);
assert.deepStrictEqual(hl('h2b001', 30), ['CCr ≤ 30']);
assert.deepStrictEqual(hl('cfpm', 30), ['CCr 10〜30']);
assert.deepStrictEqual(hl('caz', 5.5), []);                        // 表に区分がない範囲
assert.deepStrictEqual(hl('sotal', 9.9), ['CCr < 10']);
assert.deepStrictEqual(hl('abpc_sbt', 70), []);                    // シミュレーションの用量
assert.deepStrictEqual(hl('vcm', 20), []);                         // 添付文書にない用量
// 粉砕画面: 根拠が未確認の「可」は緑にしない
{
  const crushHtml = fs.readFileSync(path.join(root, 'web/crushing-checker/index.html'), 'utf8');
  const look = new Function(crushHtml.match(/function badgeLook[\s\S]*?\n\}/)[0] + ';return badgeLook;')();
  assert.deepStrictEqual(look('ok', { verified: 'confirmed' }), ['ok', '可']);
  assert.deepStrictEqual(look('ok', { verified: 'unverified' }), ['unknown', '可? 未確認']);
  assert.deepStrictEqual(look('ok', {}), ['unknown', '可? 未確認']);
  assert.deepStrictEqual(look('ng', { verified: 'unverified' }), ['ng', '不可']);
  assert.deepStrictEqual(look('unknown', {}), ['unknown', '不明']);
  const note = new Function(crushHtml.match(/function noteText[\s\S]*?\n\}/)[0] + ';return noteText;')();
  assert.strictEqual(note('崩壊・懸濁可能。', { verified: 'unverified' }), '（根拠未確認）崩壊・懸濁可能。');
  assert.strictEqual(note('崩壊・懸濁可能。', { verified: 'confirmed' }), '崩壊・懸濁可能。');
  assert.strictEqual(note('粉砕可否は未確認。', { verified: 'unverified' }), '粉砕可否は未確認。');
  // 懸濁が未確認の薬に、警告欄で簡易懸濁を勧めない
  const alerts = d => {
    const area = {};
    new Function('document', 'selected', 'drugDB', 'esc', crushHtml.match(/function badgeLook[\s\S]*?\n\}/)[0] + crushHtml.match(/function renderAlerts[\s\S]*?\n\}/)[0] + ';renderAlerts();')
      ({ getElementById: () => area }, [d.id], [d], x => x);
    return area.innerHTML;
  };
  for (const d of M.filter(d => d.features.includes('crush') && d.crush === 'ng' && d.susp !== 'ng')) {
    assert.strictEqual(alerts(d).includes('簡易懸濁法または'), look(d.susp, d)[0] !== 'unknown', d.id);
  }
  // 抗がん剤、注意に曝露の記載がある薬、妊婦に投与しない薬は、警告欄でも知らせる
  for (const d of M.filter(d => d.features.includes('crush') && (d.category.includes('抗がん剤') || /[曝暴]露|妊婦[^。]*(禁忌|投与しないこと(?!が望ましい))/.test(d.crushNote)))) {
    assert(/[曝暴]露/.test(alerts(d)), `${d.id}: 曝露の警告が出ない`);
  }
  // 推定の「不可」は、警告欄でも推定だと分かるようにする
  for (const d of M.filter(d => d.features.includes('crush') && [d.crush, d.susp].includes('ng'))) {
    assert.strictEqual(alerts(d).includes('不可と推定'), d.verified === 'inferred', `${d.id}: 推定の表示`);
  }
  // 粉砕が不要な散剤・顆粒には「粉砕・脱カプセル時は」と出さない
  const powder = M.filter(d => d.features.includes('crush') && /粉砕は不要.*曝露/.test(d.crushNote));
  assert(powder.length);
  for (const d of powder) assert(alerts(d).includes('取り扱い時は、曝露に'), `${d.id}: 剤形に合わない曝露の警告`);
}
// 簡易DOMの入力欄に、HTMLのmin/maxとブラウザのvalidityを付ける。数字として読めない文字は value='' と bad=true で表す
const asInput = (id, e) => {
  const tag = [...html.matchAll(/<input[^>]*>/g)].map(m => m[0]).find(t => t.includes(`id="${id}"`)) ?? '';
  const [min, max] = ['min', 'max'].map(k => tag.match(new RegExp(` ${k}="([^"]*)"`))?.[1] ?? '');
  return Object.defineProperty(Object.assign(e, { min, max }), 'validity', { get() {
    return { badInput: !!e.bad, rangeUnderflow: parseFloat(e.value) < parseFloat(min), rangeOverflow: parseFloat(e.value) > parseFloat(max) };
  } });
};
// 薬を表示したままCCrや透析を変えたら、表の強調も変わる（簡易DOMで画面のスクリプトを動かす）
{
  const els = {}, el = id => (els[id] ??= asInput(id, { value: '', innerHTML: '', textContent: '', classList: { add() {}, remove() {} }, scrollIntoView() {}, addEventListener() {} }));
  const document = { getElementById: el, querySelector: q => q.includes(':checked') ? { value: 'male' } : el(q), querySelectorAll: () => [] };
  const store = { getItem: () => null, setItem() {}, removeItem() {} };
  const page = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(t => t.includes('function isHL'));
  const app = new Function('document', 'sessionStorage', 'localStorage', 'alert', 'DRUG_MASTER', 'DRUG_MASTER_META', 'createDrugSearch', 'drugSearchEscapeHtml',
    page + ';return { calculate, pickDrug, selDial, clearAll };')(document, store, store, m => { throw Error(m); }, M, meta, () => ({ close() {} }), String);
  const shown = () => [...el('drugResult').innerHTML.matchAll(/<tr class="hl">\s*<td>([^<]*)/g)].map(m => m[1]);
  const calc = scr => { Object.assign(el('age'), { value: '60' }); el('weight').value = '60'; el('scr').value = scr; app.calculate(); };
  calc('1.333'); app.pickDrug('doac004');
  assert.deepStrictEqual(shown(), ['CCr 30〜50']);
  calc('6.67');
  assert.deepStrictEqual(shown(), ['CCr ']);  // 「CCr < 30」。'<'の手前まで
  assert(el('drugResult').innerHTML.includes('CCr < 30<span class="hl-now">'));
  app.selDial('HD', el('btn'));
  assert.deepStrictEqual(shown(), []);
  assert(el('drugResult').innerHTML.includes('HD ✓'));
  assert(el('drugResult').innerHTML.includes('active-dial'));
  assert(!el('drugResult').innerHTML.includes('添付文書に記載なし・未照合'));
  app.pickDrug('gout001');  // 添付文書にない透析時の用量は、選択中でも強調せずラベルを付ける
  assert(el('drugResult').innerHTML.includes('HD ✓'));
  assert(!el('drugResult').innerHTML.includes('active-dial'));
  assert.strictEqual(el('drugResult').innerHTML.split('添付文書に記載なし・未照合').length - 1, 4);
  app.clearAll();
  assert.strictEqual(el('drugResult').innerHTML, '');
  calc('1.333');
  assert.strictEqual(el('drugResult').innerHTML, '');  // クリア後の計算で前の薬が戻らない
}
// 登録薬: 開き直して追加しても番号が重ならず、選んだ薬・削除した薬を取り違えない
{
  const crushHtml = fs.readFileSync(path.join(root, 'web/crushing-checker/index.html'), 'utf8');
  const page = [...crushHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(t => t.includes('function saveDrug'));
  const saved = {}, localStorage = { getItem: k => saved[k] ?? null, setItem: (k, v) => { saved[k] = v; } };
  const open = () => {
    const els = {}, el = id => (els[id] ??= { value: '', innerHTML: '', style: {}, classList: { add() {}, remove() {} }, addEventListener() {} });
    const app = new Function('document', 'localStorage', 'confirm', 'DRUG_MASTER', 'DRUG_MASTER_META', 'createDrugSearch', 'drugSearchEscapeHtml', 'searchInput',
      page + ';return { saveDrug, deleteCustomDrug, addDrug, removeDrug, custom: () => drugDB.filter(d => d.id >= 10000), selected: () => selected };')(
      { getElementById: el, querySelector: el, querySelectorAll: () => [] }, localStorage, () => true, M, meta, () => ({ close() {} }), String, {});
    app.register = (generic, crush) => { el('f_generic').value = generic; el('f_crush').value = crush; el('f_susp').value = 'ng'; app.saveDrug(); };
    app.tags = () => el('selectedTags').innerHTML;
    app.names = () => app.custom().map(d => d.generic);
    return app;
  };
  open().register('登録薬A', 'ok');
  let app = open();
  app.register('登録薬B', 'ng');
  assert.strictEqual(new Set(app.custom().map(d => d.id)).size, 2, '登録薬の番号が重なる');
  // 修正前に重なったまま保存された登録も、読み込み時に直る
  saved.customDrugs_v2 = JSON.stringify(JSON.parse(saved.customDrugs_v2).map(d => ({ ...d, id: 10000 })));
  app = open();
  const [a, b] = app.custom();
  assert.notStrictEqual(a.id, b.id, '重なった番号が直らない');
  app.addDrug(b.id);
  assert(app.tags().includes('登録薬B') && !app.tags().includes('登録薬A'), '別の登録薬が表示される');
  app.removeDrug(app.tags().match(/removeDrug\('([^']*)'\)/)[1]);  // 画面の「×」と同じ引数
  assert.deepStrictEqual(app.selected(), [], '登録薬を「×」で外せない');
  app.deleteCustomDrug(a.id);
  assert.deepStrictEqual(app.names(), ['登録薬B']);
  assert.deepStrictEqual(open().names(), ['登録薬B'], '削除で別の登録薬まで消える');
}
// 引き継ぎの案内は左の列に入れる（.layoutの直下に入れると、左右の列と印刷で隠す範囲がずれる）
{
  const crushHtml = fs.readFileSync(path.join(root, 'web/crushing-checker/index.html'), 'utf8');
  const page = [...crushHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(t => t.includes('function saveDrug'));
  const el = () => ({ value: '', innerHTML: '', style: {}, classList: { add() {}, remove() {} }, addEventListener() {} });
  const d = M.find(x => x.features.includes('crush')), into = [];
  new Function('document', 'localStorage', 'DRUG_MASTER', 'DRUG_MASTER_META', 'createDrugSearch', 'drugSearchEscapeHtml', 'searchInput',
    'pharmacyContextGet', 'pharmacyContextSet', 'pharmacyContextResolveDrug', 'pharmacyContextShowBanner', page)(
    { getElementById: el, querySelector: q => q, querySelectorAll: () => [] }, { getItem: () => null, setItem() {} }, M, meta, () => ({ close() {} }), String, {},
    () => ({ selectedDrug: d.generic }), () => {}, () => d, c => into.push(c));
  assert.deepStrictEqual(into, ['.layout > div'], '引き継ぎの案内の入れ先');
}
// 画面から消した薬は、開き直しても引き継ぎで戻らず、「追加しました」の案内も残らない（共通処理は本物を動かす）
{
  const crushHtml = fs.readFileSync(path.join(root, 'web/crushing-checker/index.html'), 'utf8');
  const page = [...crushHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(t => t.includes('function saveDrug'));
  const shared = fs.readFileSync(path.join(root, 'web/shared/context.js'), 'utf8');
  const [a, b] = M.filter(x => x.features.includes('crush')), saved = {};
  const store = { getItem: k => saved[k] ?? null, setItem: (k, v) => { saved[k] = v; }, removeItem: k => { delete saved[k]; } };
  const open = () => {
    const banners = [], el = () => ({ value: '', innerHTML: '', style: {}, classList: { add() {}, remove() {} }, addEventListener() {}, appendChild() {},
      insertBefore: x => banners.push(x), remove() { banners.splice(banners.indexOf(this), 1); } });
    const app = new Function('document', 'sessionStorage', 'localStorage', 'confirm', 'DRUG_MASTER', 'DRUG_MASTER_META', 'createDrugSearch', 'drugSearchEscapeHtml', 'searchInput',
      shared + page + ';return { addDrug, removeDrug, clearAll, deleteCustomDrug, set: pharmacyContextSet, get: pharmacyContextGet, db: () => drugDB, selected: () => selected };')(
      { getElementById: el, querySelector: el, querySelectorAll: () => [], createElement: el }, store, { getItem: () => null, setItem() {} }, () => true, M, meta, () => ({ close() {} }), String, {});
    return Object.assign(app, { banners });
  };
  let app = open();
  app.set({ ccr: 42 }); app.addDrug(a.id);
  app = open();
  assert.deepStrictEqual([app.selected(), app.banners.length], [[a.id], 1], '引き継ぎが動かない');
  app.clearAll();
  assert.strictEqual(app.banners.length, 0, 'すべて削除しても案内が残る');
  assert.strictEqual(app.get().ccr, 42, '薬を消すとCCrまで消える');
  assert.deepStrictEqual(open().selected(), [], 'すべて削除した薬が、開き直すと戻る');
  app = open(); app.addDrug(a.id); app.removeDrug(String(a.id));
  assert.deepStrictEqual(open().selected(), [], '「×」で消した薬が、開き直すと戻る');
  app = open(); app.addDrug(a.id);
  app = open(); app.addDrug(b.id); app.removeDrug(String(a.id));
  assert.strictEqual(app.banners.length, 0, '「×」で消した薬の案内が残る');
  assert.deepStrictEqual(open().selected(), [b.id], '残した薬の引き継ぎまで消える');
  app = open(); app.addDrug(a.id); app.removeDrug(String(b.id));
  assert.deepStrictEqual(open().selected(), [a.id], '別の薬を消すと引き継ぎが消える');
  app = open(); app.db().push({ ...a, id: 10000, generic: '登録薬', brand: '' }); app.addDrug(10000); app.deleteCustomDrug(10000);
  assert.strictEqual(app.get().selectedDrug, null, '登録を削除した薬の引き継ぎが残る');
}
// 腎機能の「クリア」や検索欄の書き換えで、薬の引き継ぎと案内も消える（次の患者の粉砕画面に前の薬が入るのを防ぐ）
{
  const page = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(t => t.includes('function isHL'));
  const shared = fs.readFileSync(path.join(root, 'web/shared/context.js'), 'utf8'), saved = {};
  const store = { getItem: k => saved[k] ?? null, setItem: (k, v) => { saved[k] = v; }, removeItem: k => { delete saved[k]; } };
  const open = () => {
    const els = {}, banners = []; let search, sex = 'male';
    const make = () => ({ value: '', innerHTML: '', textContent: '', style: {}, on: {}, kids: [], classList: { add() {}, remove() {} }, scrollIntoView() {}, addEventListener(t, f) { this.on[t] = f; }, appendChild(x) { this.kids.push(x); },
      insertBefore: x => banners.push(x), remove() { banners.splice(banners.indexOf(this), 1); } });
    const el = id => (els[id] ??= asInput(id, make()));
    const radio = v => ({ set checked(on) { if (on) sex = v; } });  // 片方を選ぶと、もう片方は外れる
    const document = { getElementById: el, querySelector: q => q.includes(':checked') ? { value: sex } : q.includes('name=sex') ? radio(q.match(/value=(\w+)/)[1]) : el(q), querySelectorAll: q => q.includes('.db') ? [0, 1, 2, 3, 4].map(i => el('db' + i)) : [el('sex')], createElement: make };
    const app = new Function('document', 'sessionStorage', 'localStorage', 'alert', 'DRUG_MASTER', 'DRUG_MASTER_META', 'createDrugSearch', 'drugSearchEscapeHtml',
      shared + page + ';return { pickDrug, clearAll, calculate, selDial, get: pharmacyContextGet, set: pharmacyContextSet };')(document, store, { removeItem() {} }, m => { throw Error(m); }, M, meta, o => { search = o; return { close() {} }; }, String);
    return Object.assign(app, { banners, shown: () => el('drugResult').innerHTML, el, setSex: v => { radio(v).checked = true; el('sex').on.input?.(); }, pick: id => search.onSelect({ id }), type: v => { el('drugInput').value = v; el('drugInput').on.input?.(); } });
  };
  open().pickDrug('doac004');
  let app = open();
  assert(app.shown() && app.banners.length === 1, '腎機能の引き継ぎが動かない');
  app.clearAll();
  assert.strictEqual(app.get(), null, 'クリアしても引き継ぎが残る');
  assert.strictEqual(app.banners.length, 0, 'クリアしても案内が残る');
  assert.strictEqual(open().shown(), '', 'クリアした薬が、開き直すと戻る');
  // 検索欄を書き換えたら、前の薬の用量表は残らず、CCr・透析の変更や開き直しでも戻らない。CCrは残す
  const alias = M.find(d => d.features.includes('renal') && d.ja[1]);
  for (const v of ['アピ', '']) for (const name of ['アピキサバン', alias.ja[1]]) {
    app = open(); app.set({ ccr: 42, selectedDrug: name });
    app = open(); assert(app.shown() && app.banners.length === 1, `${name}: 引き継ぎが動かない`);
    app.set({ selectedDrug: name });  // 別名のまま残っている引き継ぎも消す
    app.type(v);
    assert.deepStrictEqual([app.shown(), app.banners.length, app.get().selectedDrug, app.get().ccr], ['', 0, null, 42], '検索欄を書き換えても前の薬が残る、またはCCrまで消える');
    Object.entries({ age: 70, weight: 60, scr: 1.5 }).forEach(([k, x]) => { app.el(k).value = x; });
    app.calculate(); app.selDial('HD', app.el('x'));
    assert.deepStrictEqual([app.shown(), app.el('ccrVal').textContent], ['', '38.9'], 'CCrか透析を変えると前の薬が戻る');
    app = open(); assert.deepStrictEqual([app.shown(), app.banners.length], ['', 0], '検索欄から消した薬が、開き直すと戻る');
  }
  app.pick('doac004'); app = open(); assert(app.shown().includes('ダビガトラン')); app.pick(alias.id);
  assert(app.shown().includes(alias.ja[0]) && !app.shown().includes('ダビガトラン'), '選び直した薬が表示されない');
  assert.deepStrictEqual([app.get().selectedDrug, app.banners.length], [alias.ja[0], 0], '選び直しても前の薬の案内が残る');
  app.selDial('none', app.el('db0')); const before = app.shown(); app.selDial('HD', app.el('x'));
  assert.notStrictEqual(app.shown(), before, '透析を変えても用量表が描き直されない');
  app = open(); app.banners[0].kids[1].on.click();
  assert.deepStrictEqual([app.shown(), app.get()], ['', null], '案内の「×」が動かない');
  app.set({ selectedDrug: 'この画面にない薬' }); app = open(); app.type('アピ');
  assert.strictEqual(app.get().selectedDrug, 'この画面にない薬', '腎機能にない薬の引き継ぎまで消える');
  // 患者の値を変えたら、前のCCrと「◀ 現在」を残さない。薬の表は残す。変えた値は開き直しても残る
  const now = () => app.shown().includes('◀ 現在');
  const calc = v => { Object.entries({ age: '70', height: '', weight: '60', scr: v }).forEach(([k, x]) => { app.el(k).value = x; }); app.calculate(); };
  for (const k of ['age', 'height', 'weight', 'scr', 'sex']) {
    app = open(); app.selDial('none', app.el('db0')); calc('1.5'); app.pick('doac004');
    assert(now(), '「◀ 現在」が出ない');
    app.el(k).value = '50'; app.el(k).on.input?.();
    assert.deepStrictEqual([app.el('ccrVal').textContent, app.el('stageBadge').innerHTML, app.el('calcDetail').textContent, app.get().ccr, now()], ['—', '', '', null, false], `${k}を変えても前のCCrが残る`);
    assert(app.el('stageDesc').textContent.includes('計算し直して') && app.shown().includes('ダビガトラン'), '再計算の案内が出ない、または薬の表まで消える');
    if (k !== 'sex') assert.strictEqual(open().el(k).value, '50', `${k}: 開き直すと変える前の値に戻る`);
    app.selDial('HD', app.el('db1'));
    assert.strictEqual(app.el('stageBadge').innerHTML, '', '再計算の前に透析を変えるとステージが戻る');
  }
  // 計算後に透析を変えたら、ステージの表示も変わり、開き直しても選択が残る
  app.selDial('none', app.el('db0')); calc('1.5');
  assert(app.el('stageBadge').innerHTML.includes('G3b') && app.el('ccrVal').textContent === '38.9');
  app.selDial('HD', app.el('db1'));
  assert(app.el('stageBadge').innerHTML.includes('透析 (HD)') && app.el('stageDesc').textContent.includes('38.9'), '透析を変えてもステージの表示が前のまま');
  app = open(); calc('1.5');
  assert(app.el('stageBadge').innerHTML.includes('透析 (HD)'), '透析の選択が、開き直すと戻る');
  // CCrの計算。期待値は手計算（70歳）
  app = open(); app.clearAll();
  const ccr = (height, weight, scr) => {
    Object.entries({ age: '70', height, weight, scr }).forEach(([k, x]) => { const e = app.el(k); e.bad = x === 'bad'; e.value = e.bad ? '' : x; e.on.input?.(); });
    app.calculate();
    return [app.el('ccrVal').textContent, app.el('calcDetail').textContent];
  };
  const ok = (v, want, detail = '') => { const [c, d] = ccr(...v); assert.strictEqual(c, want, v.join('/')); assert(d.includes(detail), d); };
  ok(['', '60', '1.5'], '38.9', '実測体重');
  ok(['165', '', '1.0'], '58.2', '59.9 × 1.00 ÷ (72 × 1) = 58.2 mL/min　[標準体重]');
  ok(['165', '90', '1.0'], '69.9', '71.9 × 1.00 ÷ (72 × 1) = 69.9 mL/min　[補正体重(肥満)]');
  ok(['', '60', '0.855'], '68.2');  // 入力欄のstepに合わない値も計算する
  // 範囲の端は計算する
  for (const [v, want] of [[['100', '', '1'], '21.4'], [['220', '', '1'], '103.5'], [['', '20', '1'], '19.4'], [['', '300', '1'], '291.7'], [['', '60', '0.01'], '5833.3'], [['', '60', '30'], '1.9']]) ok(v, want);
  // 範囲外、または数字として読めない値は、計算を止めて直す項目と範囲を知らせ、前のCCrを残さない
  app.pick('doac004');
  const H = '身長は100〜220cm', W = '体重は20〜300kg', S = '血清クレアチニンは0.01〜30mg/dL';
  for (const [v, ...msgs] of [
    [['1.65', '', '1'], H], [['1.65', '60', '1'], H], [['0', '60', '1'], H], [['99.9', '60', '1'], H], [['220.1', '60', '1'], H], [['bad', '60', '1'], H],
    [['165', '6', '1'], W], [['', '-60', '1'], W], [['165', '0', '1'], W], [['', '19.9', '1'], W], [['', '300.1', '1'], W], [['165', 'bad', '1'], W],
    [['', '60', '88'], S], [['', '60', '0'], S], [['', '60', '0.009'], S], [['', '60', '30.1'], S], [['', '60', 'bad'], S], [['1.65', '6', '88'], H, W, S],
  ]) {
    ok(['165', '60', '1.0'], '58.3'); assert(now(), '「◀ 現在」が出ない');
    assert.throws(() => ccr(...v), e => [H, W, S].every(m => e.message.includes(m) === msgs.includes(m)), `${v.join('/')}: 範囲外でも計算する、または知らせる項目が違う`);
    assert.deepStrictEqual([app.el('ccrVal').textContent, app.el('stageBadge').innerHTML, app.get().ccr, now()], ['—', '', null, false], `${v.join('/')}: 前のCCrが残る`);
  }
  assert.throws(() => ccr('', '', '1'), /体重または身長/);
  assert.throws(() => ccr('', '60', ''), /血清クレアチニンを入力/);
  // 女性の係数0.85。性別は開き直しても残り、「クリア」で男性に戻る
  app.setSex('female'); ok(['', '60', '1.5'], '33.1', '× 0.85 ÷');
  app = open(); app.calculate();
  assert.strictEqual(app.el('ccrVal').textContent, '33.1', '女性の選択が、開き直すと男性に戻る');
  app.clearAll(); ok(['', '60', '1.5'], '38.9');
}
// 判定を出す3画面に、最終判断は薬剤師が行う旨の注意書きがある
for (const page of ['renal', 'crushing-checker', 'compatibility-checker']) {
  const body = fs.readFileSync(path.join(root, 'web', page, 'index.html'), 'utf8').split('<body>')[1];
  assert(/<div class="disclaimer">[^<]*最終判断は[^<]*薬剤師が行ってください/.test(body), `${page}: 最終判断の注意書きがない`);
}
console.log('OK', M.length, '剤');
