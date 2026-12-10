// Перенос выбранных клиентов закупки в другую закупку (или в новую) вместе со всеми их товарами и карго.
// Только расчёт, без записи: store.moveClients пишет результат одной транзакцией (всё или ничего).
import { cargoIn } from './model.js';
import { clientsInOrder } from './order.js';

// Можно ли переносить: обе закупки открыты, разные, выбран хотя бы один клиент. Текст ошибки или ''.
export function moveError(from, to, clientIds) {
  if (!from || from.deleted) return 'Закупка не найдена';
  if (from.archived) return `Закупка «${from.name}» закрыта: переносить из неё нельзя`;
  if (!to || to.deleted) return 'Не выбрана закупка, куда переносить';
  if (to.archived) return `Закупка «${to.name}» закрыта: переносить в неё нельзя`;
  if (to.id === from.id) return 'Это та же закупка';
  if (!clientIds.length) return 'Не выбран ни один клиент';
  return '';
}

// Новая закупка «из выбранных»: курс и округление — как у закупки, откуда переносим.
export function newPurchaseFields(from, { name, startDate }) {
  return {
    name: name.trim(), startDate: startDate || from.startDate, endDate: null, rateMicro: from.rateMicro, rounding: from.rounding,
    archived: false, clientIds: [], sessions: [], opis: { merges: [], rejected: [], edits: {} }, cargoByClient: {}, deleted: false,
  };
}

// План переноса. items — все товары приложения. Возвращает {
//   items: [{ id, patch: { purchaseId, seq } }] — товары клиентов (и удалённые), порядок сохраняется;
//   fromPatch, toPatch — изменения закупок (clientIds, cargoByClient, sessions);
//   count — сколько живых товаров, clientIds — кого переносим (в порядке закупки), warnings — тексты для подтверждения }.
export function planMove(from, to, clientIds, items) {
  const err = moveError(from, to, clientIds);
  if (err) throw new Error(err);
  const chosen = new Set(clientIds);
  const order = clientsInOrder(from).filter((id) => chosen.has(id));
  const ids = [...order, ...clientIds.filter((id) => !order.includes(id))];
  const rank = (cid) => ids.indexOf(cid);
  const moving = items
    .filter((it) => it.purchaseId === from.id && chosen.has(it.clientId))
    .sort((a, b) => rank(a.clientId) - rank(b.clientId) || (a.seq ?? 0) - (b.seq ?? 0));
  // Номера очереди в той закупке — после всех её товаров (значит, и после товаров этого клиента там).
  let seq = items.filter((it) => it.purchaseId === to.id).reduce((m, it) => Math.max(m, it.seq || 0), 0);
  const itemPatches = moving.map((it) => ({ id: it.id, patch: { purchaseId: to.id, seq: (seq += 1) } }));

  const fromCargo = { ...(from.cargoByClient || {}) };
  const toCargo = { ...(to.cargoByClient || {}) };
  const warnings = [];
  for (const cid of ids) {
    const mine = cargoIn(from, cid);
    const theirs = cargoIn(to, cid);
    if (theirs && theirs !== mine) warnings.push({ kind: 'cargo', clientId: cid, cargoId: theirs });
    if (!theirs && mine) toCargo[cid] = mine;
    delete fromCargo[cid];
  }
  if (from.rateMicro !== to.rateMicro || JSON.stringify(from.rounding || null) !== JSON.stringify(to.rounding || null)) {
    warnings.unshift({ kind: 'rate' });
  }
  return {
    items: itemPatches,
    count: moving.filter((it) => !it.deleted).length,
    clientIds: ids,
    fromPatch: {
      clientIds: (from.clientIds || []).filter((id) => !chosen.has(id)),
      cargoByClient: fromCargo,
      sessions: (from.sessions || []).filter((s) => !chosen.has(s.clientId)),
    },
    toPatch: {
      clientIds: [...(to.clientIds || []), ...ids.filter((id) => !(to.clientIds || []).includes(id))],
      cargoByClient: toCargo,
    },
    warnings,
  };
}

// Сколько живых товаров у выбранных клиентов закупки (для панели «Выбрано: N клиентов, M товаров»).
export const countItems = (pid, clientIds, items) => {
  const chosen = new Set(clientIds);
  return items.filter((it) => it.purchaseId === pid && !it.deleted && chosen.has(it.clientId)).length;
};
