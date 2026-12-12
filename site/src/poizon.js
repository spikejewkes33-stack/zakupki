// Снимки Poizon (得物): всё на одном экране заказа — бренд, название, вариант, цена, «实付款»,
// «创建时间» (дата заказа), «快递单号 SF…» (трек), «订单编号 1102…» (номер заказа).
// Не трек и не номер: «交易编号» (номер платежа), «商家信息 PBDR…» (продавец).
// Ниже «你可能还喜欢这些» — чужие товары с ценами: их отрезаем.
// Сделано по скриншотам пользователя 18.11.2026 и 12.12.2026 (экран «交易成功» с блоком «专属小贴士»).
// Текст в tests/fixtures/poizon-*.txt — модель по скриншотам, а не настоящий вывод «Команды».
import { fixNumbers, logisticsStatus, longOrderNo, yuanIn, toFen, qtyIn, cutTitle, carrierByTrack } from './ocr.js';
import { CJK, hasCjk } from './names.js';

const FEED = /你可能还喜欢|发现更多|猜你喜欢|为你推荐/;
// Строки над товаром и вокруг него, которые не бренд, не название и не вариант.
const NOISE = /^\d{1,2}:\d{2}$|^(?:3G|4G|5G|LTE)\b|^得物|^卡片$|差价补偿|^立即申请$|^我要售后$|^想要$|包邮|已签收|待发货|待收货|运输中|已发货|交易成功|^[<>‹›〈〉]$|^商品由|提供$|平台会监督|^企业$/;
// После товара: блок советов «专属小贴士» (рекламный текст) и кнопки. Всё, что ниже, — не товар.
const AFTER_GOODS = /专属小贴士|工艺解读|卖了换钱|我要售后|^想要$/;
// Подписи таблицы под товаром (слева подпись, справа значение).
const LABEL = /^(?:实付款|收货信息|商家信息|购买渠道|创建时间|付款时间|发货时间|完成时间|支付方式|交易编号|交易快照|快递单号|运单号|订单编号)/;

// Цена в конце строки или отдельной строкой: «¥612»; Live Text иногда читает «¥» как «Y» или «×»
// (так было у PDD 20.11) — число от 10 после такой буквы считаем ценой, а не количеством.
const PRICE_END = /(?:^|\s)(?:[￥¥]\s*(\d+(?:[.,]\d{1,2})?)|[YyXx×✕]\s?(\d{2,6}(?:[.,]\d{1,2})?))$/;
function splitPrice(line, misread = true) {
  const s = String(line || '').trim();
  const m = PRICE_END.exec(s);
  if (!m || (!m[1] && !misread)) return { text: s, fen: yuanIn(s) };
  return { text: s.slice(0, m.index).trim(), fen: toFen(m[1] || m[2]) };
}

// Значение по подписи: в той же строке или следующей строкой. Если таблица прочитана по столбцам
// (сначала все подписи, потом все значения) — первая строка ниже, которая целиком похожа на значение.
function byLabel(lines, label, inLine, wholeLine) {
  const i = lines.findIndex((l) => label.test(l));
  if (i < 0) return '';
  const same = inLine(lines[i].replace(label, ' '));
  if (same) return same;
  const next = lines[i + 1] || '';
  if (!LABEL.test(next) && inLine(next)) return inLine(next);
  for (let k = i + 1; k < lines.length; k++) if (!LABEL.test(lines[k]) && wholeLine(lines[k])) return wholeLine(lines[k]);
  return '';
}

// Трек: буквы службы и цифры («SF5161…») или одни цифры. «复制» — кнопка рядом, не часть номера.
const clean = (l) => fixNumbers(String(l || '').replace(/复制|查看/g, ' ')).trim();
const trackIn = (l) => ((clean(l).match(/(?<![A-Za-z0-9])[A-Za-z]{0,6}\s?\d[A-Za-z0-9]{7,22}(?![A-Za-z0-9])/) || [''])[0]).replace(/\s+/g, '').toUpperCase();
// Отдельной строкой — только явный трек: до 16 цифр. Номер заказа (18 цифр) и номер платежа (26) длиннее.
// «PBDR…» — код продавца из «商家信息».
const trackLine = (l) => (/^(?:[A-Za-z]{2,4}\s?)?\d{10,16}$/.test(clean(l)) && !/^PBDR/i.test(clean(l)) ? clean(l).replace(/\s+/g, '').toUpperCase() : '');
// Трек — только по подписи «快递单号»: в той же строке или следующей строкой. Таблица прочитана по столбцам —
// значения идут ниже в порядке подписей, трек среди них последняя строка, целиком похожая на трек.
// Значение прочитано строкой выше подписи — берём его, только если строка целиком похожа на трек.
const TRACK_LABEL = /快递单号|运单号/;
function trackByLabel(lines) {
  const i = lines.findIndex((l) => TRACK_LABEL.test(l));
  if (i < 0) return '';
  const next = lines[i + 1] || '';
  const near = trackIn(lines[i].replace(TRACK_LABEL, ' ')) || (LABEL.test(next) ? '' : trackIn(next));
  if (near) return near;
  const below = lines.slice(i + 1).filter((l) => !LABEL.test(l)).map(trackLine).filter(Boolean);
  if (below.length) return below[below.length - 1];
  return i > 0 && !LABEL.test(lines[i - 1]) ? trackLine(lines[i - 1]) : '';
}
const orderIn = (l) => (clean(l).match(/\d+/g) || []).find((d) => d.length >= 16 && d.length <= 20) || '';
const DATE = /(20\d{2})\s*[-./年]\s*(\d{1,2})\s*[-./月]\s*(\d{1,2})/;
const dateIn = (l) => {
  const m = DATE.exec(String(l || ''));
  return m && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= 31 ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : '';
};

