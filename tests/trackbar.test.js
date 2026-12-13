// Черта «|» между номером и кнопкой «复制» на экране заказа PDD. iPhone иногда читает её как «1», «I» или «l»,
// и раньше такой знак прилипал к треку и к номеру заказа (жалоба пользователя 13.12.2026: «777…051» → «777…0511»).
// Все номера выдуманы; виды треков — как в настоящих снимках (申通 15 цифр с 77, 中通 14 с 79, 极兔 JT и 13 цифр…).
import 'fake-indexeddb/auto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { trackBeforeCopy, hasStrayTail, knownTrack, zeroForO } from '../site/src/ocr.js';
import { classifyAny, buildPlan, splitBlocks, BLOCK_MARK } from '../site/src/pddimport.js';

const STO = '777400000000051'; // 申通: 15 цифр
const ZTO1 = '79000000000001'; // 中通: 14 цифр, честно кончается на 1
const JT = 'JT0000000000051';
const TIME = '下单时间：2026-12-01 02:23:43';

test('настоящая черта: номер — всё, что до неё (как раньше)', () => {
  for (const [raw, want] of [[`${STO}|复制${TIME}`, STO], [`${STO} |复制`, STO], [`${STO} | 复制${TIME}`, STO], [`${STO}｜复制`, STO], [`${JT}|复制${TIME}`, JT], [`${JT} |复制`, JT], [STO, STO], [`${STO} 复制`, STO]]) {
    assert.deepEqual(trackBeforeCopy(raw), { track: want, stray: '', sure: true }, raw);
  }
});

test('черта прочитана как «1», «I» или «l», с пробелом и без, трек из цифр и с буквами: знак не попадает в трек', () => {
  for (const base of [STO, ZTO1, JT, 'YT0000000000001', '460000000000001', '9800000000001', 'DPK000000000001', 'SF1000000000001']) {
    for (const bar of ['1', 'I', 'l']) {
      for (const raw of [`${base} ${bar}复制${TIME}`, `${base}${bar}复制${TIME}`, `${base} ${bar} 复制`, `${base}${bar} 复制`]) {
        const r = trackBeforeCopy(raw);
        assert.equal(r.track, base, raw);
        assert.equal(r.stray, bar, raw);
        assert.equal(r.sure, true, raw);
      }
    }
  }
});

test('трек честно кончается на «1»: с настоящей чертой и без неё последняя цифра остаётся', () => {
  for (const raw of [`${ZTO1}|复制${TIME}`, `${ZTO1} |复制`, `${ZTO1}复制`, `${ZTO1} 复制`, ZTO1, 'JT0000000000001|复制', 'JT0000000000001复制']) {
    assert.equal(trackBeforeCopy(raw).track, raw.match(/^[A-Z0-9]+/)[0], raw);
    assert.equal(trackBeforeCopy(raw).stray, '', raw);
  }
  // а если к такому треку прилипла ещё и черта — уходит только она
  assert.equal(trackBeforeCopy(`${ZTO1} 1复制`).track, ZTO1);
  assert.equal(trackBeforeCopy(`${ZTO1}1复制`).track, ZTO1);
});

test('вид трека незнаком: отдельный знак перед «复制» убирается с пометкой, приклеенная «1» остаётся', () => {
  const odd = '1234567890'; // такого вида в настоящих снимках не было
  assert.deepEqual(trackBeforeCopy(`${odd} 1复制`), { track: odd, stray: '1', sure: false });
  assert.deepEqual(trackBeforeCopy(`${odd} I 复制`), { track: odd, stray: 'I', sure: false });
  assert.deepEqual(trackBeforeCopy(`${odd}l复制`), { track: odd, stray: 'l', sure: false });
  // приклеенная «1» у незнакомого номера может быть его цифрой — не трогаем
  assert.deepEqual(trackBeforeCopy(`${odd}1复制`), { track: `${odd}1`, stray: '', sure: true });
  // настоящая черта есть — до неё всё номер, даже отдельная «1»
  assert.deepEqual(trackBeforeCopy(`${odd} 1|复制`), { track: `${odd}1`, stray: '', sure: true });
  // «复制» рядом нет — не угадываем
  assert.deepEqual(trackBeforeCopy(`${odd} 1`), { track: `${odd}1`, stray: '', sure: true });
});

