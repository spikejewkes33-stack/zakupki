// Приёмка: сканер штрихкодов внутри открытой закупки и списки «Приехали / Не отсканированы / Нет в списке».
// Камера, распознавание, фильтр кадров, звук и вибрация — модули «Посылок» (src/scan/), без изменений.
import { html, useState, useEffect, useRef, Header, Empty, Search, ItemRow, go, timeRu, toast } from '../ui.js';
import * as S from '../store.js';
import { itemTitle, matchItem, sortItems } from '../model.js';
import { ARRIVED, arrivalLists, arrivalTimes, missingCodes } from '../arrivals.js';
import { ScanFilter } from '../scan/scanfilter.js';
import { normalizeTrack } from '../scan/track.js';
import { openCamera, closeCamera, createScanLoop, decodeImage, listCameras, torchControl, zoomControl } from '../scan/scanner.js';
import { signal, soundOn, setSound, unlockAudio } from '../scan/feedback.js';

const isOpen = (p) => !!p && !p.archived && !p.deleted;
const plural = (n, one, few, many) => {
  const a = n % 10;
  const b = n % 100;
  return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many;
};

// Вход в приёмку на экране закупки и на главной: кнопка сканера и прогресс «Приехали X из Y».
export function ScanEntry({ p, primary = true }) {
  const l = arrivalLists(S.itemsOf(p.id));
  if (!l.total) return null;
  return html`<div class="scan-entry">
    ${isOpen(p) && html`<a class="btn block ${primary ? 'primary big' : ''}" href=${`#/p/${p.id}/scan`} onClick=${unlockAudio}>📷 Сканировать посылки</a>`}
    <a class="scan-progress" href=${`#/p/${p.id}/arrived`}>
      <span>Приехали (по скану): <b>${l.done} из ${l.total}</b></span>
      <span class="bar"><i style=${`width:${Math.floor((l.done * 100) / l.total)}%`}></i></span>
    </a>
  </div>`;
}

const RESULT_TEXT = { found: 'ПРИЕХАЛ', repeat: 'УЖЕ СКАНИРОВАЛИ', unknown: 'НЕТ В СПИСКЕ', other: 'НЕ ИЗ ЭТОЙ ЗАКУПКИ' };

// Что в посылке: один товар или список, если под треком несколько товаров.
function ResultItems({ items }) {
  if (!items.length) return null;
  const who = [...new Set(items.map((i) => i.clientId))];
  const whoLine = who.length === 1 && html`<p class="result-who">${S.clientName(who[0])}</p>`;
  if (items.length === 1) return html`<p class="result-name">${itemTitle(items[0])}</p>${whoLine}`;
  return html`<p class="result-name">В посылке ${items.length} ${plural(items.length, 'товар', 'товара', 'товаров')}:</p>
    <ul class="result-items">${items.map((i) => html`<li>${itemTitle(i)}${who.length > 1 ? ` · ${S.clientName(i.clientId)}` : ''}</li>`)}</ul>${whoLine}`;
}

function Result({ r, times }) {
  if (!r) return html`<div class="result"><p class="result-title">Наведи камеру на штрихкод</p></div>`;
  const when = r.result === 'repeat' && times.get(r.items[0]?.id);
  return html`<div class="result ${r.result}">
    <p class="result-title">${RESULT_TEXT[r.result]}</p>
    ${r.result === 'other' && html`<p class="result-name">Из закупки «${r.otherPids.map((id) => S.purchaseById(id)?.name || '?').join('», «')}»</p>`}
    <${ResultItems} items=${r.items} />
    <p class="mono ${r.result === 'unknown' ? 'big' : ''}">${r.rec.code}${when ? ` · отмечен ${timeRu(when)}` : ''}</p>
    ${r.result === 'unknown' && html`<p class="small">Такого трека нет в закупке. Код сохранён во вкладке «Нет в списке», товар можно отметить там вручную.</p>`}
  </div>`;
}

// «Ввести номер»: хватит последних 4–5 цифр трека. Подходящие неотсканированные товары закупки — кнопками,
// один подходящий отмечается сразу по «Отметить». Номер целиком работает, как раньше (в т. ч. «нет в списке»).
function HandEntry({ pid, onPick, onClose }) {
  const [q, setQ] = useState('');
  const [abc, setAbc] = useState(false);
  const [note, setNote] = useState('');
  const input = useRef(null);
  useEffect(() => input.current?.focus(), [abc]);
  const v = q.replace(/\s/g, '').toUpperCase();
  const groups = S.findByEnding(v, pid);
  const waiting = groups.filter((g) => g.items.some((it) => it.status < ARRIVED));
  const submit = (e) => {
    e.preventDefault();
    if (!v) return;
    // Те же последние цифры есть в другой открытой закупке — сама не отмечаем, только нажатием.
    const elsewhere = S.purchasesWithEnding(v, pid);
    if (groups.length && elsewhere.length) {
      return setNote(`Такие же последние цифры есть в закупке «${elsewhere.join('», «')}». Сверь трек с наклейкой и нажми товар, если это он.`);
    }
    if (waiting.length === 1) return onPick(waiting[0].track);
    if (waiting.length > 1) return setNote('Подходят несколько — нажми нужный.');
    if (groups.length === 1) return onPick(groups[0].track); // уже отсканирован: покажет «уже сканировали»
    if (groups.length > 1) return setNote('Подходят несколько — нажми нужный.');
    if (v.length >= 8) return onPick(v);
    setNote('В этой закупке такого конца трека нет. Проверь цифры или введи номер целиком.');
  };
  return html`<form class="scan-cams hand" onSubmit=${submit}>
    <p><b>Номер с коробки</b></p>
    <input ref=${input} class="mono" inputmode=${abc ? 'text' : 'numeric'} autocomplete="off" autocapitalize="characters" spellcheck="false"
      placeholder=${abc ? 'трек целиком' : 'последние 4–5 цифр'} value=${q} onInput=${(e) => { setQ(e.target.value); setNote(''); }} />
    <p class="small muted">${note || 'Хватит последних 4–5 цифр трека.'}
      ${!abc && html` <button type="button" class="linkish" onClick=${() => setAbc(true)}>Есть буквы?</button>`}</p>
    <div class="hand-found">${groups.map((g) => {
      const done = g.items.every((it) => it.status >= ARRIVED);
      return html`<button type="button" class="btn block pick" key=${g.track} onClick=${() => onPick(g.track)}>
        <span class="mono">${g.track.slice(0, g.track.length - v.length)}<b>${g.track.slice(-v.length)}</b></span>
        <small>${g.items.map((it) => `${itemTitle(it)} · ${S.clientName(it.clientId)}`).join('; ')}${done ? ' · уже отсканирован' : ''}</small>
      </button>`;
    })}</div>
    <button class="btn primary block">Отметить</button>
    <button type="button" class="btn block" onClick=${onClose}>Отмена</button>
  </form>`;
}

const HINT_AFTER_MS = 6000;

// Полноэкранный сканер. Сверяет только с этой закупкой; закрытую сканировать нельзя.
export function ScanScreen({ id }) {
  const p = S.purchaseById(id);
  const open = isOpen(p);
  const video = useRef(null);
  const aim = useRef(null);
  const scan = useRef({
    filter: new ScanFilter(), stream: null, loop: null, wake: null, torchOn: false, zoomAt: 0, lastEventAt: 0, hinted: false,
  });
  const [hand, setHand] = useState(false);
  const [photoAsk, setPhotoAsk] = useState(null);
  const [last, setLast] = useState(null);
  const [flash, setFlash] = useState({ kind: '', n: 0 });
  const [session, setSession] = useState({ found: 0, unknown: 0, repeat: 0 });
  const [camErr, setCamErr] = useState(false);
  const [ctl, setCtl] = useState({ torch: null, zoom: null });
  const [cams, setCams] = useState(null);
  const [sound, setSnd] = useState(soundOn());

  useEffect(() => {
    if (!open) go(`/p/${id}`);
  }, [open]);

  async function show(code, track, by) {
    let r;
    try {
      r = await S.scanCode(id, code, track, by);
    } catch (e) {
      toast(e.message);
      return;
    }
    const kind = r.result === 'other' ? 'unknown' : r.result; // «не из этой закупки» звучит как красный
    signal(kind);
    setSession((s) => ({ ...s, [kind]: s[kind] + 1 }));
    setLast(r);
    setFlash((f) => ({ kind: r.result, n: f.n + 1 }));
  }

  // source: 'camera' — кадры камеры через фильтр; 'photo' и 'hand' (номер руками) — срабатывают сразу.
  // info.weak — кадр «слабого» прохода: засчитывается только точный трек этой закупки, ни красного, ни фиолетового;
  // info.places — где коды в кадре (правило «одна наклейка — один трек», scanfilter.js).
  function onCodes(codes, source, now = performance.now(), { weak = false, places } = {}) {
    const s = scan.current;
    let events;
    if (source === 'camera') {
      const lookup = weak ? (c) => S.exactTrack(c, id) : S.lookupTrack;
      events = s.filter.feed(codes, now, lookup, S.shapeScore, { weak, places });
    } else {
      events = codes.map((code) => ({ type: S.lookupTrack(code) ? 'match' : 'unknown', code, track: S.lookupTrack(code) }));
      // С фото: если трек нашёлся, остальные коды той же наклейки (номер заказа и т. п.) не красные.
      if (events.some((e) => e.type === 'match')) events = events.filter((e) => e.type === 'match');
    }
    for (const ev of events) show(ev.code, ev.type === 'match' ? ev.track : null, source === 'hand' ? 'hand' : 'scan');
    if (events.length) s.lastEventAt = now;
    else if (source === 'camera' && !s.hinted && s.filter.doubtAt === now) {
      // Номер читается неуверенно (то так, то с ошибкой): сразу предлагаем ввести цифры.
      s.hinted = true;
      toast('Номер читается неуверенно. Нажми «Ввести номер» — хватит последних 5 цифр', 5000);
    } else if (source === 'camera' && !s.hinted && now - s.lastEventAt > HINT_AFTER_MS) {
      // Кадры идут, а ничего не прочитано: одна подсказка за открытие сканера.
      s.hinted = true;
      toast(s.zoom ?'Не читается? Отодвинь телефон и нажми 2×. Или «Ввести номер» — хватит последних цифр'
        : 'Не читается? Отодвинь телефон чуть дальше. Или «Ввести номер» — хватит последних цифр', 5000);
    }
  }

  async function start(deviceId) {
    const s = scan.current;
    try {
      s.stream = await openCamera(video.current, deviceId);
    } catch (e) {
      console.error(e);
      setCamErr(true);
      return;
    }
    setCamErr(false);
    const zoom = zoomControl(s.stream);
    s.zoom = Boolean(zoom);
    setCtl({ torch: torchControl(s.stream), zoom });
    s.lastEventAt = performance.now();
    s.loop = createScanLoop(video.current, (codes, now, info) => onCodes(codes, 'camera', now, info), { aim: aim.current });
    s.loop.start();
    navigator.wakeLock?.request('screen').then((l) => (s.wake = l)).catch(() => {});
  }
  function stop() {
    const s = scan.current;
    s.loop?.stop();
    closeCamera(s.stream);
    s.wake?.release?.().catch(() => {});
    Object.assign(s, { loop: null, stream: null, wake: null });
  }

  useEffect(() => {
    if (!open) return undefined;
    start();
    // Экран свернули — камеру выключаем, вернулись — включаем снова.
    const onVis = () => (document.hidden ? stop() : !scan.current.stream && start());
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      stop();
    };
  }, [id]);

  if (!open) return null;
  const l = arrivalLists(S.itemsOf(id));
  const times = last?.result === 'repeat' ? arrivalTimes(S.state.events) : new Map();
  const manual = () => {
    unlockAudio();
    setHand(true);
  };
  const fromPhoto = async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    const { strict, weak } = await decodeImage(f).catch(() => ({ strict: [], weak: [] }));
    if (strict.some((c) => S.lookupTrack(c))) return onCodes(strict, 'photo');
    // Строгое чтение трека не нашло. Слабое (точный трек этой закупки) с одного фото не подтвердить
    // вторым кадром, поэтому спрашиваем: «Это она?».
    const guess = [...new Set(weak.map((c) => S.exactTrack(c, id)).filter(Boolean))];
    if (guess.length) return setPhotoAsk({ tracks: guess, strict });
    if (strict.length) onCodes(strict, 'photo');
    else toast('На фото штрихкод не найден');
    return undefined;
  };
  // Ответ на «Это она?»: да — отмечаем как скан; нет — прочитанное строго (например, чужой трек) как раньше.
  const answerPhoto = (track) => {
    const a = photoAsk;
    setPhotoAsk(null);
    if (track) onCodes([track], 'photo');
    else if (a.strict.length) onCodes(a.strict, 'photo');
  };
  const pickCamera = async () => {
    const list = await listCameras();
    if (list.length < 2) return toast('Другой камеры нет');
    setCams(list);
  };
  const useCamera = (deviceId) => {
    setCams(null);
    stop();
    start(deviceId);
  };
  return html`<section class="scanner">
    <video ref=${video} playsinline muted></video>
    <div class="aim" ref=${aim}></div>
    <header class="scan-top">
      <a class="pill" href=${`#/p/${id}/arrived`}>Готово</a>
      <span class="pill scan-count">${l.done} из ${l.total}</span>
      <button class="pill" aria-label="Звук" onClick=${() => { setSound(!sound); setSnd(!sound); unlockAudio(); }}>${sound ? '🔊' : '🔇'}</button>
      ${ctl.zoom && html`<button class="pill" onClick=${() => {
        const z = ctl.zoom;
        scan.current.zoomAt = (scan.current.zoomAt + 1) % z.levels.length;
        z.set(z.levels[scan.current.zoomAt]).catch(() => {});
        setCtl({ ...ctl });
      }}>${ctl.zoom.levels[scan.current.zoomAt]}×</button>`}
      ${ctl.torch && html`<button class="pill" aria-label="Фонарик" onClick=${() => {
        scan.current.torchOn = !scan.current.torchOn;
        ctl.torch(scan.current.torchOn).catch(() => {});
      }}>🔦</button>`}
      <button class="pill" aria-label="Другая камера" onClick=${pickCamera}>📷</button>
    </header>
    ${camErr && !last
      ? html`<div class="result"><p class="result-title">Нет доступа к камере</p>
          <p>Разреши камеру: Настройки → Приложения → Safari → Камера → «Разрешить». Или введи номер вручную.</p></div>`
      : html`<${Result} r=${last} times=${times} />`}
    <p class="scan-where">Закупка «${p.name}»</p>
    <footer class="scan-bottom">
      <span>✓ ${session.found} · ✗ ${session.unknown} · ↺ ${session.repeat}</span>
      <label class="pill">Из фото<input type="file" accept="image/*" hidden onChange=${fromPhoto} /></label>
      <button class="pill" onClick=${manual}>Ввести номер</button>
    </footer>
    <div class=${`flash ${flash.kind} ${flash.n ? 'on' : ''}`} key=${flash.n}></div>
    ${cams && html`<div class="scan-cams">
      <p><b>Камера</b></p>
      <p class="small">Для близких коробок на iPhone Pro лучше «тройная» или «двойная широкоугольная».</p>
      ${cams.map((c, i) => html`<button class="btn block" onClick=${() => useCamera(c.deviceId)}>${c.label || `Камера ${i + 1}`}</button>`)}
      <button class="btn block" onClick=${() => setCams(null)}>Отмена</button>
    </div>`}
    ${photoAsk && html`<div class="scan-cams hand">
      <p><b>На фото похоже на эту посылку. Это она?</b></p>
      <p class="small muted">Сверь последние цифры с наклейкой.</p>
      ${photoAsk.tracks.map((t) => html`<button class="btn block pick" key=${t} onClick=${() => answerPhoto(t)}>
        <span class="mono">${t.slice(0, -5)}<b>${t.slice(-5)}</b></span>
        <small>${S.itemsOf(id).filter((it) => normalizeTrack(it.track || '') === t).map((it) => `${itemTitle(it)} · ${S.clientName(it.clientId)}`).join('; ')}</small>
      </button>`)}
      <button class="btn block" onClick=${() => answerPhoto(null)}>Нет, не она</button>
    </div>`}
    ${hand && html`<${HandEntry} pid=${id} onClose=${() => setHand(false)} onPick=${(code) => {
      setHand(false);
      onCodes([code], 'hand');
    }} />`}
  </section>`;
}

const TABS = [['all', 'Все по клиентам'], ['arrived', 'Приехали'], ['waiting', 'Не отсканированы'], ['missing', 'Нет в списке']];

// Все товары закупки по клиентам: зелёным — отсканированы, красным — ещё нет.
function byClient(items) {
  const groups = new Map();
  for (const it of items) {
    if (!groups.has(it.clientId)) groups.set(it.clientId, []);
    groups.get(it.clientId).push(it);
  }
  return [...groups].map(([cid, list]) => ({ cid, name: S.clientName(cid), list: sortItems(list, 'order') }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ru'));
}

// Списки закупки. Ручная отметка — кнопкой справа (в закрытой закупке только просмотр).
export function ArrivalsScreen({ id, query }) {
  const p = S.purchaseById(id);
  const [tab, setTab] = useState(query.get('tab') || 'all');
  const [q, setQ] = useState('');
  useEffect(() => {
    if (p) S.loadScans(id);
  }, [id]);
  if (!p || p.deleted) return html`<${Header} title="Приёмка" back="/purchases" /><main><${Empty}>Закупка не найдена</${Empty}></main>`;
  const ro = !isOpen(p);
  const l = arrivalLists(S.itemsOf(id));
  const scans = S.scansOf(id);
  const missing = scans ? missingCodes(scans) : [];
  const times = arrivalTimes(S.state.events);
  const find = (arr) => (q.trim() ? arr.filter((it) => matchItem(it, q, S.clientName(it.clientId))) : arr);
  const arrived = find(l.arrived).sort((a, b) => (times.get(b.id) || '').localeCompare(times.get(a.id) || ''));
  const counts = { all: l.total, arrived: l.done, waiting: l.waiting.length + l.noTrack.length, missing: missing.length };
  // on — кнопка ставит отметку (товар ещё не приехал), иначе снимает.
  const row = (it, on, showClient = true) => html`<div class=${`arr-row ${on ? 'no' : 'ok'}`} key=${it.id}>
    <${ItemRow} item=${it} showClient=${showClient} />
    <div class="arr-side">
      ${on ? html`<span class="error small">не отсканирован</span>` : times.get(it.id) && html`<span class="muted small">${timeRu(times.get(it.id))}</span>`}
      ${!ro && html`<button class="btn small" onClick=${async () => {
        if (!on && !confirm(`«${itemTitle(it)}» не приехал? Статус вернётся прежний.`)) return;
        await S.setArrived(it.id, on);
        toast(on ? 'Отмечен: приехал' : 'Отметка снята');
      }}>${on ? 'Отметить' : 'Снять'}</button>`}
    </div>
  </div>`;
  const groups = tab === 'all' ? byClient(find(S.itemsOf(id))) : [];
  return html`<${Header} title="Приёмка" back=${`/p/${id}`} />
  <main>
    <section class="card">
      <div class="eyebrow">${p.name}${ro ? ' · закрыта' : ''}</div>
      <h2>Приехали ${l.done} из ${l.total}</h2>
      <div class="scan-progress"><span class="bar"><i style=${`width:${l.total ? Math.floor((l.done * 100) / l.total) : 0}%`}></i></span></div>
      ${!ro && html`<a class="btn primary block big" href=${`#/p/${id}/scan`} onClick=${unlockAudio}>📷 Сканировать</a>`}
    </section>
    <div class="seg arr-tabs">${TABS.map(([k, label]) => html`<button class=${tab === k ? 'on' : ''} onClick=${() => setTab(k)}>${label} ${counts[k]}</button>`)}</div>
    ${tab !== 'missing' && html`<${Search} value=${q} onInput=${setQ} placeholder="Товар, трек, клиент" />`}
    ${tab === 'all' && html`
      ${groups.map((g) => {
        const done = g.list.filter((it) => it.status >= ARRIVED).length;
        return html`<h3 class="arr-client" key=${g.cid}>${g.name}
          <span class=${done === g.list.length ? 'ok-text' : 'muted'}>приехало ${done} из ${g.list.length}</span></h3>
          <div class="list">${g.list.map((it) => row(it, it.status < ARRIVED, false))}</div>`;
      })}
      ${!groups.length && html`<${Empty}>${q ? 'Ничего не найдено' : 'В закупке нет товаров'}</${Empty}>`}`}
    ${tab === 'arrived' && html`
      <div class="list">${arrived.map((it) => row(it, false))}</div>
      ${!arrived.length && html`<${Empty}>${q ? 'Ничего не найдено' : 'Пока ничего не приехало'}</${Empty}>`}`}
    ${tab === 'waiting' && html`
      <div class="list">${sortItems(find(l.waiting), 'order').map((it) => row(it, true))}</div>
      ${!l.waiting.length && !l.noTrack.length && html`<${Empty}>Все товары отсканированы</${Empty}>`}
      ${l.noTrack.length > 0 && html`<h3>Без трека: сканер их не найдёт (${l.noTrack.length})</h3>
        <div class="list">${sortItems(find(l.noTrack), 'order').map((it) => row(it, true))}</div>`}`}
    ${tab === 'missing' && html`
      <p class="muted small">Коды, которые сканировали в этой закупке, а их в ней нет.</p>
      <div class="list">${missing.map((m) => html`<div class="row" key=${m.code}>
        <div class="row-main"><div class="row-title mono">${m.code}</div>
          <div class="row-sub">${m.result === 'other'
            ? html`<span class="other-text">есть в закупке «${m.otherPids.map((x) => S.purchaseById(x)?.name || '?').join('», «')}»</span>`
            : 'нет ни в одной открытой закупке'} · ${m.count} ${plural(m.count, 'раз', 'раза', 'раз')} · ${timeRu(m.lastAt)}</div></div>
        ${!ro && html`<button class="btn small" onClick=${() => S.dismissMissing(id, m.code)}>Убрать</button>`}
      </div>`)}</div>
      ${scans && !missing.length && html`<${Empty}>Пусто</${Empty}>`}`}
  </main>`;
}
