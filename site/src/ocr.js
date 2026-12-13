// Общее для разбора текста со снимков любого приложения (PDD, Taobao, Poizon): числа, деньги, перевозчики, статус.

// Распознавание может вставить пробел или длинное тире в номер: «261116 — 3000 0000…». Чиним перед поиском.
export function fixNumbers(line) {
  return String(line)
    .replace(/[—–－‐‑]/g, '-')
    .replace(/(\d)\s*-\s*(\d)/g, '$1-$2')
    .replace(/(\d)\s+(?=\d)/g, '$1');
}

export const CARRIER_LAT = [
  ['中通', 'ZTO'], ['韵达', 'Yunda'], ['极兔', 'J&T'], ['申通', 'STO'], ['圆通', 'YTO'], ['顺丰', 'SF'],
  ['邮政', 'China Post'], ['EMS', 'EMS'], ['京东', 'JD'], ['德邦', 'Deppon'], ['百世', 'Best'], ['丹鸟', 'Danniao'],
];
export function carrierLabel(cn) {
  const hit = CARRIER_LAT.find(([k]) => cn.includes(k));
  return hit ? `${cn} (${hit[1]})` : cn;
}

// «45.6», «45. 6», «1,299.00», «45,6» → фэни.
export const toFen = (s) => {
  let t = String(s).replace(/\s+/g, '');
  if (t.includes(',') && t.includes('.')) t = t.replace(/,/g, '');
  else t = t.replace(',', '.');
  const [i, f = ''] = t.split('.');
  return Number(i) * 100 + Number(f.padEnd(2, '0').slice(0, 2));
};
export const MONEY = '(\\d+(?:,\\d{3})*(?:[.,]\\s?\\d{1,2})?)';

// Статус по словам на экране логистики (до ленты рекомендаций).
export function logisticsStatus(lines) {
  const t = lines.join('\n');
  if (/已签收/.test(t)) return { status: 6, statusWord: '已签收' };
  const m = /派件中|派送中|运输中|正在发往|已到达|待取件/.exec(t);
  if (m) return { status: 5, statusWord: m[0] };
  if (/已揽收|已发货/.test(t)) return { status: 4, statusWord: '已揽收' };
  return { status: 4, statusWord: '' };
}

// Номер заказа без дефиса (Taobao, Poizon): 16–20 цифр подряд. Номера платежа длиннее
// (交易编号 у Poizon — 27 цифр, 支付宝交易号 у Taobao — 28), их не берём и по подписи, и по длине.
const NOT_ORDER = /交易编号|交易号|商家信息|快递|速递|物流|运单号|电话|手机/;
export function longOrderNo(lines) {
  const runs = (l) => (fixNumbers(l).match(/\d+/g) || []).filter((d) => d.length >= 16 && d.length <= 20);
  const labeled = lines.find((l) => /订单编号|订单号|订单信息/.test(l) && runs(l).length);
  if (labeled) return runs(labeled)[0];
  // подпись и номер прочитаны в разных строках (таблица по столбцам)
  for (const l of lines) if (!NOT_ORDER.test(l) && runs(l).length) return runs(l)[0];
  return '';
}

// Сумма «¥612», «¥ 47.5», «-¥8» в строке → фэни (без знака), иначе null.
export function yuanIn(line) {
  const m = new RegExp(`[￥¥]\s*${MONEY}`).exec(String(line || ''));
  return m ? toFen(m[1]) : null;
}

// Количество «x2», «×2» отдельной строкой или в конце строки.
export function qtyIn(line) {
  const m = /(?:^|\s)[×xX✕]\s*(\d{1,4})$/.exec(String(line || '').trim());
  return m ? Number(m[1]) : null;
}

// Количество не может быть суммой. Live Text читает «¥59» (цена без копеек) как «X59» или «×59», и строка
// похожа на количество «×N»: так 20.11 появились «59 × 1,00 ¥» вместо «1 × 59 ¥» (сапоги, куртка).
// Признак: N × 1 ¥ ровно равно сумме заказа (или цене). Тогда это цена: ставим 1 шт. и просим проверить.
export const qtyIsPrice = (qty, paidFen, priceFen = null) => qty > 1 && (qty * 100 === paidFen || qty * 100 === priceFen);
export function guardQty(r) {
  if (!r || r.qty == null || r.qtySure || !qtyIsPrice(r.qty, r.paidFen, r.priceFen)) return r;
  const n = r.qty;
  return { ...r, qty: 1, priceFen: r.priceFen ?? n * 100,
    doubts: [...(r.doubts || []), `проверьте количество: «×${n}» совпало с суммой ${n} ¥ — похоже, это цена, поставил 1 шт.`] };
}

// Название без цены, «…» и хвоста после обрезки.
export const cutTitle = (s) => String(s || '').replace(/[￥¥]\s*\d+(?:[.,]\d+)?/g, '').split(/…|\.\.\./)[0].replace(/\s+/g, ' ').trim();

// Перевозчик по началу трека (когда на экране только трек, например у Poizon «SF5161…»).
const TRACK_PREFIX = [[/^SF\d/, '顺丰速运'], [/^JT\d/, '极兔速递'], [/^YT\d/, '圆通速递'], [/^JD/, '京东快递'], [/^DPK/, '德邦快递']];
export function carrierByTrack(track) {
  const hit = TRACK_PREFIX.find(([re]) => re.test(track));
  return hit ? carrierLabel(hit[1]) : '';
}

