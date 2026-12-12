// Экран «Забрать из PDD» должен объяснять, что произошло: сколько снимков в файле, когда сделан последний,
// есть ли новые с прошлого раза, почему из нового снимка не вышло товара. Данные выдуманы.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildPlan, splitBlocks, BLOCK_MARK } from '../site/src/pddimport.js';

const fx = (n) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8');
const block = (time, text) => `${BLOCK_MARK}\n${time}\n${text}\n`;
const ORDER = fx('zakaz-detali.txt'); // экран заказа PDD, номер 261115-100000000000001
const NOT_ORDER_OLD = '14:25\nLTE\n联系商家\n已签收';
const NOT_ORDER_NEW = '18:55\nLTE\n联系商家\n猜你喜欢';
const p1 = { id: 'p1', name: 'Декабрь', sessions: [], clientIds: [] };
const ctx = (over = {}) => ({ items: [], purchases: new Map([['p1', p1]]), activePurchaseId: 'p1', importedIds: new Set(), pending: [], ...over });
const T_OLD = '2026-11-18T14:25:00+03:00';
const T_IMPORT = '2026-11-20T10:00:00+03:00';
const T_NEW = '2026-12-12T18:55:00+03:00';

test('файл без новых снимков: видно, сколько снимков, когда последний и что новых нет', () => {
  const blocks = splitBlocks(block('2026-11-17T10:00:00+03:00', ORDER) + block(T_OLD, NOT_ORDER_OLD));
  const plan = buildPlan(blocks, ctx({ importedIds: new Set([blocks[0].id]), lastImportAt: T_IMPORT }));
  assert.equal(plan.total, 2);
  assert.equal(plan.lastTime, new Date(T_OLD).toISOString());
  assert.equal(plan.fresh, 0);
  assert.equal(plan.skipped, 1);
  assert.equal(plan.newItems.length, 0);
  // старый непонятый снимок остаётся в списке, но помечен как старый
  assert.equal(plan.unknown.length, 1);
  assert.equal(plan.unknown[0].fresh, false);
});

test('файл с новым снимком заказа PDD: один новый снимок, один новый товар', () => {
  const blocks = splitBlocks(block(T_OLD, NOT_ORDER_OLD) + block(T_NEW, ORDER));
  const plan = buildPlan(blocks, ctx({ lastImportAt: T_IMPORT }));
  assert.equal(plan.total, 2);
  assert.equal(plan.lastTime, new Date(T_NEW).toISOString());
  assert.equal(plan.fresh, 1);
  assert.equal(plan.newItems.length, 1);
  assert.equal(plan.newItems[0].pddOrderNo, '261115-100000000000001');
});

test('новый снимок не того экрана: в «Не понял» сверху, со временем и причиной; старые — ниже', () => {
  const blocks = splitBlocks(block(T_OLD, NOT_ORDER_OLD) + block('2026-11-18T14:26:00+03:00', `${NOT_ORDER_OLD}\n复制`) + block(T_NEW, NOT_ORDER_NEW));
  const plan = buildPlan(blocks, ctx({ lastImportAt: T_IMPORT }));
  assert.equal(plan.fresh, 1);
  assert.equal(plan.unknown.length, 3);
  assert.deepEqual(plan.unknown.map((u) => u.fresh), [true, false, false]);
  assert.equal(plan.unknown[0].time, new Date(T_NEW).toISOString());
  assert.match(plan.unknown[0].doubts[0], /не похоже ни на экран заказа, ни на экран логистики/);
  // среди старых — более поздний выше
  assert.ok(Date.parse(plan.unknown[1].time) > Date.parse(plan.unknown[2].time));
});

test('раньше ни разу не забирали: все снимки считаются новыми', () => {
  const plan = buildPlan(splitBlocks(block(T_OLD, NOT_ORDER_OLD) + block(T_NEW, ORDER)), ctx());
  assert.equal(plan.fresh, 2);
  assert.equal(plan.unknown[0].fresh, true);
});

test('новый снимок заказа, карточка которого уже есть: товар не задваивается, снимок виден в плане со временем', () => {
  const exist = { id: 'i1', purchaseId: 'p0', clientId: 'c1', name: 'Пижама', nameCn: 'x', variant: 'y', paidFen: 100, pddOrderNo: '261115-100000000000001', photoId: 'ph', status: 1, track: '' };
  const plan = buildPlan(splitBlocks(block(T_NEW, ORDER)), ctx({ items: [exist], lastImportAt: T_IMPORT }));
  assert.equal(plan.fresh, 1);
  assert.equal(plan.newItems.length, 0);
  assert.equal(plan.updates.length, 1);
  assert.equal(plan.updates[0].itemId, 'i1');
  assert.equal(plan.updates[0].time, new Date(T_NEW).toISOString());
  assert.deepEqual(plan.updates[0].patch, {});
});

test('снимок PDD без номера заказа со словом «天猫» в ленте: причина без утверждения, что это Taobao', () => {
  const plan = buildPlan(splitBlocks(block(T_NEW, `${NOT_ORDER_NEW}\n天猫同款 保温杯`)), ctx());
  assert.equal(plan.unknown.length, 1);
  assert.match(plan.unknown[0].doubts[0], /^на снимке нет ни заказа, ни списка заказов, ни трека/);
  assert.match(plan.unknown[0].doubts[0], /если снимали Pinduoduo/);
});
