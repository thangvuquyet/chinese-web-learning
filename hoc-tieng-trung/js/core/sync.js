const Sync = (() => {
  const state = { status: 'off', user: null, at: null, error: '' };
  const listeners = new Set();
  let adapter = null, name = '', hooks = null, unwatch = null, timer = null, running = null, again = false, writing = false;
  let connected = false, connecting = null;

  const stable = value => JSON.stringify(value, (k, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v).sort().reduce((o, key) => { o[key] = v[key]; return o; }, {}) : v);
  const parse = text => { try { return JSON.parse(text); } catch (e) { return null; } };
  function set(patch) {
    Object.assign(state, patch);
    listeners.forEach(fn => { try { fn(state); } catch (e) {} });
  }
  function explain(e) {
    const code = String((e && (e.code || e.message)) || '');
    if (/popup-closed|cancelled-popup/.test(code)) return '';
    if (/permission-denied/.test(code)) return 'Tài khoản này chưa được phép đồng bộ. Kiểm tra email trong quy tắc Firestore.';
    if (/popup-blocked/.test(code)) return 'Trình duyệt chặn cửa sổ đăng nhập. Hãy cho phép cửa sổ bật lên rồi thử lại.';
    if (/unauthorized-domain/.test(code)) return 'Tên miền của trang chưa được thêm vào Authorized domains trong Firebase.';
    if (/operation-not-allowed|configuration-not-found/.test(code)) return 'Chưa bật đăng nhập Google trong Firebase Authentication.';
    if (/unavailable|network|fetch|import|offline/i.test(code)) return 'Chưa kết nối được. App sẽ thử lại khi có mạng.';
    return 'Không đồng bộ được (' + code.slice(0, 80) + ').';
  }
  function apply(data) {
    if (stable(data) === stable(hooks.read())) return;
    writing = true;
    try { hooks.write(data); } finally { writing = false; }
  }
  function schedule(delay) {
    clearTimeout(timer);
    timer = setTimeout(push, delay);
  }
  function receive(text) {
    const remote = text ? parse(text) : null;
    if (!remote) return schedule(0);
    const merged = hooks.merge(hooks.read(), remote);
    apply(merged);
    if (stable(merged) !== stable(remote)) schedule(1500);
    else set({ status: 'synced', at: Date.now(), error: '' });
  }
  function push() {
    clearTimeout(timer);
    timer = null;
    if (!state.user) return Promise.resolve();
    if (running) { again = true; return running; }
    set({ status: 'syncing' });
    let result = null;
    running = adapter.update(name, text => {
      const remote = text ? parse(text) : null;
      result = remote ? hooks.merge(hooks.read(), remote) : hooks.read();
      const next = stable(result);
      return remote && next === stable(remote) ? null : next;
    }).then(() => {
      if (result) apply(hooks.merge(hooks.read(), result));
      set({ status: 'synced', at: Date.now(), error: '' });
      if (!unwatch && state.user) listen();
    }).catch(e => set({ status: 'error', error: explain(e) })).then(() => {
      running = null;
      if (again) { again = false; schedule(1500); }
    });
    return running;
  }
  function unlisten() {
    if (unwatch) { unwatch(); unwatch = null; }
  }
  function listen() {
    let dead = false;
    const stop = adapter.watch(name, receive, e => { dead = true; unlisten(); set({ status: 'error', error: explain(e) }); });
    if (dead) stop(); else unwatch = stop;
  }
  function onUser(user) {
    unlisten();
    clearTimeout(timer);
    if (!user) return set({ status: 'signedOut', user: null, at: null });
    set({ user, status: 'syncing', error: '' });
    listen();
  }
  function connect() {
    if (!connected && !connecting) {
      connecting = Promise.resolve(adapter.onUser(onUser))
        .then(() => { connected = true; }, e => set({ status: 'error', error: explain(e) }))
        .then(() => { connecting = null; });
    }
  }
  function start(options) {
    adapter = options.adapter || null;
    name = options.name;
    hooks = options.hooks;
    if (!adapter) return set({ status: 'off' });
    set({ status: 'loading' });
    connect();
    if (typeof addEventListener === 'function') {
      addEventListener('online', () => { if (!connected) connect(); else if (state.user) schedule(500); });
      addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && timer) push(); });
    }
  }
  function changed() { if (state.user && !writing) schedule(4000); }
  function signIn() {
    if (!adapter) return Promise.resolve();
    set({ error: '' });
    connect();
    return Promise.resolve(adapter.signIn()).catch(e => { const error = explain(e); if (error) set({ status: state.user ? state.status : 'signedOut', error }); });
  }
  function signOut() {
    if (!adapter) return Promise.resolve();
    clearTimeout(timer);
    return Promise.resolve(adapter.signOut()).catch(e => set({ error: explain(e) }));
  }
  function on(fn) { listeners.add(fn); return () => listeners.delete(fn); }
  return { start, changed, push, signIn, signOut, on, state, stable, get enabled() { return !!adapter; } };
})();
