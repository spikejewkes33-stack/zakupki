// Сверка со списком карго (cargocheck.js). Только выдуманные треки и имена.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCargoList, myItems, checkCargo, copyLines } from '../site/src/cargocheck.js';

test('разбор списка карго: переносы, пробелы, запятые, точки с запятой, табы; мусор отдельно; номера строк молча', () => {
  const text = 'YT0000000000701\nyt 0000000000702? нет\tYT0000000000703;YT0000000000704,  987600000705\n'
    + '1. YT0000000000706 вес 2,5кг 06.12.2026 мест: 3\n(YT0000000000707)';
  const r = parseCargoList(text);
  // «yt 0000000000702» с пробелом внутри — два куска: «yt» уходит в мусор, «0000000000702?» (13 цифр) — трек.
  assert.deepEqual(r.tracks, ['YT0000000000701', '0000000000702', 'YT0000000000703', 'YT0000000000704', '987600000705', 'YT0000000000706', 'YT0000000000707']);
  assert.deepEqual(r.junk, ['yt', 'нет', 'вес', '2', '5кг', '06.12.2026', 'мест:', '3']);
  assert.equal(r.dups, 0);
});

test('дубли убираются, регистр, пробелы по краям и кириллица-двойник не мешают', () => {
  const r = parseCargoList('YT0000000000801\nyt0000000000801\n  YT0000000000801  \nУТ0000000000801\nYT0000000000802');
  assert.deepEqual(r.tracks, ['YT0000000000801', 'YT0000000000802']);
  assert.equal(r.dups, 3);
  assert.deepEqual(r.junk, []);
  assert.deepEqual(parseCargoList('').tracks, []);
});

// Данные: две открытые закупки, одна закрытая; карго K1 и K2.
const cargos = [{ id: 'K1', name: 'Карго 1' }, { id: 'K2', name: 'Карго 2' }];
const p1 = { id: 'p1', name: 'Закупка 1', clientIds: ['vika', 'sonya', 'lena'], cargoByClient: { vika: 'K1', sonya: 'K1', lena: 'K2' } };
const p2 = { id: 'p2', name: 'Закупка 2', clientIds: ['vika'], cargoByClient: { vika: 'K1' } };
const old = { id: 'p0', name: 'Старая', archived: true, clientIds: ['vika'], cargoByClient: { vika: 'K1' } };
const it = (id, purchaseId, clientId, track, name = `Товар ${id}`, extra = {}) => ({ id, purchaseId, clientId, track, name, ...extra });
const items = [
  it('a', 'p1', 'vika', 'YT0000000000901', 'Шапка'),
  it('b', 'p1', 'vika', 'YT0000000000901', 'Шарф'), // одна посылка с «a»
  it('c', 'p1', 'sonya', 'YT0000000000902', 'Кофта'),
  it('d', 'p1', 'sonya', '', 'Без трека'),
  it('e', 'p2', 'vika', 'yt0000000000903', '', { nameCn: '帽子' }), // нет русского названия
  it('f', 'p1', 'sonya', 'YT0000000000904', 'Удалён', { deleted: true }),
  it('g', 'p1', 'lena', 'YT0000000000905', 'Носки'), // другое карго
  it('h', 'p0', 'vika', 'YT0000000000906', 'Плед'), // закрытая закупка
];

test('мои товары: карго в выбранных закупках, удалённые не считаются; «все карго» — все товары закупок', () => {
  assert.deepEqual(myItems([p1, p2], items, cargos, 'K1').map((x) => x.id), ['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual(myItems([p2], items, cargos, 'K1').map((x) => x.id), ['e']);
  assert.deepEqual(myItems([p1, p2], items, cargos, '').map((x) => x.id), ['a', 'b', 'c', 'd', 'g', 'e']);
});

test('три списка и их числа; трек у двух товаров — один раз; найденное в другом карго и закрытой закупке', () => {
  const mine = myItems([p1, p2], items, cargos, 'K1');
  const { tracks } = parseCargoList('yt0000000000901\nYT0000000000903\nYT0000000000905\nYT0000000000906\nYT0000000000904\nYT0000000000999');
  const r = checkCargo(tracks, mine, items);
  assert.equal(r.myTracks, 3);
  assert.equal(r.cargoCount, 6);
  assert.deepEqual(r.noCargo.map((g) => [g.track, g.items.map((x) => x.id)]), [['YT0000000000902', ['c']]]);
  assert.deepEqual(r.matched.map((g) => [g.track, g.items.map((x) => x.id)]), [['YT0000000000901', ['a', 'b']], ['YT0000000000903', ['e']]]);
  assert.deepEqual(r.noMine.map((g) => [g.track, g.elsewhere.map((x) => x.id)]), [
    ['YT0000000000905', ['g']], // карго 2
    ['YT0000000000906', ['h']], // закрытая закупка
    ['YT0000000000904', []], // удалённый товар не считается
    ['YT0000000000999', []],
  ]);
  assert.deepEqual(r.noTrack.map((x) => x.id), ['d']);
});

test('текст для копирования: строка на товар «ТРЕК — название», у номеров карго — только трек', () => {
  const mine = myItems([p1, p2], items, cargos, 'K1');
  const r = checkCargo(['YT0000000000901', 'YT0000000000903', 'YT0000000000999'], mine, items);
  assert.equal(copyLines(r.matched), 'YT0000000000901 — Шапка\nYT0000000000901 — Шарф\nYT0000000000903 — Шапка'); // нет русского — как в списках: по словарю из китайского
  assert.equal(copyLines(r.noCargo), 'YT0000000000902 — Кофта');
  assert.equal(copyLines(r.noMine), 'YT0000000000999');
  assert.equal(copyLines([]), '');
});
