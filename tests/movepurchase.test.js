// Перенос выбранных клиентов в другую закупку или в новую (movepurchase.js + store.moveClients). Данные выдуманные.
import 'fake-indexeddb/auto';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const S = await import('../site/src/store.js');
const { emptyItem, totals, cargoPairs } = await import('../site/src/model.js');
const { planMove, countItems } = await import('../site/src/movepurchase.js');
const { myItems } = await import('../site/src/cargocheck.js');
const { buildOpis } = await import('../site/src/opis.js');
const { clientsInOrder } = await import('../site/src/order.js');

const R1 = { stepKop: 1, mode: 'math' };
const R100 = { stepKop: 100, mode: 'up' };
let A, B, C, olya, ira, katya, K1, K2;
const ids = {};
const add = async (p, c, name, extra = {}) => {
  const it = await S.saveItem({ ...emptyItem(p.id, c.id), name, qty: 1, unitFen: 1000, ...extra });
  ids[name] = it.id;
  return it;
};
const item = (name) => S.state.items.get(ids[name]);

test('подготовка: закупка А (курс 0,45) с тремя клиентами, Б (курс 0,50, до рубля вверх), закрытая В', async () => {
  await S.load();
  K1 = await S.addCargo('Карго 1');
  K2 = await S.addCargo('Карго 2');
  A = await S.createPurchase({ name: 'Закупка А', startDate: '2026-12-01', rateMicro: 450000, rounding: R1 });
  B = await S.createPurchase({ name: 'Закупка Б', startDate: '2026-12-05', rateMicro: 500000, rounding: R100 });
  C = await S.createPurchase({ name: 'Закупка В', startDate: '2026-11-01', rateMicro: 450000, rounding: R1 });
  olya = await S.createClient({ name: 'Оля' });
  ira = await S.createClient({ name: 'Ира' });
  katya = await S.createClient({ name: 'Катя' });
  await S.startOrdering(A.id, olya.id);
  await S.startOrdering(A.id, katya.id);
  await S.startOrdering(A.id, ira.id); // сессия Иры не закрыта
  await add(A, olya, 'Шарф', { track: 'YT0000000000101', status: 7 }); // «Приехал» по скану
  await add(A, olya, 'Носки', { track: 'YT0000000000102', status: 4, qty: 3 });
  await add(A, olya, 'Варежки');
  await S.deleteItem(ids['Варежки']); // удалённый тоже переезжает
  await add(A, katya, 'Плед', { track: 'YT0000000000103' });
  await add(A, ira, 'Кружка', { track: 'YT0000000000104', unitFen: 2550 });
  await add(B, ira, 'Сумка', { track: 'YT0000000000105' });
  await add(B, ira, 'Ремень');
  await S.setCargo(A.id, olya.id, K1.id);
  await S.setCargo(A.id, ira.id, K1.id);
  await S.setCargo(B.id, ira.id, K2.id);
  await add(C, katya, 'Старое');
  await S.archivePurchase(C.id, true);
  // Правка описи А ссылается на «Шарф» и «Носки».
  const o = buildOpis(S.itemsOf(A.id), S.purchaseById(A.id));
  const row = o.rows.find((r) => r.name === 'Шарф');
  await S.opisEdit(A.id, row.keys, row.itemIds, { qty: 5 });
  assert.equal(countItems(A.id, [olya.id, ira.id], [...S.state.items.values()]), 3);
});

test('план: предупреждения о курсе и о карго, которое останется в той закупке', () => {
  const plan = planMove(S.purchaseById(A.id), S.purchaseById(B.id), [ira.id, olya.id], [...S.state.items.values()]);
  assert.deepEqual(plan.clientIds, [olya.id, ira.id]); // в порядке закупки А
  assert.deepEqual(plan.warnings, [{ kind: 'rate' }, { kind: 'cargo', clientId: ira.id, cargoId: K2.id }]);
  assert.equal(plan.count, 3);
  assert.equal(plan.items.length, 4); // с удалённым
});

