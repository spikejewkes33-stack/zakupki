// «Цены»: быстро вписать цену товарам закупки, у которых её нет (после вставки списка их сотни).
// Сохраняются только заполненные строки, через S.saveItem — как из карточки товара. Логика — prices.js.
import { html, useState, Header, Empty, go, toast } from '../ui.js';
import * as S from '../store.js';
import { itemTitle } from '../model.js';
import { clientsInOrder } from '../order.js';
import { noPriceGroups, pricePatches } from '../prices.js';

// Enter / «Далее» на клавиатуре — в поле цены следующей строки, на последней — к кнопке «Сохранить».
const nextOnEnter = (e) => {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  const all = [...document.querySelectorAll('.price-in')];
  const i = all.indexOf(e.target.closest('.price-row').querySelector('.price-in'));
  (all[i + 1] || document.querySelector('.price-save'))?.focus();
};

export function PricesScreen({ id }) {
  const p = S.purchaseById(id);
  const [rows, setRows] = useState({});
  const [shown, setShown] = useState(null); // предупреждения, показанные перед сохранением
  const [busy, setBusy] = useState(false);
  if (!p || p.deleted) return html`<${Header} title="Цены" back="/purchases" /><main><${Empty}>Закупка не найдена</${Empty}></main>`;
  const ro = p.archived;
  const items = S.itemsOf(p.id);
  const groups = noPriceGroups(items, clientsInOrder(p));
  const left = groups.flatMap((g) => g.items);
  const check = pricePatches(left, rows);
  const filled = check.save.length + Object.keys(check.errors).length;
  const set = (itemId, k) => (e) => setRows({ ...rows, [itemId]: { ...rows[itemId], [k]: e.target.value } });

  const save = async () => {
    if (busy || ro) return;
    if (Object.keys(check.errors).length) return toast('Исправьте цены, отмеченные красным');
    if (!check.save.length) return toast('Впишите хотя бы одну цену');
    const key = Object.keys(check.warnings).join('|');
    if (key && shown !== key) return setShown(key);
    setBusy(true);
    for (const it of check.save) await S.saveItem(it);
    setBusy(false);
    setShown(null);
    const saved = new Set(check.save.map((x) => x.id));
    setRows(Object.fromEntries(Object.entries(rows).filter(([k]) => !saved.has(k))));
    toast(`Цены сохранены: ${saved.size}`);
    if (saved.size === left.length) go(`/p/${p.id}`);
    return undefined;
  };

  return html`<${Header} title="Цены" back=${`/p/${p.id}`} />
  <main>
    <div class="muted small">${p.name}</div>
    <p class="prices-count">Без цены: <b>${left.length}</b>${filled ? ` · заполнено: ${filled}` : ''}</p>
    ${ro && html`<div class="card info">Закупка закрыта: только просмотр.</div>`}
    ${!left.length && html`<${Empty}>У всех товаров есть цена</${Empty}>`}
    ${left.length > 0 && !ro && html`<p class="muted small">Пустые строки останутся без цены. Цену можно писать с запятой или точкой.</p>`}
    ${groups.map((g) => html`<section class="card prices-group">
      <h2>${S.clientName(g.clientId)} <span class="muted small">· ${g.items.length}</span></h2>
      ${g.items.map((it) => {
        const r = rows[it.id] || {};
        const err = check.errors[it.id];
        const warn = check.warnings[it.id];
        return html`<div class="price-row" key=${it.id}>
          <div class="price-name">${itemTitle(it)}${it.track && html` <span class="mono muted">…${it.track.slice(-5)}</span>`}</div>
          <label class="price-field">Цена за 1 шт, ¥
            <input class="price-in" inputmode="decimal" enterkeyhint="next" placeholder="0,00" disabled=${ro}
              value=${r.price ?? ''} onInput=${set(it.id, 'price')} onKeyDown=${nextOnEnter} /></label>
          <label class="price-qty">Кол-во
            <input inputmode="numeric" enterkeyhint="next" disabled=${ro}
              value=${r.qty ?? String(it.qty || 1)} onInput=${set(it.id, 'qty')} onKeyDown=${nextOnEnter} /></label>
          ${err && html`<span class="error">${err}</span>`}
          ${!err && warn && html`<span class="warn-text small">${warn}</span>`}
        </div>`;
      })}
    </section>`)}
    ${shown && html`<div class="card warn">${Object.values(check.warnings).length} цен(ы) выглядят странно — они отмечены выше. <b>Нажмите «Сохранить цены» ещё раз, если всё верно.</b></div>`}
    ${left.length > 0 && !ro && html`<div class="sticky-actions">
      <button class="btn primary block big price-save" disabled=${busy} onClick=${save}>Сохранить цены${check.save.length ? ` (${check.save.length})` : ''}</button>
    </div>`}
  </main>`;
}
