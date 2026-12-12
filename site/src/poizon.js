// Снимки Poizon (得物): всё на одном экране заказа «交易成功» — бренд, название, вариант, цена, «实付款»,
// «创建时间» (дата заказа), «快递单号 SF…» (трек), «订单编号 1102…» (номер заказа).
// Не трек и не номер: «交易编号» (номер платежа, 26–27 цифр), «商家信息 PBDR…» (продавец).
// Ниже «你可能还喜欢这些» — чужие товары с ценами: их отрезаем.
//
// Как iPhone («Извлечь текст из изображения») читает этот экран — по настоящему файлу пользователя 12.12.2026
// (образцы с заменёнными номерами и адресами: tests/fixtures/poizon-iphone-*.txt):
//  • товар: «— Nike» / «〉» / «ZOOM VOMERO ROAM … 休.» / «青灰色 44» / «¥612» — цена отдельной строкой ПОСЛЕ варианта,
//    либо приклеена к названию: «… 织物合…¥332». Перед брендом мусор от логотипа («— », «^ », «A »),
//    «…» читается как «.», «….» или «…», «¥» — как «Y» или «·»;
//  • таблица читается столбцами: подряд подписи («购买渠道» … «快递单号», «订单编号 收起订单信息»), потом подряд значения
//    в том же порядке; трек и номер заказа бывают склеены: «SF…复制1102…复制»; реже подпись и значение идут по очереди;
//  • рядом с «实付款» бывает мусор («¥21x0», «·21 ·0»), настоящая сумма — в строке «已享包邮¥612».
import { fixNumbers, logisticsStatus, longOrderNo, toFen, qtyIn, cutTitle, carrierByTrack } from './ocr.js';
import { CJK, hasCjk } from './names.js';

const FEED = /你可能还喜欢|发现更多|猜你喜欢|为你推荐/;
// Строки над товаром и вокруг него, которые не бренд, не название и не вариант.
const NOISE = /^\d{1,2}:\d{2}$|^(?:3G|4G|5G|LTE)\b|^得物|^卡片$|差价补偿|^立即申请$|^我要售后$|^想要$|包邮|已签收|待发货|待收货|运输中|已发货|交易成功|^商品由|提供$|平台会监督|^企业$/;
// Плашка над товаром: «商品由第三方商家…提供 / 平台会监督商家并全程为你服务» (вид 12.12) или
// «商品降价…差价补偿 / 立即申请» (вид 18.11, выше неё — карточка доставки с треком и картой). Товар начинается сразу за ней.
const HEAD = /^商品由|平台会监督|差价补偿|^立即申请$/;
// После товара: блок советов «专属小贴士» (рекламный текст) и кнопки. Всё, что ниже, — не товар.
const AFTER_GOODS = /专属小贴士|工艺解读|卖了换钱|我要售后|^想要$/;
// Подписи таблицы под товаром (слева подпись, справа значение).
const LABEL = /^(?:实付款|收货信息|商家信息|购买渠道|创建时间|付款时间|发货时间|完成时间|支付方式|交易编号|交易快照|快递单号|运单号|订单编号)/;
const SYMBOLS_ONLY = /^[^\p{L}\p{N}]+$/u;

// Цена в конце строки или отдельной строкой: «¥612», «…织物合…¥332». «¥» бывает прочитан как «Y», «×» или «·» —
// тогда это цена, только если значок стоит отдельно от слова и число не меньше 10 (количество так не пишут).
const PRICE_END = /[￥¥]\s*(\d+(?:[.,]\d{1,2})?)$|(?:^|\s)[YyXx×✕·•]\s?(\d{2,6}(?:[.,]\d{1,2})?)$/;
function splitPrice(line, misread = true) {
  const s = String(line || '').trim().replace(/[^\p{L}\p{N}]+$/u, ''); // «¥612～», «￥301へ» — хвост от стрелки рядом
  const m = PRICE_END.exec(s);
  if (!m || (!m[1] && !misread)) return { text: String(line || '').trim(), fen: null };
  return { text: s.slice(0, m.index).trim(), fen: toFen(m[1] || m[2]) };
}
// Чистая сумма «¥612» внутри строки: после числа не идут буквы и цифры («¥21x0» — мусор, не сумма).
const cleanYuan = (l) => {
  const m = /[￥¥]\s*(\d+(?:[.,]\d{1,2})?)(?![\dA-Za-z])/.exec(String(l || ''));
  return m ? toFen(m[1]) : null;
};

