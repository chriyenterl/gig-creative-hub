// Booking Hub engine: everything that happens when someone books, cancels, checks in or changes the schedule.
// The live server (cloudflare/worker.js, on D1) and the demo (backend-demo.js, in this browser) both run this
// same file with their own `store`, so the rules can't drift apart.
//
// store (all async):
//   getSettings() → object | null      createSettings(s) — saves only if none exist yet      saveSettings(s)
//   rows(table, where) — where: { col: value } or { col: { gte, lte } }      get(table, id)
//   insert(table, row) → row (with id, created_at, updated_at)      update(table, id, patch) → row      remove(table, ids)
//   nextNo() → the next booking number (counts up, never repeats)
import * as R from './rules.js';

export class BookingError extends Error {
  constructor(message, code) { super(message); this.name = 'BookingError'; this.code = code || null; }
}
const fail = (message, code) => { throw new BookingError(message, code); };

// Table → the name the screens use for it.
const T = { bk_services: 'services', bk_sessions: 'sessions', bk_bookings: 'bookings', bk_customers: 'customers', bk_passes: 'passes' };

const text = (v, max) => { const s = String(v == null ? '' : v).trim().replace(/\s+\n/g, '\n'); return s ? s.slice(0, max) : null; };
const int = (v, min, max, dflt) => { const n = Math.round(Number(v)); return Number.isFinite(n) && v !== '' && v !== null && v !== undefined ? Math.min(max, Math.max(min, n)) : dflt; };
const money = (v) => { if (v === '' || v == null) return null; const n = Math.round(Number(v) * 100) / 100; if (!Number.isFinite(n) || n < 0 || n > 1e6) fail('Type a price like 45 or 45.50 (or leave it empty).'); return n; };
const cleanEmail = (v) => { const e = text(v, 200); if (!e) return null; if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) fail('That email doesn\'t look right.'); return e.toLowerCase(); };
const noOf = (b) => parseInt(String(b.booking_no || '').replace(/\D/g, ''), 10) || 0;
const byWhen = (a, b) => (a.date + a.start < b.date + b.start ? -1 : a.date + a.start > b.date + b.start ? 1 : 0);
const sameText = (a, b) => { a = String(a || ''); b = String(b || ''); let d = a.length ^ b.length; for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0); return d === 0; };
const peopleOf = (b) => Number(b.people) || 1;
// The team may book anyone on any day: a staff member's usual days and on/off switch only limit online bookings.
const anyDay = (s) => ({ ...s, team: (s.team || []).map((m) => ({ ...m, days: [], active: true })) });

