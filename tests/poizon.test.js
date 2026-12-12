// Экран заказа Poizon (得物) «交易成功».
// Первая часть — настоящие тексты «Команды» iPhone из файла пользователя от 12.12.2026 (tests/fixtures/poizon-iphone-*.txt):
// порядок строк, склейки и мусор сохранены, имена, адреса, телефоны и все номера заменены выдуманными той же формы.
// Вторая часть — тот же экран, собранный в тесте, чтобы проверить случаи, которых в настоящем файле нет
// (нет строки «快递单号», она пустая, другие названия). Три порядка чтения:
// A — подпись и значение отдельными строками по очереди; B — в одной строке; C — по столбцам (так читает iPhone).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { classifyAny, buildPlan, splitBlocks, BLOCK_MARK } from '../site/src/pddimport.js';
import { detectShop } from '../site/src/shops.js';
import { findPoizonThumbBox, findThumbBox } from '../site/src/photocrop.js';

const PAY_NO = '57000000000000000000000002'; // 交易编号, 26 цифр
const ORDER_NO = '110000000000000002'; // 订单编号, 18 цифр
const BASE = {
  brand: 'Nike', title: 'ZOOM VOMERO ROAM 经典舒适 迈柔透气 休…', price: '¥612', variant: '青灰色 44', paid: '¥612',
  created: '2026-11-12 15:59:59', track: 'SF1000000000002', order: ORDER_NO, done: true,
};
function screen(over = {}, layout = 'A', { priceGlued = true } = {}) {
  const s = { ...BASE, ...over };
  const head = ['18:11', '得物App', 'LTE', '4', s.done ? '交易成功' : '待收货', '卡片', '商品由第三方商家某**提供', '平台会监督商家并全程为你服务'];
  // цена приклеена к названию или стоит отдельной строкой после варианта — так её читает iPhone
  const goods = (priceGlued ? [s.brand, `${s.title} ${s.price}`, s.variant] : [s.brand, s.title, s.variant, s.price]).filter(Boolean);
  const tip = ['专属小贴士', '工艺解读·正品保障', '嘿，运动健将！请收下这份专为你的突破定制的《疾速跑鞋', '宝典》吧！', '卖了换钱', '我要售后'];
  const rows = [
    ['实付款', `已享包邮 ${s.paid}`],
    ['收货信息', '某某市某某街道某某省某某市某某大道1号1号楼0000\n库房唛头AB000 张三 138****0000 已享号码保护'],
    ['购买渠道', '认证直发'], ['创建时间', s.created], ...(s.done ? [['完成时间', '2026-11-20 12:00:00']] : []), ['支付方式', '支付宝'],
    ['交易编号', PAY_NO], ['交易快照', '核对交易细节时，可作为判断依据 查看'],
    ...(s.track == null ? [] : [['快递单号', `${s.track} 复制`.trim()]]),
    ['订单编号 收起订单信息 ^', `${s.order} 复制`],
  ];
  const table = layout === 'A' ? rows.flatMap(([l, v]) => [l, v])
    : layout === 'B' ? rows.map(([l, v]) => `${l} ${v.replace('\n', ' ')}`)
      : [...rows.map(([l]) => l), ...rows.map(([, v]) => v)];
  const tail = ['认证直发', '得物严审商家资质，保障正品', '官方客服', '投诉/钱款/其他', '猜你想问', '需要开具发票', '申请退货', '怎么查看我当前订单的', '客服', '更多', '查看物流', '申请开票', '评价'];
  return [...head, ...goods, ...tip, ...table, ...tail].flatMap((l) => l.split('\n'));
}
const LAYOUTS = ['A', 'B', 'C'];
const each = (fn) => { for (const layout of LAYOUTS) for (const priceGlued of [true, false]) fn(layout, { priceGlued }, `порядок ${layout}${priceGlued ? '' : ', цена отдельной строкой'}`); };
const real = (name) => readFileSync(new URL(`./fixtures/poizon-iphone-${name}.txt`, import.meta.url), 'utf8').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
const empty = (purchases = new Map(), activePurchaseId = null) => ({ items: [], purchases, activePurchaseId, importedIds: new Set(), pending: [] });

