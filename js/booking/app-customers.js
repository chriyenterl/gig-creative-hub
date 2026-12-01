// Booking Hub staff app: customers (made automatically from bookings, one per phone number) and their passes.
import { html, useState, useEffect } from '../lib.js';
import { hrefFor, go, downloadCSV } from '../util.js';
import { Icon, PageHead, Empty, Modal, confirmDialog, toast, toastError } from '../ui.js';
import * as R from './rules.js';
import { useS, getS, bk, today, passesOf, money, byWhen, StatusPill, PaidPill, Swatch, phoneOf } from './staff.js';

const statsFor = (s, id, t) => {
  const mine = s.bookings.filter((b) => b.customer_id === id);
  const came = mine.filter((b) => b.status === 'checked_in');
  return {
    total: mine.filter((b) => b.status !== 'cancelled').length, came: came.length, noshow: mine.filter((b) => b.status === 'no_show').length,
    last: came.map((b) => b.date).sort().pop() || null, next: mine.filter((b) => b.date >= t && R.holds(b)).sort(byWhen)[0] || null,
    passes: passesOf(id).filter((p) => R.passActive(p, t)),
  };
};
const leftText = (p) => (R.passLeft(p) === Infinity ? 'unlimited' : `${R.passLeft(p)} of ${p.credits} left`);

function CustomerForm({ c, onClose }) {
  const [f, setF] = useState({ name: c?.name || '', phone: c?.phone ? R.fmtPhone(c.phone) : '', email: c?.email || '', notes: c?.notes || '' });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    setBusy(true);
    try {
      const r = await bk('bkCustomerSave', { id: c?.id, customer: f });
      toast(c ? 'Saved.' : `${r.data.name} added.`);
      onClose(r.data);
    } catch (e) { toastError(e); }
    setBusy(false);
  };
  return html`<${Modal} title=${c ? 'Edit customer' : 'New customer'} onClose=${() => onClose()} footer=${html`<button class="btn" onClick=${() => onClose()}>Cancel</button>
      <button class="btn btn-primary" disabled=${busy || !f.name.trim()} onClick=${save}>Save</button>`}>
    <div class="form-grid">
      <label class="field"><span class="field-label">Name</span><input value=${f.name} onInput=${set('name')} /></label>
      <label class="field"><span class="field-label">WhatsApp number</span><input type="tel" placeholder="012-345 6789" value=${f.phone} onInput=${set('phone')} /></label>
      <label class="field field-wide"><span class="field-label">Email <span class="muted">(optional)</span></span><input type="email" value=${f.email} onInput=${set('email')} /></label>
      <label class="field field-wide"><span class="field-label">Team notes</span><textarea rows="3" value=${f.notes} placeholder="e.g. Knee injury — avoid deep lunges" onInput=${set('notes')}></textarea></label>
    </div>
  <//>`;
}

