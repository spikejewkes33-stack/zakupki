// Перенесено из «Посылок» (parcel-scanner 9dc1dde, site/src/parse.js). Одна копия на всё приложение:
// scan/track.js и tests/fixtures/posylki-parse.js берут отсюда.
// Отличие от «Посылок» одно: splitGlued — список, пришедший одной строкой, режется на строки до разбора.
// Многострочный текст разбирается как в «Посылках» (сверено на их примерах, tests/pastelist.test.js).
// Разбор текста заметки: «закупка → получатели → строки "N. Товар ТРЕК"».
// Трек всегда хранится строкой: ведущие нули и буквы не теряются.

// Кириллические буквы, похожие на латинские (на случай, если трек набран вручную).
const LOOKALIKE = { А: 'A', В: 'B', Е: 'E', К: 'K', М: 'M', Н: 'H', О: 'O', Р: 'P', С: 'C', Т: 'T', У: 'Y', Х: 'X' };

// Маркеры чек-листа и списков в начале строки: «- [ ]», «- [x]», «◦», «•», «☐», «✅» и т. п.
const MARKER_RE = /^\s*(?:[-*+]\s*)?(?:\[([ xX])\]|[◦•▪☐☑✓✔✅])?\s*/u;
const CHECKED_RE = /^\s*(?:[-*+]\s*)?(?:\[[xX]\]|[☑✓✔✅])/u;
const NUMBER_RE = /^(\d{1,4})[.)]?(?:\s+|$)/;

// Приводит текст кода к виду для сравнения: заглавные A–Z и 0–9, без пробелов.
export function normalizeTrack(raw) {
  const upper = String(raw).toUpperCase().replace(/[\s ]/g, '');
  return upper.replace(/[А-ЯЁ]/g, (ch) => LOOKALIKE[ch] ?? ch);
}

// Похоже ли слово на трек-номер: 8–30 латинских букв и цифр, из них не меньше 6 цифр.
export function looksLikeTrack(value) {
  if (!/^[A-Z0-9]{8,30}$/.test(value)) return false;
  return (value.match(/\d/g) || []).length >= 6;
}

// Ищет трек в строке справа налево. Возвращает { track, index } или null.
function findTrack(tokens) {
  for (let i = tokens.length - 1; i >= 0; i--) {
    const cleaned = normalizeTrack(tokens[i].replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''));
    if (looksLikeTrack(cleaned)) return { track: cleaned, index: i };
  }
  return null;
}

const NUM_TOKEN_RE = /^\d{1,4}[.)]$/;
const isTrackToken = (t) => looksLikeTrack(normalizeTrack(t.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')));

/**
 * Список, пришедший одной строкой (переносы склеились в мессенджере):
 * «вика 1. шапка ТРЕК 2. кофта ТРЕК соня 3. шарф ТРЕК». Режется перед каждым «N.» и после каждого трека,
 * слова между треком и следующим «N.» становятся строкой-получателем. Режется только строка,
 * где треков два и больше, или есть «N.» не в начале и трек после него. Обычная «N. Товар ТРЕК» не трогается.
 */
export function splitGlued(line) {
  const tokens = line.replace(MARKER_RE, '').split(/\s+/).filter(Boolean);
  const tracks = tokens.filter(isTrackToken).length;
  const lastTrack = tokens.findLastIndex(isTrackToken);
  const numInside = tokens.some((t, i) => i > 0 && i < lastTrack && NUM_TOKEN_RE.test(t));
  if (tracks < 2 && !(tracks === 1 && numInside && !NUM_TOKEN_RE.test(tokens[0]))) return [line];
  const out = [];
  let cur = [];
  for (const t of tokens) {
    if (NUM_TOKEN_RE.test(t) && cur.length) {
      out.push(cur.join(' '));
      cur = [];
    }
    cur.push(t);
    if (isTrackToken(t)) {
      out.push(cur.join(' '));
      cur = [];
    }
  }
  if (cur.length) out.push(cur.join(' '));
  return out;
}

/**
 * Разбирает текст заметки.
 * @returns {{ title: string, items: Array<{recipient:string, n:string, name:string, track:string, checked:boolean, line:string}>, skipped: string[] }}
 */
export function parseNote(text) {
  const lines = String(text).replace(/\r/g, '').split('\n').map((l) => l.replace(/ /g, ' ').trim());
  const nonEmpty = lines.filter(Boolean).flatMap(splitGlued);
  const items = [];
  const skipped = [];
  let title = '';
  let recipient = '';

  // Заголовок закупки: первая строка без трека, если за ней тоже строка без трека (имя получателя).
  const hasTrack = (line) => findTrack(line.replace(MARKER_RE, '').split(/\s+/)) !== null;
  let start = 0;
  if (nonEmpty.length > 1 && !hasTrack(nonEmpty[0]) && !hasTrack(nonEmpty[1])) {
    title = nonEmpty[0].replace(MARKER_RE, '');
    start = 1;
  }

  for (const line of nonEmpty.slice(start)) {
    const checked = CHECKED_RE.test(line);
    const body = line.replace(MARKER_RE, '');
    const tokens = body.split(/\s+/).filter(Boolean);
    const found = findTrack(tokens);
    if (!found) {
      // Строка без трека: имя получателя (короткая) или что-то непонятное.
      if (body.length <= 60) recipient = body;
      else skipped.push(line);
      continue;
    }
    const rest = tokens.filter((_, i) => i !== found.index).join(' ');
    const num = rest.match(NUMBER_RE);
    items.push({
      recipient,
      n: num ? num[1] : '',
      name: (num ? rest.slice(num[0].length) : rest).trim(),
      track: found.track,
      checked,
      line,
    });
  }
  return { title, items, skipped };
}
