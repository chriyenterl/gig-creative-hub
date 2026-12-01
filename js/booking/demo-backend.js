// Booking Hub demo: the real booking engine with sample data, saved only in this browser.
// Used when config.js has no server (demo mode) or a booking page is opened with ?demo.
import { createMemoryStore } from './memory-store.js';
import { createBookingEngine } from './engine.js';
import * as R from './rules.js';

const KEY = 'gig-booking-demo-v3';
// Stand-in photographs for the sample studio (Wikimedia Commons). Shown in one line under the demo booking page.
export const DEMO_CREDITS = 'Demo photographs from Wikimedia Commons: Eelco van Wieringen (CC BY-SA 4.0), Shixart1985 (CC BY 2.0), '
  + 'Ajrehman (CC BY 3.0), Nenad Stojkovic (CC BY 2.0), Azoma (CC BY-SA 4.0), Femivaco (CC BY 4.0).';

export function createBookingDemo() {
  let quiet = false; // while the sample data is made, save once at the end
  const store = createMemoryStore({
    load: () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } },
    save: (db) => { if (!quiet) try { localStorage.setItem(KEY, JSON.stringify(db)); } catch {} },
  });
  const engine = createBookingEngine(store, { dataPhotos: true });
  const owner = { role: 'owner', who: 'Demo owner' };
  let ready = null;
  const ensure = () => (ready ||= (async () => {
    if (await store.getSettings()) return;
    quiet = true;
    try { await seed(engine, store, owner); } finally { quiet = false; store.reset(store.dump()); }
  })());
  return {
    demo: true,
    async call(action, args = {}) {
      await ensure();
      // Another tab (e.g. the demo booking page) may have saved bookings since: start from what's saved.
      try { const saved = JSON.parse(localStorage.getItem(KEY)); if (saved?.settings) store.reset(saved, { keep: false }); } catch {}
      await new Promise((r) => setTimeout(r, 90)); // a moment, like a real server
      const pub = engine.isPublic(action);
      const r = await engine.run(action, args, pub ? null : owner);
      return pub ? r.data : { data: r.data, changes: r.changes, removed: r.removed, events: r.events };
    },
    reset() { try { localStorage.removeItem(KEY); } catch {} },
    // Nothing is uploaded in the demo: the (already shrunk) photo is kept inline in this browser.
    upload: (file) => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => reject(new Error('Could not read that photo.')); r.readAsDataURL(file); }),
    photoUrl: (p) => p,
  };
}

