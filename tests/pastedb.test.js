// Вставка списка на «телефоне» (fake-indexeddb): клиенты, товары, история, сканер, товары без цены. Данные выдуманные.
import 'fake-indexeddb/auto';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const S = await import('../site/src/store.js');
const { planPaste } = await import('../site/src/pastelist.js');
const { parcelsText } = await import('../site/src/parcels.js');
const { arrivalLists } = await import('../site/src/arrivals.js');
const { totals, cargoTotals } = await import('../site/src/model.js');
const { buildOpis, exportRows } = await import('../site/src/opis.js');
const { clientsInOrder } = await import('../site/src/order.js');

const LIST = 'Закупка 5.12\nоля\n1. Шарф YT0000000000101\n2. Носки YT0000000000102\n3. YT0000000000103\nИра\n1. Кружка 777400000000104\n2. Плед 777400000000105';
let pid;

test('новая закупка из списка: клиент по имени берётся существующий, остальные создаются; товары ждут скана', async () => {
  await S.load();
  const olya = await S.createClient({ name: 'Оля' });
  const p = await S.createPurchase({ name: 'Закупка 5.12', startDate: '2026-12-05', rateMicro: 450000 });
  pid = p.id;
  const plan = planPaste(LIST, { existing: S.itemsOf(pid), clients: [...S.state.clients.values()] });
  assert.equal(await S.applyPaste(pid, plan), 5);

  const items = S.itemsOf(pid);
  assert.deepEqual(items.map((x) => [S.clientName(x.clientId), x.name, x.track, x.qty, x.status, x.paidFen, x.unitFen, x.photoId]), [
    ['Оля', 'Шарф', 'YT0000000000101', 1, 4, null, null, null],
    ['Оля', 'Носки', 'YT0000000000102', 1, 4, null, null, null],
    ['Оля', 'Посылка 3', 'YT0000000000103', 1, 4, null, null, null],
    ['Ира', 'Кружка', '777400000000104', 1, 4, null, null, null],
    ['Ира', 'Плед', '777400000000105', 1, 4, null, null, null],
  ]);
  assert.deepEqual(items.map((x) => x.seq), [1, 2, 3, 4, 5]);
  assert.equal(items[0].clientId, olya.id);
  assert.equal([...S.state.clients.values()].filter((c) => c.name === 'Ира').length, 1);
  assert.equal(S.purchaseById(pid).clientIds.length, 2);
  // В истории товара — «добавлен из списка».
  assert.deepEqual(S.eventsFor(items[0].id).map((e) => e.action), ['paste']);
  // В «Не отсканированы».
  const l = arrivalLists(items);
  assert.equal(`${l.done} из ${l.total}`, '0 из 5');
  assert.equal(l.waiting.length, 5);
});

test('повторная вставка: дополненный список добавляет только новое', async () => {
  const more = `${LIST}\n3. Варежки 777400000000106`;
  const plan = planPaste(more, { existing: S.itemsOf(pid), clients: [...S.state.clients.values()] });
  assert.equal(plan.dup, 5);
  assert.equal(plan.add, 1);
  await S.applyPaste(pid, plan);
  assert.equal(S.itemsOf(pid).length, 6);
  assert.equal([...S.state.clients.values()].filter((c) => c.name === 'Ира').length, 1);
});

test('«Скопировать список» и обратно: вставка своего же списка — всё повторы', () => {
  const p = S.purchaseById(pid);
  const r = parcelsText(p.name, S.itemsOf(pid), { clientName: S.clientName, clientOrder: clientsInOrder(p) });
  const plan = planPaste(r.text, { existing: S.itemsOf(pid), clients: [...S.state.clients.values()] });
  assert.equal(plan.add, 0);
  assert.equal(plan.dup, 6);
});

test('сканер отмечает вставленный товар как обычный', async () => {
  const r = await S.scanCode(pid, 'YT0000000000103', S.lookupTrack('YT0000000000103'));
  assert.equal(r.result, 'found');
  assert.equal(S.state.items.get(r.items[0].id).status, 7);
});

test('закупка без цен: суммы 0, «без цены» считается, опись строится', () => {
  const items = S.itemsOf(pid);
  const t = totals(items, S.purchaseById);
  assert.deepEqual([t.count, t.qty, t.fen, t.kop, t.noPrice], [6, 6, 0, 0, 6]);
  const c = cargoTotals(items, { cargos: [], cargoOf: () => '', purchaseById: S.purchaseById });
  assert.equal(c.all.noPrice, 6);
  const rows = exportRows(buildOpis(items, S.purchaseById(pid)));
  assert.equal(rows.length > 0, true);
});

test('«Ввести номер»: те же последние цифры в другой открытой закупке — отмечать только нажатием', async () => {
  const other = await S.createPurchase({ name: 'Другая', startDate: '2026-12-06', rateMicro: 450000 });
  await S.applyPaste(other.id, planPaste('Ира\n1. Сумка YT0000099000104', { clients: [...S.state.clients.values()] }));
  assert.deepEqual(S.purchasesWithEnding('0104', pid), ['Другая']);
  assert.deepEqual(S.purchasesWithEnding('00104', other.id), ['Закупка 5.12']);
  assert.deepEqual(S.purchasesWithEnding('104', pid), []); // меньше 4 знаков — рано
  assert.deepEqual(S.purchasesWithEnding('0105', pid), []);
  await S.archivePurchase(other.id, true); // закрытая закупка не мешает
  assert.deepEqual(S.purchasesWithEnding('0104', pid), []);
});