// Значения в строке: «复制» и «查看» — кнопки рядом с номером, по ним склеенная строка делится на части.
const tokens = (l) => String(l || '').split(/复制|查看|[|｜]/).map((t) => fixNumbers(t).trim()).filter(Boolean);
const squeeze = (t) => t.replace(/\s+/g, '').toUpperCase();
// Трек рядом с подписью: буквы службы и цифры («SF5161…») или одни цифры (не длиннее 16 — длиннее номер заказа).
const trackIn = (l) => {
  for (const t of tokens(l)) {
    const m = /(?<![A-Za-z0-9])[A-Za-z]{0,6}\s?\d[A-Za-z0-9]{7,22}(?![A-Za-z0-9])/.exec(t);
    if (m && !/^\d{17,}$/.test(squeeze(m[0]))) return squeeze(m[0]);
  }
  return '';
};
// Трек вдали от подписи (таблица по столбцам) — только значение, целиком похожее на трек: до 16 цифр.
// Номер заказа (18 цифр) и номер платежа (26–27) длиннее; «PBDR…» — код продавца из «商家信息».
const trackWhole = (l) => tokens(l).map(squeeze).find((t) => /^(?:[A-Z]{2,4})?\d{10,16}$/.test(t) && !/^PBDR/.test(t)) || '';
const orderIn = (l) => tokens(l).map(squeeze).find((t) => /^\d{16,20}$/.test(t)) || '';
const DATE = /(20\d{2})\s*[-./年]\s*(\d{1,2})\s*[-./月]\s*(\d{1,2})/;
const dateIn = (l) => {
  const m = DATE.exec(String(l || ''));
  return m && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= 31 ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : '';
};

// Значение по подписи: в той же строке или следующей строкой (near). Таблица прочитана по столбцам
// (сначала все подписи, потом все значения в том же порядке) — первая строка ниже подписей, похожая на значение (far).
// above — значение могло быть прочитано строкой выше подписи.
function byLabel(lines, label, near, far, above = false) {
  const i = lines.findIndex((l) => label.test(l));
  if (i < 0) return '';
  const next = lines[i + 1] || '';
  const hit = near(lines[i].replace(label, ' ')) || (LABEL.test(next) ? '' : near(next));
  if (hit) return hit;
  for (let k = i + 1; k < lines.length; k++) if (!LABEL.test(lines[k]) && far(lines[k])) return far(lines[k]);
  return above && i > 0 && !LABEL.test(lines[i - 1]) ? far(lines[i - 1]) : '';
}

