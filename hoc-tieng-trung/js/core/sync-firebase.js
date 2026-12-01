const FirebaseSync = (() => {
  const VERSION = '12.16.0';
  function create(config, appName) {
    if (!config || !config.apiKey || !config.projectId) return null;
    const url = part => 'https://www.gstatic.com/firebasejs/' + VERSION + '/firebase-' + part + '.js';
    let ready = null;
    function load() {
      if (!ready) ready = Promise.all(['app', 'auth', 'firestore'].map(part => import(url(part)))).then(([core, auth, store]) => {
        const app = core.initializeApp(config, appName);
        return { au: auth, fs: store, auth: auth.getAuth(app), db: store.getFirestore(app) };
      }).catch(e => { ready = null; throw e; });
      return ready;
    }
    const ref = (m, id) => m.fs.doc(m.db, 'family', id);
    return {
      onUser: cb => load().then(m => { m.au.onAuthStateChanged(m.auth, u => cb(u ? { id: u.uid, email: u.email, name: u.displayName } : null)); }),
      signIn: () => load().then(m => {
        const google = new m.au.GoogleAuthProvider();
        google.setCustomParameters({ prompt: 'select_account' });
        return m.au.signInWithPopup(m.auth, google);
      }),
      signOut: () => load().then(m => m.au.signOut(m.auth)),
      watch(id, next, fail) {
        let stop = null, closed = false;
        load().then(m => {
          if (closed) return;
          stop = m.fs.onSnapshot(ref(m, id), { includeMetadataChanges: true }, snap => {
            if (snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
            next(snap.exists() ? snap.data().json : null);
          }, fail);
        }).catch(fail);
        return () => { closed = true; if (stop) stop(); };
      },
      update: (id, change) => load().then(m => m.fs.runTransaction(m.db, async tx => {
        const snap = await tx.get(ref(m, id));
        const json = change(snap.exists() ? snap.data().json : null);
        if (json != null) tx.set(ref(m, id), { json, updatedAt: m.fs.serverTimestamp() });
      }))
    };
  }
  return { create };
})();
