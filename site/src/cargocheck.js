// Сверка трек-номеров со списком от карго: что есть у меня и нет у карго, что есть у карго и нет у меня, что совпало.
// Только чтение: статусы и отметки сканера не меняются, ничего не сохраняется. Сравнение точное после normalizeTrack.
import { normalizeTrack, looksLikeTrack } from './parse.js';
import { cargoPairs, itemTitle } from './model.js';

const NUMBERING = /^\d{1,4}[.)]$/; // «1.», «12)» — номер строки в списке, не данные
const trim = (t) => t.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
export const trackKey = (t) => normalizeTrack(String(t || ''));

// Часть списка (строка или кусок между запятыми) → [{ track } | { junk }]. Нумерация «1.», «2)» выбрасывается.
// Пробел внутри трека или между данными — решают известные треки приложения (known: Set из trackKey). Слева направо:
// 1) самая длинная цепочка подряд идущих кусков (6…1), склейка которой есть в known, — один трек («yt 7640…886»);
// 2) иначе кусок, сам похожий на трек, — трек; 3) иначе кусок в мусор («2», «5кг», «шапка»).
// Номер, которого в приложении нет: ни один кусок не трек и цепочек нет, а вся часть без пробелов похожа на трек —
// один трек («7640 4695 7488 5123»). Склеиваются тогда только латиница и цифры: «вес 1234567» не станет «BEC1234567».
const MAX_CHAIN = 6;
function parsePart(part, known) {
  const pieces = part.split(/\s+/).filter((p) => p && !NUMBERING.test(p));
  const clean = pieces.map(trim);
  const keys = clean.map(trackKey);
  const chainKey = (i, n) => trackKey(clean.slice(i, i + n).join(''));
  const out = [];
  let chained = false;
  for (let i = 0; i < pieces.length;) {
    let n = Math.min(MAX_CHAIN, pieces.length - i);
    while (n > 0 && !known.has(chainKey(i, n))) n -= 1;
    if (n > 0) {
      out.push({ track: chainKey(i, n) });
      chained = true;
      i += n;
    } else {
      out.push(looksLikeTrack(keys[i]) ? { track: keys[i] } : { junk: pieces[i] });
      i += 1;
    }
  }
  if (!chained && pieces.length > 1 && !keys.some(looksLikeTrack) && clean.every((c) => /^[A-Za-z0-9]+$/.test(c))) {
    const whole = trackKey(clean.join(''));
    if (looksLikeTrack(whole)) return [{ track: whole }];
  }
  return out;
}

// Список карго текстом → { tracks: [уникальные номера по порядку], dups: сколько повторов убрано, junk: [не похоже на трек] }.
// Сначала режется на строки, по запятым и точкам с запятой, потом каждая часть — parsePart.
// known — trackKey треков всех неудалённых товаров приложения (без него — только «кусок сам похож на трек»).
export function parseCargoList(text, known = new Set()) {
  const tracks = [];
  const seen = new Set();
  const junk = [];
  let dups = 0;
  for (const part of String(text || '').split(/[\r\n,;]+/)) {
    for (const r of parsePart(part, known)) {
      if (r.junk) junk.push(r.junk);
      else if (seen.has(r.track)) dups += 1;
      else {
        seen.add(r.track);
        tracks.push(r.track);
      }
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
