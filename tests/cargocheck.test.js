// Сверка со списком карго (cargocheck.js). Только выдуманные треки и имена.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCargoList, myItems, checkCargo, copyLines } from '../site/src/cargocheck.js';

test('разбор списка карго: переносы, пробелы, запятые, точки с запятой, табы; мусор отдельно; номера строк молча', () => {
  const text = 'YT0000000000701\nyt 0000000000702? нет\tYT0000000000703;YT0000000000704,  987600000705\n'
    + '1. YT0000000000706 вес 2,5кг 06.12.2026 мест: 3\n(YT0000000000707)';
  const r = parseCargoList(text);
  // В строке «yt 0000000000702? нет YT0000000000703» есть слово — куски по одному: «yt» в мусор, «0000000000702?» — трек.
  assert.deepEqual(r.tracks, ['YT0000000000701', '0000000000702', 'YT0000000000703', 'YT0000000000704', '987600000705', 'YT0000000000706', 'YT0000000000707']);
  assert.deepEqual(r.junk, ['yt', 'нет', 'вес', '2', '5кг', '06.12.2026', 'мест:', '3']);
  assert.equal(r.dups, 0);
});

// Пробел внутри трека или между данными решают известные треки приложения (known).
const KNOWN = new Set(['YT0000000000885', 'YT0000000000886']);
const parse = (s, known = KNOWN) => {
  const r = parseCargoList(s, known);
  return [r.tracks, r.junk];
};

test('пробелы: известный трек — цепочкой кусков, вес к нему не прилипает', () => {
  assert.deepEqual(parse('1. YT0000000000885 2,5кг'), [['YT0000000000885'], ['2', '5кг']]);
  assert.deepEqual(parse('2) yt 0000000000886'), [['YT0000000000886'], []]);
  assert.deepEqual(parse('1. yt 0000000000886 2кг'), [['YT0000000000886'], ['2кг']]);
  assert.deepEqual(parse('YT 000 0000 000 885'), [['YT0000000000885'], []]); // цепочка до 6 кусков
  // Тот же трек с пробелом и без — повтор.
  const d = parseCargoList('yt 0000000000886\nYT0000000000886', KNOWN);
  assert.deepEqual([d.tracks, d.dups], [['YT0000000000886'], 1]);
});

test('пробелы: неизвестные номера — кусок сам трек; цифры группами — один трек; слово — в мусор', () => {
  assert.deepEqual(parse('78901234567890 78901234567891'), [['78901234567890', '78901234567891'], []]);
  assert.deepEqual(parse('1. 78901234567890	78901234567891'), [['78901234567890', '78901234567891'], []]);
  assert.deepEqual(parse('7640 0000 7488 5123'), [['7640000074885123'], []]);
  assert.deepEqual(parse('шапка 78901234567890'), [['78901234567890'], ['шапка']]);
  // Такого трека в приложении нет: «yt» не приклеивается — трек из цифр и мусор «yt».
  assert.deepEqual(parse('yt 0000000000999'), [['0000000000999'], ['yt']]);
  // Кириллица не склеивается в трек: «вес 1234567» не становится «BEC1234567».
  assert.deepEqual(parse('вес 1234567'), [[], ['вес', '1234567']]);
  assert.deepEqual(parse('YT0000000000714 вес 2'), [['YT0000000000714'], ['вес', '2']]);
  // Без known — то же самое по правилам 2–3 и склейке групп цифр.
  assert.deepEqual(parse('1. YT0000000000885 2,5кг', new Set()), [['YT0000000000885'], ['2', '5кг']]);
  assert.deepEqual(parse('2) yt 0000000000886', new Set()), [['0000000000886'], ['yt']]);
  assert.deepEqual(parse('9876 0000 0713', new Set()), [['987600000713'], []]);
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
