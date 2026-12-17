/* Backups & Sync (classic script → globalThis.Sync). Contract: PHONE_SPEC.md "Sync".
   Snapshots live in Store; GitHub sync = one data file in a PRIVATE repo via the REST contents API.
   The token lives only in localStorage ('ho_gh_token'): never in state, exports, logs or error texts. */
(function () {
  'use strict';
  const TOKEN_KEY = 'ho_gh_token', INFO_KEY = 'ho_sync_info';
  const DATA = 'data/state.json', TEST_FILE = 'sync-test.txt';
  const AUTO_MS = 20 * 3600 * 1000, KEEP = 14;

  const mem = new Map(); // fallback when localStorage is missing (Node tests, locked-down browsers)
  const LS = globalThis.localStorage || {
    getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k),
  };

  /* ---------------------------------------------------------------- helpers */
  const pad = n => String(n).padStart(2, '0');
  function localIso(d = new Date()) {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }
  function fail(message, extra) { return Object.assign(new Error(message), extra); }
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (m, t = 'success') => { if (typeof globalThis.showToast === 'function') globalThis.showToast(m, t); };
  const when = iso => (iso ? String(iso).replace('T', ' ').slice(0, 16) : 'never');

  function toB64(str) { // UTF-8 safe; chunked so big states don't overflow the call stack
    const b = new TextEncoder().encode(str);
    let s = '';
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function fromB64(b64) {
    const s = atob(String(b64).replace(/\s/g, ''));
    return new TextDecoder().decode(Uint8Array.from(s, c => c.charCodeAt(0)));
  }

  function info() { try { return JSON.parse(LS.getItem(INFO_KEY)) || {}; } catch { return {}; } }
  function setInfo(patch) { LS.setItem(INFO_KEY, JSON.stringify({ ...info(), ...patch })); }

  const getToken = () => LS.getItem(TOKEN_KEY) || '';
  const settings = () => Store.state.settings || {};
  const online = () => !(globalThis.navigator && navigator.onLine === false);
  const configured = () => !!(settings().gh_owner && settings().gh_repo && getToken());

  // A Store.tx that only touches bookkeeping: if the phone was fully synced it stays "synced"
  // (tx always bumps meta.rev, which would otherwise look like an unsynced change).
  function metaTx(fn) {
    const m = Store.state.meta, inStep = m.rev === m.synced_rev, next = m.rev + 1;
    return Store.tx(d => { fn(d); if (inStep) d.meta.synced_rev = next; });
  }

  async function snap(tag) {
    const id = await Store.snapshots.add(Store.exportData(), tag);
    await Store.snapshots.prune(KEEP);
    return id;
  }

  // Records last_error on failure, clears it on success.
  async function track(fn) {
    try { const r = await fn(); setInfo({ last_error: '' }); return r; }
    catch (e) { setInfo({ last_error: e.message }); throw e; }
  }

  /* ----------------------------------------------------------------- GitHub */
  function httpError(status, msg) {
    if (status === 401) return fail('GitHub rejected the token (401). It is wrong or expired — paste a new token.', { status });
    if (status === 403) return fail(/rate limit/i.test(msg)
      ? 'GitHub rate limit reached (403). Try again in a few minutes.'
      : 'GitHub refused access (403). The token needs Contents: Read and write on this repo.', { status });
    if (status === 404) return fail('Repo or branch not found, or the token has no access to it. Check owner, repo and branch.', { status });
    if (status === 409 || status === 422) return fail('The file on GitHub changed while saving. Try again.', { status, code: 'conflict' });
    return fail(`GitHub error ${status}${msg ? ': ' + msg : ''}`, { status });
  }

  // path '' = the repo itself. GET of a missing file → null (first upload).
  async function gh(method, path, { raw = false, body } = {}) {
    const s = settings(), token = getToken();
    if (!s.gh_owner || !s.gh_repo || !token) throw fail('GitHub sync is not set up — fill in owner, repo and token first.', { code: 'not_configured' });
    if (!online()) throw fail('Offline — connect to the internet and try again.', { code: 'offline' });
    const branch = s.gh_branch || 'main';
    let url = `https://api.github.com/repos/${encodeURIComponent(s.gh_owner)}/${encodeURIComponent(s.gh_repo)}`;
    if (path) url += `/contents/${path}` + (method === 'GET' ? `?ref=${encodeURIComponent(branch)}` : '');
    const headers = {
      Authorization: `Bearer ${token}`,
      Accept: raw ? 'application/vnd.github.raw' : 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    };
    if (body) headers['Content-Type'] = 'application/json';
    let res;
    try {
      res = await fetch(url, { method, headers, cache: 'no-store', body: body ? JSON.stringify(body) : undefined });
    } catch {
      throw fail('Offline or GitHub unreachable — check the internet connection and try again.', { code: 'offline' });
    }
    if (res.ok) return raw ? res.text() : res.json();
    if (res.status === 404 && method === 'GET' && path) return null;
    let msg = '';
    try { msg = (await res.json()).message || ''; } catch { /* no JSON body */ }
    throw httpError(res.status, msg);
  }

  async function getFile(path) { // → null | {sha, text}
    const j = await gh('GET', path);
    if (!j) return null;
    // Files over 1 MB come back without inline content; fetch those raw.
    const text = j.content ? fromB64(j.content) : await gh('GET', path, { raw: true });
    return { sha: j.sha, text };
  }

  function putFile(path, text, sha, message) {
    const body = { message, content: toB64(text), branch: settings().gh_branch || 'main' };
    if (sha) body.sha = sha;
    return gh('PUT', path, { body });
  }

  function parseRemote(text) {
    let obj;
    try { obj = JSON.parse(text); } catch { throw fail('The data file on GitHub is not valid JSON.'); }
    if (!obj || typeof obj !== 'object' || !obj.meta) throw fail('The data file on GitHub is not Prestige Bikes Head Office data.');
    return obj;
  }

  const devShort = () => String(Store.state.meta.device_id || '').slice(0, 8);

  /* ------------------------------------------------------------- public API */
  async function upload() {
    return track(async () => {
      for (let attempt = 0; ; attempt++) {
        const remote = await getFile(DATA);
        if (remote) {
          const rrev = parseRemote(remote.text).meta.rev || 0;
          if (rrev > (Store.state.meta.remote_rev || 0)) {
            setInfo({ remote_newer: true });
            throw fail('Another phone uploaded newer data — Download first.', { code: 'remote_newer' });
          }
        }
        // The uploaded copy already carries the rev this phone will have after the bookkeeping tx below.
        const exp = Store.exportData(), next = exp.meta.rev + 1;
        Object.assign(exp.meta, { rev: next, synced_rev: next, remote_rev: next });
        try {
          await putFile(DATA, JSON.stringify(exp), remote && remote.sha, `Sync rev ${next} from phone ${devShort()}`);
        } catch (e) {
          if (e.code === 'conflict' && attempt === 0) continue; // re-fetch and re-apply the newer-remote rule
          throw e;
        }
        await Store.tx(d => { d.meta.synced_rev = next; d.meta.remote_rev = next; });
        setInfo({ last_sync_at: localIso(), remote_newer: false });
        return { ok: true, rev: next };
      }
    });
  }

  async function download({ force = false } = {}) {
    const m = Store.state.meta;
    if (!force && m.rev > m.synced_rev) {
      const n = m.rev - m.synced_rev;
      return { needsConfirm: true, message: `This phone has ${n} change${n === 1 ? '' : 's'} that were never uploaded. Downloading replaces them with the GitHub copy (a snapshot is saved first).` };
    }
    return track(async () => {
      const text = await gh('GET', DATA, { raw: true });
      if (text == null) throw fail('Nothing on GitHub yet — upload from the phone that has the data first.');
      const obj = parseRemote(text);
      await snap('before-download');
      const rev = obj.meta.rev || 0;
      obj.meta = { ...obj.meta, synced_rev: rev, remote_rev: rev, last_auto_backup: Store.state.meta.last_auto_backup || '' };
      await Store.importData(obj, { keepDevice: true });
      setInfo({ last_sync_at: localIso(), remote_newer: false });
      return { ok: true, rev };
    });
  }

  // Background check for the "Remote is newer" badge.
  async function checkRemote() {
    return track(async () => {
      const remote = await getFile(DATA);
      const newer = !!remote && (parseRemote(remote.text).meta.rev || 0) > (Store.state.meta.remote_rev || 0);
      setInfo({ remote_newer: newer });
      return { exists: !!remote, remote_newer: newer };
    });
  }

  async function testConnection() {
    return track(async () => {
      const repo = await gh('GET', '');
      const f = await getFile(TEST_FILE); // read check
      await putFile(TEST_FILE, `Connection test from phone ${devShort()} at ${localIso()}\n`, f && f.sha, 'Connection test'); // write check
      const isPublic = repo && repo.private === false;
      return {
        ok: true, private: !isPublic,
        message: isPublic ? 'Connected, but this repo is PUBLIC — make it Private now: it holds customer data.'
                          : 'Connected — this phone can read and write the repo.',
      };
    });
  }

  let autoRunning = null; // start + visibilitychange can fire together
  function autoDaily() {
    if (!autoRunning) autoRunning = runAuto().finally(() => { autoRunning = null; });
    return autoRunning;
  }
  async function runAuto() {
    const last = Store.state.meta.last_auto_backup;
    if (last && Date.now() - new Date(last).getTime() < AUTO_MS) return { ran: false };
    await snap('auto');
    const now = new Date();
    await metaTx(d => { d.meta.last_auto_backup = localIso(now); });
    if (!configured() || !online()) return { ran: true, uploaded: false };
    const path = `backups/${localIso(now).slice(0, 10)}.json`;
    try {
      const f = await gh('GET', path); // same day → overwrite, needs the sha
      await putFile(path, JSON.stringify(Store.exportData()), f && f.sha, `Daily backup ${path.slice(8, 18)}`);
      setInfo({ last_error: '' });
      return { ran: true, uploaded: true, path };
    } catch (e) {
      setInfo({ last_error: 'Daily backup upload failed: ' + e.message });
      return { ran: true, uploaded: false, error: e.message };
    }
  }

  async function backupNow() {
    await snap('manual');
    const d = localIso();
    const filename = `HO-backup-${d.slice(0, 10)}-${d.slice(11, 13)}${d.slice(14, 16)}.json`;
    return { blob: new Blob([JSON.stringify(Store.exportData())], { type: 'application/json' }), filename };
  }

  // A restore is a local change: keep this phone's sync bookkeeping and put rev above it,
  // so it shows as "not uploaded" and can be uploaded without tripping the newer-remote rule.
  async function restoreObj(obj) {
    if (!obj || typeof obj !== 'object' || !obj.meta) throw fail('This is not a Prestige Bikes Head Office backup file.');
    const cur = Store.state.meta;
    const restored = { ...obj, meta: { ...obj.meta,
      rev: Math.max(obj.meta.rev || 0, cur.rev) + 1, synced_rev: cur.synced_rev, remote_rev: cur.remote_rev,
      last_auto_backup: cur.last_auto_backup || '' } };
    await snap('before-restore');
    await Store.importData(restored, { keepDevice: true });
    return { ok: true };
  }
  async function restoreFromFile(file) {
    let obj;
    try { obj = JSON.parse(await file.text()); } catch { throw fail('This file is not a valid backup (not JSON).'); }
    return restoreObj(obj);
  }
  async function restoreSnapshot(id) {
    const obj = await Store.snapshots.get(id);
    if (!obj) throw fail('That snapshot no longer exists.');
    return restoreObj(obj);
  }

  function status() {
    const m = Store.state.meta, i = info();
    return {
      configured: configured(), online: online(),
      rev: m.rev, synced_rev: m.synced_rev, remote_rev: m.remote_rev, unsynced: m.rev > m.synced_rev,
      last_auto_backup: m.last_auto_backup || '', last_sync_at: i.last_sync_at || '', last_error: i.last_error || '',
      remote_newer: !!i.remote_newer,
    };
  }

  function setToken(t) {
    t = String(t || '').trim();
    if (!t || /\s/.test(t)) throw fail('Paste the GitHub token (one line, no spaces).');
    LS.setItem(TOKEN_KEY, t);
  }
  const hasToken = () => !!getToken();
  function clearToken() { LS.removeItem(TOKEN_KEY); }

  async function saveConfig({ owner, repo, branch }) {
    owner = String(owner || '').trim(); repo = String(repo || '').trim(); branch = String(branch || '').trim() || 'main';
    if (!/^[A-Za-z0-9-]+$/.test(owner)) throw fail('GitHub owner: letters, numbers and - only (your GitHub user name).');
    if (!/^[A-Za-z0-9_.-]+$/.test(repo)) throw fail('Repo: just the name, e.g. prestige-ho-data.');
    if (!/^[^\s~^:?*[\\]+$/.test(branch)) throw fail('Branch name is not valid.');
    await metaTx(d => { Object.assign(d.settings, { gh_owner: owner, gh_repo: repo, gh_branch: branch }); });
  }

  /* -------------------------------------------------------------------- UI */
  const H3 = 'section-label mb-3';
  const TAGS = { auto: 'Daily', manual: 'Manual', 'before-restore': 'Before restore', 'before-download': 'Before download' };

  function ask(title, html, okLabel) {
    if (typeof globalThis.openModal !== 'function') return Promise.resolve(globalThis.confirm ? confirm(title) : false);
    return new Promise(resolve => {
      globalThis.openModal(title, `<div class="text-sm space-y-2">${html}</div>`,
        `<button id="sync-no" class="btn-ghost flex-1 text-sm">Cancel</button>
         <button id="sync-yes" class="btn-primary flex-1 rounded-xl text-sm">${esc(okLabel)}</button>`);
      const done = v => { if (typeof globalThis.closeModal === 'function') closeModal(); resolve(v); };
      document.getElementById('sync-no').onclick = () => done(false);
      document.getElementById('sync-yes').onclick = () => done(true);
      // Backdrop tap, swipe-down and ✕ must answer too, or run() stays busy and the buttons stay greyed out
      const bd = document.getElementById('sync-yes').closest('.modal-backdrop');
      if (bd) {
        bd.onclick = e => { if (e.target === bd) done(false); };
        const x = bd.querySelector('[aria-label="Close"]'); if (x) x.onclick = () => done(false);
      }
    });
  }

  function saveBlob(blob, filename) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }

  function offerBackup({ blob, filename }) {
    const file = new File([blob], filename, { type: 'application/json' });
    const canShare = !!(navigator.canShare && navigator.canShare({ files: [file] }));
    if (typeof globalThis.openModal !== 'function') return saveBlob(blob, filename);
    globalThis.openModal('Backup ready', `<p class="text-sm">${esc(filename)} · ${(blob.size / 1024).toFixed(0)} KB</p>
      <p class="text-[11px] opacity-60 mt-2">Keep it somewhere safe (Google Drive, email to yourself). It holds customer names, phones and NICs.</p>`,
      `<button id="sync-dl" class="btn-ghost flex-1 text-sm">⬇ Download</button>
       ${canShare ? '<button id="sync-share" class="btn-primary flex-1 rounded-xl text-sm">📤 Share</button>' : ''}`);
    document.getElementById('sync-dl').onclick = () => saveBlob(blob, filename);
    if (canShare) document.getElementById('sync-share').onclick = () => { // no await before share: keeps the user gesture
      navigator.share({ files: [file], title: filename }).catch(e => { if (e.name !== 'AbortError') toast(e.message, 'error'); });
    };
  }

  function statusHtml() {
    const s = status(), pills = [];
    if (!s.online) pills.push('<span class="status-pill pill-sold">Offline</span>');
    if (!s.configured) pills.push('<span class="status-pill pill-sold">GitHub not set up</span>');
    if (s.remote_newer) pills.push('<span class="status-pill pill-failed">Remote is newer — download first</span>');
    else if (s.unsynced) pills.push(`<span class="status-pill pill-pending">● ${s.rev - s.synced_rev} change${s.rev - s.synced_rev === 1 ? '' : 's'} not uploaded</span>`);
    else if (s.configured) pills.push('<span class="status-pill pill-passed">All synced</span>');
    return `<div class="flex flex-wrap gap-2 mb-2">${pills.join('')}</div>
      <div class="text-xs space-y-1">
        <div class="flex justify-between gap-3"><span class="opacity-60">Last daily backup</span><span>${esc(when(s.last_auto_backup))}</span></div>
        <div class="flex justify-between gap-3"><span class="opacity-60">Last GitHub sync</span><span>${esc(when(s.last_sync_at))}</span></div>
        <div class="flex justify-between gap-3"><span class="opacity-60">Data version</span><span class="font-mono">rev ${s.rev} · uploaded ${s.synced_rev}</span></div>
      </div>
      ${s.last_error ? `<p class="text-xs text-red-600 mt-2">⚠ ${esc(s.last_error)}</p>` : ''}`;
  }

  async function snapsHtml() {
    const list = await Store.snapshots.list();
    if (!list.length) return '<p class="text-xs opacity-60">No snapshots yet.</p>';
    return list.map(x => `<div class="flex items-center justify-between gap-2 py-2 border-b border-black/5 last:border-0">
        <div class="min-w-0"><p class="text-sm font-semibold">${esc(TAGS[x.tag] || x.tag)}</p>
          <p class="text-[11px] opacity-60">${esc(when(x.created_at))} · rev ${esc(x.rev)}${x.size ? ` · ${Math.max(1, Math.round(x.size / 1024))} KB` : ''}</p></div>
        <button data-act="restore-snap" data-id="${esc(x.id)}" class="btn-ghost text-xs px-3 shrink-0">Restore</button>
      </div>`).join('');
  }

  function renderCard(el) {
    const s = settings();
    el.innerHTML = `
      <div class="surface rounded-2xl p-4 space-y-5">
        <div>
          <h3 class="${H3}">☁️ Backups &amp; Sync</h3>
          <div data-part="status">${statusHtml()}</div>
        </div>

        <div class="space-y-2">
          <p class="field-label">Backup on this phone</p>
          <p class="text-[11px] opacity-60">A snapshot is saved automatically once a day (last 14 kept).</p>
          <div class="grid grid-cols-2 gap-2">
            <button data-act="backup" class="btn-primary rounded-xl text-sm">💾 Back up now</button>
            <button data-act="restore-file" class="btn-ghost text-sm">📂 Restore from file</button>
          </div>
          <input data-part="file" type="file" accept=".json,application/json" class="hidden">
          <details class="mt-1"><summary class="text-xs font-semibold cursor-pointer py-2">Snapshots on this phone</summary>
            <div data-part="snaps"><p class="text-xs opacity-60">Loading…</p></div></details>
        </div>

        <div class="space-y-3">
          <p class="field-label">GitHub sync (one phone at a time)</p>
          <div class="grid grid-cols-2 gap-2">
            <button data-act="upload" class="btn-primary rounded-xl text-sm">⬆ Upload to GitHub</button>
            <button data-act="download" class="btn-ghost text-sm">⬇ Download from GitHub</button>
          </div>
          <p class="text-[11px] opacity-60">Upload when you finish on this phone. On the other phone, Download before you start.</p>
          <details ${s.gh_owner && s.gh_repo && hasToken() ? '' : 'open'}>
            <summary class="text-xs font-semibold cursor-pointer py-2">GitHub setup</summary>
            <div class="space-y-3 mt-2">
              <div><label class="field-label">GitHub user (owner)</label>
                <input data-f="owner" class="input-field" autocapitalize="off" autocomplete="off" spellcheck="false" value="${esc(s.gh_owner)}" placeholder="your-github-name"></div>
              <div><label class="field-label">Private repo name</label>
                <input data-f="repo" class="input-field" autocapitalize="off" autocomplete="off" spellcheck="false" value="${esc(s.gh_repo)}" placeholder="prestige-ho-data"></div>
              <div><label class="field-label">Branch</label>
                <input data-f="branch" class="input-field" autocapitalize="off" autocomplete="off" spellcheck="false" value="${esc(s.gh_branch || 'main')}"></div>
              <div><label class="field-label">Access token</label>
                <input data-f="token" type="password" class="input-field" autocomplete="off" autocapitalize="off" spellcheck="false"
                  placeholder="${hasToken() ? '•••••••• saved on this phone (paste to replace)' : 'github_pat_…'}"></div>
              <div class="grid grid-cols-2 gap-2">
                <button data-act="save-gh" class="btn-primary rounded-xl text-sm">Save</button>
                <button data-act="test" class="btn-ghost text-sm">Test connection</button>
              </div>
              ${hasToken() ? '<button data-act="forget" class="link-btn">Remove the token from this phone</button>' : ''}
              <div class="text-xs space-y-2 opacity-80 pt-1">
                <p class="font-semibold">How to set up (once):</p>
                <ol class="list-decimal pl-5 space-y-1">
                  <li>On github.com create a new <b>PRIVATE</b> repository, e.g. <span class="font-mono">prestige-ho-data</span>.</li>
                  <li>GitHub → Settings → Developer settings → Personal access tokens → <b>Fine-grained tokens</b> → Generate new token.</li>
                  <li>Repository access: <b>Only select repositories</b> → pick that repo only.</li>
                  <li>Permissions → Repository permissions → <b>Contents: Read and write</b>. Generate and copy the token.</li>
                  <li>Paste the token here, fill in your GitHub user and the repo name, tap <b>Save</b>, then <b>Test connection</b>.</li>
                </ol>
                <p>The token stays only on this phone. It is never uploaded and never put in backup files. When it expires, make a new one and paste it here.</p>
                <p class="text-red-600 font-semibold">Privacy: the repo holds customer names, phones and NICs. Keep it Private and never share the token.</p>
              </div>
            </div>
          </details>
        </div>
      </div>`;

    const $ = sel => el.querySelector(sel);
    const paint = async () => {
      if (!el.isConnected && el.ownerDocument) return;
      $('[data-part="status"]').innerHTML = statusHtml();
      try { $('[data-part="snaps"]').innerHTML = await snapsHtml(); }
      catch (e) { $('[data-part="snaps"]').innerHTML = `<p class="text-xs opacity-60">${esc(e.message)}</p>`; }
    };
    const dataChanged = () => { if (typeof globalThis.dispatchEvent === 'function') globalThis.dispatchEvent(new Event('ho:data-replaced')); };
    // UI only: lets the header show a "Syncing" spinner while an upload/download runs
    const syncing = fn => async () => {
      const ev = b => { if (typeof globalThis.dispatchEvent === 'function') globalThis.dispatchEvent(new CustomEvent('ho:sync-busy', { detail: b })); };
      ev(true); let ok = false; try { await fn(); ok = true; } finally { ev(ok ? 'done' : false); }
    };
    let busy = false;
    const run = async fn => {
      if (busy) return;
      busy = true;
      el.querySelectorAll('button').forEach(b => { b.disabled = true; b.classList.add('opacity-60'); });
      try { await fn(); } catch (e) { toast(e.message, 'error'); }
      finally {
        busy = false;
        el.querySelectorAll('button').forEach(b => { b.disabled = false; b.classList.remove('opacity-60'); });
        paint();
      }
    };

    const actions = {
      backup: () => run(async () => offerBackup(await backupNow())),
      'restore-file': () => $('[data-part="file"]').click(),
      'restore-snap': btn => run(async () => {
        const id = Number(btn.dataset.id);
        if (!await ask('Restore snapshot?', '<p>All data on this phone is replaced with this snapshot.</p><p class="text-xs opacity-70">The current data is saved as a snapshot first.</p>', 'Restore')) return;
        await restoreSnapshot(id); toast('Snapshot restored'); dataChanged();
      }),
      'save-gh': () => run(async () => {
        await saveConfig({ owner: $('[data-f="owner"]').value, repo: $('[data-f="repo"]').value, branch: $('[data-f="branch"]').value });
        const t = $('[data-f="token"]').value.trim();
        if (t) { setToken(t); $('[data-f="token"]').value = ''; }
        toast('GitHub settings saved');
        renderCard(el);
      }),
      test: () => run(async () => { const r = await testConnection(); toast(r.message, r.private ? 'success' : 'error'); }),
      forget: () => run(async () => {
        if (!await ask('Remove token?', '<p>Sync stops on this phone until you paste a token again.</p>', 'Remove')) return;
        clearToken(); toast('Token removed from this phone'); renderCard(el);
      }),
      upload: () => run(syncing(async () => { const r = await upload(); toast(`Uploaded to GitHub (rev ${r.rev})`); })),
      download: () => run(async () => {
        const st = status();
        const warn = st.unsynced
          ? `<p class="font-semibold text-red-600">This phone has ${st.rev - st.synced_rev} change(s) that were never uploaded. They will be replaced.</p>`
          : '';
        if (!await ask('Download from GitHub?', `${warn}<p>All data on this phone is replaced with the copy on GitHub.</p><p class="text-xs opacity-70">The current data is saved as a snapshot first.</p>`, 'Download')) return;
        await syncing(async () => { const r = await download({ force: true }); toast(`Downloaded from GitHub (rev ${r.rev})`); dataChanged(); })();
      }),
    };
    el.onclick = e => {
      const btn = e.target.closest && e.target.closest('[data-act]');
      if (btn && el.contains(btn) && actions[btn.dataset.act]) actions[btn.dataset.act](btn);
    };
    $('[data-part="file"]').onchange = e => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (file) run(async () => {
        if (!await ask('Restore from file?', `<p>All data on this phone is replaced with <b>${esc(file.name)}</b>.</p><p class="text-xs opacity-70">The current data is saved as a snapshot first.</p>`, 'Restore')) return;
        await restoreFromFile(file); toast('Backup restored'); dataChanged();
      });
    };

    paint();
    if (configured() && online()) checkRemote().catch(() => {}).then(paint);
  }

  globalThis.Sync = {
    autoDaily, backupNow, restoreFromFile, restoreSnapshot, upload, download, status, testConnection,
    checkRemote, saveConfig, setToken, hasToken, clearToken, renderCard,
  };
})();