// ——— Настоящие тексты iPhone ———
const NIKE = { nameCn: 'Nike ZOOM VOMERO ROAM 经典舒适 迈柔透气 休', nameRu: 'Nike ZOOM VOMERO ROAM', variant: '青灰色 44', qty: 1, priceFen: 61200, paidFen: 61200,
  orderNo: '110000000000000011', track: 'SF1000000000011', carrier: '顺丰速运 (SF)', orderDate: '2026-11-10', status: 6 };
const JORDAN = { nameCn: 'Jordan TRUNNER FLOW 舒适休闲轻盈缓震贴合 织物合', nameRu: 'Jordan TRUNNER FLOW', qty: 1, priceFen: 33200, paidFen: 30100, orderNo: '110000000000000022' };
const REAL = {
  // таблица столбцами, трек и номер заказа склеены «SF…复制1102…复制», мусор «¥21x0» у «实付款», «〉» после бренда, «…» как «.»
  'stolbcy-skleyka': NIKE,
  // подпись и значение по очереди
  'po-ocheredi': NIKE,
  // советы «专属小贴士» прочитаны вразброс, цена «Y612», мусор «·21 ·0», «收货信息» и адрес в одной строке
  'sovety-vrazbros': NIKE,
  // снимок с окном «поделиться» поверх: экран прочитан дважды, второй раз с ошибками («青效色»)
  dvoynoy: { ...NIKE, variant: '青效色 44' },
  // таблица столбцами вместе с «实付款», трек из одних цифр отдельной строкой, логотип прочитан как «^»
  'stolbcy-cifry': { ...JORDAN, variant: '黑/大学红/帕洛米诺/幻影灰白/煤灰46', track: '70000000000022', carrier: '', orderDate: '2026-11-25', status: 6 },
  // таблица свёрнута («订单编号 全部信息»): строки «快递单号» нет — трека нет; логотип прочитан как «A»
  svernuto: { ...JORDAN, variant: '黑/大学红/帕洛米诺/幻影灰白/煤灰 46', track: '', carrier: '', orderDate: '', status: 1 },
  // вид экрана от 18.11: сверху карточка доставки с треком и картой, столбцы, код продавца «PBDR…»
  '18-11-stolbcy': { ...NIKE, status: 6 },
  // вид от 18.11, подпись и значение по очереди, внизу лента «你可能还喜欢这些»
  '18-11-lenta': { ...NIKE, variant: '青灰色44' },
};
for (const [name, want] of Object.entries(REAL)) {
  test(`Poizon, настоящий текст iPhone (${name}): название, вариант, оплачено, дата, номер заказа, трек`, () => {
    const lines = real(name);
    assert.equal(detectShop(lines), 'poizon');
    const r = classifyAny(lines);
    assert.equal(r.kind, 'order');
    assert.equal(r.app, 'poizon');
    for (const [k, v] of Object.entries(want)) assert.equal(r[k], v, k);
    assert.deepEqual(r.doubts, []);
  });
}

test('Poizon, настоящие тексты: много снимков двух заказов — две карточки, трек берётся с того снимка, где он виден', () => {
  // сначала свёрнутый снимок Jordan (без трека), потом раскрытый; Nike снят четыре раза
  const order = ['stolbcy-skleyka', 'svernuto', 'stolbcy-cifry', 'po-ocheredi', 'dvoynoy', 'sovety-vrazbros'];
  const file = order.map((n, i) => `${BLOCK_MARK}\n2026-12-12T18:${String(10 + i)}:00+03:00\n${real(n).join('\n')}\n`).join('');
  const p = { id: 'p1', name: 'Тест', sessions: [], clientIds: [] };
  const plan = buildPlan(splitBlocks(file), empty(new Map([['p1', p]]), 'p1'));
  assert.equal(plan.newItems.length, 2);
  assert.equal(plan.skipped, 4);
  assert.equal(plan.unknown.length, 0);
  const [nike, jordan] = plan.newItems;
  assert.equal(nike.name, 'Nike ZOOM VOMERO ROAM');
  assert.equal(nike.pddOrderNo, '110000000000000011');
  assert.equal(nike.track, 'SF1000000000011');
  assert.equal(nike.paidFen, 61200);
  assert.equal(nike.orderDate, '2026-11-10');
  assert.equal(jordan.name, 'Jordan TRUNNER FLOW');
  assert.equal(jordan.pddOrderNo, '110000000000000022');
  assert.equal(jordan.track, '70000000000022'); // с раскрытого снимка
  assert.equal(jordan.status, 6);
  assert.equal(jordan.paidFen, 30100);
  assert.equal(jordan.orderDate, '2026-11-25');
});

