const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadApp } = require('../tools/lib.cjs');

const ROOT = path.resolve(__dirname, '..');
const pick = f => /^js\/core\/(util|sync|merge|store|srs)\.js$/.test(f);
const plain = x => JSON.parse(JSON.stringify(x));
const flush = () => new Promise(r => setImmediate(r));
const tick = () => new Promise(r => setTimeout(r, 3));

function cloud() {
  const watchers = new Set();
  const box = { json: null, writes: 0 };
  box.adapter = () => {
    let userCb = null;
    const waiting = new Set();
    const api = {
      online: true,
      onUser(cb) { userCb = cb; cb(null); return Promise.resolve(); },
      signIn() { userCb({ id: 'u1', email: 'tester@example.test' }); return Promise.resolve(); },
      signOut() { userCb(null); return Promise.resolve(); },
      watch(id, next) {
        const w = () => { if (api.online) next(box.json); else waiting.add(w); };
        watchers.add(w);
        queueMicrotask(w);
        return () => { watchers.delete(w); waiting.delete(w); };
      },
      async update(id, change) {
        if (!api.online) throw { code: 'unavailable' };
        const next = change(box.json);
        if (next == null) return;
        box.json = next;
        box.writes++;
        watchers.forEach(w => queueMicrotask(w));
      },
      reconnect() { api.online = true; const list = [...waiting]; waiting.clear(); list.forEach(w => w()); }
    };
    return api;
  };
  return box;
}

function device(server) {
  const app = loadApp(ROOT, pick);
  const [Store, Sync, Merge, SRS, U] = ['Store', 'Sync', 'Merge', 'SRS', 'U'].map(n => app.get(n));
  let queue = [], id = 0;
  app.sandbox.setTimeout = fn => { queue.push({ id: ++id, fn }); return id; };
  app.sandbox.clearTimeout = i => { queue = queue.filter(t => t.id !== i); };
  const d = { Store, Sync, Merge, SRS, U, get busy() { return queue.length; }, run() { const t = queue.shift(); if (t) t.fn(); } };
  d.connect = async () => {
    d.net = server.adapter();
    Store.onChange(() => Sync.changed());
    Sync.start({ name: 'hsk', adapter: d.net, hooks: { read: Store.portable, merge: Merge.db, write: Store.adopt } });
    await Sync.signIn();
  };
  return d;
}

async function settle(...devices) {
  for (let round = 0; round < 60; round++) {
    await flush();
    if (!devices.some(d => d.busy)) return;
    devices.forEach(d => d.run());
  }
  assert.fail('devices keep writing and never settle');
}

const same = (a, b) => assert.equal(a.Sync.stable(a.Store.portable()), b.Sync.stable(b.Store.portable()));
const WIFE = 'Huyền Anh Hoàng';

async function study(d, ids, xp) {
  await tick();
  const p = d.Store.P();
  ids.forEach(w => { p.cards[w] = d.SRS.grade(d.SRS.newCard(), 3); });
  d.Store.addXP(xp);
}

async function pair() {
  const server = cloud();
  const a = device(server), b = device(server);
  a.Store.createProfile(WIFE, '🐱', '#F8F0DC');
  await study(a, ['w1', 'w2'], 40);
  await a.connect();
  await settle(a);
  await b.connect();
  await settle(a, b);
  return { server, a, b };
}

test('Sync: a new machine gets the profile without creating a second one', async () => {
  const { server, a, b } = await pair();
  assert.equal(b.Store.all().length, 1);
  assert.equal(b.Store.P().name, WIFE);
  assert.deepEqual(Object.keys(b.Store.P().cards).sort(), ['w1', 'w2']);
  same(a, b);
  const before = server.writes;
  a.Sync.changed();
  b.Sync.changed();
  await settle(a, b);
  assert.equal(server.writes, before);
});