test('таблица видов треков — только то, что встречалось в настоящих снимках', () => {
  for (const t of [STO, ZTO1, '73000000000000', '460000000000000', '9800000000000', '8200000000000', 'YT0000000000000', JT, 'DPK000000000000', 'SF1000000000001']) assert.ok(knownTrack(t), t);
  for (const t of [`${STO}1`, `${ZTO1}1`, `${JT}1`, `${STO}L`, '1234567890', 'YTO000000000000', '']) assert.ok(!knownTrack(t), t);
});

// Экран заказа PDD, как на снимке пользователя: «订单号 … | 复制», «物流公司», «快递单号 … | 复制下单时间».
const screen = (orderLine, trackLine) => readFileSync(new URL('./fixtures/zakaz-otpravlen.txt', import.meta.url), 'utf8').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  .map((l) => (l.startsWith('订单号') ? orderLine : l.startsWith('快递单号') ? trackLine : l));
const ORDER = '261111-800000000000008';

test('экран заказа PDD: черта как «1» у трека и у номера заказа — в разборе точные номера, без сомнений', () => {
  const base = classifyAny(screen(`订单号：${ORDER} | 复制`, `快递单号：${STO} | 复制`));
  assert.equal(base.track, STO);
  assert.equal(base.orderNo, ORDER);
  for (const [o, t] of [[`订单号：${ORDER} 1复制`, `快递单号：${STO} 1复制`], [`订单号：${ORDER}1复制`, `快递单号：${STO}1复制${TIME}`], [`订单号：${ORDER} I 复制`, `快递单号：${STO} I 复制${TIME}`], [`订单号：${ORDER}l复制`, `快递单号：${STO}l复制`],
    [`订单号：${ORDER} 1 复制商品快照：发生交易争议时，可作为判断依据＞支付方式：支付宝`, `快递单号：${STO} 1 复制${TIME}`]]) {
    const r = classifyAny(screen(o, t));
    assert.equal(r.track, STO, t);
    assert.equal(r.orderNo, ORDER, o);
    assert.equal(r.carrier, base.carrier);
    assert.deepEqual(r.doubts, base.doubts, `${o} / ${t}`);
  }
});

test('экран заказа PDD: значение на следующей строке после «快递单号：» (в файле 13.12 так прочитаны два заказа 邮政) — прилипшая «1» снимается', () => {
  // В настоящем файле пользователя от 13.12 лишняя «1» была только у треков, которые сами кончаются на «1»:
  // «…71|复制» прочитано как «…711复制» (черта после единицы сливается с ней). Номера здесь выдуманы.
  const POST = '9800000000071'; // 邮政: 13 цифр
  const nextLine = (value) => screen(`订单号：${ORDER} | 复制`, '快递单号：').flatMap((l) => (l === '快递单号：' ? [l, value] : [l]));
  for (const value of [`${POST}1复制`, `${POST} 1复制`, `${POST}|复制`, `${POST} | 复制`, `${POST}复制`, POST]) {
    const r = classifyAny(nextLine(value));
    assert.equal(r.track, POST, value);
    assert.equal(r.orderNo, ORDER, value);
    assert.ok(!r.doubts.some((d) => /трек/.test(d)), value);
  }
});

test('экран заказа PDD: трек незнакомого вида с отдельным знаком перед «复制» — пометка «проверьте трек»', () => {
  const r = classifyAny(screen(`订单号：${ORDER} | 复制`, '快递单号：1234567890 1复制'));
  assert.equal(r.track, '1234567890');
  assert.ok(r.doubts.some((d) => /проверьте трек 1234567890/.test(d)), JSON.stringify(r.doubts));
});

