// Экран «Цены»: какие товары попадают, что сохраняется, суммы как из карточки товара. Данные выдуманные.
import 'fake-indexeddb/auto';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const S = await import('../site/src/store.js');
const { planPaste } = await import('../site/src/pastelist.js');
const { noPriceGroups, pricePatches, hasNoPrice } = await import('../site/src/prices.js');
const { totals, validateItem } = await import('../site/src/model.js');
const { centsToInput } = await import('../site/src/money.js');
const { buildOpis } = await import('../site/src/opis.js');
const { clientsInOrder } = await import('../site/src/order.js');

test('на экран попадают только товары без цены и без «Оплачено всего», по клиентам и по очереди', () => {
  const items = [
    { id: 'a3', clientId: 'cA', seq: 3, unitFen: null, paidFen: null },
    { id: 'b1', clientId: 'cB', seq: 1, unitFen: null, paidFen: null },
    { id: 'a2', clientId: 'cA', seq: 2, unitFen: 1000, paidFen: null }, // есть цена
    { id: 'a4', clientId: 'cA', seq: 4, unitFen: null, paidFen: 500 }, // есть «Оплачено всего»
    { id: 'a5', clientId: 'cA', seq: 5, unitFen: null, paidFen: null, deleted: true },
    { id: 'x6', clientId: 'cX', seq: 6, unitFen: null }, // клиента нет в порядке закупки — в конец
    { id: 'a0', clientId: 'cA', seq: 0, unitFen: 0, paidFen: null }, // цена 0 — это цена, не «без цены»
  ];
  const g = noPriceGroups(items, ['cA', 'cB']);
  assert.deepEqual(g.map((x) => [x.clientId, x.items.map((it) => it.id)]), [['cA', ['a3']], ['cB', ['b1']], ['cX', ['x6']]]);
  // То же условие, что totals().noPrice.
  assert.equal(items.filter(hasNoPrice).length, totals(items, () => null).noPrice);
});

test('сохраняются только заполненные строки; запятая и точка; неверная цена и количество — ошибка', () => {
  const base = { purchaseId: 'p', clientId: 'c', name: 'Шарф', qty: 1, unitFen: null, paidFen: null, status: 4, track: 'YT0000000000001' };
  const items = ['i1', 'i2', 'i3', 'i4', 'i5', 'i6', 'i7'].map((id) => ({ ...base, id }));
  const r = pricePatches(items, {
    i1: { price: '12,5' },
    i2: { price: '7.25', qty: '3' },
    i3: { price: '   ' }, // пустая — остаётся без цены
    i4: { qty: '2' }, // только количество — не сохраняется
    i5: { price: '12,345' },
    i6: { price: '5', qty: '0' },
    i7: { price: '0' },
  });
  assert.deepEqual(r.save.map((x) => [x.id, x.unitFen, x.qty]), [['i1', 1250, 1], ['i2', 725, 3], ['i7', 0, 1]]);
  assert.deepEqual(Object.keys(r.errors), ['i5', 'i6']);
  assert.match(r.errors.i5, /до 2 знаков/);
  assert.match(r.errors.i6, /Количество/);
  assert.deepEqual(Object.keys(r.warnings), ['i7']);
  assert.equal(r.save[0].name, 'Шарф');
  assert.equal(r.save[0].status, 4);
});

const LIST = 'вика\n1. шапка YT0000000000401\n2. кофта YT0000000000402\nсоня\n3. шарф YT0000000000403';

test('после сохранения цен: «без цены» меньше, суммы как из карточки товара, в истории — смена цены', async () => {
  await S.load();
  const p1 = await S.createPurchase({ name: 'Экран', startDate: '2026-12-01', rateMicro: 450000 });
  const p2 = await S.createPurchase({ name: 'Карточка', startDate: '2026-12-01', rateMicro: 450000 });
  for (const p of [p1, p2]) await S.applyPaste(p.id, planPaste(LIST, { clients: [...S.state.clients.values()] }));
  const prices = ['12,5', '7.25', ''];
  const qtys = ['1', '2', '1'];

  // Экран «Цены».
  const left = noPriceGroups(S.itemsOf(p1.id), clientsInOrder(S.purchaseById(p1.id))).flatMap((g) => g.items);
  assert.deepEqual(left.map((x) => x.name), ['шапка', 'кофта', 'шарф']);
  const rows = Object.fromEntries(left.map((it, i) => [it.id, { price: prices[i], qty: qtys[i] }]));
  const { save } = pricePatches(left, rows);
  for (const it of save) await S.saveItem(it);

  // Те же цены через карточку товара (как ItemForm: поля строками, validateItem, saveItem).
  for (const [i, it] of S.itemsOf(p2.id).entries()) {
    if (!prices[i]) continue;
    const form = { ...it, qty: qtys[i], unitFen: prices[i], paidFen: centsToInput(it.paidFen ?? null) };
    const v = validateItem(form, [...S.state.items.values()], it.id);
    await S.saveItem({ ...v.item, id: it.id, purchaseId: p2.id });
  }

  const t1 = totals(S.itemsOf(p1.id), S.purchaseById);
  const t2 = totals(S.itemsOf(p2.id), S.purchaseById);
  assert.equal(t1.noPrice, 1);
  assert.deepEqual([t1.fen, t1.kop, t1.qty], [1250 + 725 * 2, 563 + 653, 4]); // 12,50 ¥ × 0,45 = 5,625 → 5,63; 14,50 ¥ → 6,525 → 6,53
  assert.deepEqual([t1.fen, t1.kop, t1.qty, t1.noPrice], [t2.fen, t2.kop, t2.qty, t2.noPrice]);
  const strip = (it) => [it.name, it.unitFen, it.qty, it.status, it.track];
  assert.deepEqual(S.itemsOf(p1.id).map(strip), S.itemsOf(p2.id).map(strip));

  const first = S.itemsOf(p1.id)[0];
  const ev = S.eventsFor(first.id);
  assert.deepEqual(ev.map((e) => e.action), ['update', 'paste']); // новые сверху
  assert.deepEqual(ev[0].changes.unitFen, [null, 1250]);
  assert.equal(noPriceGroups(S.itemsOf(p1.id)).flatMap((g) => g.items).length, 1);
});

test('опись после цен: строка с ценой, «без цены» только у незаполненного', () => {
  const p = [...S.state.purchases.values()].find((x) => x.name === 'Экран');
  const o = buildOpis(S.itemsOf(p.id), p);
  const row = (name) => o.rows.find((r) => r.name.toLowerCase().includes(name));
  assert.equal(row('шапка').totalKop, 563);
  assert.equal(row('шапка').noPrice, 0);
  assert.equal(row('кофта').qty, 2);
  assert.equal(row('кофта').totalKop, 653);
  assert.equal(row('шарф').noPrice, 1);
  assert.equal(o.noPrice, 1);
  assert.equal(o.totalKop, 563 + 653);
});
