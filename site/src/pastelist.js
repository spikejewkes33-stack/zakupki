// Вставка списка с треками текстом — второй вход, кроме снимков PDD. Формат — заметка «Посылок»:
// «закупка → получатели → строки "N. Товар ТРЕК"», разбор — parseNote (parse.js).
// Здесь только план: что добавится, что повтор, что пропущено. Запись — S.applyPaste.
import { parseNote, normalizeTrack } from './parse.js';
import { dateFromTitle } from './dates.js';

const nameKey = (s) => String(s || '').trim().toLowerCase();

/**
 * План вставки в закупку.
 * existing — товары этой закупки (удалённые не считаются), clients — клиенты приложения { id, name, deleted }.
 * Получатель → клиент: тот, у кого имя совпадает без учёта регистра и пробелов по краям, иначе новый.
 * Строка → товар: название из строки или «Посылка N». Повтор — у клиента в этой закупке уже есть товар
 * с тем же треком и тем же названием: пропускается ровно столько копий, сколько уже есть
 * (две одинаковые строки — 2 шт., как в «Посылках»).
 * @returns {{ title: string, date: string|null, groups: Array<{ name: string, clientId: string|null,
 *   items: Array<{ name: string, track: string }>, dup: number }>, add: number, dup: number,
 *   parcels: number, skipped: Array<{ line: string, why: string }> }}
 */
export function planPaste(text, { existing = [], clients = [], created = Date.now() } = {}) {
  const parsed = parseNote(text);
  const skipped = parsed.skipped.map((line) => ({ line, why: 'нет трека, и для имени получателя строка слишком длинная' }));
  const byName = new Map();
  for (const c of clients) if (!c.deleted && !byName.has(nameKey(c.name))) byName.set(nameKey(c.name), c);
  const keyOf = (cid, track, name) => `${cid}|${normalizeTrack(track || '')}|${nameKey(name)}`;
  const left = new Map();
  for (const it of existing) {
    if (it.deleted) continue;
    const k = keyOf(it.clientId, it.track, it.name);
    left.set(k, (left.get(k) || 0) + 1);
  }

  const groups = new Map();
  for (const p of parsed.items) {
    if (!p.recipient) {
      skipped.push({ line: p.line, why: 'выше нет имени получателя' });
      continue;
    }
    const key = nameKey(p.recipient);
    let g = groups.get(key);
    if (!g) {
      const c = byName.get(key);
      g = { name: c ? c.name : p.recipient.trim(), clientId: c?.id || null, items: [], dup: 0, lines: 0 };
      groups.set(key, g);
    }
    g.lines += 1;
    const name = p.name || `Посылка ${p.n || g.lines}`;
    const k = keyOf(g.clientId, p.track, name);
    if (g.clientId && (left.get(k) || 0) > 0) {
      left.set(k, left.get(k) - 1);
      g.dup += 1;
      continue;
    }
    g.items.push({ name, track: p.track });
  }

  const list = [...groups.values()].map(({ lines, ...g }) => g);
  const all = list.flatMap((g) => g.items);
  return {
    title: parsed.title,
    date: parsed.title ? dateFromTitle(parsed.title, created) : null,
    groups: list,
    add: all.length,
    dup: list.reduce((s, g) => s + g.dup, 0),
    parcels: new Set(all.map((it) => it.track)).size,
    skipped,
  };
}