test('экран заказа PDD: номер заказа необычной длины по-прежнему с пометкой, «1» не отрезается наугад', () => {
  const r = classifyAny(screen('订单号：261111-80000000000081 | 复制', `快递单号：${STO} | 复制`));
  assert.equal(r.orderNo, '261111-80000000000081');
  assert.ok(r.doubts.some((d) => /необычной длины/.test(d)));
});

// ——— Починка уже записанных карточек ———
const card = (over) => ({ id: 'i1', purchaseId: 'p1', clientId: 'c1', name: 'Плед', nameCn: 'x', variant: 'y', paidFen: 1590, photoId: 'ph', status: 4, qty: 1, carrier: '申通快递 (STO)', note: 'моя заметка', ...over });
const file = (lines, time = '2026-12-13T09:22:00+03:00') => `${BLOCK_MARK}\n${time}\n${lines.join('\n')}\n`;
const ctx = (items, blocks, imported = true) => ({ items, purchases: new Map([['p1', { id: 'p1', name: 'Т', sessions: [], clientIds: [] }]]), activePurchaseId: 'p1', importedIds: new Set(imported ? blocks.map((b) => b.id) : []), pending: [] });
const SNAP = screen(`订单号：${ORDER} 1复制`, `快递单号：${STO} 1复制${TIME}`);

test('починка: в карточке «верный трек + лишний знак» и такой же номер заказа — снимок (уже забранный) их исправляет', () => {
  for (const tail of ['1', 'I', 'L']) {
    const blocks = splitBlocks(file(SNAP));
    const plan = buildPlan(blocks, ctx([card({ track: `${STO}${tail}`, pddOrderNo: `${ORDER}1` })], blocks));
    assert.equal(plan.skipped, 1); // снимок уже забирали — новых товаров и дополнений нет
    assert.equal(plan.newItems.length, 0);
    assert.equal(plan.updates.length, 0);
    assert.deepEqual(plan.fixes, [{ itemId: 'i1', blockId: blocks[0].id, patch: { track: STO, pddOrderNo: ORDER }, was: { track: `${STO}${tail}`, pddOrderNo: `${ORDER}1` } }]);
  }
});

test('починка: испорчен только трек; меняется только он', () => {
  const blocks = splitBlocks(file(SNAP));
  const plan = buildPlan(blocks, ctx([card({ track: `${STO}1`, pddOrderNo: ORDER })], blocks));
  assert.deepEqual(plan.fixes.map((f) => f.patch), [{ track: STO }]);
});

test('починка не трогает верные карточки, чужие заказы и треки, отличающиеся не одним знаком', () => {
  const blocks = splitBlocks(file(SNAP));
  for (const c of [card({ track: STO, pddOrderNo: ORDER }), card({ track: `${STO}1`, pddOrderNo: '261111-800000000000009' }), card({ track: `${STO}11`, pddOrderNo: ORDER }), card({ track: `${STO}7`, pddOrderNo: ORDER }),
    card({ track: '777400000000099', pddOrderNo: ORDER }), card({ track: `${STO}1`, pddOrderNo: ORDER, deleted: true })]) {
    assert.deepEqual(buildPlan(blocks, ctx([c], blocks)).fixes, [], JSON.stringify(c));
  }
  // трек в карточке честно кончается на 1 и совпадает со снимком
  const honest = splitBlocks(file(screen(`订单号：${ORDER} | 复制`, `快递单号：${ZTO1} | 复制`)));
  assert.deepEqual(buildPlan(honest, ctx([card({ track: ZTO1, pddOrderNo: ORDER })], honest)).fixes, []);
});

test('починка: новый снимок заказа, у карточки которого прилипла «1» к номеру заказа, — второй товар не создаётся', () => {
  const blocks = splitBlocks(file(SNAP));
  const plan = buildPlan(blocks, ctx([card({ track: `${STO}1`, pddOrderNo: `${ORDER}1` })], blocks, false));
  assert.equal(plan.newItems.length, 0);
  assert.equal(plan.updates.length, 1);
  assert.equal(plan.fixes.length, 1);
});

