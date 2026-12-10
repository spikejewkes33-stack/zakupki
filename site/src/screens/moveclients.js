// Перенос выбранных клиентов закупки: панель внизу («Выбрано: N клиентов, M товаров»), выбор закупки или новая,
// подтверждение с предупреждениями. Расчёт — movepurchase.js, запись одной транзакцией — S.moveClients.
import { html, useState, Sheet, dateRu, toast } from '../ui.js';
import * as S from '../store.js';
import { planMove, countItems } from '../movepurchase.js';
import { formatRate } from '../money.js';

const plural = (n, one, few, many) => {
  const a = n % 10;
  const b = n % 100;
  return `${n} ${a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many}`;
};
const clientsWord = (n) => plural(n, 'клиент', 'клиента', 'клиентов');
const itemsWord = (n) => plural(n, 'товар', 'товара', 'товаров');

const openOthers = (p) => [...S.state.purchases.values()]
  .filter((x) => !x.deleted && !x.archived && x.id !== p.id)
  .sort((a, b) => String(b.startDate).localeCompare(String(a.startDate)));

// Что будет перенесено и предупреждения (to — закупка или черновик новой: { name, rateMicro, rounding }).
function Confirm({ p, to, clientIds, busy, onMove, onBack }) {
  const plan = planMove(p, { id: '(новая)', clientIds: [], sessions: [], cargoByClient: {}, ...to }, clientIds, [...S.state.items.values()]);
  return html`
    <p>Перенести <b>${plan.clientIds.map(S.clientName).join(', ')}</b> — ${itemsWord(plan.count)}.</p>
    <p>Из «${p.name}» в ${to.id ? `«${to.name}»` : `новую закупку «${to.name}»`}.</p>
    ${plan.warnings.map((w) => html`<div class="card warn small">${w.kind === 'rate'
      ? `Курс или округление у закупок разные — суммы в BYN пересчитаются по курсу закупки «${to.name}» (1 ¥ = ${formatRate(to.rateMicro)} BYN).`
      : `У клиента ${S.clientName(w.clientId)} в закупке «${to.name}» карго «${S.cargoName(w.cargoId)}», оно останется.`}</div>`)}
    <p class="muted small">Цены, статусы, треки, отметки «Приехал», фото и история товаров не меняются.</p>
    <button class="btn primary block" disabled=${busy} onClick=${onMove}>Перенести</button>
    <button class="btn block" disabled=${busy} onClick=${onBack}>Назад</button>`;
}

export function MoveBar({ p, selected, onDone }) {
  const [step, setStep] = useState(''); // '' | 'pick' | 'new' | 'confirm'
  const [to, setTo] = useState(null); // закупка или { name, startDate } новой
  const [form, setForm] = useState({ name: '', startDate: p.startDate });
  const [busy, setBusy] = useState(false);
  const n = countItems(p.id, selected, [...S.state.items.values()]);
  const others = openOthers(p);
  const close = () => setStep('');
  const draftNew = () => ({ name: form.name.trim(), startDate: form.startDate || p.startDate, rateMicro: p.rateMicro, rounding: p.rounding });

  const move = async () => {
    setBusy(true);
    try {
      const dest = await S.moveClients(p.id, selected, to.id ? { toId: to.id } : { create: { name: to.name, startDate: to.startDate } });
      toast(`Перенесено в «${dest.name}»: ${clientsWord(selected.length)}, ${itemsWord(n)}`);
      setStep('');
      onDone(dest);
    } catch (e) {
      toast(`Не перенеслось: ${e.message}`);
    }
    setBusy(false);
  };

  return html`
    <div class="move-bar">
      <div class="move-count">Выбрано: <b>${clientsWord(selected.length)}</b>, ${itemsWord(n)}</div>
      <div class="move-actions">
        <button class="btn primary" onClick=${() => setStep('pick')}>Перенести в другую закупку</button>
        <button class="btn" onClick=${() => setStep('new')}>Новая закупка из выбранных</button>
      </div>
    </div>
    ${step === 'pick' && html`<${Sheet} title="Куда перенести" onClose=${close}>
      ${others.length
        ? html`<div class="list">${others.map((x) => html`<button class="row move-target" onClick=${() => { setTo(x); setStep('confirm'); }}>
            <div class="row-main"><div class="row-title">${x.name}</div><div class="row-sub">${dateRu(x.startDate)} · 1 ¥ = ${formatRate(x.rateMicro)} BYN</div></div>
          </button>`)}</div>
          <p class="muted small">Закрытые закупки здесь не показываются.</p>`
        : html`<p>Других открытых закупок нет.</p>
          <button class="btn primary block" onClick=${() => setStep('new')}>Новая закупка из выбранных</button>`}
    </${Sheet}>`}
    ${step === 'new' && html`<${Sheet} title="Новая закупка из выбранных" onClose=${close}>
      <form class="form" onSubmit=${(e) => {
        e.preventDefault();
        if (!form.name.trim()) return toast('Нужно название закупки');
        setTo(draftNew());
        setStep('confirm');
        return undefined;
      }}>
        <label>Название<input value=${form.name} onInput=${(e) => setForm({ ...form, name: e.target.value })} placeholder="например, Закупка 15.12" /></label>
        <label>Дата закупки<input type="date" value=${form.startDate} onInput=${(e) => setForm({ ...form, startDate: e.target.value })} /></label>
        <p class="muted small">Курс и округление — как у «${p.name}»: 1 ¥ = ${formatRate(p.rateMicro)} BYN. Поменять можно потом в «Изменить закупку».</p>
        <button class="btn primary block" type="submit">Далее</button>
      </form>
    </${Sheet}>`}
    ${step === 'confirm' && to && html`<${Sheet} title="Перенос клиентов" onClose=${close}>
      <${Confirm} p=${p} to=${to} clientIds=${selected} busy=${busy} onMove=${move} onBack=${() => setStep(to.id ? 'pick' : 'new')} />
    </${Sheet}>`}`;
}