export function Customers({ query }) {
  const s = useS();
  const t = today();
  const [adding, setAdding] = useState(false);
  const q = (query.q || '').toLowerCase().trim(), qd = q.replace(/\D/g, '').replace(/^0/, '');
  const sort = query.sort || 'recent';
  const rows = s.customers.map((c) => ({ c, st: statsFor(s, c.id, t) }))
    .filter(({ c }) => !q || (c.name || '').toLowerCase().includes(q) || (c.email || '').includes(q) || (qd.length >= 3 && (c.phone || '').includes(qd)))
    .sort(sort === 'name' ? (a, b) => (a.c.name || '').localeCompare(b.c.name || '') : sort === 'visits' ? (a, b) => b.st.came - a.st.came
      : (a, b) => ((b.st.last || b.c.created_at.slice(0, 10)) > (a.st.last || a.c.created_at.slice(0, 10)) ? 1 : -1));
  const set = (patch) => go('customers', { ...query, ...patch }, { replace: true });
  const exportCsv = () => downloadCSV(`customers-${t}.csv`, rows, [
    { label: 'Name', value: (r) => r.c.name }, { label: 'Phone', value: (r) => (r.c.phone ? '+' + r.c.phone : '') }, { label: 'Email', value: (r) => r.c.email },
    { label: 'Bookings', value: (r) => r.st.total }, { label: 'Visits', value: (r) => r.st.came }, { label: 'No-shows', value: (r) => r.st.noshow },
    { label: 'Last visit', value: (r) => r.st.last }, { label: 'Active passes', value: (r) => r.st.passes.map((p) => `${p.name} (${leftText(p)})`).join('; ') },
    { label: 'Notes', value: (r) => r.c.notes },
  ]);
  return html`
    <${PageHead} title="Customers" sub="Everyone who has booked — one per phone number. Add their passes and notes here.">
      <button class="btn btn-primary" onClick=${() => setAdding(true)}><${Icon} name="plus" size=${16} />New customer</button>
      <button class="btn btn-ghost" onClick=${exportCsv} disabled=${!rows.length}><${Icon} name="download" size=${16} />Export</button>
    <//>
    <div class="filters">
      <label class="search"><${Icon} name="search" size=${16} /><input type="search" placeholder="Search name, phone or email…" value=${query.q || ''} onInput=${(e) => set({ q: e.target.value })} /></label>
      <select value=${sort} onChange=${(e) => set({ sort: e.target.value })} aria-label="Sort">
        <option value="recent">Most recent visit</option><option value="visits">Most visits</option><option value="name">Name A–Z</option></select>
    </div>
    ${rows.length ? html`<div class="table-wrap"><table class="table">
      <thead><tr><th>Customer</th><th>Phone</th><th class="num">Visits</th><th>Last visit</th><th>Next booking</th><th>Pass</th></tr></thead>
      <tbody>${rows.slice(0, 500).map(({ c, st }) => html`<tr key=${c.id} onClick=${() => go('customer/' + c.id)}>
        <td data-label="Customer"><b>${c.name || '—'}</b>${st.noshow > 1 && html`<div class="small bk-warn-text">${st.noshow} no-shows</div>`}</td>
        <td data-label="Phone">${c.phone ? R.fmtPhone(c.phone) : html`<span class="muted">—</span>`}</td>
        <td data-label="Visits" class="num">${st.came}</td>
        <td data-label="Last visit">${st.last ? R.relDay(st.last, t) : html`<span class="muted">—</span>`}</td>
        <td data-label="Next booking">${st.next ? html`${R.relDay(st.next.date, t)}<div class="muted small">${st.next.service_name}</div>` : html`<span class="muted">—</span>`}</td>
        <td data-label="Pass">${st.passes.length ? st.passes.map((p) => html`<div class="small" key=${p.id}><${Icon} name="tag" size=${12} /> ${p.name} · ${leftText(p)}</div>`) : html`<span class="muted">—</span>`}</td>
      </tr>`)}</tbody></table></div>`
    : html`<${Empty} icon="users" title=${q ? 'No matches' : 'No customers yet'}>${q ? '' : 'Customers appear here as soon as they book.'}<//>`}
    ${adding && html`<${CustomerForm} onClose=${(c) => { setAdding(false); if (c) go('customer/' + c.id); }} />`}`;
}

// Sell a pass (a package of credits, or an unlimited membership) to a customer.
function SellPass({ customer, onClose }) {
  const s = useS();
  const t = today();
  const types = s.settings.passTypes || [];
  const [typeId, setTypeId] = useState(types[0]?.id || '');
  const type = types.find((x) => x.id === typeId);
  const [f, setF] = useState(() => fromType(types[0]));
  function fromType(x) {
    return x ? { name: x.name, credits: x.credits ?? '', expires_on: x.validDays ? R.addDays(t, x.validDays - 1) : '', price: x.price ?? '', for_kind: x.for_kind || 'all', note: '' }
      : { name: '', credits: 10, expires_on: R.addDays(t, 89), price: '', for_kind: 'all', note: '' };
  }
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    setBusy(true);
    try {
      await bk('bkPassAdd', { pass: { customer_id: customer.id, type_id: type?.id, ...f, credits: f.credits === '' ? null : f.credits } });
      toast(`${f.name || 'Pass'} added for ${customer.name}.`);
      onClose();
    } catch (e) { toastError(e); }
    setBusy(false);
  };
  return html`<${Modal} title=${'New pass for ' + customer.name} onClose=${onClose} footer=${html`<button class="btn" onClick=${onClose}>Cancel</button>
      <button class="btn btn-primary" disabled=${busy || !f.name.trim()} onClick=${save}><${Icon} name="tag" size=${16} />Add pass</button>`}>
    <p class="muted small">Record a package or membership they paid for. Their bookings can then be paid with it — one credit per person.</p>
    ${types.length > 0 && html`<div class="choice-row bk-type-row">${types.map((x) => html`<button key=${x.id} type="button" class=${'choice' + (typeId === x.id ? ' on' : '')}
        onClick=${() => { setTypeId(x.id); setF(fromType(x)); }}>${x.name}</button>`)}
      <button type="button" class=${'choice' + (!typeId ? ' on' : '')} onClick=${() => { setTypeId(''); setF(fromType(null)); }}>Something else</button></div>`}
    <div class="form-grid">
      <label class="field field-wide"><span class="field-label">Name</span><input value=${f.name} placeholder="e.g. 10-Class Pass" onInput=${set('name')} /></label>
      <label class="field"><span class="field-label">Credits</span><input type="number" min="1" max="1000" value=${f.credits} placeholder="Unlimited" onInput=${set('credits')} />
        <span class="field-hint">Leave empty for unlimited (a membership).</span></label>
      <label class="field"><span class="field-label">Valid until</span><input type="date" value=${f.expires_on} onChange=${set('expires_on')} /><span class="field-hint">Empty = never expires.</span></label>
      <label class="field"><span class="field-label">Price (${s.settings.currency || 'RM'})</span><input type="number" min="0" step="0.01" value=${f.price} onInput=${set('price')} /></label>
      <label class="field"><span class="field-label">For</span><select value=${f.for_kind} onChange=${set('for_kind')}>
        <option value="all">Classes and appointments</option><option value="class">Classes only</option><option value="appointment">Appointments only</option></select></label>
      <label class="field field-wide"><span class="field-label">Note</span><input value=${f.note} placeholder="e.g. Paid by bank transfer, ref 1234" onInput=${set('note')} /></label>
    </div>
  <//>`;
}

