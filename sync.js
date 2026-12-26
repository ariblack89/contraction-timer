// Keeps phones in sync through a Firebase Realtime Database, with no library.
// The private code after the # is the only key to a log. Browsers never send that part to the website itself.
{
const URL_BASE = window.BABY_DB || '';
const KEY = 'babylog-code', VALID = /^[a-z0-9]{24}$/;
const tail = text => String(text).split('#').pop().trim();
const from = text => { const c = tail(text).split('~')[0]; return VALID.test(c) ? c : null };
const save = c => { try { localStorage.setItem(KEY, c) } catch {} };
const go = to => { save(from(to)); location.hash = to; location.reload() };
const fail = code => { throw { code } };

async function call(path, options) {
  let res;
  try { res = await fetch(URL_BASE + path, { cache: 'no-store', ...options }) } catch { fail('unavailable') }
  if (res.status === 400 || res.status === 401 || res.status === 403) fail('invalid_argument');
  if (!res.ok) fail('unavailable');
  return res.json();
}

window.babySync = {
  // The code stays in the address, so a Home Screen icon carries it with it.
  code() {
    let c = from(location.hash);
    if (!c) { try { c = from(localStorage.getItem(KEY)) } catch {} }
    if (c) { save(c); if (from(location.hash) !== c) history.replaceState(null, '', '#' + c) }
    return c;
  },
  // A private link can bring entries with it, after a ~. They stay in the address so a Home Screen icon has them too.
  carried() {
    const out = {};
    try {
      const b = tail(location.hash).split('~')[1];
      if (b) for (const [id, type, start, end, kind, ml] of JSON.parse(atob(b.replace(/-/g, '+').replace(/_/g, '/'))))
        if (/^[a-zA-Z0-9-]{1,40}$/.test(id)) out[id] = { type, start: start * 1000, end: end ? end * 1000 : null, kind: kind || null, ...(ml ? { ml } : {}) };
    } catch {}
    return out;
  },
  start() {
    const abc = 'abcdefghijkmnpqrstuvwxyz23456789'; // 32 letters, so every byte maps evenly
    go([...crypto.getRandomValues(new Uint8Array(24))].map(n => abc[n % 32]).join(''));
  },
  join(text) { const c = from(text); if (c) go(tail(text)); return !!c },
  synced: !!URL_BASE,
  link: c => location.origin + location.pathname + '#' + c,
  open(c) {
    if (!c || !URL_BASE) return null;
    const root = '/logs/' + c + '/events';
    const snap = (id, data) => ({ id, exists: data != null, data: () => data ?? undefined, metadata: { fromCache: false } });
    const query = {
      orderBy: () => query, limit: () => query,
      onSnapshot(next, error) {
        let all = {}, es, wait;
        let got = false;
        const send = stale => next({ docs: Object.entries(all).map(([id, d]) => snap(id, d)), metadata: { fromCache: !!stale } });
        const lay = (path, data, merge) => {
          const [id, field] = path.split('/').filter(Boolean);
          if (!id) all = merge ? { ...all, ...data } : { ...data };
          else if (!field) all[id] = merge ? { ...all[id], ...data } : data;
          else all[id] = { ...all[id], [field]: data };
          for (const k in all) if (all[k] == null) delete all[k];
          got = true; send();
        };
        const connect = () => {
          clearTimeout(wait); es?.close();
          es = new EventSource(URL_BASE + root + '.json?orderBy=%22start%22&limitToLast=1000');
          es.addEventListener('put', e => { const m = JSON.parse(e.data); lay(m.path, m.data, false) });
          es.addEventListener('patch', e => { const m = JSON.parse(e.data); lay(m.path, m.data, true) });
          es.addEventListener('cancel', () => { es.close(); error({ code: 'revoked' }) });
          // The browser reconnects by itself unless it has given up.
          es.onerror = () => { if (got) send(true); if (es.readyState === 2) { clearTimeout(wait); wait = setTimeout(connect, 5000) } };
        };
        connect();
        addEventListener('online', connect);
        // Phones drop the connection while asleep, so start fresh on waking.
        let hid = 0;
        document.addEventListener('visibilitychange', () => { if (document.hidden) hid = Date.now(); else if (Date.now() - hid > 20000) connect() });
      }
    };
    return {
      collection: () => query,
      doc(path) {
        const id = path.split('/').pop(), at = root + '/' + id + '.json';
        return {
          get: async () => snap(id, await call(at)),
          set: data => call(at, { method: 'PUT', body: JSON.stringify(data) }),
          delete: () => call(at, { method: 'DELETE' })
        };
      }
    };
  }
};
}