test('Sync: two machines that already studied separately become one profile', async () => {
  const server = cloud();
  const a = device(server), b = device(server);
  a.Store.createProfile(WIFE, '🐱', '#F8F0DC');
  await study(a, ['a1'], 30);
  await tick();
  b.Store.createProfile(' huyen anh  hoang ', '🐱', '#F8F0DC');
  await study(b, ['b1'], 50);
  const held = b.Store.P();
  await a.connect();
  await settle(a);
  await b.connect();
  await settle(a, b);
  same(a, b);
  assert.equal(a.Store.all().length, 1);
  assert.equal(b.Store.all().length, 1);
  assert.equal(b.Store.P(), held);
  assert.deepEqual(Object.keys(held.cards).sort(), ['a1', 'b1']);
  await study(b, ['b2'], 5);
  await settle(a, b);
  assert.ok(a.Store.P().cards.b2);
});

test('Sync: an unused profile from onboarding does not duplicate a different name', async () => {
  const server = cloud();
  const a = device(server), b = device(server);
  a.Store.createProfile(WIFE, '🐱', '#F8F0DC');
  await study(a, ['a1'], 30);
  await tick();
  b.Store.createProfile('Bạn', '🐱', '#F8F0DC');
  await a.connect();
  await settle(a);
  await b.connect();
  await settle(a, b);
  same(a, b);
  assert.deepEqual(plain(b.Store.all().map(p => p.name)), [WIFE]);
});

test('Sync: a second learner added later stays separate and deleting it sticks', async () => {
  const { a, b } = await pair();
  await tick();
  const extra = b.Store.createProfile('Khách', '🐼', '#E2F0EB');
  await settle(a, b);
  assert.equal(a.Store.all().length, 2);
  assert.equal(b.Store.all().length, 2);
  await tick();
  a.Store.removeProfile(extra.id);
  await settle(a, b);
  same(a, b);
  assert.deepEqual(plain(b.Store.all().map(p => p.name)), [WIFE]);
});

test('Sync: offline lessons, exams and own words are combined', async () => {
  const { a, b } = await pair();
  b.net.online = false;
  await study(b, ['off1'], 10);
  b.Store.P().nodes.n1 = { done: true, stars: 3, best: 1, at: Date.now() };
  b.Store.P().exams.push({ level: 3, no: 1, date: Date.now(), total: 200, answers: [1] });
  b.Store.addCustom([{ hz: '咖啡', py: 'kā fēi', vi: 'cà phê' }]);
  await study(a, ['on1'], 25);
  a.Store.P().nodes.n1 = { done: true, stars: 1, best: .7, at: Date.now() };
  a.Store.P().exams.push({ level: 4, no: 2, date: Date.now(), total: 150, answers: [0] });
  a.Store.noteMiss('on1', false);
  a.Store.save();
  await settle(a, b);
  b.net.reconnect();
  await b.Sync.push();
  await settle(a, b);
  same(a, b);
  const p = b.Store.P();
  assert.deepEqual(Object.keys(p.cards).sort(), ['off1', 'on1', 'w1', 'w2']);
  assert.equal(p.nodes.n1.stars, 3);
  assert.equal(p.exams.length, 2);
  assert.equal(a.Store.db.custom.length, 1);
  assert.equal(a.Store.P().miss.on1.n, 1);
});

test('Sync: fixed mistakes stay fixed and a reset reaches the other machine', async () => {
  const { a, b } = await pair();
  a.Store.noteMiss('w1', false);
  a.Store.save();
  await settle(a, b);
  assert.equal(b.Store.P().miss.w1.n, 1);
  b.net.online = false;
  await tick();
  a.Store.noteMiss('w1', true);
  a.Store.save();
  await settle(a, b);
  b.net.reconnect();
  await b.Sync.push();
  await settle(a, b);
  assert.equal(b.Store.P().miss.w1, undefined);
  await tick();
  a.Store.resetProfileProgress(a.Store.P().id);
  await settle(a, b);
  same(a, b);
  assert.equal(b.Store.P().xp, 0);
  assert.deepEqual(Object.keys(b.Store.P().cards), []);
});

