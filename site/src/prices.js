// Экран «Цены»: какие товары закупки без цены и как вписанные цены превращаются в товары для S.saveItem.
// «Без цены» — то же условие, что считает totals().noPrice: у товара нет ни цены за штуку, ни «Оплачено всего».
// Проверка — та же validateItem, что в карточке товара, поэтому суммы, округление и история те же.
import { validateItem } from './model.js';
import { itemMoney, priceWarning } from './money.js';
import { inOrder } from './order.js';

export const hasNoPrice = (it) => !it.deleted && itemMoney(it, null).totalFen == null;

// Товары без цены по клиентам: клиенты в порядке закупки (clientOrder), товары — по номеру в очереди.
export function noPriceGroups(items, clientOrder = []) {
  const left = inOrder(items.filter(hasNoPrice));
  const ids = [...clientOrder, ...left.map((x) => x.clientId).filter((id) => !clientOrder.includes(id))];
  return [...new Set(ids)]
    .map((clientId) => ({ clientId, items: left.filter((x) => x.clientId === clientId) }))
    .filter((g) => g.items.length);
}

// rows: { [id]: { price: '12,5', qty: '2' } } — строки из полей. Сохраняются только строки с ценой.
// Возвращает { save: [товар для S.saveItem], errors: { id: текст }, warnings: { id: текст } }.
export function pricePatches(items, rows) {
  const save = [];
  const errors = {};
  const warnings = {};
  for (const it of items) {
    const r = rows[it.id];
    if (!r || !String(r.price ?? '').trim()) continue;
    const v = validateItem({ ...it, unitFen: r.price, qty: String(r.qty ?? it.qty) }, [], it.id);
    const err = v.errors.unitFen || v.errors.qty;
    if (err) {
      errors[it.id] = err;
      continue;
    }
    const w = priceWarning(v.item.unitFen);
    if (w) warnings[it.id] = w;
    save.push(v.item);
  }
  return { save, errors, warnings };
}