function PassRow({ p }) {
  const t = today();
  const [editing, setEditing] = useState(false);
  const [credits, setCredits] = useState(p.credits ?? '');
  const [expires, setExpires] = useState(p.expires_on || '');
  const left = R.passLeft(p);
  const expired = p.expires_on && p.expires_on < t;
  const state = p.status === 'void' ? 'Cancelled' : expired ? `Expired ${R.fmtDay(p.expires_on)}` : left <= 0 ? 'Used up' : p.expires_on ? `Valid until ${R.fmtDay(p.expires_on)}` : 'No expiry';
  const save = async () => {
    try { await bk('bkPassUpdate', { id: p.id, patch: { credits: credits === '' ? null : credits, expires_on: expires || null } }); toast('Pass updated.'); setEditing(false); } catch (e) { toastError(e); }
  };
  const voidIt = async () => {
    if (!(await confirmDialog({ title: `Cancel ${p.name}?`, message: 'It can\'t pay for bookings any more. Bookings it already paid for stay paid.', confirmLabel: 'Cancel pass', danger: true }))) return;
    try { await bk('bkPassUpdate', { id: p.id, patch: { status: 'void' } }); toast('Pass cancelled.'); } catch (e) { toastError(e); }
  };
  const remove = async () => {
    if (!(await confirmDialog({ title: `Delete ${p.name}?`, message: 'Only passes that haven\'t paid for any booking can be deleted.', confirmLabel: 'Delete', danger: true }))) return;
    try { await bk('bkPassDelete', { id: p.id }); toast('Pass deleted.'); } catch (e) { toastError(e); }
  };
  const pct = p.credits ? Math.min(100, (100 * (Number(p.used) || 0)) / p.credits) : 0;
  return html`<li class=${'bk-pass' + (R.passActive(p, t) ? '' : ' off')}>
    <div class="bk-pass-top"><b><${Icon} name="tag" size=${14} />${p.name}</b><span class="muted small">${state}</span></div>
    <div class="bk-pass-use">${p.credits == null ? html`<span><b>Unlimited</b> · used ${p.used || 0}×</span>`
      : html`<span class="bk-meter wide"><span style=${{ width: pct + '%' }}></span></span><span class="small"><b>${Math.max(0, left)}</b> of ${p.credits} left</span>`}</div>
    <div class="muted small">${[p.price != null && money(p.price), p.for_kind !== 'all' && (p.for_kind === 'class' ? 'classes only' : 'appointments only'), p.note, `added ${R.fmtDay(p.created_at.slice(0, 10))} by ${p.created_by || 'the team'}`].filter(Boolean).join(' · ')}</div>
    ${editing ? html`<div class="inline-form bk-pass-edit">
        <label class="field"><span class="field-label">Credits</span><input type="number" min="1" value=${credits} placeholder="Unlimited" onInput=${(e) => setCredits(e.target.value)} /></label>
        <label class="field"><span class="field-label">Valid until</span><input type="date" value=${expires} onChange=${(e) => setExpires(e.target.value)} /></label>
        <button class="btn btn-sm btn-primary" onClick=${save}>Save</button><button class="btn btn-sm btn-ghost" onClick=${() => setEditing(false)}>Cancel</button></div>`
      : p.status !== 'void' && html`<div class="bk-pass-acts"><button class="btn btn-sm btn-ghost" onClick=${() => setEditing(true)}><${Icon} name="edit" size=${13} />Change</button>
        <button class="btn btn-sm btn-ghost" onClick=${voidIt}>Cancel pass</button>
        ${!(Number(p.used) > 0) && html`<button class="btn btn-sm btn-ghost-danger" onClick=${remove}><${Icon} name="trash" size=${13} />Delete</button>`}</div>`}
  </li>`;
}