test('Poizon, настоящий текст: карточка заказа уже есть без трека — новый снимок дополняет её треком, второй товар не создаётся', () => {
  const exist = { id: 'i1', purchaseId: 'p1', clientId: 'c1', name: 'Кроссовки', nameCn: '青灰色 44', variant: '', paidFen: 61200, pddOrderNo: '110000000000000011', photoId: 'ph', status: 1, track: '' };
  const file = `${BLOCK_MARK}\n2026-12-12T18:10:00+03:00\n${real('stolbcy-skleyka').join('\n')}\n`;
  const plan = buildPlan(splitBlocks(file), { ...empty(), items: [exist] });
  assert.equal(plan.newItems.length, 0);
  assert.equal(plan.updates.length, 1);
  assert.equal(plan.updates[0].patch.track, 'SF1000000000011');
  assert.equal(plan.updates[0].patch.variant, '青灰色 44');
  assert.equal(plan.updates[0].patch.status, 6);
});

// ——— Тот же экран, собранный в тесте ———

test('Poizon 12.12: трек с буквами, название, вариант, цена, сумма, номер и дата заказа — при любом порядке чтения', () => {
  each((layout, opt, note) => {
    const r = classifyAny(screen({}, layout, opt));
    assert.equal(r.kind, 'order', note);
    assert.equal(r.app, 'poizon', note);
    assert.equal(r.nameCn, 'Nike ZOOM VOMERO ROAM 经典舒适 迈柔透气 休', note);
    assert.equal(r.nameRu, 'Nike ZOOM VOMERO ROAM', note);
    assert.equal(r.variant, '青灰色 44', note);
    assert.equal(r.qty, 1, note);
    assert.equal(r.priceFen, 61200, note);
    assert.equal(r.paidFen, 61200, note);
    assert.equal(r.track, 'SF1000000000002', note);
    assert.equal(r.carrier, '顺丰速运 (SF)', note);
    assert.equal(r.orderNo, ORDER_NO, note);
    assert.equal(r.orderDate, '2026-11-12', note);
    assert.equal(r.status, 6, note); // «交易成功» — получен
    assert.deepEqual(r.doubts, [], note);
  });
});

test('Poizon 12.12: трек из одних цифр; цена у названия (за штуку) и «实付款» (оплачено) разные', () => {
  const over = { brand: 'Jordan', title: 'TRUNNER FLOW 舒适休闲轻盈缓震贴合 织物合…', price: '¥332', paid: '¥301',
    variant: '黑/大学红/帕洛米诺/幻影灰白/煤灰 46', track: '70000000000003', created: '2026-11-25 10:20:30' };
  each((layout, opt, note) => {
    const r = classifyAny(screen(over, layout, opt));
    assert.equal(r.track, '70000000000003', note);
    assert.equal(r.carrier, '', note);
    assert.equal(r.priceFen, 33200, note);
    assert.equal(r.paidFen, 30100, note);
    assert.equal(r.nameCn, 'Jordan TRUNNER FLOW 舒适休闲轻盈缓震贴合 织物合', note);
    assert.equal(r.nameRu, 'Jordan TRUNNER FLOW', note); // не «Наклейки» из словаря по «贴合»
    assert.equal(r.variant, '黑/大学红/帕洛米诺/幻影灰白/煤灰 46', note);
    assert.equal(r.orderNo, ORDER_NO, note);
    assert.equal(r.orderDate, '2026-11-25', note);
    assert.deepEqual(r.doubts, [], note);
  });
});