test('перенос в другую закупку: товары, удалённые, карго, клиенты, порядок оформления, очередь, суммы', async () => {
  const before = { A: totals(S.itemsOf(A.id), S.purchaseById), B: totals(S.itemsOf(B.id), S.purchaseById) };
  assert.deepEqual([before.A.fen, before.A.kop, before.B.fen, before.B.kop], [1000 + 3000 + 1000 + 2550, 450 + 1350 + 450 + 1148, 2000, 1000]);
  const seqB = Math.max(...S.itemsOf(B.id).map((x) => x.seq));
  const snap = (n) => { const x = item(n); return [x.status, x.track, x.qty, x.unitFen, x.clientId, x.deleted]; };
  const was = ['Шарф', 'Носки', 'Варежки', 'Кружка'].map(snap);

  const to = await S.moveClients(A.id, [ira.id, olya.id], { toId: B.id });
  assert.equal(to.id, B.id);
  // Товары (и удалённый) — в Б, остальное не тронуто, «Приехал» остаётся.
  for (const n of ['Шарф', 'Носки', 'Варежки', 'Кружка']) assert.equal(item(n).purchaseId, B.id, n);
  assert.deepEqual(['Шарф', 'Носки', 'Варежки', 'Кружка'].map(snap), was);
  assert.equal(item('Шарф').status, 7);
  assert.equal(item('Плед').purchaseId, A.id);
  // Очередь: после всех товаров Б, порядок клиентов и товаров сохранён.
  assert.deepEqual(['Шарф', 'Носки', 'Варежки', 'Кружка'].map((n) => item(n).seq), [seqB + 1, seqB + 2, seqB + 3, seqB + 4]);
  // Карго: у Оли переехало, у Иры осталось карго закупки Б; в А их больше нет.
  const pa = S.purchaseById(A.id);
  const pb = S.purchaseById(B.id);
  assert.deepEqual(pb.cargoByClient, { [ira.id]: K2.id, [olya.id]: K1.id });
  assert.deepEqual(pa.cargoByClient, {});
  // Клиенты и порядок оформления.
  assert.deepEqual(pa.clientIds, [katya.id]);
  assert.deepEqual(pa.sessions.map((s) => s.clientId), [katya.id]);
  assert.deepEqual(pb.clientIds, [ira.id, olya.id]);
  assert.deepEqual(clientsInOrder(pb), [ira.id, olya.id]);
  // Суммы: А без них, Б пересчитаны по курсу Б (до рубля вверх).
  const tA = totals(S.itemsOf(A.id), S.purchaseById);
  const tB = totals(S.itemsOf(B.id), S.purchaseById);
  assert.deepEqual([tA.fen, tA.kop], [1000, 450]);
  assert.deepEqual([tB.fen, tB.kop], [2000 + 1000 + 3000 + 2550, 1000 + 500 + 1500 + 1300]);
  // История товара.
  const ev = S.eventsFor(ids['Шарф'])[0];
  assert.equal(ev.action, 'move-purchase');
  assert.deepEqual(ev.changes, { purchaseId: [A.id, B.id] });
  // Опись А с правкой, ссылавшейся на ушедшие товары, строится; Б тоже.
  const oa = buildOpis(S.itemsOf(A.id), pa);
  assert.deepEqual(oa.rows.map((r) => [r.name, r.qty]), [['Плед', 1]]);
  const ob = buildOpis(S.itemsOf(B.id), pb);
  assert.equal(ob.rows.find((r) => r.name === 'Шарф').qty, 1); // правка А в Б не переносится
});

test('сверка с карго и «Клиенты» показывают клиента в той закупке', () => {
  const open = [...S.state.purchases.values()].filter((p) => !p.archived);
  const all = [...S.state.items.values()];
  const k1 = myItems(open, all, S.cargoList(), K1.id);
  assert.deepEqual(k1.map((x) => [x.name, x.purchaseId]), [['Шарф', B.id], ['Носки', B.id]]);
  const pairs = cargoPairs(open, all.filter((x) => !x.deleted), S.cargoList());
  const pairOf = (c) => pairs.filter((x) => x.clientId === c.id).map((x) => [x.purchaseId, x.cargoId, x.items.length]);
  assert.deepEqual(pairOf(olya), [[B.id, K1.id, 2]]);
  assert.deepEqual(pairOf(ira), [[B.id, K2.id, 3]]);
});

test('закрытая закупка: ни из неё, ни в неё; при ошибке ничего не меняется', async () => {
  const rev = (id) => S.purchaseById(id).rev;
  const r = [rev(A.id), rev(C.id), item('Плед').rev];
  await assert.rejects(S.moveClients(A.id, [katya.id], { toId: C.id }), /закрыта/);
  await assert.rejects(S.moveClients(C.id, [katya.id], { toId: A.id }), /закрыта/);
  await assert.rejects(S.moveClients(A.id, [], { toId: B.id }), /ни один клиент/);
  assert.deepEqual([rev(A.id), rev(C.id), item('Плед').rev], r);
  assert.equal(item('Старое').purchaseId, C.id);
});

test('новая закупка из выбранных: курс и округление этой, дата по умолчанию её же', async () => {
  const n = await S.moveClients(A.id, [katya.id], { create: { name: ' Новая ' } });
  assert.deepEqual([n.name, n.startDate, n.rateMicro, n.rounding, n.archived], ['Новая', '2026-12-01', 450000, R1, false]);
  assert.deepEqual(n.clientIds, [katya.id]);
  assert.equal(item('Плед').purchaseId, n.id);
  assert.equal(item('Плед').seq, 1);
  assert.deepEqual(S.purchaseById(A.id).clientIds, []);
  assert.deepEqual(totals(S.itemsOf(n.id), S.purchaseById).kop, 450);
  const d = await S.moveClients(B.id, [olya.id], { create: { name: 'С датой', startDate: '2026-12-09' } });
  assert.equal(d.startDate, '2026-12-09');
  assert.equal(d.rateMicro, 500000);
  assert.deepEqual(d.cargoByClient, { [olya.id]: K1.id });
});