test('починка: несколько снимков одного заказа — одно исправление; 15 карточек — 15 исправлений', () => {
  const orders = Array.from({ length: 15 }, (_, k) => [`261201-1000000000000${String(k).padStart(2, '0')}`, `7774000000000${String(k).padStart(2, '0')}`]);
  const text = orders.map(([o, t], k) => file(screen(`订单号：${o} 1复制`, `快递单号：${t} 1复制${TIME}`), `2026-12-13T09:${String(10 + k)}:00+03:00`)).join('') + file(SNAP) + file(SNAP, '2026-12-13T09:40:00+03:00');
  const blocks = splitBlocks(text);
  const items = [...orders.map(([o, t], k) => card({ id: `c${k}`, track: `${t}1`, pddOrderNo: `${o}1` })), card({ track: `${STO}1`, pddOrderNo: `${ORDER}1` })];
  const plan = buildPlan(blocks, ctx(items, blocks));
  assert.equal(plan.fixes.length, 16);
  for (const f of plan.fixes) assert.ok(f.patch.track?.length === 15 && /^\d{6}-\d{15}$/.test(f.patch.pddOrderNo), JSON.stringify(f));
});

test('починка на «телефоне»: «Записать» меняет трек и номер заказа, остальные поля те же, в истории — «исправлено автоматически»', async () => {
  const S = await import('../site/src/store.js');
  await S.load();
  const c = await S.createClient({ name: 'Катя Тест' });
  const p = await S.createPurchase({ name: 'Декабрь', startDate: '2026-12-01', rateMicro: 450000 });
  const { emptyItem } = await import('../site/src/model.js');
  const before = await S.saveItem({ ...emptyItem(p.id, c.id), name: 'Плед', nameCn: '毯子', variant: '灰色', qty: 2, paidFen: 1590, track: `${STO}1`, pddOrderNo: `${ORDER}1`, carrier: '申通快递 (STO)', status: 4, note: 'моя заметка', orderDate: '2026-12-13' });
  const id = before.id || [...S.state.items.values()].find((x) => x.name === 'Плед').id;
  const blocks = splitBlocks(file(SNAP));
  const plan = buildPlan(blocks, { items: [...S.state.items.values()], purchases: S.state.purchases, activePurchaseId: p.id, importedIds: new Set(blocks.map((b) => b.id)), pending: [] });
  assert.equal(plan.fixes.length, 1);
  const res = await S.applyImport(plan);
  assert.equal(res.fixed, 1);
  assert.equal(res.created, 0);
  const it = S.state.items.get(id);
  assert.equal(it.track, STO);
  assert.equal(it.pddOrderNo, ORDER);
  assert.deepEqual([it.name, it.nameCn, it.variant, it.qty, it.paidFen, it.carrier, it.status, it.note, it.orderDate, it.clientId], ['Плед', '毯子', '灰色', 2, 1590, '申通快递 (STO)', 4, 'моя заметка', '2026-12-13', c.id]);
  const ev = S.eventsFor(id).find((e) => e.action === 'track-fix');
  assert.ok(ev, 'нет записи в истории');
  assert.deepEqual(ev.changes.track, [`${STO}1`, STO]);
  assert.deepEqual(ev.changes.pddOrderNo, [`${ORDER}1`, ORDER]);
  // второй «Забрать» того же файла: исправлять больше нечего
  const again = buildPlan(blocks, { items: [...S.state.items.values()], purchases: S.state.purchases, activePurchaseId: p.id, importedIds: new Set(blocks.map((b) => b.id)), pending: [] });
  assert.deepEqual(again.fixes, []);
});

test('hasStrayTail: только один лишний знак «1», «I» или «L» в конце', () => {
  assert.ok(hasStrayTail('7774000000000511', '777400000000051'));
  assert.ok(hasStrayTail('777400000000051l', '777400000000051'));
  assert.ok(!hasStrayTail('777400000000051', '777400000000051'));
  assert.ok(!hasStrayTail('7774000000000512', '777400000000051'));
  assert.ok(!hasStrayTail('1', ''));
});