test('Poizon 12.12: нет строки «快递单号» — трека нет; «交易编号» и «订单编号» треком не становятся', () => {
  each((layout, opt, note) => {
    const r = classifyAny(screen({ track: null, done: false }, layout, opt));
    assert.equal(r.kind, 'order', note);
    assert.equal(r.track, '', note);
    assert.equal(r.carrier, '', note);
    assert.equal(r.status, 1, note);
    assert.equal(r.orderNo, ORDER_NO, note);
    assert.equal(r.paidFen, 61200, note);
  });
});

test('Poizon 12.12: строка «快递单号» есть, но пустая — трека нет', () => {
  each((layout, opt, note) => {
    const r = classifyAny(screen({ track: '' }, layout, opt));
    assert.equal(r.track, '', note);
    assert.equal(r.orderNo, ORDER_NO, note);
  });
});

test('Poizon 12.12: номера с пробелами от распознавания не путаются (трек, платёж, заказ)', () => {
  const lines = screen().map((l) => l.replace(PAY_NO, '5700000000000000 0000000002').replace(ORDER_NO, '110000000 000000002').replace('SF1000000000002', 'SF 1000000000002'));
  const r = classifyAny(lines);
  assert.equal(r.track, 'SF1000000000002');
  assert.equal(r.orderNo, ORDER_NO);
});

test('Poizon 12.12: значение трека прочитано строкой выше подписи — берётся, а соседние числа нет', () => {
  const lines = screen();
  const at = lines.indexOf('快递单号');
  [lines[at], lines[at + 1]] = [lines[at + 1], lines[at]];
  assert.equal(classifyAny(lines).track, 'SF1000000000002');
  // над подписью не трек, а что-то другое — трека нет
  const other = screen({ track: '' });
  assert.equal(classifyAny(other).track, '');
});

test('Poizon 12.12: короткое название не подменяется рекламным текстом, вариантом или строкой про продавца', () => {
  each((layout, opt, note) => {
    const r = classifyAny(screen({ brand: 'adidas originals', title: 'SAMBA OG 复古…', price: '¥499', paid: '¥499' }, layout, opt));
    assert.equal(r.nameCn, 'adidas originals SAMBA OG 复古', note);
    assert.equal(r.nameRu, 'adidas originals SAMBA OG', note);
    assert.equal(r.variant, '青灰色 44', note);
  });
});

test('Poizon 12.12: обрезанное название берётся как видно, без «…» и цены; целое — целиком', () => {
  assert.equal(classifyAny(screen({ title: 'Air Force 1 \'07 空军一号 低帮 板鞋 白色', price: '¥569', paid: '¥569' })).nameCn, 'Nike Air Force 1 \'07 空军一号 低帮 板鞋 白色');
  assert.equal(classifyAny(screen({ title: 'Air Force 1 \'07 空军一号 低帮 板鞋 白色', price: '¥569', paid: '¥569' })).nameRu, 'Nike Air Force 1 \'07');
  assert.equal(classifyAny(screen({ title: 'ZOOM VOMERO ROAM 经典舒适...' })).nameCn, 'Nike ZOOM VOMERO ROAM 经典舒适');
  // бренд уже стоит в начале названия — не повторяется
  assert.equal(classifyAny(screen({ title: 'Nike Dunk Low 复古…' })).nameCn, 'Nike Dunk Low 复古');
  // название начинается с иероглифов: латинской модели нет — поле «Название» не заполняется догадкой
  assert.equal(classifyAny(screen({ brand: '李宁', title: '赤兔7 PRO 竞速跑鞋…' })).nameRu, '');
  assert.equal(classifyAny(screen({ brand: '李宁', title: '赤兔7 PRO 竞速跑鞋…' })).nameCn, '李宁 赤兔7 PRO 竞速跑鞋');
});