test('Sync: resetting a copied profile before signing in never wipes the shared progress', async () => {
  const { server, a } = await pair();
  const c = device(server);
  c.Store.importJSON(JSON.stringify(a.Store.db));
  await tick();
  c.Store.resetProfileProgress(c.Store.P().id);
  await c.connect();
  await settle(a, c);
  same(a, c);
  assert.deepEqual(Object.keys(c.Store.P().cards).sort(), ['w1', 'w2']);
  assert.ok(a.Store.P().xp >= 40);
});

test('Sync: exam date and daily goal follow the latest change', async () => {
  const { a, b } = await pair();
  await tick();
  b.Store.P().goal = 70;
  b.Store.P().edited = Date.now();
  b.Store.settings().examDate = '2027-03-20';
  b.Store.settings().examAt = Date.now();
  b.Store.settings().theme = 'dark';
  b.Store.save(true);
  await settle(a, b);
  assert.equal(a.Store.P().goal, 70);
  assert.equal(a.Store.settings().examDate, '2027-03-20');
  assert.equal(a.Store.settings().theme, 'auto');
});

test('Merge: order does not matter and repeating it changes nothing', async () => {
  const x = device(cloud()), y = device(cloud()), z = device(cloud());
  x.Store.createProfile(WIFE, '🐱', '#F8F0DC');
  await study(x, ['a'], 20);
  await tick();
  y.Store.createProfile(WIFE, '🐰', '#F8F0DC');
  await study(y, ['b'], 35);
  y.Store.P().grammar.g1 = { best: .5, at: 20 };
  x.Store.P().grammar.g1 = { best: .9, at: 10 };
  for (let i = 1; i <= 25; i++) x.Store.P().daily['2026-01-' + String(i).padStart(2, '0')] = { claimed: {}, ok: i };
  const a = x.Store.portable(), b = y.Store.portable(), c = z.Store.portable();
  const m = x.Merge.db, s = x.Sync.stable;
  const one = s(m(a, b));
  assert.equal(s(m(b, a)), one);
  assert.equal(s(m(m(a, b), a)), one);
  assert.equal(s(m(m(a, b), b)), one);
  assert.equal(s(m(m(a, b), m(b, a))), one);
  assert.equal(s(m(m(a, b), c)), one);
  const only = Object.values(plain(m(a, b)).profiles);
  assert.equal(only.length, 1);
  assert.deepEqual(only[0].grammar.g1, { best: .9, at: 20 });
  assert.equal(only[0].avatar, '🐰');
  assert.equal(Object.keys(only[0].daily).length, 21);
});

test('Merge: studying on a fresh machine before syncing keeps the long streak', () => {
  const old = device(cloud()), fresh = device(cloud());
  old.Store.createProfile(WIFE, '🐱', '#F8F0DC');
  const today = old.U.dayKey();
  const p = old.Store.P();
  for (let i = 1; i <= 40; i++) p.days[old.U.dayKey(new Date(Date.now() - i * 86400000))] = 20;
  p.streak = { n: 40, last: old.U.dayKey(new Date(Date.now() - 86400000)), best: 40, freeze: 1 };
  p.xp = 800;
  p.updated = 1;
  fresh.Store.createProfile(WIFE, '🐱', '#F8F0DC');
  fresh.Store.addXP(15);
  const merged = Object.values(plain(old.Merge.db(fresh.Store.portable(), old.Store.portable())).profiles)[0];
  assert.equal(merged.streak.last, today);
  assert.equal(merged.streak.n, 41);
  assert.equal(merged.xp, 815);
});

test('Merge: a reset made before the first sync does not wipe another machine own study', async () => {
  const x = device(cloud()), y = device(cloud());
  x.Store.createProfile(WIFE, '🐱', '#F8F0DC');
  await study(x, ['old'], 20);
  await tick();
  y.Store.createProfile(WIFE, '🐱', '#F8F0DC');
  await tick();
  y.Store.resetProfileProgress(y.Store.P().id);
  const merged = Object.values(plain(x.Merge.db(x.Store.portable(), y.Store.portable())).profiles);
  assert.equal(merged.length, 1);
  assert.deepEqual(Object.keys(merged[0].cards), ['old']);
  assert.equal(merged[0].xp, 20);
});
