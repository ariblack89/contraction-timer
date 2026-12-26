// Keeps phones in sync through a Firebase Realtime Database, with no library.
// The private code after the # is the only key to a log. Browsers never send that part to the website itself.
{
const URL_BASE = window.BABY_DB || '';
const KEY = 'babylog-code', VALID = /^[a-z0-9]{24}$/;
const tail = text => String(text).split('#').pop().trim().replace(/%7E/gi, '~');
const from = text => { const c = tail(text).split(/[~-]/)[0]; return VALID.test(c) ? c : null };
let before = null; try { before = localStorage.getItem(KEY) } catch {}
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

// Opening a private link while the page is already open must load it.
let now = from(location.hash) && tail(location.hash);
addEventListener('hashchange', () => { const t = tail(location.hash); if (from(t) && t !== now) location.reload() });

window.babySync = {
  // The code stays in the address, so a Home Screen icon carries it with it.
  code() {
    let c = from(location.hash);
    if (!c) { try { c = from(localStorage.getItem(KEY)) } catch {} }
    if (c) { save(c); if (from(location.hash) !== c) history.replaceState(null, '', '#' + c) }
    return c;
  },
  before,
  // A private link can bring entries with it. They stay in the address so a Home Screen icon has them too.
  // Short form, after a dash: how many, then each entry as a letter, the minute, and an amount or a length.
  carried() {
    const out = {}, short = tail(location.hash).split('-')[1];
    if (short !== undefined) {
      const T = { b: ['feed', 'breast'], f: ['feed', 'formula', 2], e: ['feed', 'express', 2], p: ['nappy', 'pee'], o: ['nappy', 'poo'], t: ['nappy', 'both'], s: ['sleep', null, 3] };
      const n = parseInt(short[0], 36), zero = Date.UTC(2026, 0, 1);
      let i = 1;
      while (i < short.length) {
        const t = T[short[i]], w = t?.[2] || 0, part = short.slice(i + 1, i + 5 + w);
        if (!t || !/^[0-9a-z]+$/.test(part) || part.length < 4 + w) break;
        const start = zero + parseInt(part.slice(0, 4), 36) * 60000, x = w ? parseInt(part.slice(4), 36) : 0;
        out['c' + short[i] + part.slice(0, 4)] = { type: t[0], kind: t[1], start, end: w === 3 ? start + x * 60000 : null, ...(w === 2 && x ? { ml: x } : {}) };
        i += 5 + w;
      }
      this.broken = i !== short.length || Object.keys(out).length !== n;
      return this.broken ? {} : out;
    }
    try {
      const b = tail(location.hash).split('~')[1];
      if (b) for (const [id, type, start, end, kind, ml] of JSON.parse(atob(b.replace(/-/g, '+').replace(/_/g, '/'))))
        if (/^[a-zA-Z0-9-]{1,40}$/.test(id)) out[id] = { type, start: start * 1000, end: end ? end * 1000 : null, kind: kind || null, ...(ml ? { ml } : {}) };
    } catch { this.broken = true }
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