test('Poizon 12.12: «¥» прочитан как «Y» или «×» — это цена, а не количество', () => {
  for (const sign of ['Y', '×']) {
    const lines = screen({ price: `${sign}332`, paid: `${sign}301` }, 'A');
    const r = classifyAny(lines);
    assert.equal(r.qty, 1, sign);
    assert.equal(r.priceFen, 33200, sign);
    assert.equal(r.paidFen, 30100, sign);
    assert.equal(r.nameCn, 'Nike ZOOM VOMERO ROAM 经典舒适 迈柔透气 休', sign);
  }
});

test('Poizon, «…» и цена в названии: «休.», «休….», «织物合…¥332», «休… Y612»', () => {
  for (const [title, price] of [['ZOOM VOMERO ROAM 经典舒适 迈柔透气 休.', '¥612'], ['ZOOM VOMERO ROAM 经典舒适 迈柔透气 休….', 'Y612'], ['ZOOM VOMERO ROAM 经典舒适 迈柔透气 休…', '·612']]) {
    const r = classifyAny(screen({ title, price }, 'C', { priceGlued: false }));
    assert.equal(r.nameCn, 'Nike ZOOM VOMERO ROAM 经典舒适 迈柔透气 休', title);
    assert.equal(r.priceFen, 61200, price);
    assert.equal(r.variant, '青灰色 44', title);
  }
});

test('Poizon, бренд: мусор от логотипа и стрелка рядом не попадают в название', () => {
  for (const brand of ['— Nike', '^ Nike', 'A Nike', '~ Nike ›', '• Nike >']) assert.equal(classifyAny(screen({ brand }, 'C')).nameCn, 'Nike ZOOM VOMERO ROAM 经典舒适 迈柔透气 休', brand);
  assert.equal(classifyAny(screen({ brand: 'A BATHING APE', title: 'BAPE STA 低帮…' }, 'C')).nameCn, 'A BATHING APE BAPE STA 低帮');
});

test('Poizon 12.12: в плане — название без иероглифов, дата заказа из «创建时间», площадка для поиска фото', () => {
  const file = `${BLOCK_MARK}\n2026-12-12T18:11:00+03:00\n${screen().join('\n')}\nIMG:${'A'.repeat(200)}\n`;
  const p = { id: 'p1', name: 'Тест', sessions: [], clientIds: [] };
  const plan = buildPlan(splitBlocks(file), empty(new Map([['p1', p]]), 'p1'));
  assert.equal(plan.newItems.length, 1);
  const n = plan.newItems[0];
  assert.equal(n.name, 'Nike ZOOM VOMERO ROAM');
  assert.equal(n.nameFrom, 'snap');
  assert.equal(n.nameCn, 'Nike ZOOM VOMERO ROAM 经典舒适 迈柔透气 休');
  assert.equal(n.variant, '青灰色 44');
  assert.equal(n.paidFen, 61200);
  assert.equal(n.pddOrderNo, ORDER_NO);
  assert.equal(n.track, 'SF1000000000002');
  assert.equal(n.orderDate, '2026-11-12');
  assert.equal(n.app, 'poizon');
  assert.ok(n.image.length >= 200);
  assert.equal(plan.unknown.length, 0);
});

test('Poizon 12.12: своё название, вписанное раньше, главнее названия со снимка', () => {
  const file = `${BLOCK_MARK}\n2026-12-12T18:11:00+03:00\n${screen().join('\n')}\n`;
  const ctx = { ...empty(), translations: { 'Nike ZOOM VOMERO ROAM 经典舒适 迈柔透气 休': 'Кроссовки Nike' } };
  const n = buildPlan(splitBlocks(file), ctx).newItems[0];
  assert.equal(n.name, 'Кроссовки Nike');
  assert.equal(n.nameFrom, 'memory');
});

test('PDD: в плане нет полей площадки и даты заказа со снимка — всё как раньше', () => {
  const text = readFileSync(new URL('./fixtures/zakaz-detali.txt', import.meta.url), 'utf8');
  const n = buildPlan(splitBlocks(`${BLOCK_MARK}\n2026-11-18T10:00:00+03:00\n${text}\n`), empty()).newItems[0];
  assert.ok(!('app' in n) && !('orderDate' in n));
  assert.notEqual(n.nameFrom, 'snap');
});