export function parsePoizon(allLines) {
  const cut = allLines.findIndex((l) => FEED.test(l));
  const lines = cut < 0 ? allLines : allLines.slice(0, cut);
  const doubts = [];
  const paidAt = lines.findIndex((l) => /实付款/.test(l));
  if (paidAt < 0) return { kind: 'unknown', app: 'poizon', doubts: ['снимок Poizon без «实付款» — снимите экран заказа целиком'] };

  // Товар — строки между плашкой «商品由…提供» и блоком советов (нет блока — до «实付款»).
  const tipAt = lines.findIndex((l) => AFTER_GOODS.test(l));
  const end = tipAt >= 0 ? tipAt : paidAt;
  let start = 0;
  for (let i = 0; i < end; i++) if (HEAD.test(lines[i])) start = i + 1;
  let priceFen = null;
  let qty = 1;
  let glued = -1; // строка названия, к которой приклеена цена
  let before = -1; // сколько строк товара прочитано до цены, стоящей отдельной строкой
  const rest = []; // строки товара без цены и количества: { i — номер строки, text }
  for (let i = start; i < end; i++) {
    const line = lines[i].trim();
    if (NOISE.test(line) || LABEL.test(line) || SYMBOLS_ONLY.test(line)) continue;
    if (/^[×xX✕]\s*\d$/.test(line)) { qty = qtyIn(line) || 1; continue; }
    const { text, fen } = splitPrice(line, priceFen == null);
    if (fen != null && priceFen == null) {
      priceFen = fen;
      if (cutTitle(text).length >= 2) glued = rest.length;
      else before = rest.length;
    }
    if (cutTitle(text)) rest.push({ i, text });
  }
  // Заряд батареи и прочие цифры из шапки экрана перед брендом — не товар.
  while (rest.length > 1 && /^\d{1,3}[%+]?$/.test(rest[0].text)) {
    rest.shift();
    if (glued >= 0) glued -= 1;
    if (before >= 0) before -= 1;
  }
  // Где название:
  //  • цена приклеена к строке — это оно;
  //  • цена отдельной строкой стоит после варианта — название за две строки до цены (мусор над брендом не мешает);
  //    перед ценой всего одна-две строки («бренд, название» или «название, вариант») — самая длинная из них;
  //  • цены нет — вторая строка (бренд, название, вариант), а если строк меньше трёх — самая длинная.
  const longest = (list) => list.reduce((best, x) => (!best || cutTitle(x.text).length > cutTitle(best.text).length ? x : best), null);
  let titlePos;
  if (glued >= 0) titlePos = glued;
  else if (before >= 3) titlePos = before - 2;
  else if (before >= 1) titlePos = rest.indexOf(longest(rest.slice(0, before)));
  else if (rest.length >= 3) titlePos = 1;
  else titlePos = rest.indexOf(longest(rest));
  // «…» прочитано как «.» или «….» — в названии этого хвоста нет
  const title = titlePos >= 0 ? cutTitle(rest[titlePos].text).replace(/[.。·\s]+$/, '') : '';
  const brandAt = titlePos > 0 && cutTitle(rest[titlePos - 1].text).length <= 24 ? titlePos - 1 : -1;
  // Рядом с брендом логотип и стрелка «>»: распознавание читает их как значки или одну букву («— Nike», «A Jordan»).
  let brand = brandAt >= 0 ? cutTitle(rest[brandAt].text).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').replace(/^\S\s+(?!BATHING)(?=\S{2})/i, '') : '';
  if (brand && title.toLowerCase().startsWith(brand.toLowerCase())) brand = '';
  const variantAt = titlePos >= 0 && titlePos + 1 < rest.length && rest[titlePos + 1].text.length <= 60 ? titlePos + 1 : -1;
  const variant = variantAt >= 0 ? rest[variantAt].text : '';
  const titleIdx = [brandAt, titlePos].filter((k) => k >= 0).map((k) => rest[k].i);
  // Название — то, что видно на снимке: без «…», без цены, ничего не дописываем.
  const nameCn = [brand, title].filter(Boolean).join(' ');
  if (!nameCn) doubts.push('не нашёл название');
  // Для поля «Название» (идёт в опись, без иероглифов): бренд и модель латиницей из начала названия.
  const model = title.split(CJK)[0].replace(/[^\p{L}\p{N}'’.+]+$/u, '').trim();
  const nameRu = model.length >= 2 ? [hasCjk(brand) ? '' : brand, model].filter(Boolean).join(' ') : '';

  // Оплачено: сумма в строке «实付款»; иначе строка «已享包邮¥612»; иначе первая чистая сумма ниже «实付款».
  let paidFen = splitPrice(lines[paidAt].replace(/实付款/, ' ')).fen;
  if (paidFen == null) paidFen = lines.map((l) => (/包邮/.test(l) ? splitPrice(l).fen : null)).find((v) => v != null) ?? null;
  for (let i = paidAt + 1; paidFen == null && i < lines.length; i++) paidFen = cleanYuan(lines[i]);
  if (paidFen == null) doubts.push('нет суммы «实付款»');
  if (paidFen != null && priceFen && paidFen > priceFen * qty * 1.05) doubts.push(`оплачено ${paidFen / 100} ¥ при цене ${priceFen / 100} ¥ × ${qty} — проверьте сумму`);

  // Трек — только по подписи «快递单号». Нет такой строки или значения — трека нет:
  // другие длинные числа на экране («交易编号», «订单编号», телефон) треком не становятся.
  const track = byLabel(lines, /快递单号|运单号/, trackIn, trackWhole, true);
  const orderNo = byLabel(lines, /订单编号/, orderIn, orderIn) || longOrderNo(lines);
  if (!orderNo) doubts.push('нет номера заказа (订单编号) — прокрутите экран, чтобы он был виден, и снимите ещё раз');
  // Дата заказа — «创建时间» (а не день, когда сделан снимок).
  const orderDate = byLabel(lines, /创建时间/, dateIn, dateIn);
  // «交易成功» в шапке — заказ получен по адресу в Китае, то же, что «已签收».
  const st = track ? logisticsStatus(lines) : { status: 1 };
  const done = lines.some((l) => /交易成功/.test(l)) ? 6 : 4;
  return {
    kind: 'order', app: 'poizon', orderNo, nameCn, nameRu, shop: '', variant, qty, paidFen, priceFen, titleIdx, orderDate,
    track, carrier: track ? carrierByTrack(track) : '', status: track ? Math.max(done, st.status) : 1, doubts,
  };
}
