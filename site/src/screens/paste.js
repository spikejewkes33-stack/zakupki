// Вставка списка с треками текстом: «Закупка из списка» (новая закупка) и «Вставить список» (в открытую).
// Сначала предпросмотр, сохраняется только по кнопке. Разбор и план — pastelist.js.
import { html, useState, Header, Empty, go } from '../ui.js';
import * as S from '../store.js';
import { planPaste } from '../pastelist.js';
import { todayLocal } from '../model.js';
import { formatRate, parseRate } from '../money.js';

const EXAMPLE = 'Закупка 5.12\nОля\n1. Шарф YT0000000000001\n2. Носки YT0000000000002\nИра\n1. Кружка 777400000000003';

const plural = (n, one, few, many) => {
  const a = n % 10;
  const b = n % 100;
  return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many;
};

export function PasteScreen({ id }) {
  const p = id ? S.purchaseById(id) : null;
  // Для новой закупки курс и округление — как у последней закупки (их можно поменять потом в «Изменить закупку»).
  const last = [...S.state.purchases.values()].filter((x) => !x.deleted).sort((a, b) => (b.startDate || '').localeCompare(a.startDate || ''))[0];
  const [text, setText] = useState('');
  const [name, setName] = useState(null); // null — берётся из первой строки списка
  const [date, setDate] = useState(null);
  const [rate, setRate] = useState(last ? formatRate(last.rateMicro) : '');
  const [showSkipped, setShowSkipped] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState(null); // { pid, added } — после сохранения: «Указать цены сейчас» / «Позже»

  if (done) {
    return html`<${Header} title="Список добавлен" back=${`/p/${done.pid}`} />
    <main>
      <section class="card">
        <h2>Добавлено: ${done.added} ${plural(done.added, 'товар', 'товара', 'товаров')}</h2>
        <p>У них нет цены, поэтому в суммах и описи они идут по 0,00. Цены можно вписать списком сразу или потом — кнопкой «Указать цены» в закупке.</p>
      </section>
      <a class="btn primary block big" href=${`#/p/${done.pid}/prices`}>Указать цены сейчас</a>
      <a class="btn block" href=${`#/p/${done.pid}`}>Позже</a>
    </main>`;
  }
  if (id && (!p || p.deleted)) return html`<${Header} title="Вставить список" back="/purchases" /><main><${Empty}>Закупка не найдена</${Empty}></main>`;
  if (p?.archived) return html`<${Header} title="Вставить список" back=${`/p/${id}`} /><main><${Empty}>Закупка закрыта: добавлять в неё нельзя</${Empty}></main>`;

  const plan = planPaste(text, { existing: p ? S.itemsOf(p.id) : [], clients: [...S.state.clients.values()] });
  const autoName = plan.title || `Закупка от ${new Date().toLocaleDateString('ru-RU')}`;
  const fName = name ?? autoName;
  const fDate = date ?? (plan.date || todayLocal());
  const newClients = plan.groups.filter((g) => !g.clientId && g.items.length).length;
  const clientsWithItems = plan.groups.filter((g) => g.items.length).length;

  const save = async () => {
    setErr('');
    let pid = p?.id;
    if (!p) {
      const rateMicro = parseRate(rate);
      if (!fName.trim()) return setErr('Нужно название закупки');
      if (rateMicro == null || Number.isNaN(rateMicro)) return setErr('Курс: число больше нуля, например 0,4512');
      if (rateMicro > 5_000_000) return setErr('Курс больше 5 BYN за 1 ¥ — похоже, это курс за 10 ¥. Разделите на 10.');
      setBusy(true);
      pid = (await S.createPurchase({ name: fName.trim(), startDate: fDate, rateMicro, rounding: last?.rounding })).id;
    }
    setBusy(true);
    const added = await S.applyPaste(pid, plan);
    setBusy(false);
    if (added) setDone({ pid, added });
    else go(`/p/${pid}`);
    return undefined;
  };

  return html`<${Header} title=${p ? 'Вставить список' : 'Закупка из списка'} back=${p ? `/p/${p.id}` : '/purchases'} />
  <main>
    <section class="card form">
      ${p && html`<div class="muted small">В закупку «${p.name}»</div>`}
      <label>Список с трек-номерами
        <textarea rows="10" placeholder=${EXAMPLE} value=${text} onInput=${(e) => setText(e.target.value)}></textarea>
        <span class="hint">Как заметка в «Посылках»: первая строка — название закупки (можно без неё), потом имя получателя и под ним строки «1. Товар ТРЕК». Название товара можно не писать.</span>
      </label>
      ${!p && html`
        <label>Название закупки<input value=${fName} onInput=${(e) => setName(e.target.value)} /></label>
        <label>Дата закупки<input type="date" value=${fDate} onInput=${(e) => setDate(e.target.value)} /></label>
        <label>Курс: сколько BYN за 1 ¥
          <input inputmode="decimal" placeholder="например 0,4512" value=${rate} onInput=${(e) => setRate(e.target.value)} />
          <span class="hint">Нацбанк пишет курс за 10 юаней — разделите на 10.</span>
        </label>`}
    </section>

    ${text.trim() && html`<section class="card paste-preview">
      <h2>Что добавится</h2>
      <p>Клиентов: <b>${clientsWithItems}</b>${newClients ? ` (новых: ${newClients})` : ''} · посылок: <b>${plan.parcels}</b> · товаров: <b>${plan.add}</b></p>
      ${plan.dup > 0 && html`<p class="muted">Уже есть в закупке, пропущено: ${plan.dup}</p>`}
      ${plan.skipped.length > 0 && html`<button class="linkish" onClick=${() => setShowSkipped(!showSkipped)}>${showSkipped ? '▾' : '▸'} Строк пропущено: ${plan.skipped.length}</button>
        ${showSkipped && html`<ul class="paste-skipped">${plan.skipped.map((s) => html`<li><span class="mono">${s.line}</span><br /><span class="muted small">${s.why}</span></li>`)}</ul>`}`}
      ${plan.groups.map((g) => html`<details class="paste-group">
        <summary><b>${g.name}</b>${!g.clientId ? html` <span class="chip s4">новый клиент</span>` : ''} · +${g.items.length}${g.dup ? ` · повторов ${g.dup}` : ''}</summary>
        <ul>${g.items.map((it) => html`<li>${it.name} <span class="mono">${it.track}</span></li>`)}</ul>
      </details>`)}
      ${!plan.add && !plan.dup && html`<p class="muted">В тексте нет строк с трек-номером под именем получателя.</p>`}
    </section>`}

    ${err && html`<p class="error">${err}</p>`}
    <button class="btn primary block big" disabled=${busy || !plan.add} onClick=${save}>
      ${p ? `Добавить ${plan.add} ${plural(plan.add, 'товар', 'товара', 'товаров')}` : `Создать закупку и добавить ${plan.add} ${plural(plan.add, 'товар', 'товара', 'товаров')}`}
    </button>
  </main>`;
}