export function parsePoizon(allLines) {
  const cut = allLines.findIndex((l) => FEED.test(l));
  const lines = cut < 0 ? allLines : allLines.slice(0, cut);
  const doubts = [];
  const paidAt = lines.findIndex((l) => /实付款/.test(l));
  if (paidAt < 0) return { kind: 'unknown', app: 'poizon', doubts: ['снимок Poizon без «实付款» — снимите экран заказа целиком'] };

  // Товар — строки до «实付款» и до блока советов: бренд, название (в конце строки цена), вариант («青灰色 44»).
  const tipAt = lines.findIndex((l) => AFTER_GOODS.test(l));
  const end = tipAt >= 0 && tipAt < paidAt ? tipAt : paidAt;
  let priceFen = null;
  let qty = 1;
  let titlePos = -1; // место названия среди строк товара: строка, к которой приклеена цена, или строка перед ценой
  const rest = []; // строки товара без цены и количества: { i — номер строки, text }
  for (let i = 0; i < end; i++) {
    if (NOISE.test(lines[i])) continue;
    const line = lines[i].trim();
    if (/^[×xX✕]\s*\d$/.test(line)) { qty = qtyIn(line) || 1; continue; }
    const { text, fen } = splitPrice(line, priceFen == null);
    if (fen != null && priceFen == null) {
      priceFen = fen;
      if (cutTitle(text).length >= 2) titlePos = rest.length;
      else if (rest.length) titlePos = rest.length - 1;
    }
    if (cutTitle(text)) rest.push({ i, text });
  }
  // Заряд батареи и прочие цифры из шапки экрана перед брендом — не товар.
  while (rest.length > 1 && /^\d{1,3}%?$/.test(rest[0].text)) { rest.shift(); titlePos -= 1; }
  // Цена прочитана раньше названия («бренд, цена, название, вариант»): название — следующая строка.
  if (titlePos === 0 && rest.length >= 3 && rest[0].text.length <= 24 && rest[0].text.length < rest[1].text.length
    && splitPrice(lines[rest[0].i]).fen == null) titlePos = 1;
  // Цены рядом нет — название самая длинная строка.
  if (titlePos < 0) titlePos = rest.reduce((best, x, k) => (best < 0 || cutTitle(x.text).length > cutTitle(rest[best].text).length ? k : best), -1);
  const title = titlePos >= 0 ? cutTitle(rest[titlePos].text) : '';
  const brandAt = titlePos > 0 && cutTitle(rest[titlePos - 1].text).length <= 24 ? titlePos - 1 : -1;
  // рядом с брендом логотип и стрелка «>» — распознавание читает их как значки
  let brand = brandAt >= 0 ? cutTitle(rest[brandAt].text).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '') : '';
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

  // «实付款» и сумма: в той же строке или первая строка с ¥ ниже (таблица бывает прочитана по столбцам).
  let paidFen = splitPrice(lines[paidAt].replace(/实付款/, ' ')).fen;
  if (paidFen == null && !LABEL.test(lines[paidAt + 1] || '')) paidFen = splitPrice(lines[paidAt + 1]).fen;
  for (let i = paidAt + 1; paidFen == null && i < lines.length; i++) paidFen = yuanIn(lines[i]);
  if (paidFen == null) doubts.push('нет суммы «实付款»');
  if (paidFen != null && priceFen && paidFen > priceFen * qty * 1.05) doubts.push(`оплачено ${paidFen / 100} ¥ при цене ${priceFen / 100} ¥ × ${qty} — проверьте сумму`);

  // Трек — только из строки «快递单号». Нет такой строки или она пустая — трека нет:
  // другие длинные числа на экране («交易编号», «订单编号», телефон) треком не становятся.
  const track = trackByLabel(lines);
  const orderNo = byLabel(lines, /订单编号/, orderIn, () => '') || longOrderNo(lines);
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