// A small studio: three weekly classes, three kinds of appointment, a few regulars with passes,
// two weeks of history and the next four weeks on the timetable.
async function seed(engine, store, owner) {
  const run = async (action, args) => (await engine.run(action, args, owner)).data;
  const today = R.localNow(R.DEFAULT_TZ).date;
  const team = [
    { id: 'aina', name: 'Aina', role: 'Yoga coach', days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'] },
    { id: 'marcus', name: 'Marcus', role: 'Personal trainer', days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'] },
    { id: 'meiling', name: 'Mei Ling', role: 'Massage therapist', days: ['tue', 'wed', 'thu', 'fri', 'sat'] },
    { id: 'raj', name: 'Raj', role: 'Pilates instructor', days: ['tue', 'thu', 'sat'] },
  ];
  await run('bkSettingsSave', { settings: {
    businessName: 'Seri Studio', about: 'Yoga, pilates and strength classes, personal training and sports massage in the heart of KL.',
    address: 'Lot 12, Jalan Telawi 3, Bangsar, Kuala Lumpur', whatsapp: '012-345 6789', team,
    policy: 'Please arrive 10 minutes early. Bring a towel and water.', cover: 'demo/studio.jpg',
    passTypes: [
      { id: 'p10', name: '10-Class Pass', credits: 10, validDays: 90, price: 300, for_kind: 'class' },
      { id: 'punl', name: 'Monthly Unlimited', credits: null, validDays: 30, price: 250, for_kind: 'class' },
      { id: 'ppt5', name: '5 PT Sessions', credits: 5, validDays: 120, price: 550, for_kind: 'appointment' },
    ],
  } });
  const s = await store.getSettings();
  await store.saveSettings({ ...s, bookKey: 'demo' }); // the demo booking page is book.html?demo#demo

  const svc = async (x) => run('bkServiceSave', { service: x });
  const yoga = await svc({ kind: 'class', name: 'Morning Yoga Flow', duration_min: 60, price: 35, capacity: 12, max_people: 2, staff: ['aina'], color: '#6b8a5c', photo: 'demo/yoga.jpg',
    description: 'A gentle, energising flow to start the day. All levels welcome — mats provided.' });
  const pilates = await svc({ kind: 'class', name: 'Reformer Pilates', duration_min: 50, price: 55, capacity: 6, staff: ['raj'], color: '#5b7896', photo: 'demo/pilates.jpg',
    description: 'Small-group reformer class for core strength and posture. Grip socks required.' });
  const hiit = await svc({ kind: 'class', name: 'HIIT Bootcamp', duration_min: 45, price: 30, capacity: 15, max_people: 3, staff: ['marcus'], color: '#b9784e', photo: 'demo/hiit.jpg',
    description: 'High-energy circuit training. Bring a friend!' });
  const pt = await svc({ kind: 'appointment', name: 'Personal Training (1-to-1)', duration_min: 60, price: 120, buffer_min: 15, staff: ['marcus', 'aina'], color: '#7a4e62', photo: 'demo/training.jpg',
    description: 'A private session with your own coach, planned around your goals.' });
  const massage = await svc({ kind: 'appointment', name: 'Sports Massage', duration_min: 60, price: 150, buffer_min: 15, staff: ['meiling'], color: '#a4565b', photo: 'demo/massage.jpg',
    description: 'Deep-tissue massage to ease tight muscles and speed up recovery.' });
  const intro = await svc({ kind: 'appointment', name: 'Free Intro Consultation', duration_min: 30, price: 0, staff: ['aina', 'marcus'], color: '#4f7a74', photo: 'demo/intro.jpg',
    description: 'Not sure where to start? Chat with a coach for 30 minutes — on us.' });

  const start = R.addDays(today, -14);
  await run('bkSessionAdd', { session: { service_id: yoga.id, date: start, start: '07:30', days: ['mon', 'wed', 'fri'], weeks: 7 } });
  await run('bkSessionAdd', { session: { service_id: pilates.id, date: start, start: '19:00', days: ['tue', 'thu'], weeks: 7, location: 'Studio B' } });
  await run('bkSessionAdd', { session: { service_id: pilates.id, date: start, start: '10:00', days: ['sat'], weeks: 7, location: 'Studio B' } });
  await run('bkSessionAdd', { session: { service_id: hiit.id, date: start, start: '19:30', days: ['mon', 'wed'], weeks: 7 } });
  await run('bkSessionAdd', { session: { service_id: hiit.id, date: start, start: '09:00', days: ['sat'], weeks: 7 } });

  const people = [
    ['Nurul Aina', '013-555 0110'], ['Daniel Tan', '012-778 2231'], ['Priya Nair', '016-224 9087'], ['Hafiz Rahman', '019-331 4420'],
    ['Siti Mariam', '017-889 1203'], ['Jason Lim', '012-660 7781'], ['Aisyah Zulkifli', '011-2345 6677'], ['Kevin Wong', '014-902 3345'],
    ['Farah Idris', '013-447 8812'], ['Arjun Pillai', '018-556 2290'], ['Chloe Ng', '012-991 0034'], ['Amirul Hakim', '019-773 6655'],
  ].map(([name, phone]) => ({ name, phone }));
  const customers = [];
  for (const p of people) customers.push(await run('bkCustomerSave', { customer: p }));
  const passes = {};
  passes[customers[0].id] = await run('bkPassAdd', { pass: { customer_id: customers[0].id, type_id: 'p10' } });
  passes[customers[2].id] = await run('bkPassAdd', { pass: { customer_id: customers[2].id, type_id: 'punl' } });
  passes[customers[4].id] = await run('bkPassAdd', { pass: { customer_id: customers[4].id, type_id: 'p10' } });
  passes[customers[1].id] = await run('bkPassAdd', { pass: { customer_id: customers[1].id, type_id: 'ppt5' } });

  // Deterministic "random" so every demo looks the same.
  let n = 7;
  const rnd = () => ((n = (n * 9301 + 49297) % 233280) / 233280);
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const book = async (b, then = {}) => {
    try {
      const made = await run('bkBookingAdd', { booking: b, force: !b.waitlist });
      if (then.status) await run('bkBookingUpdate', { id: made.id, patch: { status: then.status, force: true } });
      if (then.paid) {
        const pass = passes[made.customer_id];
        const usePass = pass && R.passProblem(pass, made, today) === null && then.pass !== false;
        await run('bkBookingUpdate', { id: made.id, patch: usePass ? { paid: true, pay_method: 'pass', pass_id: pass.id } : { paid: true, pay_method: pick(['cash', 'card', 'ewallet', 'transfer']) } });
        if (usePass) passes[made.customer_id] = (await store.get('bk_passes', pass.id));
      }
      return made;
    } catch { return null; }
  };

  const sessions = (await store.rows('bk_sessions', {})).sort((a, b) => (a.date + a.start < b.date + b.start ? -1 : 1));
  for (const x of sessions) {
    const past = x.date < today;
    if (x.date > R.addDays(today, 9)) continue;
    const fill = x.capacity <= 6 ? x.capacity : Math.round(x.capacity * (0.35 + rnd() * 0.5));
    const who = [...customers].sort(() => rnd() - 0.5).slice(0, Math.min(fill, customers.length));
    for (const c of who) {
      const r = rnd();
      await book({ service_id: x.service_id, session_id: x.id, customer_id: c.id, name: c.name },
        past ? { status: r < 0.08 ? 'no_show' : r < 0.14 ? 'cancelled' : 'checked_in', paid: r >= 0.08 && r >= 0.14 } : { paid: r < 0.3 });
    }
  }
  // A full pilates class this week with two people waiting.
  const nextPilates = sessions.find((x) => x.service_id === pilates.id && x.date > today);
  if (nextPilates) {
    for (const c of customers.slice(6, 9)) await book({ service_id: pilates.id, session_id: nextPilates.id, customer_id: c.id, name: c.name, waitlist: true });
  }
  // Appointments: some past, some today and coming up, one waiting for approval.
  const appt = async (service, date, start, c, staff_id, then) => book({ service_id: service.id, date, start, customer_id: c.id, name: c.name, staff_id }, then);
  for (let d = -13; d <= 0; d++) {
    const date = R.addDays(today, d);
    if (!R.hoursFor(date, s)) continue;
    if (rnd() < 0.7) await appt(pt, date, pick(['10:00', '11:30', '15:00', '17:00']), pick(customers), 'marcus', d < 0 ? { status: rnd() < 0.1 ? 'no_show' : 'checked_in', paid: true } : {});
    if (rnd() < 0.6) await appt(massage, date, pick(['11:00', '14:00', '16:30']), pick(customers), 'meiling', d < 0 ? { status: 'checked_in', paid: true } : {});
  }
  await appt(pt, today, '18:00', customers[1], 'marcus', {});
  await appt(massage, R.addDays(today, 1), '15:00', customers[3], 'meiling', {});
  await appt(intro, R.addDays(today, 1), '12:00', customers[10], 'aina', {});
  await appt(pt, R.addDays(today, 2), '10:00', customers[5], 'aina', {});
  await appt(massage, R.addDays(today, 3), '11:00', customers[7], 'meiling', {});
  const waiting = await appt(intro, R.addDays(today, 2), '16:00', customers[11], 'marcus', {});
  if (waiting) await store.update('bk_bookings', waiting.id, { status: 'pending', source: 'online', created_by: 'Customer' });
}