// Виды треков, которые встречались в настоящих снимках (файл пользователя 12.12.2026: 467 заказов PDD и 15 снимков Poizon):
// 中通 — 14 цифр, начало 79 или 73; 韵达 — 15 цифр, начало 46; 申通 — 15 цифр, начало 77; 邮政 — 13 цифр, начало 98 или 82;
// 圆通 — YT и 13 цифр; 极兔 — JT и 13 цифр; 德邦 — DPK и 12 цифр; 顺丰 — SF и 13 цифр. Сверх увиденного ничего не добавлено.
const KNOWN_TRACK = /^(?:7[39]\d{12}|46\d{13}|77\d{13}|(?:98|82)\d{11}|YT\d{13}|JT\d{13}|DPK\d{12}|SF\d{13})$/;
export const knownTrack = (t) => KNOWN_TRACK.test(String(t || ''));

// «YT0…» у 圆通: iPhone читает ноль после «YT» буквой O («YTO» — ещё и название перевозчика). В настоящих файлах
// пользователя 12.12 и 13.12.2026 так прочитаны 26 снимков из 121 с треком 圆通; на картинке такого снимка стоит ноль.
// Трек «YTO» + 12 цифр — это «YT0» + 12 цифр. Правило узкое: другие буквы на месте цифр и другие перевозчики
// (JT, SF, DPK, треки из одних цифр) в настоящих снимках не встречались — их не трогаем. Если на экране назван
// другой перевозчик, трек тоже не трогаем.
const NOT_YTO = /中通|韵达|极兔|申通|顺丰|邮政|EMS|京东|德邦|百世|丹鸟/;
export const zeroForO = (track, carrier = '') => (/^YTO\d{12}$/.test(track) && !NOT_YTO.test(carrier) ? `YT0${track.slice(3)}` : track);

// Номер перед кнопкой «复制» (raw — текст после подписи до конца строки). На экране между номером и кнопкой
// черта «|»; iPhone иногда читает её как «1», «I» или «l», и такой знак прилипал к номеру (жалоба 13.12.2026).
// Знак в конце отбрасываем уверенно (sure), если без него получается номер известного вида, а с ним — нет.
// Вид номера незнаком — отбрасываем только знак, стоящий отдельно или буквой после цифр вплотную перед «复制»
// при отсутствии настоящей черты, и говорим об этом (sure = false). Иначе номер берём как есть.
// carrier — перевозчик с экрана, если назван: нужен правилу «YTO → YT0» (zero: true — ноль был прочитан буквой O).
export function trackBeforeCopy(raw, carrier = '') {
  const s = String(raw || '');
  const bar = s.search(/[|｜]/);
  const copy = s.indexOf('复制');
  const head = bar >= 0 ? s.slice(0, bar) : copy >= 0 ? s.slice(0, copy) : s;
  const m = /[A-Za-z0-9][A-Za-z0-9 ]{6,40}[A-Za-z0-9]/.exec(head);
  if (!m) return { track: '', stray: '', sure: true };
  const read = m[0].replace(/\s+/g, '').toUpperCase();
  const zero = (was, now) => (was !== now ? { zero: true } : {});
  const full = zeroForO(read, carrier);
  const last = m[0].slice(-1);
  if (knownTrack(full) || !/[1Il]/.test(last)) return { track: full, stray: '', sure: true, ...zero(read, full) };
  const cut = zeroForO(read.slice(0, -1), carrier);
  if (knownTrack(cut)) return { track: cut, stray: last, sure: true, ...zero(read.slice(0, -1), cut) };
  const rightBeforeCopy = bar < 0 && copy >= 0 && head.trimEnd().endsWith(m[0]);
  if (rightBeforeCopy && (/\s[1Il]$/.test(m[0]) || /\d[Il]$/.test(m[0]))) return { track: cut, stray: last, sure: false };
  return { track: full, stray: '', sure: true };
}
// Значение в карточке равно верному номеру с одним лишним знаком в конце («1», «I», «L») — след той же ошибки.
export const hasStrayTail = (bad, good) => {
  const [b, g] = [bad, good].map((x) => String(x || '').replace(/\s+/g, '').toUpperCase());
  return !!g && b.length === g.length + 1 && b.startsWith(g) && /[1IL]$/.test(b);
};

// Тот же ли это товар (когда номера заказа нет: список заказов ↔ состав посылки на экране логистики).
// Названия обрезаны «…» в разных местах — одно должно быть началом другого (не короче 6 знаков);
// варианты сравниваются без пробелов и знаков («颜色:棕色--26016 尺码:L» = «颜色:棕色--26016; 尺码:L»);
// количество должно совпасть. Это догадка — пользователь подтверждает её галочкой.
const squash = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
export function sameGoods(a, b) {
  const x = squash(a.nameCn);
  const y = squash(b.nameCn);
  if (Math.min(x.length, y.length) < 6 || !(x.startsWith(y) || y.startsWith(x))) return false;
  const va = squash(a.variant);
  const vb = squash(b.variant);
  if (va && vb && va !== vb) return false;
  return (a.qty || 1) === (b.qty || 1);
}
