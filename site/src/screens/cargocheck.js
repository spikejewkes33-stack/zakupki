// «Сверка с карго»: вставить список треков от карго и увидеть расхождения с моими товарами. Ничего не сохраняет.
// Логика — cargocheck.js. Черновик (текст и выбор) живёт в памяти, пока открыто приложение: после карточки товара он на месте.
import { html, useState, useEffect, useRef, Header, Thumb, Sheet, copyText, toast } from '../ui.js';
import * as S from '../store.js';
import { itemTitle } from '../model.js';
import { parseCargoList, myItems, checkCargo, copyLines, trackKey } from '../cargocheck.js';

let draft = null; // { from, cargoId, purchaseId, text, checked }

const purchasesSorted = () => [...S.state.purchases.values()].filter((p) => !p.deleted)
  .sort((a, b) => Number(!!a.archived) - Number(!!b.archived) || String(b.startDate).localeCompare(String(a.startDate)));

// Где ещё есть товар: закупка, клиент, карго.
const whereIs = (it) => {
  const p = S.purchaseById(it.purchaseId);
  return `закупка «${p?.name || '—'}»${p?.archived ? ' (закрыта)' : ''}, клиент ${S.clientName(it.clientId)}, ${S.cargoName(S.cargoOf(it.purchaseId, it.clientId)) ? `карго ${S.cargoName(S.cargoOf(it.purchaseId, it.clientId))}` : 'без карго'}`;
};

function ItemLine({ it, where }) {
  const p = S.purchaseById(it.purchaseId);
  return html`<a class="row check-item" href=${`#/item/${it.id}`}>
    ${it.photoId && html`<${Thumb} id=${it.photoId} />`}
    <div class="row-main">
      <div class="row-title">${itemTitle(it)}</div>
      <div class="row-sub">${where ? `есть: ${whereIs(it)}` : `${S.clientName(it.clientId)} · ${p?.name || ''}`}</div>
      ${it.note && html`<div class="row-sub">📝 ${it.note}</div>`}
    </div>
  </a>`;
}

// Буфер обмена не дался — текст в поле, уже выделен, и кнопка «Скопировать» ещё раз (как CopiedSheet).
function CopyFallback({ text, onClose }) {
  const ref = useRef();
  useEffect(() => ref.current?.select(), []);
  const again = async () => {
    ref.current?.select();
    const ok = (await copyText(text)) || document.execCommand?.('copy');
    toast(ok ? 'Скопировано' : 'Выделите текст и нажмите «Скопировать» в меню');
  };
  return html`<${Sheet} title="Список для карго" onClose=${onClose}>
    <p class="warn-text">Сам не скопировал. Текст ниже уже выделен — нажмите «Скопировать».</p>
    <textarea ref=${ref} class="parcels-text" readonly rows="8" value=${text}></textarea>
    <button class="btn primary block" onClick=${again}>Скопировать</button>
  </${Sheet}>`;
}

function Block({ title, open, groups, empty, onCopy, where }) {
  return html`<details class="card check-block" open=${open}>
    <summary><b>${title}</b></summary>
    ${groups.length > 0 && html`<button class="btn small" onClick=${() => onCopy(groups)}>📋 Копировать список</button>`}
    ${!groups.length && html`<p class="muted small">${empty}</p>`}
    ${groups.map((g) => html`<div class="check-track" key=${g.track}>
      <div class="mono">${g.track}</div>
      ${(g.items || g.elsewhere).map((it) => html`<${ItemLine} it=${it} where=${where} />`)}
      ${where && !g.elsewhere.length && html`<p class="muted small">В приложении нет</p>`}
    </div>`)}
  </details>`;
}

export function CargoCheck({ cargoId }) {
  if (!draft || draft.from !== cargoId) draft = { from: cargoId, cargoId, purchaseId: '', text: '', checked: '' };
  const [d, setD] = useState(draft);
  const [copied, setCopied] = useState(null);
  const upd = (patch) => setD((prev) => (draft = { ...prev, ...patch }));
  const cargos = S.cargoList();
  const purchases = purchasesSorted();
  const chosen = d.purchaseId ? purchases.filter((p) => p.id === d.purchaseId) : purchases.filter((p) => !p.archived);
  const all = [...S.state.items.values()];
  const mine = myItems(chosen, all, cargos, d.cargoId);
  const known = new Set(all.filter((it) => !it.deleted).map((it) => trackKey(it.track)).filter(Boolean));
  const list = d.checked ? parseCargoList(d.checked, known) : null;
  const r = list && checkCargo(list.tracks, mine, all);

  const copy = async (groups) => {
    const text = copyLines(groups);
    const n = text.split('\n').length;
    if (await copyText(text)) toast(`Скопировано строк: ${n}`);
    else setCopied(text);
  };

  return html`<${Header} title="Сверка с карго" back="/clients" />
  <main>
    <section class="card form">
      <label>Карго<select value=${d.cargoId} onChange=${(e) => upd({ cargoId: e.target.value })}>
        ${cargos.map((c) => html`<option value=${c.id}>${c.name}</option>`)}
        <option value="">Все карго</option>
      </select></label>
      <label>Закупка<select value=${d.purchaseId} onChange=${(e) => upd({ purchaseId: e.target.value })}>
        <option value="">Все открытые закупки</option>
        ${purchases.map((p) => html`<option value=${p.id}>${p.name}${p.archived ? ' (закрыта)' : ''}</option>`)}
      </select></label>
      ${!d.cargoId && html`<p class="muted small">Все карго — все товары выбранных закупок, и клиентов без карго тоже.</p>`}
      <label>Список трек-номеров от карго
        <textarea rows="6" value=${d.text} placeholder="Вставьте сюда список из сообщения карго" onInput=${(e) => upd({ text: e.target.value })}></textarea>
        <span class="hint">Номера можно через перенос строки, пробел, запятую или точку с запятой.</span>
      </label>
      <button class="btn primary block" disabled=${!d.text.trim()} onClick=${() => upd({ checked: d.text })}>Сверить</button>
      ${d.checked && d.checked !== d.text && html`<p class="warn-text small">Список изменён — нажмите «Сверить» ещё раз.</p>`}
    </section>

    ${r && html`
      <p>В списке карго: <b>${list.tracks.length}</b> номеров, повторов убрано: ${list.dups}</p>
      ${list.junk.length > 0 && html`<details class="card check-junk"><summary>Не похоже на трек: ${list.junk.length}</summary>
        <p class="mono small">${list.junk.join('  ')}</p></details>`}
      ${r.noTrack.length > 0 && html`<p class="warn-text small">Без трека: ${r.noTrack.length} товаров — их сверить нельзя.</p>`}
      <${Block} title=${`Нет у карго: ${r.noCargo.length} из ${r.myTracks}`} open=${true} groups=${r.noCargo} onCopy=${copy}
        empty="Все мои треки есть в списке карго." />
      <${Block} title=${`Нет у меня: ${r.noMine.length} из ${r.cargoCount}`} open=${true} groups=${r.noMine} onCopy=${copy} where=${true}
        empty="Все номера карго есть среди моих треков." />
      <${Block} title=${`Совпало: ${r.matched.length}`} open=${false} groups=${r.matched} onCopy=${copy} empty="Совпадений нет." />`}
    ${copied && html`<${CopyFallback} text=${copied} onClose=${() => setCopied(null)} />`}
  </main>`;
}