// ——— Ноль после «YT», прочитанный буквой O (圆通) ———
// В настоящих файлах пользователя 12.12 и 13.12.2026 так прочитаны 26 снимков: на экране «YT0» + 12 цифр, в тексте «YTO» + 12 цифр.
// У других перевозчиков буква на месте цифры не встречалась. Номера выдуманы.
const YT0 = 'YT0700000000012'; // как на экране
const YTO = 'YTO700000000012'; // как прочитал iPhone
const ytScreen = (trackLine, carrierLine = '物流公司：圆通快递', orderLine = `订单号：${ORDER} | 复制`) => screen(orderLine, trackLine)
  .flatMap((l) => (l.startsWith('物流公司') ? (carrierLine ? [carrierLine] : []) : [l]));

test('«YTO» + 12 цифр — это «YT0» + 12 цифр; правило узкое', () => {
  assert.equal(zeroForO(YTO), YT0);
  assert.equal(zeroForO(YTO, '圆通快递'), YT0);
  assert.ok(knownTrack(zeroForO(YTO)));
  // назван другой перевозчик — не трогаем
  assert.equal(zeroForO(YTO, '中通快递'), YTO);
  // верный трек и другие длины — как есть
  for (const t of [YT0, 'YT7600000000012', 'YTO70000000001', 'YTO7000000000123', 'YTOO00000000012']) assert.equal(zeroForO(t), t, t);
  // другие перевозчики и буква O в других местах в настоящих снимках не встречались — не трогаем
  for (const t of ['JTO000000000012', 'SFO000000000012', 'DPK000000000012', 'DPKO00000000012', '7774O0000000051', '79O00000000001', 'YT07O0000000012']) assert.equal(zeroForO(t), t, t);
});

test('строка трека 圆通: «YTO…» с чертой, без неё и с прилипшей «1» — в трек идёт «YT0…»', () => {
  for (const raw of [`${YTO}|复制${TIME}`, `${YTO} |复制`, `${YTO} | 复制`, `${YTO}复制`, `${YTO} 复制`, YTO, `${YTO} `]) {
    assert.deepEqual(trackBeforeCopy(raw, '圆通快递'), { track: YT0, stray: '', sure: true, zero: true }, raw);
    assert.deepEqual(trackBeforeCopy(raw), { track: YT0, stray: '', sure: true, zero: true }, `${raw} без перевозчика`);
  }
  const one = 'YTO700000000011'; // на экране «YT0…11», черта после единицы слилась с ней
  assert.deepEqual(trackBeforeCopy(`${one}1复制`, '圆通快递'), { track: 'YT0700000000011', stray: '1', sure: true, zero: true });
  // верно прочитанный трек не меняется и пометки «zero» нет
  assert.deepEqual(trackBeforeCopy(`${YT0}|复制`, '圆通快递'), { track: YT0, stray: '', sure: true });
  assert.deepEqual(trackBeforeCopy('YT7600000000012|复制', '圆通快递'), { track: 'YT7600000000012', stray: '', sure: true });
  // 德邦 «DPK» + 12 цифр — настоящий вид
  assert.deepEqual(trackBeforeCopy('DPK000000000012|复制', '德邦快递'), { track: 'DPK000000000012', stray: '', sure: true });
});

test('экран заказа PDD: перевозчик 圆通 или не назван — трек «YT0…»; назван другой — как прочитано', () => {
  const ok = classifyAny(ytScreen(`快递单号：${YT0}|复制${TIME}`));
  for (const lines of [ytScreen(`快递单号：${YTO}|复制${TIME}`), ytScreen(`快递单号：${YTO} |复制`), ytScreen(`快递单号：${YTO}|复制`, '')]) {
    const r = classifyAny(lines);
    assert.equal(r.track, YT0);
    assert.equal(r.orderNo, ORDER);
    assert.deepEqual(r.doubts, ok.doubts);
  }
  assert.equal(classifyAny(ytScreen(`快递单号：${YTO}|复制`)).carrier, ok.carrier);
  assert.equal(classifyAny(ytScreen(`快递单号：${YTO}|复制`, '物流公司：中通快递')).track, YTO);
  assert.equal(classifyAny(ytScreen('快递单号：DPK000000000012|复制', '物流公司：德邦快递')).track, 'DPK000000000012');
});

