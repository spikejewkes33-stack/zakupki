// Вставка списка с треками текстом: разбор (parse.js и dates.js из «Посылок») и план (pastelist.js).
// Только выдуманные имена и треки.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseNote, normalizeTrack } from '../site/src/parse.js';
import { dateFromTitle } from '../site/src/dates.js';
import { planPaste } from '../site/src/pastelist.js';
import { normalizeTrack as trackFromScan } from '../site/src/scan/track.js';

const LIST = `Закупка 5.12

оля
1. Шарф YT0000000000101
2. Носки YT0000000000102
3. YT0000000000103
Ира
1. Кружка 777400000000104
2. Плед 777400000000105
Здесь длинная строка без трека, которую нельзя принять ни за товар, ни за имя получателя
`;

test('разбор заметки: заголовок, получатели, номер, товар, трек; строка без названия', () => {
  const r = parseNote(LIST);
  assert.equal(r.title, 'Закупка 5.12');
  assert.equal(r.items.length, 5);
  assert.deepEqual(r.items[0], { recipient: 'оля', n: '1', name: 'Шарф', track: 'YT0000000000101', checked: false, line: '1. Шарф YT0000000000101' });
  assert.equal(r.items[2].name, '');
  assert.equal(r.items[3].recipient, 'Ира');
  assert.equal(r.skipped.length, 1);
  assert.equal(normalizeTrack(' yt 0000000000101 '), 'YT0000000000101');
  assert.equal(parseNote('Оля\n1. Тест УТ0000000000109').items[0].track, 'YT0000000000109'); // кириллица-двойник
});

test('одна копия разбора трека: сканер берёт normalizeTrack из parse.js', () => {
  assert.equal(trackFromScan, normalizeTrack);
});

test('дата закупки из первой строки, иначе — не понятно (null)', () => {
  const created = new Date(2026, 11, 1, 10).getTime();
  assert.equal(dateFromTitle('Закупка 5.12', created), '2026-12-05');
  assert.equal(dateFromTitle('Закуп нояб 29', created), '2026-11-29');
  assert.equal(dateFromTitle('Закупка от 30', created), '2026-11-30');
  assert.equal(dateFromTitle('Тест закуп 1', created), null);
});

test('план: 2 получателя, 5 посылок, один повтор, строка без названия — «Посылка N»', () => {
  const clients = [{ id: 'c-olya', name: 'Оля ' }, { id: 'c-old', name: 'Ира', deleted: true }];
  const existing = [{ id: 'i1', clientId: 'c-olya', name: 'Шарф', track: 'yt0000000000101' }];
  const created = new Date(2026, 11, 1, 10).getTime();
  const plan = planPaste(LIST, { existing, clients, created });
  assert.equal(plan.title, 'Закупка 5.12');
  assert.equal(plan.date, '2026-12-05');
  assert.deepEqual(plan.groups.map((g) => [g.name, g.clientId, g.dup]), [['Оля ', 'c-olya', 1], ['Ира', null, 0]]); // удалённый клиент не берётся
  assert.deepEqual(plan.groups[0].items, [{ name: 'Носки', track: 'YT0000000000102' }, { name: 'Посылка 3', track: 'YT0000000000103' }]);
  assert.deepEqual(plan.groups[1].items.map((x) => x.name), ['Кружка', 'Плед']);
  assert.equal(plan.add, 4);
  assert.equal(plan.dup, 1);
  assert.equal(plan.parcels, 4);
  assert.equal(plan.skipped.length, 1);
});

test('один трек с разными названиями — два товара; две одинаковые строки — 2 шт.; строки до имени пропускаются', () => {
  const plan = planPaste('1. Сирота YT0000000000200\nОля\n1. Пижама YT0000000000201\n2. Тапки YT0000000000201\n3. Тапки YT0000000000201');
  assert.deepEqual(plan.groups[0].items.map((x) => x.name), ['Пижама', 'Тапки', 'Тапки']);
  assert.equal(plan.parcels, 1);
  assert.deepEqual(plan.skipped.map((s) => s.why), ['выше нет имени получателя']);
  // Уже есть одни «Тапки»: пропускается одна копия, вторая добавляется.
  const again = planPaste('Оля\n2. Тапки YT0000000000201\n3. Тапки YT0000000000201', {
    clients: [{ id: 'c1', name: 'Оля' }], existing: [{ clientId: 'c1', name: 'Тапки', track: 'YT0000000000201' }],
  });
  assert.equal(again.dup, 1);
  assert.equal(again.add, 1);
});

test('повторная вставка дополненного списка: добавляется только новое; трек у другого клиента — не повтор', () => {
  const clients = [{ id: 'c1', name: 'Оля' }, { id: 'c2', name: 'Ира' }];
  const existing = [
    { clientId: 'c1', name: 'Шарф', track: 'YT0000000000101' },
    { clientId: 'c1', name: 'Посылка 2', track: 'YT0000000000102' },
    { clientId: 'c1', name: 'Удалённый', track: 'YT0000000000103', deleted: true },
  ];
  const plan = planPaste('Оля\n1. Шарф YT0000000000101\n2. YT0000000000102\n3. Удалённый YT0000000000103\nИра\n1. Шарф YT0000000000101', { clients, existing });
  assert.equal(plan.dup, 2);
  assert.deepEqual(plan.groups.flatMap((g) => g.items.map((x) => `${g.name}: ${x.name}`)), ['Оля: Удалённый', 'Ира: Шарф']);
});

test('пустой и непонятный текст ничего не добавляет', () => {
  assert.equal(planPaste('').add, 0);
  const p = planPaste('Привет\nкак дела');
  assert.equal(p.add, 0);
  assert.equal(p.groups.length, 0);
});