// ——— Фото товара на снимке Poizon (нарисованный экран 700×1521, как от «Команды») ———
const W = 700;
const H = 1521;
function picture() {
  const data = new Uint8ClampedArray(W * H * 4).fill(255);
  const rect = (x, y, w, h, c) => {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) data.set([...c, 255], (yy * W + xx) * 4);
  };
  const textRow = (x0, x1, y, hgt = 18) => { for (let x = x0; x < x1; x += 20) rect(x, y, 14, hgt, [40, 40, 40]); };
  // шапка и серая плашка «商品由第三方商家…提供»: текст заходит в зазор
  rect(0, 0, W, 150, [30, 34, 48]);
  rect(32, 190, 636, 70, [246, 246, 248]);
  textRow(50, 280, 205);
  // подписи таблицы слева, значения справа
  for (const y of [640, 690, 740, 790]) { textRow(32, 110, y); textRow(560, 668, y); }
  // значок и подпись внизу слева, кнопки справа
  rect(30, 1385, 26, 26, [40, 40, 40]);
  textRow(24, 60, 1420, 14);
  rect(268, 1380, 120, 60, [200, 200, 200]);
  return { data, rect, textRow };
}
// строка товара: квадрат фото 32…143 по ширине, верх top; товар на белом; справа бренд, название, вариант
function goods(p, top, { product = true } = {}) {
  if (product) p.rect(50, top + 46, 76, 38, [120, 125, 130]);
  p.textRow(170, 250, top + 6, 22);
  p.textRow(170, 600, top + 42);
  p.textRow(170, 330, top + 76);
}
const near = (a, b, tol = 6) => Math.abs(a - b) <= tol;

test('Poizon, фото: квадрат слева от бренда и названия, товар на белом целиком внутри', () => {
  for (const top of [290, 316, 520]) {
    const p = picture();
    goods(p, top);
    const b = findPoizonThumbBox(p.data, W, H);
    assert.ok(b, `не нашёл, верх ${top}`);
    assert.ok(near(b.x, 34) && near(b.y, top + 3) && near(b.w, 107) && b.w === b.h, `верх ${top}: ${JSON.stringify(b)}`);
    assert.ok(b.y <= top + 46 && b.y + b.h >= top + 84, 'товар обрезан');
    // поиск PDD такое фото не видит — у PDD он не изменился
    assert.equal(findThumbBox(p.data, W, H), null);
  }
});

test('Poizon, фото: строки товара на снимке нет — фото не выдумывается', () => {
  const p = picture();
  assert.equal(findPoizonThumbBox(p.data, W, H), null);
  // текст товара есть, а в квадрате фото пусто (не прогрузилось)
  goods(p, 316, { product: false });
  assert.equal(findPoizonThumbBox(p.data, W, H), null);
});

test('Poizon, фото: значок нижней панели с подписями справа (снимок под затемнением) — не фото товара', () => {
  const p = picture();
  // значок начинается левее квадрата фото, справа от него две строки текста
  p.rect(24, 1300, 60, 40, [200, 200, 200]);
  p.textRow(170, 330, 1296);
  p.textRow(170, 330, 1330);
  assert.equal(findPoizonThumbBox(p.data, W, H), null);
  // круглая кнопка окна «поделиться» справа от значка и подпись под ней — тоже не товар
  const q = picture();
  q.rect(0, 1270, W, 140, [60, 60, 60]); // затемнение во всю ширину
  q.rect(40, 1300, 60, 40, [160, 160, 160]);
  q.rect(170, 1290, 60, 60, [250, 250, 250]);
  for (let x = 170; x < 330; x += 20) q.rect(x, 1362, 14, 18, [230, 230, 230]);
  assert.equal(findPoizonThumbBox(q.data, W, H), null);
});

test('Poizon, фото: крупное фото на весь квадрат', () => {
  const p = picture();
  goods(p, 316, { product: false });
  p.rect(33, 317, 109, 109, [180, 90, 60]);
  const b = findPoizonThumbBox(p.data, W, H);
  assert.ok(b && near(b.x, 34) && near(b.y, 318) && near(b.w, 107), JSON.stringify(b));
});