test('экран логистики PDD: «圆通快递：YTO…» — трек «YT0…»', () => {
  const r = classifyAny([`圆通快递：${YTO}`, '复制', `订单编号：${ORDER}`, '复制', '已签收']);
  assert.equal(r.kind, 'logistics');
  assert.equal(r.track, YT0);
  assert.equal(classifyAny([`极兔速递：JT0000000000051`, '复制', `订单编号：${ORDER}`]).track, 'JT0000000000051');
});

test('починка: в карточке «YTO…», снимок того же заказа (уже забранный) — трек становится «YT0…»', () => {
  const blocks = splitBlocks(file(ytScreen(`快递单号：${YTO}|复制${TIME}`)));
  const plan = buildPlan(blocks, ctx([card({ track: YTO, pddOrderNo: ORDER, carrier: '圆通快递 (YTO)' })], blocks));
  assert.equal(plan.newItems.length, 0);
  assert.deepEqual(plan.fixes, [{ itemId: 'i1', blockId: blocks[0].id, patch: { track: YT0 }, was: { track: YTO, pddOrderNo: ORDER }, zero: true }]);
  // трек уже верный, чужой заказ, удалённая карточка, другой трек с «YTO» — ничего
  for (const c of [card({ track: YT0, pddOrderNo: ORDER }), card({ track: YTO, pddOrderNo: '261111-800000000000009' }), card({ track: YTO, pddOrderNo: ORDER, deleted: true }), card({ track: 'YTO700000000099', pddOrderNo: ORDER })]) {
    assert.deepEqual(buildPlan(blocks, ctx([c], blocks)).fixes, [], JSON.stringify(c));
  }
  // в карточке и буква O, и прилипшая «1»
  const both = splitBlocks(file(ytScreen('快递单号：YTO7000000000111复制')));
  assert.deepEqual(buildPlan(both, ctx([card({ track: 'YTO7000000000111', pddOrderNo: ORDER })], both)).fixes.map((f) => [f.patch, f.zero]), [[{ track: 'YT0700000000011' }, true]]);
});

test('починка на «телефоне»: «YTO…» → «YT0…», в истории — «ноль был прочитан буквой O»', async () => {
  const S = await import('../site/src/store.js');
  const { emptyItem } = await import('../site/src/model.js');
  const p = S.activePurchase();
  const c = [...S.state.clients.values()][0];
  const no = '261111-800000000000777';
  await S.saveItem({ ...emptyItem(p.id, c.id), name: 'Шарф', nameCn: '围巾', qty: 1, paidFen: 990, track: YTO, pddOrderNo: no, carrier: '圆通快递 (YTO)', status: 4, note: 'заметка' });
  const id = [...S.state.items.values()].find((x) => x.name === 'Шарф').id;
  const blocks = splitBlocks(file(ytScreen(`快递单号：${YTO}|复制${TIME}`, '物流公司：圆通快递', `订单号：${no} | 复制`)));
  const plan = buildPlan(blocks, { items: [...S.state.items.values()], purchases: S.state.purchases, activePurchaseId: p.id, importedIds: new Set(blocks.map((b) => b.id)), pending: [] });
  assert.equal(plan.fixes.length, 1);
  assert.equal((await S.applyImport(plan)).fixed, 1);
  const it = S.state.items.get(id);
  assert.deepEqual([it.track, it.pddOrderNo, it.name, it.paidFen, it.carrier, it.status, it.note], [YT0, no, 'Шарф', 990, '圆通快递 (YTO)', 4, 'заметка']);
  const ev = S.eventsFor(id).find((e) => e.action === 'track-zero');
  assert.ok(ev, 'нет записи в истории');
  assert.deepEqual(ev.changes.track, [YTO, YT0]);
});