export function CustomerPage({ id }) {
  const s = useS();
  const t = today();
  const c = s.customers.find((x) => x.id === id);
  const [editing, setEditing] = useState(false);
  const [selling, setSelling] = useState(false);
  const [history, setHistory] = useState(null);
  useEffect(() => { if (c) bk('bkCustomerBookings', { id: c.id }).then((r) => setHistory(r.data)).catch(() => setHistory(null)); }, [c?.id, s.bookings.length]);
  if (!c) return html`<${Empty} icon="users" title="Customer not found"><a class="link" href=${hrefFor('customers')}>All customers</a><//>`;
  const st = statsFor(s, c.id, t);
  const list = (history || s.bookings.filter((b) => b.customer_id === c.id)).map((b) => getS().bookings.find((x) => x.id === b.id) || b);
  const upcoming = list.filter((b) => b.date >= t && b.status !== 'cancelled').sort(byWhen);
  const past = list.filter((b) => !(b.date >= t && b.status !== 'cancelled')).sort((a, b) => -byWhen(a, b));
  const spent = list.filter((b) => b.paid && b.pay_method !== 'pass').reduce((n, b) => n + (Number(b.price) || 0) * (Number(b.people) || 1), 0)
    + passesOf(c.id).reduce((n, p) => n + (Number(p.price) || 0), 0);
  const passes = passesOf(c.id).sort((a, b) => (R.passActive(b, t) - R.passActive(a, t)) || (a.created_at < b.created_at ? 1 : -1));
  const remove = async () => {
    if (!(await confirmDialog({ title: `Delete ${c.name}?`, message: 'Only customers with no bookings or passes can be deleted.', confirmLabel: 'Delete', danger: true }))) return;
    try { await bk('bkCustomerDelete', { id: c.id }); toast('Customer deleted.'); go('customers'); } catch (e) { toastError(e); }
  };
  const row = (b) => html`<li key=${b.id}><a href=${hrefFor('booking/' + b.id)}>
    <span><${Swatch} id=${b.service_id} /><b>${b.service_name}</b><span class="muted small"> · ${R.relDay(b.date, t)}, ${R.fmtTime(b.start)}${b.staff_name ? ' · ' + b.staff_name : ''}</span></span>
    <span class="order-mini-right"><${PaidPill} b=${b} /><${StatusPill} status=${b.status} small /></span></a></li>`;
  return html`
    <${PageHead} title=${c.name || 'Customer'} sub=${[c.phone && R.fmtPhone(c.phone), c.email, `customer since ${R.fmtDay(c.created_at.slice(0, 10), { month: 'short', year: 'numeric' })}`].filter(Boolean).join(' · ')}
        back=${{ href: hrefFor('customers'), label: 'Customers' }}>
      <a class="btn btn-primary" href=${hrefFor('new', { customer: c.id })}><${Icon} name="plus" size=${16} />New booking</a>
      ${c.phone && html`<a class="btn btn-wa btn-wa-soft" href=${R.waLink(c.phone, '')} target="_blank" rel="noopener"><${Icon} name="whatsapp" size=${16} />WhatsApp</a>`}
      <button class="btn" onClick=${() => setEditing(true)}><${Icon} name="edit" size=${16} />Edit</button>
      ${!list.length && !passes.length && html`<button class="btn btn-ghost-danger" onClick=${remove}><${Icon} name="trash" size=${16} />Delete</button>`}
    <//>
    ${c.notes && html`<div class="info-box"><${Icon} name="alert" size=${16} /><span>${c.notes}</span></div>`}
    <div class="stats">
      <div class="stat"><span class="stat-label">Visits</span><span class="stat-value">${list.filter((b) => b.status === 'checked_in').length}</span><span class="stat-sub">${st.last ? 'last ' + R.relDay(st.last, t) : 'not yet'}</span></div>
      <div class="stat"><span class="stat-label">Coming up</span><span class="stat-value">${upcoming.length}</span><span class="stat-sub">${upcoming[0] ? R.relDay(upcoming[0].date, t) + ', ' + R.fmtTime(upcoming[0].start) : 'nothing booked'}</span></div>
      <div class=${'stat' + (list.filter((b) => b.status === 'no_show').length > 1 ? ' stat-warn' : '')}><span class="stat-label">No-shows</span>
        <span class="stat-value">${list.filter((b) => b.status === 'no_show').length}</span><span class="stat-sub">${list.filter((b) => b.status === 'cancelled').length} cancelled</span></div>
      <div class="stat"><span class="stat-label">Spent</span><span class="stat-value bk-money">${money(spent) || '—'}</span><span class="stat-sub">paid bookings + passes</span></div>
    </div>
    <div class="dash-grid">
      <section class="card">
        <header class="card-head"><h2>Passes</h2><button class="btn btn-sm" onClick=${() => setSelling(true)}><${Icon} name="plus" size=${14} />New pass</button></header>
        ${passes.length ? html`<ul class="bk-passes">${passes.map((p) => html`<${PassRow} key=${p.id} p=${p} />`)}</ul>`
          : html`<p class="muted">No passes. Add one when they buy a package (e.g. 10 classes) or a membership.</p>`}
      </section>
      <section class="card">
        <header class="card-head"><h2>Bookings</h2>${!history && html`<span class="muted small">Loading all…</span>`}</header>
        ${upcoming.length > 0 && html`<p class="list-head muted">Coming up</p><ul class="order-mini">${upcoming.map(row)}</ul>`}
        ${past.length > 0 && html`<p class="list-head muted">Before</p><ul class="order-mini">${past.slice(0, 50).map(row)}</ul>`}
        ${!list.length && html`<p class="muted">No bookings yet.</p>`}
      </section>
    </div>
    ${editing && html`<${CustomerForm} c=${c} onClose=${() => setEditing(false)} />`}
    ${selling && html`<${SellPass} customer=${c} onClose=${() => setSelling(false)} />`}`;
}
