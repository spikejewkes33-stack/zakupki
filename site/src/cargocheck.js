// Сверка трек-номеров со списком от карго: что есть у меня и нет у карго, что есть у карго и нет у меня, что совпало.
// Только чтение: статусы и отметки сканера не меняются, ничего не сохраняется. Сравнение точное после normalizeTrack.
import { normalizeTrack, looksLikeTrack } from './parse.js';
import { cargoPairs, itemTitle } from './model.js';

const NUMBERING = /^\d{1,4}[.)]$/; // «1.», «12)» — номер строки в списке, не данные
const trim = (t) => t.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
export const trackKey = (t) => normalizeTrack(String(t || ''));

// Список карго текстом → { tracks: [уникальные номера по порядку], dups: сколько повторов убрано, junk: [не похоже на трек] }.
// Разделители: переносы, пробелы, табы, запятые, точки с запятой.
export function parseCargoList(text) {
  const tracks = [];
  const seen = new Set();
  const junk = [];
  let dups = 0;
  for (const piece of String(text || '').split(/[\s,;]+/)) {
    if (!piece || NUMBERING.test(piece)) continue;
    const t = trackKey(trim(piece));
    if (!looksLikeTrack(t)) {
      junk.push(piece);
      continue;
    }
    if (seen.has(t)) dups += 1;
    else {
      seen.add(t);
      tracks.push(t);
    }
  }
  return { tracks, dups, junk };
}

// «Мои» товары для сверки: пары «закупка + клиент» карго cargoId в закупках purchases.
// cargoId '' — все товары этих закупок (любое карго и без карго). Удалённые не считаются.
export function myItems(purchases, items, cargos, cargoId) {
  return cargoPairs(purchases, items, cargos)
    .filter((x) => !cargoId || x.cargoId === cargoId)
    .flatMap((x) => x.items)
    .filter((it) => !it.deleted);
}

// Товары, сгруппированные по треку (одна посылка — один трек, под ним все её товары). Порядок — как в items.
function byTrack(items) {
  const map = new Map();
  for (const it of items) {
    const k = trackKey(it.track);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(it);
  }
  return map;
}

// cargoTracks — из parseCargoList; mine — myItems(); all — все товары приложения (для «есть в другом месте»).
// Возвращает {
//   noCargo: [{ track, items }] — мои треки, которых нет у карго;
//   noMine: [{ track, elsewhere: [товары с этим треком вне выборки] }] — номера карго, которых нет среди моих;
//   matched: [{ track, items }]; myTracks — сколько у меня разных треков; cargoCount — сколько номеров у карго;
//   noTrack: [мои товары без трека] }.
export function checkCargo(cargoTracks, mine, all) {
  const withTrack = mine.filter((it) => trackKey(it.track));
  const groups = byTrack(withTrack);
  const theirs = new Set(cargoTracks);
  const mineIds = new Set(mine.map((it) => it.id));
  const others = byTrack(all.filter((it) => !it.deleted && !mineIds.has(it.id) && trackKey(it.track)));
  const list = [...groups].map(([track, items]) => ({ track, items }));
  return {
    noCargo: list.filter((g) => !theirs.has(g.track)),
    matched: list.filter((g) => theirs.has(g.track)),
    noMine: cargoTracks.filter((t) => !groups.has(t)).map((track) => ({ track, elsewhere: others.get(track) || [] })),
    myTracks: groups.size,
    cargoCount: cargoTracks.length,
    noTrack: mine.filter((it) => !trackKey(it.track)),
  };
}

// Текст для копирования: по строке на товар «ТРЕК — название»; для номеров карго без моих товаров — только трек.
export function copyLines(groups) {
  return groups.flatMap((g) => (g.items?.length ? g.items.map((it) => `${g.track} — ${itemTitle(it)}`) : [g.track])).join('\n');
}