export function createBookingEngine(store, { clock = () => Date.now(), countryCode = '60', dataPhotos = false, newKey = () => crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '').slice(0, 8), newId = () => crypto.randomUUID().slice(0, 8) } = {}) {
  const stamp = () => new Date(clock()).toISOString();
  // A photo is the key of a file uploaded to the server (booking/<id>/<name>), one of the demo's own (demo/<name>),
  // or — in the demo only, where nothing is uploaded — a small JPEG kept inline.
  const photo = (v) => {
    if (v === null || v === '' || v === undefined) return null;
    const p = String(v);
    if (/^booking\/[\w-]{8,64}\/[\w.-]{1,120}$/.test(p) || /^demo\/[\w-]{1,60}\.(jpe?g|png|webp)$/.test(p)) return p;
    if (dataPhotos && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(p) && p.length < 900000) return p;
    fail('That photo didn\'t upload properly — please try again.');
  };

  // ── Settings ──────────────────────────────────────────────────────────────
  async function settings() {
    let s = await store.getSettings();
    if (!s) {
      await store.createSettings({ ...R.defaultSettings(), bookKey: newKey(), bookActive: true });
      s = await store.getSettings(); // another request may have created them first
    }
    const d = R.defaultSettings();
    for (const k of Object.keys(d)) if (s[k] === undefined) s[k] = d[k];
    s.messages = { ...R.DEFAULT_MESSAGES, ...(s.messages || {}) };
    return s;
  }
  const nowFor = (s) => R.localNow(s.tz, clock());

  // ── Change tracking: every staff action answers with the rows it changed, so the screens stay in step ──
  const note = (C, t, row) => { (C.changes[T[t]] ||= new Map()).set(row.id, row); return row; };
  const ins = async (C, t, row) => note(C, t, await store.insert(t, row));
  const upd = async (C, t, id, patch) => note(C, t, await store.update(t, id, patch));
  async function del(C, t, ids) {
    if (!ids.length) return;
    await store.remove(t, ids);
    (C.removed[T[t]] ||= []).push(...ids);
    ids.forEach((id) => C.changes[T[t]]?.delete(id));
  }
  const log = (b, C, entry) => [...(b.history || []), { at: stamp(), by: C.actor?.who || 'Customer', ...entry }].slice(-100);

  // ── Public views (what customers see) ─────────────────────────────────────
  const publicBusiness = (s) => ({ name: s.businessName || '', about: s.about || '', address: s.address || '', whatsapp: s.whatsapp || '', currency: s.currency || 'RM', cover: s.cover || null });
  const publicService = (x) => ({ id: x.id, kind: x.kind, name: x.name, description: x.description || '', duration_min: x.duration_min, price: x.price,
    capacity: x.capacity, max_people: x.max_people || 1, staff: x.staff || [], color: x.color || null, photo: x.photo || null, sort_order: x.sort_order || 0 });
  const publicBooking = (b, s) => ({ booking_no: b.booking_no, kind: b.kind, service_name: b.service_name, staff_name: b.staff_name || '', date: b.date,
    start: b.start, finish: b.finish, people: peopleOf(b), status: b.status, customer_name: b.customer_name, price: b.price, location: b.location || '',
    currency: s.currency || 'RM' });
  const bySort = (a, b) => (a.sort_order || 0) - (b.sort_order || 0) || String(a.name).localeCompare(String(b.name));

  async function openLink(bookKey) {
    const s = await settings();
    if (!s.bookActive || !bookKey || !sameText(bookKey, s.bookKey)) fail('This booking link isn\'t active. Please contact us for the current one.', 'BOOK_LINK');
    return s;
  }

  async function dayContext(date) {
    const [bookings, sessions, services] = await Promise.all([store.rows('bk_bookings', { date }), store.rows('bk_sessions', { date }), store.rows('bk_services', {})]);
    return { bookings, sessions, services };
  }

  // The booking page: business details, what can be booked and the class timetable.
  async function page(C, { bookKey }) {
    const s = await openLink(bookKey);
    const now = nowFor(s);
    const until = R.addDays(now.date, Number(s.maxDaysAhead) || 30);
    const services = (await store.rows('bk_services', { is_active: true })).sort(bySort);
    const svc = new Map(services.map((x) => [x.id, x]));
    const [sessions, bookings] = await Promise.all([
      store.rows('bk_sessions', { date: { gte: now.date, lte: until } }), store.rows('bk_bookings', { date: { gte: now.date, lte: until } }),
    ]);
    return {
      now, business: publicBusiness(s),
      rules: { tz: s.tz, hours: s.hours, closedDates: s.closedDates, maxDaysAhead: s.maxDaysAhead, minNoticeHours: s.minNoticeHours,
               cancelHours: s.cancelHours, autoConfirm: s.autoConfirm, waitlist: s.waitlist, askEmail: s.askEmail, policy: s.policy || '' },
      services: services.map(publicService),
      team: (s.team || []).filter((t) => t.active !== false).map((t) => ({ id: t.id, name: t.name, role: t.role || '', days: t.days || [] })),
      sessions: sessions.filter((x) => x.status !== 'cancelled' && svc.has(x.service_id) && R.minutesUntil(x.date, x.start, now) > 0).sort(byWhen)
        .map((x) => ({ id: x.id, service_id: x.service_id, date: x.date, start: x.start, duration_min: x.duration_min, staff_name: R.teamName(s, x.staff_id),
          location: x.location || '', capacity: x.capacity, left: R.spotsLeft(x, bookings), waiting: R.sessionWaiting(x.id, bookings),
          closed: R.tooLateOrFar(x.date, x.start, s, now) })),
    };
  }

  // Free times for an appointment on one date.
  async function slots(C, { bookKey, serviceId, date, staffId }) {
    const s = await openLink(bookKey);
    const service = await store.get('bk_services', serviceId);
    if (!service || !service.is_active || service.kind !== 'appointment') fail('That service is no longer available.');
    if (!R.isDate(date)) fail('Pick a date.');
    return R.appointmentSlots({ service, date, staffId: staffId || null, settings: s, ...(await dayContext(date)), now: nowFor(s) });
  }

  // ── Customers ─────────────────────────────────────────────────────────────
  async function findOrAddCustomer(C, { name, phone, email }) {
    if (phone) {
      const [c] = await store.rows('bk_customers', { phone });
      if (c) {
        const patch = {};
        if (email && !c.email) patch.email = email;
        if (!c.name && name) patch.name = name;
        return Object.keys(patch).length ? upd(C, 'bk_customers', c.id, patch) : c;
      }
    }
    return ins(C, 'bk_customers', { name, phone: phone || null, email: email || null });
  }

  // ── Making a booking (customers online, or the team for walk-ins / phone / WhatsApp) ──
  async function makeBooking(C, s, input, { online, force = false }) {
    const now = nowFor(s);
    const service = await store.get('bk_services', input.service_id);
    if (!service || (online && !service.is_active)) fail('That class or service is no longer available.');
    let customer = !online && input.customer_id ? await store.get('bk_customers', input.customer_id) : null;
    const name = text(input.name, 80) || customer?.name;
    if (!name) fail(online ? 'Please type your name.' : "Type the customer's name.");
    const phone = input.phone ? R.normPhone(input.phone, countryCode) : customer?.phone || null;
    if (input.phone && !phone) fail('Please check the phone number — e.g. 012-345 6789.');
    if (online && !phone) fail('Please type your phone number (WhatsApp) so we can reach you.');
    const email = cleanEmail(input.email) || customer?.email || null;
    const people = int(input.people, 1, Math.max(1, Number(service.max_people) || 1), 1);
    const row = { kind: service.kind, service_id: service.id, service_name: service.name, price: service.price ?? null, people,
                  customer_name: name, phone, email, notes: text(input.notes, 1000), source: online ? 'online' : 'team',
                  created_by: online ? 'Customer' : C.actor?.who || 'Team', paid: false };
    let status = null;
    if (service.kind === 'class') {
      const x = await store.get('bk_sessions', input.session_id);
      if (!x || x.service_id !== service.id) fail('That class is no longer on the timetable.');
      if (x.status === 'cancelled') fail('That class has been cancelled.');
      if (online) { const why = R.tooLateOrFar(x.date, x.start, s, now); if (why) fail(why, 'CLOSED'); }
      const list = await store.rows('bk_bookings', { session_id: x.id });
      if (phone && list.some((b) => b.phone === phone && (R.holds(b) || b.status === 'waitlist'))) {
        fail(online ? "You're already booked for this class." : 'This customer is already booked for this class.', 'DUPLICATE');
      }
      const left = R.spotsLeft(x, list);
      Object.assign(row, { session_id: x.id, date: x.date, start: x.start, finish: R.endOf(x.start, x.duration_min),
                           staff_id: x.staff_id || null, staff_name: R.teamName(s, x.staff_id) || null, location: x.location || null });
      if (people > left && !force) {
        if (input.waitlist && (s.waitlist || !online)) status = 'waitlist';
        else fail(left ? `Only ${left} spot${left === 1 ? '' : 's'} left in this class.` : 'Sorry — this class is full.', 'FULL');
      }
    } else {
      const { date, start } = input;
      if (!R.isDate(date) || R.toMin(start) == null) fail('Pick a date and time.');
      if (online) { const why = R.tooLateOrFar(date, start, s, now); if (why) fail(why, 'CLOSED'); }
      const ctx = await dayContext(date);
      let staffId = input.staff_id || null;
      if (staffId && !(s.team || []).some((t) => t.id === staffId)) staffId = null;
      let free;
      if (online) {
        const slot = R.appointmentSlots({ service, date, staffId, settings: s, ...ctx, now }).find((x) => x.start === start);
        if (!slot) fail('Sorry — that time was just taken. Please pick another.', 'TAKEN');
        free = slot.staff;
      } else {
        free = R.freeAt(service, date, R.toMin(start), ctx, anyDay(s), staffId);
        if (!free.length && !force) fail(staffId ? `${R.teamName(s, staffId)} is busy at that time.` : 'That time is fully booked.', 'TAKEN');
      }
      if (!staffId && (service.staff || []).length) {
        // "Anyone": whoever is free with the fewest bookings that day.
        const load = (id) => ctx.bookings.filter((b) => b.staff_id === id && R.holds(b)).length;
        staffId = [...(free.filter(Boolean).length ? free.filter(Boolean) : service.staff)].sort((a, b) => load(a) - load(b))[0] || null;
      }
      Object.assign(row, { date, start, finish: R.endOf(start, service.duration_min), staff_id: staffId, staff_name: R.teamName(s, staffId) || null });
    }
    row.status = status || (online && !s.autoConfirm ? 'pending' : 'confirmed');
    if (customer && phone && !customer.phone) { // a customer added without a number: keep the number with them
      const [other] = await store.rows('bk_customers', { phone });
      customer = other || (await upd(C, 'bk_customers', customer.id, { phone }));
    }
    customer = customer && (!phone || customer.phone === phone) ? customer : await findOrAddCustomer(C, { name, phone, email });
    row.customer_id = customer.id;
    row.booking_no = 'B-' + (await store.nextNo());
    row.manage_key = newKey();
    row.history = [{ at: stamp(), by: row.created_by, event: 'created', status: row.status }];
    const b = await ins(C, 'bk_bookings', row);
    if (R.holds(b) && !force) await recheck(C, b, service, s);
    return b;
  }

  // Two people booking the last spot at the same moment: the earlier booking number keeps it.
  async function recheck(C, b, service, s) {
    if (b.kind === 'class') {
      const x = await store.get('bk_sessions', b.session_id);
      const list = (await store.rows('bk_bookings', { session_id: b.session_id })).filter(R.holds).sort((a, c) => noOf(a) - noOf(c));
      let n = 0;
      for (const y of list) { n += peopleOf(y); if (y.id === b.id && n > Number(x.capacity)) { await del(C, 'bk_bookings', [b.id]); fail('Sorry — this class just filled up.', 'FULL'); } }
    } else {
      const ctx = await dayContext(b.date);
      const earlier = ctx.bookings.filter((y) => y.id !== b.id && noOf(y) < noOf(b));
      if (!R.freeAt(service, b.date, R.toMin(b.start), { ...ctx, bookings: earlier }, s, b.staff_id).length) {
        await del(C, 'bk_bookings', [b.id]);
        fail('Sorry — that time was just taken. Please pick another.', 'TAKEN');
      }
    }
  }

  async function create(C, { bookKey, booking }) {
    const s = await openLink(bookKey);
    const b = await makeBooking(C, s, booking || {}, { online: true });
    C.events.push({ type: 'new', booking: b });
    const service = await store.get('bk_services', b.service_id);
    return { booking: { ...publicBooking(b, s), photo: service?.photo || null, color: service?.color || null }, manageKey: b.manage_key };
  }

  // ── The customer's own booking page (from the link on their confirmation) ──
  async function byManageKey(key) {
    const k = String(key || '');
    const [b] = k.length >= 20 ? await store.rows('bk_bookings', { manage_key: k }) : [];
    if (!b) fail('We couldn\'t find this booking. It may have been removed — please contact us.', 'NO_BOOKING');
    return b;
  }
  async function manage(C, { manageKey }) {
    const b = await byManageKey(manageKey);
    const s = await settings();
    const now = nowFor(s);
    const service = await store.get('bk_services', b.service_id);
    return { booking: { ...publicBooking(b, s), photo: service?.photo || null, color: service?.color || null }, business: publicBusiness(s), canCancel: R.canSelfCancel(b, s, now), cancelHours: s.cancelHours,
             bookKey: s.bookActive ? s.bookKey : null, tz: s.tz, now };
  }
  async function cancelOwn(C, { manageKey }) {
    const b = await byManageKey(manageKey);
    const s = await settings();
    if (b.status === 'cancelled') return manage(C, { manageKey });
    if (!R.canSelfCancel(b, s, nowFor(s))) {
      fail(['checked_in', 'no_show'].includes(b.status) ? 'This booking has already happened.'
        : `Bookings can be cancelled online until ${s.cancelHours} hour${Number(s.cancelHours) === 1 ? '' : 's'} before. Please message us instead.`, 'LATE');
    }
    const u = await setStatus(C, b, 'cancelled', { by: 'Customer' });
    C.events.push({ type: 'cancelled', booking: u });
    return manage(C, { manageKey });
  }

  // ── Status changes (check in, no-show, cancel, approve, off the waitlist…) ──
  async function setStatus(C, b, status, { by, force = false } = {}) {
    if (!R.STATUSES.includes(status)) fail('Unknown status.');
    if (b.status === status) return b;
    const s = await settings();
    if (!R.holds(b) && R.HOLDS.includes(status) && !force) await needRoom(b, s, { people: peopleOf(b) });
    const patch = { status, history: log(b, { actor: { who: by || C.actor?.who } }, { event: 'status', from: b.status, status }) };
    let refund = null;
    if (status === 'cancelled' && b.pay_method === 'pass' && b.pass_id) { refund = b.pass_id; Object.assign(patch, { paid: false, pay_method: null, pass_id: null }); }
    const u = await upd(C, 'bk_bookings', b.id, patch);
    if (refund) await moveCredits(C, refund, -peopleOf(b));
    if (b.kind === 'class' && R.holds(b) && !R.holds(u)) await promote(C, b.session_id);
    return u;
  }

  // Is there room for this booking (in its class, or in its staff member's diary)? Fails with the reason if not.
  async function needRoom(b, s, { people, session_id, date, start, staff_id } = {}) {
    people = people || peopleOf(b);
    if (b.kind === 'class') {
      const sid = session_id || b.session_id;
      const x = await store.get('bk_sessions', sid);
      if (!x || x.status === 'cancelled') fail('That class has been cancelled.');
      const others = (await store.rows('bk_bookings', { session_id: sid })).filter((y) => y.id !== b.id);
      const left = R.spotsLeft(x, others);
      if (people > left) fail(left ? `Only ${left} spot${left === 1 ? '' : 's'} left in this class.` : 'That class is full.', 'FULL');
    } else {
      const service = await store.get('bk_services', b.service_id);
      if (!service) return;
      const d = date || b.date, t = start || b.start, who = staff_id === undefined ? b.staff_id : staff_id;
      if (who && !(s.team || []).some((m) => m.id === who)) return; // no longer on the team: nothing to check against
      const ctx = { ...(await dayContext(d)), ignoreBookingId: b.id };
      const free = who ? R.freeAt({ ...service, staff: [who] }, d, R.toMin(t), ctx, anyDay(s), who) : R.freeAt(service, d, R.toMin(t), ctx, anyDay(s));
      if (!free.length) fail(who ? `${R.teamName(s, who)} is busy at that time.` : 'That time is fully booked.', 'TAKEN');
    }
  }

  // A spot opened up in a class: move people off the waitlist (oldest first) while they fit.
  async function promote(C, sessionId) {
    const s = await settings();
    const x = await store.get('bk_sessions', sessionId);
    if (!x || x.status === 'cancelled' || R.minutesUntil(x.date, x.start, nowFor(s)) <= 0) return [];
    const list = await store.rows('bk_bookings', { session_id: sessionId });
    let left = R.spotsLeft(x, list);
    const out = [];
    for (const w of list.filter((b) => b.status === 'waitlist').sort((a, b) => noOf(a) - noOf(b))) {
      if (left <= 0) break;
      if (peopleOf(w) > left) continue;
      const u = await upd(C, 'bk_bookings', w.id, { status: 'confirmed', history: log(w, { actor: { who: 'Waitlist' } }, { event: 'promoted', status: 'confirmed' }) });
      left -= peopleOf(w);
      out.push(u);
      C.events.push({ type: 'promoted', booking: u });
    }
    return out;
  }

  async function moveCredits(C, passId, delta) {
    const p = await store.get('bk_passes', passId);
    if (p) await upd(C, 'bk_passes', p.id, { used: Math.max(0, (Number(p.used) || 0) + delta) });
  }

  // ── Staff: everything the Booking Hub shows ──────────────────────────────
  const settingsOut = (s) => ({ ...s });
  async function load(C) {
    const s = await settings();
    const now = nowFor(s);
    const since = R.addDays(now.date, -120);
    const [services, sessions, bookings, customers, passes] = await Promise.all([
      store.rows('bk_services', {}), store.rows('bk_sessions', { date: { gte: since } }), store.rows('bk_bookings', { date: { gte: since } }),
      store.rows('bk_customers', {}), store.rows('bk_passes', {}),
    ]);
    return { now, since, settings: settingsOut(s), services: services.sort(bySort), sessions, bookings, customers, passes };
  }

  const getBooking = async (id) => (await store.get('bk_bookings', id)) || fail('That booking no longer exists.');

  async function addBooking(C, { booking, force }) {
    const s = await settings();
    const b = await makeBooking(C, s, booking || {}, { online: false, force: !!force });
    if (booking?.paid) return updateBooking(C, { id: b.id, patch: { paid: true, pay_method: booking.pay_method, pass_id: booking.pass_id } });
    return b;
  }

  async function updateBooking(C, { id, patch = {} }) {
    let b = await getBooking(id);
    const s = await settings();
    const today = nowFor(s).date;
    if (patch.status !== undefined) b = await setStatus(C, b, patch.status, { force: !!patch.force });
    const p = {}, events = [];
    if (patch.internal_notes !== undefined) p.internal_notes = text(patch.internal_notes, 4000);
    if (patch.people !== undefined) {
      const service = await store.get('bk_services', b.service_id);
      const n = int(patch.people, 1, 50, peopleOf(b));
      if (n !== peopleOf(b)) {
        if (b.pay_method === 'pass') fail('This booking was paid with a pass — mark it unpaid first, then change the number of people.');
        if (R.holds(b) && n > peopleOf(b) && !patch.force) await needRoom(b, s, { people: n });
        if (service && n > (Number(service.max_people) || 1) && !patch.force) fail(`Up to ${service.max_people || 1} per booking for ${service.name}.`);
        p.people = n; events.push({ event: 'people', from: peopleOf(b), to: n });
      }
    }
    // Payment: paid / unpaid, how, and pass credits (taken from the pass, given back when that changes).
    if (patch.paid !== undefined || patch.pay_method !== undefined || patch.pass_id !== undefined) {
      const paid = patch.paid !== undefined ? !!patch.paid : true;
      const method = paid ? (patch.pay_method || b.pay_method || 'cash') : null;
      if (method && !R.PAY_METHODS.some((m) => m.id === method)) fail('Pick how they paid.');
      const passId = method === 'pass' ? patch.pass_id || b.pass_id : null;
      if (method === 'pass') {
        const pass = passId && (await store.get('bk_passes', passId));
        if (!pass || pass.customer_id !== b.customer_id) fail('Pick one of this customer\'s passes.');
        const again = b.pay_method === 'pass' && b.pass_id === pass.id;
        const why = again ? null : R.passProblem(pass, { ...b, people: p.people || b.people }, today);
        if (why) fail(why);
      }
      const changed = paid !== !!b.paid || method !== (b.pay_method || null) || passId !== (b.pass_id || null);
      if (changed) {
        if (b.pay_method === 'pass' && b.pass_id) await moveCredits(C, b.pass_id, -peopleOf(b));
        if (method === 'pass') await moveCredits(C, passId, p.people || peopleOf(b));
        Object.assign(p, { paid, pay_method: method, pass_id: passId });
        events.push({ event: 'paid', paid, method });
      }
    }
    // Moving a booking: another class time, or another date / time / staff member for an appointment.
    if (patch.move) {
      const m = patch.move;
      const from = `${b.date} ${b.start}`;
      if (b.kind === 'class') {
        const x = await store.get('bk_sessions', m.session_id);
        if (!x || x.status === 'cancelled') fail('Pick a class on the timetable.');
        if (x.id !== b.session_id) {
          if (R.holds(b) && !patch.force) await needRoom(b, s, { session_id: x.id });
          const service = await store.get('bk_services', x.service_id);
          Object.assign(p, { session_id: x.id, service_id: x.service_id, service_name: service?.name || b.service_name, date: x.date, start: x.start,
            finish: R.endOf(x.start, x.duration_min), staff_id: x.staff_id || null, staff_name: R.teamName(s, x.staff_id) || null, location: x.location || null, reminded_at: null });
        }
      } else {
        if (!R.isDate(m.date) || R.toMin(m.start) == null) fail('Pick a date and time.');
        const staffId = m.staff_id === undefined ? b.staff_id : m.staff_id || null;
        if (R.holds(b) && !patch.force) await needRoom(b, s, { date: m.date, start: m.start, staff_id: staffId });
        const service = await store.get('bk_services', b.service_id);
        Object.assign(p, { date: m.date, start: m.start, finish: R.endOf(m.start, service?.duration_min ?? R.toMin(b.finish) - R.toMin(b.start)),
          staff_id: staffId, staff_name: R.teamName(s, staffId) || null, reminded_at: null });
      }
      if (p.date) events.push({ event: 'moved', from, to: `${p.date} ${p.start}` });
    }
    if (patch.whatsapp && R.MESSAGE_KINDS[patch.whatsapp]) {
      events.push({ event: 'whatsapp', kind: patch.whatsapp });
      if (patch.whatsapp === 'reminder') p.reminded_at = stamp();
    }
    if (Object.keys(p).length || events.length) {
      const oldSession = b.session_id;
      let hist = b.history || [];
      for (const e of events) hist = log({ history: hist }, C, e);
      b = await upd(C, 'bk_bookings', b.id, { ...p, history: hist });
      if (p.session_id && oldSession && p.session_id !== oldSession) await promote(C, oldSession);
    }
    return b;
  }

  async function deleteBooking(C, { id }) {
    const b = await getBooking(id);
    if (b.pay_method === 'pass' && b.pass_id) await moveCredits(C, b.pass_id, -peopleOf(b));
    await del(C, 'bk_bookings', [b.id]);
    if (b.kind === 'class' && R.holds(b)) await promote(C, b.session_id);
    return true;
  }

  // ── Class timetable ───────────────────────────────────────────────────────
  async function addSessions(C, { session: x = {} }) {
    const s = await settings();
    const service = await store.get('bk_services', x.service_id);
    if (!service || service.kind !== 'class') fail('Pick a class.');
    if (!R.isDate(x.date)) fail('Pick the date of the first class.');
    if (R.toMin(x.start) == null) fail('Pick a start time.');
    const duration = int(x.duration_min, 5, 720, service.duration_min || 60);
    const capacity = int(x.capacity, 1, 500, service.capacity || 10);
    const staffId = x.staff_id === undefined ? (service.staff || [])[0] || null : x.staff_id || null;
    const weeks = int(x.weeks, 1, 26, 1);
    const days = (Array.isArray(x.days) && x.days.length ? x.days : [R.weekdayOf(x.date)]).filter((d) => R.WEEKDAYS.includes(d));
    const monday = R.mondayOf(x.date);
    const dates = [];
    for (let w = 0; w < weeks; w++) {
      for (const d of days) {
        const date = R.addDays(monday, 7 * w + R.WEEK.indexOf(d));
        if (date >= x.date) dates.push(date);
      }
    }
    if (!dates.length) fail('Pick at least one day.');
    if (dates.length > 200) fail('That\'s more than 200 classes — add fewer weeks at a time.');
    const repeatId = dates.length > 1 ? newId() : null;
    const out = [];
    for (const date of dates.sort()) {
      out.push(await ins(C, 'bk_sessions', { service_id: service.id, date, start: x.start, duration_min: duration, staff_id: staffId, capacity,
        location: text(x.location, 80), note: text(x.note, 500), status: 'scheduled', repeat_id: repeatId }));
    }
    return out;
  }

  // The session plus, for "this and later ones", the later sessions of the same repeating series.
  async function seriesOf(x, scope) {
    if (scope !== 'future' || !x.repeat_id) return [x];
    return (await store.rows('bk_sessions', { repeat_id: x.repeat_id, date: { gte: x.date } })).filter((y) => y.status !== 'cancelled' || y.id === x.id);
  }

  async function updateSession(C, { id, patch = {}, scope = 'one' }) {
    const s = await settings();
    const x = (await store.get('bk_sessions', id)) || fail('That class is no longer on the timetable.');
    const p = {};
    if (patch.start !== undefined) { if (R.toMin(patch.start) == null) fail('Pick a start time.'); p.start = patch.start; }
    if (patch.duration_min !== undefined) p.duration_min = int(patch.duration_min, 5, 720, x.duration_min);
    if (patch.capacity !== undefined) p.capacity = int(patch.capacity, 1, 500, x.capacity);
    if (patch.staff_id !== undefined) p.staff_id = patch.staff_id || null;
    if (patch.location !== undefined) p.location = text(patch.location, 80);
    if (patch.note !== undefined) p.note = text(patch.note, 500);
    if (patch.date !== undefined && scope === 'one') { if (!R.isDate(patch.date)) fail('Pick a date.'); p.date = patch.date; }
    const out = [];
    for (const y of await seriesOf(x, scope)) {
      const u = await upd(C, 'bk_sessions', y.id, p);
      out.push(u);
      // Keep the bookings' copy of the time / instructor / place in step.
      if (['start', 'duration_min', 'staff_id', 'location', 'date'].some((k) => k in p)) {
        for (const b of await store.rows('bk_bookings', { session_id: u.id })) {
          await upd(C, 'bk_bookings', b.id, { date: u.date, start: u.start, finish: R.endOf(u.start, u.duration_min), staff_id: u.staff_id || null,
            staff_name: R.teamName(s, u.staff_id) || null, location: u.location || null });
        }
      }
      if ('capacity' in p) await promote(C, u.id);
    }
    return out;
  }

  // Cancels a class (or it and the later ones in its series): every booking is cancelled and pass credits go back.
  async function cancelSession(C, { id, scope = 'one' }) {
    const x = (await store.get('bk_sessions', id)) || fail('That class is no longer on the timetable.');
    const affected = [];
    for (const y of await seriesOf(x, scope)) {
      await upd(C, 'bk_sessions', y.id, { status: 'cancelled' });
      for (const b of await store.rows('bk_bookings', { session_id: y.id })) {
        if (R.holds(b) || b.status === 'waitlist') affected.push(await setStatus(C, b, 'cancelled', {}));
      }
    }
    return affected;
  }
  async function restoreSession(C, { id }) {
    const x = (await store.get('bk_sessions', id)) || fail('That class is no longer on the timetable.');
    return upd(C, 'bk_sessions', x.id, { status: 'scheduled' });
  }
  async function deleteSession(C, { id, scope = 'one' }) {
    const x = (await store.get('bk_sessions', id)) || fail('That class is no longer on the timetable.');
    let kept = 0;
    for (const y of await seriesOf(x, scope)) {
      const list = await store.rows('bk_bookings', { session_id: y.id });
      if (list.length) { kept++; continue; }
      await del(C, 'bk_sessions', [y.id]);
    }
    if (kept && scope === 'one') fail('This class has bookings — cancel it instead, so the bookings are kept and cancelled.');
    return { kept };
  }

  // ── Classes & services (owners) ──────────────────────────────────────────
  async function saveService(C, { service: x = {} }) {
    const s = await settings();
    const old = x.id ? await store.get('bk_services', x.id) : null;
    if (x.id && !old) fail('That class or service no longer exists.');
    const kind = old ? old.kind : x.kind;
    if (!R.KINDS[kind]) fail('Pick class or appointment.');
    const name = text(x.name, 80);
    if (!name) fail('Give it a name.');
    const color = /^#[0-9a-f]{6}$/i.test(String(x.color || '')) ? x.color : old?.color || R.COLORS[0];
    const team = new Set((s.team || []).map((t) => t.id));
    const row = {
      kind, name, description: text(x.description, 1000), duration_min: int(x.duration_min, 5, 720, old?.duration_min || 60), price: money(x.price),
      capacity: int(x.capacity, 1, 500, old?.capacity || (kind === 'class' ? 12 : 1)), max_people: int(x.max_people, 1, 50, old?.max_people || 1),
      buffer_min: int(x.buffer_min, 0, 240, old?.buffer_min || 0), staff: (Array.isArray(x.staff) ? x.staff : []).filter((id) => team.has(id)).slice(0, 50),
      color, photo: x.photo === undefined ? old?.photo || null : photo(x.photo), is_active: x.is_active === undefined ? old?.is_active ?? true : !!x.is_active, sort_order: int(x.sort_order, -1e6, 1e6, old?.sort_order || 0),
    };
    if (old) return upd(C, 'bk_services', old.id, row);
    const count = (await store.rows('bk_services', {})).length;
    if (count >= 200) fail('You can have up to 200 classes and services.');
    return ins(C, 'bk_services', { ...row, sort_order: count + 1 });
  }
  async function deleteService(C, { id }) {
    const x = (await store.get('bk_services', id)) || fail('That class or service no longer exists.');
    const [b] = await store.rows('bk_bookings', { service_id: x.id });
    const [y] = await store.rows('bk_sessions', { service_id: x.id });
    if (b || y) fail('It has bookings or classes on the timetable, so it can\'t be deleted — switch it off ("Hide from the booking page") instead.');
    await del(C, 'bk_services', [x.id]);
    return true;
  }

  // ── Settings (owners) ─────────────────────────────────────────────────────
  async function saveSettings(C, { settings: input = {} }) {
    const s = await settings();
    const has = (k) => input[k] !== undefined;
    if (has('businessName')) s.businessName = text(input.businessName, 80) || '';
    if (has('about')) s.about = text(input.about, 1000) || '';
    if (has('address')) s.address = text(input.address, 300) || '';
    if (has('policy')) s.policy = text(input.policy, 1000) || '';
    if (has('cover')) s.cover = photo(input.cover);
    if (has('currency')) s.currency = text(input.currency, 5) || '';
    if (has('whatsapp')) {
      const w = input.whatsapp ? R.normPhone(input.whatsapp, countryCode) : '';
      if (input.whatsapp && !w) fail('Check the WhatsApp number — e.g. 012-345 6789.');
      s.whatsapp = w;
    }
    if (has('tz')) {
      try { new Intl.DateTimeFormat('en', { timeZone: input.tz }); } catch { fail('Unknown time zone.'); }
      s.tz = String(input.tz);
    }
    if (has('hours')) {
      const hours = {};
      for (const d of R.WEEK) {
        const h = input.hours?.[d];
        if (!h) { hours[d] = null; continue; }
        const o = R.toMin(h.open), c = R.toMin(h.close);
        if (o == null || c == null || c <= o) fail(`${R.WEEKDAY_NAMES[d]}: the closing time must be after the opening time.`);
        hours[d] = { open: R.fromMin(o), close: R.fromMin(c) };
      }
      s.hours = hours;
    }
    if (has('closedDates')) {
      const keepFrom = R.addDays(nowFor(s).date, -1);
      s.closedDates = [...new Set((input.closedDates || []).filter(R.isDate))].filter((d) => d >= keepFrom).sort().slice(0, 366);
    }
    if (has('slotStep')) s.slotStep = int(input.slotStep, 5, 240, 30);
    if (has('minNoticeHours')) s.minNoticeHours = int(input.minNoticeHours, 0, 720, 0);
    if (has('maxDaysAhead')) s.maxDaysAhead = int(input.maxDaysAhead, 1, 365, 30);
    if (has('cancelHours')) s.cancelHours = int(input.cancelHours, 0, 720, 0);
    for (const k of ['autoConfirm', 'waitlist', 'askEmail']) if (has(k)) s[k] = !!input[k];
    if (has('team')) {
      const seen = new Set();
      s.team = (input.team || []).slice(0, 50).map((t) => {
        const name = text(t.name, 40);
        if (!name) fail('Every team member needs a name.');
        if (seen.has(name.toLowerCase())) fail(`There are two people called ${name} — add an initial to tell them apart.`);
        seen.add(name.toLowerCase());
        return { id: /^[\w-]{2,40}$/.test(String(t.id || '')) ? t.id : newId(), name, role: text(t.role, 40) || '',
                 days: (t.days || []).filter((d) => R.WEEKDAYS.includes(d)), active: t.active !== false };
      });
    }
    if (has('passTypes')) {
      s.passTypes = (input.passTypes || []).slice(0, 30).map((p) => {
        const name = text(p.name, 60);
        if (!name) fail('Every package needs a name.');
        return { id: /^[\w-]{2,40}$/.test(String(p.id || '')) ? p.id : newId(), name,
                 credits: p.credits === null || p.credits === '' || p.credits === undefined ? null : int(p.credits, 1, 1000, 10),
                 validDays: p.validDays === null || p.validDays === '' || p.validDays === undefined ? null : int(p.validDays, 1, 3650, 90),
                 price: money(p.price), for_kind: ['class', 'appointment'].includes(p.for_kind) ? p.for_kind : 'all' };
      });
    }
    if (has('messages')) {
      for (const k of Object.keys(R.DEFAULT_MESSAGES)) {
        if (input.messages?.[k] !== undefined) s.messages[k] = text(input.messages[k], 1000) || R.DEFAULT_MESSAGES[k];
      }
    }
    if (has('bookActive')) s.bookActive = !!input.bookActive;
    if (input.newLink) s.bookKey = newKey();
    await store.saveSettings(s);
    return settingsOut(s);
  }

  // ── Customers & passes ────────────────────────────────────────────────────
  async function saveCustomer(C, { id, customer: x = {} }) {
    const old = id ? (await store.get('bk_customers', id)) || fail('That customer no longer exists.') : null;
    const p = {};
    if (x.name !== undefined || !old) { p.name = text(x.name, 80); if (!p.name) fail("Type the customer's name."); }
    if (x.phone !== undefined) {
      p.phone = x.phone ? R.normPhone(x.phone, countryCode) : null;
      if (x.phone && !p.phone) fail('Check the phone number — e.g. 012-345 6789.');
      const [other] = p.phone ? await store.rows('bk_customers', { phone: p.phone }) : [];
      if (other && other.id !== old?.id) fail(`${other.name || 'Another customer'} already has that phone number.`);
    }
    if (x.email !== undefined) p.email = cleanEmail(x.email);
    if (x.notes !== undefined) p.notes = text(x.notes, 4000);
    if (!old) return ins(C, 'bk_customers', p);
    const c = await upd(C, 'bk_customers', old.id, p);
    // Their upcoming bookings use the new name / number for WhatsApp.
    if (p.phone !== undefined || p.name !== undefined) {
      const today = nowFor(await settings()).date;
      for (const b of await store.rows('bk_bookings', { customer_id: c.id, date: { gte: today } })) {
        await upd(C, 'bk_bookings', b.id, { phone: c.phone, customer_name: c.name });
      }
    }
    return c;
  }
  async function deleteCustomer(C, { id }) {
    const c = (await store.get('bk_customers', id)) || fail('That customer no longer exists.');
    const [b] = await store.rows('bk_bookings', { customer_id: c.id });
    const [p] = await store.rows('bk_passes', { customer_id: c.id });
    if (b || p) fail('This customer has bookings or passes, so they can\'t be deleted.');
    await del(C, 'bk_customers', [c.id]);
    return true;
  }
  const customerBookings = async (C, { id }) => (await store.rows('bk_bookings', { customer_id: id })).sort(byWhen);

  async function addPass(C, { pass: x = {} }) {
    const s = await settings();
    const c = (await store.get('bk_customers', x.customer_id)) || fail('Pick a customer.');
    const type = (s.passTypes || []).find((t) => t.id === x.type_id);
    const name = text(x.name, 60) || type?.name;
    if (!name) fail('Pick a package, or type a name for the pass.');
    const today = nowFor(s).date;
    const credits = x.credits !== undefined ? (x.credits === null || x.credits === '' ? null : int(x.credits, 1, 1000, 10)) : type ? type.credits : 10;
    const validDays = type?.validDays ?? null;
    const expires = x.expires_on !== undefined ? (x.expires_on ? (R.isDate(x.expires_on) ? x.expires_on : fail('Pick an expiry date.')) : null)
      : validDays ? R.addDays(today, validDays - 1) : null;
    return ins(C, 'bk_passes', { customer_id: c.id, name, credits, used: 0, expires_on: expires,
      price: x.price !== undefined ? money(x.price) : type?.price ?? null, for_kind: ['class', 'appointment'].includes(x.for_kind || type?.for_kind) ? x.for_kind || type.for_kind : 'all',
      note: text(x.note, 500), status: 'active', created_by: C.actor?.who || 'Team' });
  }
  async function updatePass(C, { id, patch = {} }) {
    const p = (await store.get('bk_passes', id)) || fail('That pass no longer exists.');
    const out = {};
    if (patch.name !== undefined) out.name = text(patch.name, 60) || p.name;
    if (patch.credits !== undefined) out.credits = patch.credits === null || patch.credits === '' ? null : int(patch.credits, 1, 1000, p.credits);
    if (patch.used !== undefined) out.used = int(patch.used, 0, 100000, p.used);
    if (patch.expires_on !== undefined) out.expires_on = patch.expires_on ? (R.isDate(patch.expires_on) ? patch.expires_on : fail('Pick an expiry date.')) : null;
    if (patch.note !== undefined) out.note = text(patch.note, 500);
    if (patch.status !== undefined) out.status = patch.status === 'void' ? 'void' : 'active';
    return upd(C, 'bk_passes', p.id, out);
  }
  async function deletePass(C, { id }) {
    const p = (await store.get('bk_passes', id)) || fail('That pass no longer exists.');
    const [b] = await store.rows('bk_bookings', { pass_id: p.id });
    if (b) fail('This pass has paid for bookings — cancel it ("Void") instead, so the history is kept.');
    await del(C, 'bk_passes', [p.id]);
    return true;
  }

  // ── Who may do what ──────────────────────────────────────────────────────
  const PUBLIC = { bookingPage: page, bookingSlots: slots, bookingCreate: create, bookingManage: manage, bookingCancel: cancelOwn };
  const TEAM = {
    bkLoad: load, bkBookingAdd: addBooking, bkBookingUpdate: updateBooking, bkBookingDelete: deleteBooking,
    bkSessionAdd: addSessions, bkSessionUpdate: updateSession, bkSessionCancel: cancelSession, bkSessionRestore: restoreSession, bkSessionDelete: deleteSession,
    bkCustomerSave: saveCustomer, bkCustomerDelete: deleteCustomer, bkCustomerBookings: customerBookings,
    bkPassAdd: addPass, bkPassUpdate: updatePass, bkPassDelete: deletePass,
  };
  const OWNERS = { bkServiceSave: saveService, bkServiceDelete: deleteService, bkSettingsSave: saveSettings };

  return {
    isPublic: (action) => Object.hasOwn(PUBLIC, action),
    handles: (action) => [PUBLIC, TEAM, OWNERS].some((m) => Object.hasOwn(m, action)),
    // actor: null for customers, { role: 'owner' | 'staff', who } for the team.
    async run(action, args = {}, actor = null) {
      const own = (m) => (Object.hasOwn(m, action) ? m[action] : null);
      const fn = own(PUBLIC) || (actor && (own(TEAM) || (actor.role === 'owner' ? own(OWNERS) : null)));
      if (!fn) fail(own(OWNERS) ? 'Only owners can change the booking setup.' : 'Unknown action: ' + action);
      const C = { actor, changes: {}, removed: {}, events: [] };
      const data = await fn(C, args);
      return { data, changes: Object.fromEntries(Object.entries(C.changes).map(([k, m]) => [k, [...m.values()]])), removed: C.removed, events: C.events };
    },
    settings,
  };
}
