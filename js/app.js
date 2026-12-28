/* Prestige Bikes — Head Office POS — phone app (browser-only PWA).
   Built from the Ehaliyagoda phone app's shell; screens follow the HO PC static/app.js.
   The backend is Server.request (js/server.js) over Store (IndexedDB). */
'use strict';

let darkMode = false;
let inventoryCache = [];
let vendorCache = [];
let customerCache = [];
let deferredInstall = null;
let currentModule = 'dashboard';

const PAY_METHODS = ['Cash', 'Bank Transfer', 'Card', 'Leasing Delivery Order (DO)'];
const GRID = 'grid gap-3 md:grid-cols-2 xl:grid-cols-3 stagger';
const H3 = 'section-label mb-3';

/* Line icons (Lucide-style, ISC) used by the dashboard, tab bar and More menu */

/* Line icons (Lucide-style, ISC) used by the dashboard, tab bar and More menu */
const ICONS = {
  bike:'<circle cx="5.5" cy="17.5" r="3.5"/><circle cx="18.5" cy="17.5" r="3.5"/><path d="M15 6a1 1 0 1 0 0-2 1 1 0 0 0 0 2zm-3 11.5V14l-3-3 4-3 2 3h2"/>',
  check:'<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
  clock:'<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  flag:'<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><path d="M4 22v-7"/>',
  undo:'<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  bank:'<path d="M3 22h18M6 18v-7M10 18v-7M14 18v-7M18 18v-7M12 2l8 5H4z"/>',
  truck:'<path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.62l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/>',
  box:'<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5M12 22V12"/>',
  alert:'<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4M12 17h.01"/>',
  bag:'<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><path d="M3 6h18M16 10a4 4 0 0 1-8 0"/>',
  trend:'<path d="M22 7 13.5 15.5 8.5 10.5 2 17"/><path d="M16 7h6v6"/>',
  card:'<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/>',
  cart:'<circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"/>',
  user:'<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  bookmark:'<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/>',
  file:'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8M10 9H8"/>',
  sliders:'<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  download:'<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  chevron:'<path d="m9 18 6-6-6-6"/>',
  search:'<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  share:'<path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8M16 6l-4-4-4 4M12 2v13"/>',
  refresh:'<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
};
function icon(name, cls='ic'){ return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]||''}</svg>`; }

/* ----------------------------------------------------------------- helpers */
function money(n){ return 'LKR ' + Number(n || 0).toLocaleString('en-LK', {maximumFractionDigits:0}); }
function esc(s){ return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function $(id){ return document.getElementById(id); }
function num(id){ return Math.max(parseFloat($(id)?.value) || 0, 0); }
function reducedMotion(){ return matchMedia('(prefers-reduced-motion: reduce)').matches; }
function buzz(p){ try{ navigator.vibrate && navigator.vibrate(p); }catch(e){} }
/* Animates the first number in el's text from 0, keeping the surrounding text (e.g. "LKR 1,250,000", "3 item(s)") */
function countUp(el, ms=700){
  const t = el.textContent, m = t.match(/\d[\d,]*/);
  if(!m || reducedMotion()) return;
  const to = Number(m[0].replace(/,/g, '')); if(!(to > 0)) return;
  const start = performance.now();
  const step = now => {
    const k = Math.min((now - start) / ms, 1), v = Math.round(to * (1 - Math.pow(1 - k, 3)));
    el.textContent = t.replace(m[0], v.toLocaleString('en-LK'));
    if(k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
const TICK = '<svg class="success-tick" viewBox="0 0 52 52" aria-hidden="true"><circle class="tick-circle" cx="26" cy="26" r="24"/><path class="tick-path" d="M15 27l7 7 15-15"/></svg>';

function showToast(message, type='success'){
  buzz(type === 'error' ? [30, 60, 30] : type === 'success' ? 12 : 20);
  const stack = $('toast-stack');
  const el = document.createElement('div');
  el.className = `toast surface ${type}`;
  el.innerText = message;
  stack.appendChild(el);
  setTimeout(()=>{ el.style.opacity='0'; el.style.transform='translateY(6px)'; el.style.transition='.25s'; setTimeout(()=>el.remove(),250); },
    type === 'success' ? 3400 : 7000);
}

/* Same signature as the PC fetch wrapper; routes are served in-browser by Server.request.
   Document routes resolve to {blob, filename}; everything else to the route's JSON data. */
async function api(url, opts={}){
  const method = opts.method || 'GET';
  const body = typeof opts.body === 'string' ? JSON.parse(opts.body) : opts.body;
  const res = await Server.request(method, url, body);
  if(method !== 'GET') updateBadges();
  if(!res || res.status >= 400){
    const data = (res && res.data) || {};
    const err = new Error(data.error || `Request failed (${res ? res.status : '?'})`);
    err.status = res ? res.status : 0; err.data = data;
    throw err;
  }
  return res.blob ? {blob:res.blob, filename:res.filename} : res.data;
}
function send(url, body, method='POST'){
  return api(url, {method, headers:{'Content-Type':'application/json'}, body:JSON.stringify(body || {})});
}

/* first sheet of an .xlsx as a 2D array (header row included) — what the import routes take as {rows} */
async function readXlsxRows(file){
  const wb = XLSX.read(await file.arrayBuffer());
  return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], {header:1, raw:true, defval:null});
}

/* -------------------------------------------------------------- documents */
function saveBlob(blob, filename){
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60e3);
}
function pdfFile(blob, filename){ return new File([blob], filename, {type: blob.type || 'application/pdf'}); }
function canShareFiles(files){ try { return !!(navigator.canShare && navigator.canShare({files})); } catch(e){ return false; } }
/* phones without an inline PDF viewer (Android) and iOS home-screen apps can't show a blob tab → sheet */
function noPdfTab(){ return navigator.pdfViewerEnabled === false || navigator.standalone === true; }

/* Opens a generated PDF in a new tab. The tab is opened before the await so the tap still counts
   as a user gesture; when that is blocked or useless, an Open / Download / Share sheet is shown. */
async function openDoc(url){
  const w = noPdfTab() ? null : window.open('', '_blank');
  try{
    const d = await api(url);
    const href = URL.createObjectURL(d.blob);
    setTimeout(() => URL.revokeObjectURL(href), 10 * 60e3);
    if(w && !w.closed){ w.location.href = href; return; }
    docSheet(d, href);
  }catch(e){ if(w) w.close(); showToast(e.message, 'error'); }
}
let sheetDoc = null;
function docSheet(d, href){
  sheetDoc = d;
  const share = canShareFiles([pdfFile(d.blob, d.filename)]);
  $('sheet-root').innerHTML = `
    <div class="modal-backdrop" style="z-index:80" onclick="if(event.target===this)closeSheet()">
      <div class="modal-card surface shadow-2xl p-6">
        <div class="flex justify-between items-center mb-4 gap-2">
          <h3 class="font-display text-base font-bold text-[#D31D24] break-all">📄 ${esc(d.filename)}</h3>
          <button onclick="closeSheet()" class="tap px-3 text-sm opacity-60" aria-label="Close">✕</button>
        </div>
        <div class="grid gap-2">
          <a href="${href}" target="_blank" rel="noopener" class="btn-primary rounded-xl text-sm">Open</a>
          <a href="${href}" download="${esc(d.filename)}" class="btn-ghost text-sm">⬇️ Download</a>
          ${share ? `<button onclick="shareSheetDoc()" class="btn-ghost text-sm">📤 Share</button>` : ''}
        </div>
      </div>
    </div>`;
}
function closeSheet(){ fadeOut('sheet-root'); sheetDoc = null; }
function shareSheetDoc(){
  if(!sheetDoc) return;
  navigator.share({files:[pdfFile(sheetDoc.blob, sheetDoc.filename)]})
    .catch(e => { if(e.name !== 'AbortError') showToast(e.message, 'error'); });
}

function emptyState(ic, title, sub){
  return `<div class="empty-state col-span-full"><span class="empty-ic">${icon(ic,'w-7 h-7')}</span><p class="font-bold text-sm">${esc(title)}</p><p class="text-xs opacity-70 mt-1">${esc(sub)}</p></div>`;
}
function skeleton(n=3){ return Array.from({length:n}).map(()=>`<div class="skeleton h-24 w-full"></div>`).join(''); }
function statusPill(s){
  const c = {Available:'pill-available', Reserved:'pill-reserved', Sold:'pill-sold', Returned:'pill-returned',
    Active:'pill-reserved', Completed:'pill-passed', Cancelled:'pill-sold', sent:'pill-passed', shared:'pill-passed', cancelled:'pill-sold', failed:'pill-failed',
    Passed:'pill-passed', Failed:'pill-failed', 'At Branch':'pill-returned', New:'pill-pending', Accepted:'pill-reserved',
    Rejected:'pill-failed', Dispatched:'pill-returned', Received:'pill-passed'}[s] || 'pill-pending';
  return `<span class="status-pill ${c}">${esc(s)}</span>`;
}
function row(label, value){ return `<div class="flex justify-between gap-3"><span class="opacity-60">${label}</span><span class="text-right">${value}</span></div>`; }
function payOptions(sel){ return PAY_METHODS.map(p=>`<option ${p===sel?'selected':''}>${p}</option>`).join(''); }
function fail(boxId){ return e => { const b = $(boxId); if(b) b.innerHTML = `<p class="text-xs opacity-60 col-span-full">${esc(e.message)}</p>`; }; }

/* ------------------------------------------------------------------ modals */
function openModal(title, bodyHtml, footerHtml){
  $('modal-root').innerHTML = `
    <div class="modal-backdrop" onclick="if(event.target===this)closeModal()">
      <div class="modal-card surface shadow-2xl p-6">
        <div class="flex justify-between items-center mb-4">
          <h3 class="text-lg font-bold">${esc(title)}</h3>
          <button onclick="closeModal()" class="tap px-3 text-sm opacity-60 hover:opacity-100" aria-label="Close">✕</button>
        </div>
        <div>${bodyHtml}</div>
        ${footerHtml ? `<div class="modal-foot">${footerHtml}</div>` : ''}
      </div>
    </div>`;
}
/* Removes only the element that is closing, so a modal opened right after (closeModal(); openModal(...)) survives */
function fadeOut(root){
  const el = $(root).firstElementChild; if(!el) return;
  el.classList.add('closing');
  setTimeout(() => el.remove(), reducedMotion() ? 0 : 200);
}
function closeModal(){ fadeOut('modal-root'); }

/* Swipe down on a popup card to close it; the backdrop click handler does the actual close */
let swipe = null;
document.addEventListener('touchstart', e => {
  const card = e.target.closest('.modal-card');
  if(!card || card.parentElement.classList.contains('closing') || card.scrollTop > 0 || e.target.closest('input,textarea,select,[contenteditable]')) return;
  swipe = {card, y0: e.touches[0].clientY, dy: 0, t0: Date.now()};
}, {passive:true});
document.addEventListener('touchmove', e => {
  if(!swipe) return;
  swipe.dy = Math.max(0, e.touches[0].clientY - swipe.y0);
  if(swipe.dy > 0 && swipe.card.scrollTop <= 0){
    swipe.card.classList.add('dragging');
    swipe.card.style.transform = `translateY(${swipe.dy}px)`;
  }
}, {passive:true});
function endSwipe(){
  if(!swipe) return;
  const {card, dy, t0} = swipe; swipe = null;
  if(dy > 110 || (dy > 40 && dy / (Date.now() - t0) > 0.6)) return card.parentElement.click();
  card.style.transition = 'transform .2s ease'; card.style.transform = '';
  setTimeout(() => { card.style.transition = ''; }, 200);
}
document.addEventListener('touchend', endSwipe, {passive:true});
document.addEventListener('touchcancel', endSwipe, {passive:true});

/* ----------------------------------------------------------- theme + PWA */
function applyDark(){
  darkMode = !darkMode;
  document.body.classList.toggle('dark-mode', darkMode);
  $('dark-switch').checked = darkMode;   // also set on boot, when the saved theme is restored
  document.querySelector('meta[name="theme-color"]').content = darkMode ? '#0d0f14' : '#f3f4f7';
  try { localStorage.setItem('pb-dark', darkMode ? '1' : '0'); } catch(e){}
}
/* Tap passes the event so the circle reveal starts at the button; boot calls it with no event and stays instant */
function toggleDark(e){
  if(!document.startViewTransition || reducedMotion() || !e) return applyDark();
  const r = (e.currentTarget.closest('.theme-switch') || e.currentTarget).getBoundingClientRect(), html = document.documentElement;   // the checkbox itself is hidden
  html.style.setProperty('--vt-x', `${r.left + r.width / 2}px`); html.style.setProperty('--vt-y', `${r.top + r.height / 2}px`);
  html.classList.add('vt-theme');
  document.startViewTransition(applyDark).finished.finally(() => html.classList.remove('vt-theme'));
}
function installApp(){
  if(!deferredInstall) return showToast('App is already installed or not installable here.', 'error');
  deferredInstall.prompt();
  deferredInstall.userChoice.finally(()=>{ deferredInstall=null; $('install-btn').classList.add('hidden'); });
}
window.addEventListener('beforeinstallprompt', (e)=>{ e.preventDefault(); deferredInstall=e; $('install-btn').classList.remove('hidden'); });

/* ------------------------------------------------------------ data loaders */
async function refreshVendors(){ vendorCache = await api('/api/vendors'); return vendorCache; }
async function refreshCustomers(){ customerCache = await api('/api/customers'); return customerCache; }
async function refreshInventory(){ inventoryCache = await api('/api/inventory'); return inventoryCache; }
function bikeById(id){ return inventoryCache.find(i => i.id == id); }

/* ---------------------------------------------------------------- ROUTER */
const MODULES = {
  dashboard:   ['Dashboard', 'Recent Sales', moduleDashboard],
  inventory:   ['Stock', 'Inventory Ledger', moduleInventory],
  sales:       ['Sell', 'New Invoice', moduleSales],
  docs:        ['Documents', 'Legal Print Deck · Share', moduleDocs],
  reservations:['Reservations', 'Advance Bookings', moduleReservations],
  branch:      ['Branch', 'Ehaliyagoda · Orders · Stock · Account', moduleBranch],
  leasing:     ['Leasing', 'Proforma Leasing Invoice', moduleLeasing],
  purchase:    ['Purchase', 'Add Bikes · Excel Import', modulePurchase],
  vendors:     ['Vendors', 'Vendor Directory', moduleVendors],
  customers:   ['Customers', 'Customer Directory', moduleCustomers],
  summary:     ['Summary', 'Purchases · Sales · Reservations', moduleSummary],
  settings:    ['Settings', 'Share · PIN · Backups & Sync', moduleSettings],
};
const TAB_MODULES = ['dashboard', 'inventory', 'sales', 'docs'];

function setActiveNav(type){
  document.querySelectorAll('[data-nav]').forEach(n => n.classList.toggle('active',
    n.dataset.nav === type || (n.dataset.nav === 'more' && !TAB_MODULES.includes(type))));
}
function openFeature(type){
  if(!MODULES[type]) type = 'dashboard';
  currentModule = type;
  setActiveNav(type);
  const [h, t, fn] = MODULES[type];
  $('page-heading').innerText = h; $('module-title').innerText = t;
  $('stat-cards').classList.toggle('hidden', type !== 'dashboard');
  $('module-content').innerHTML = '';
  fn($('module-content'));
  window.scrollTo(0, 0);
}
/* Nav taps only: openFeature itself stays synchronous because callers read the new DOM right after it */
function navTo(type){
  if(type === 'sales') buzz(10);
  if(reducedMotion()) return openFeature(type);
  if(document.startViewTransition) return document.startViewTransition(() => openFeature(type));
  openFeature(type);
  const m = document.querySelector('main'); m.classList.remove('page-in'); void m.offsetWidth; m.classList.add('page-in');
}
function openMoreSheet(){
  const nNew = ((window.Store && Store.state && Store.state.branch_orders) || []).filter(o => o.status === 'New').length;
  const items = [['reservations','bookmark','Reservations'],['branch','box',`Branch${nNew ? ` (${nNew} new)` : ''}`],['leasing','bank','Leasing Invoice'],['purchase','cart','Purchase'],
    ['vendors','truck','Vendors'],['customers','user','Customers'],['summary','file','Summary'],['settings','sliders','Settings']];
  const tile = (go, ic, label) => `<button onclick="closeModal();${go}" class="surface rounded-2xl p-3 flex flex-col items-start gap-3 text-left font-semibold text-sm" style="min-height:92px">
      <span class="icon-tile" style="background:var(--accent);color:var(--brand)">${icon(ic)}</span>${label}</button>`;
  openModal('More', `<div class="grid grid-cols-2 gap-2.5">
    ${items.map(([k,i,l]) => tile(`navTo('${k}')`, i, l)).join('')}
    ${deferredInstall ? tile('installApp()', 'download', 'Install App') : ''}
  </div>`);
}

/* -------------------------------------------------------------- Dashboard */
function loadStats(){
  api('/api/dashboard/stats').then(s=>{
    const tiles = [
      {label:'Total fleet', value:s.total ?? 0, accent:'var(--brand)', ic:'bike'},
      {label:'Available', value:s.available ?? 0, accent:'var(--success)', ic:'check'},
      {label:'Reserved', value:s.reserved ?? 0, accent:'var(--warning)', ic:'clock'},
      {label:'Sold', value:s.sold ?? 0, accent:'var(--muted-fg)', ic:'flag'},
    ];
    $('stat-cards').innerHTML = `
      <div class="card-dark rounded-3xl p-5 col-span-full">
        <p class="flex items-center gap-1.5 text-xs font-medium opacity-70">${icon('trend','w-4 h-4')} Total sales revenue</p>
        <p class="count text-[1.9rem] leading-tight font-extrabold tracking-tight mt-1 break-words">${money(s.revenue)}</p>
        <p class="text-xs opacity-60 mt-1">${s.sold ?? 0} bike(s) sold</p>
      </div>
      <div class="col-span-full grid grid-cols-4 gap-2">
        ${tiles.map(c => `<div class="surface rounded-2xl py-3 px-1 text-center">
          <span class="mx-auto block w-5 h-5" style="color:${c.accent}">${icon(c.ic,'w-5 h-5')}</span>
          <p class="count text-xl font-extrabold leading-tight mt-1">${esc(c.value)}</p>
          <p class="text-[10px] text-muted font-medium leading-tight">${c.label}</p></div>`).join('')}
      </div>
      <div class="col-span-full grid grid-cols-2 gap-2">
        <button onclick="navTo('branch')" class="surface rounded-2xl p-3 text-left">
          <p class="flex items-center gap-1.5 text-[11px] text-muted font-medium">${icon('box','w-4 h-4')} At branch</p>
          <p class="count text-xl font-extrabold leading-tight mt-1">${esc(s.at_branch ?? 0)}</p></button>
        <button onclick="navTo('branch')" class="surface rounded-2xl p-3 text-left">
          <p class="flex items-center gap-1.5 text-[11px] text-muted font-medium">${icon('bank','w-4 h-4')} Branch owes HO</p>
          <p class="count text-base font-extrabold leading-tight mt-1 break-words">${money(s.branch_owes)}</p></button>
      </div>`;
    $('stat-cards').querySelectorAll('.count').forEach(el => countUp(el));
  }).catch(()=>{ $('stat-cards').innerHTML = `<div class="col-span-full text-xs opacity-50">Unable to load showroom figures.</div>`; });
}


function moduleDashboard(content){
  loadStats();
  content.innerHTML = `<div id="recent-list" class="${GRID}">${skeleton()}</div>`;
  api('/api/dashboard/recent').then(data=>{
    $('recent-list').innerHTML = data.length ? data.map(o => `
      <button class="surface rounded-2xl p-3 flex items-center gap-3 w-full text-left" onclick="openFeature('docs')">
        <span class="icon-tile" style="background:var(--accent);color:var(--brand)">${icon('bike')}</span>
        <span class="min-w-0 flex-1"><span class="block font-semibold truncate">${esc(o.customer_name)}</span>
          <span class="block text-xs text-muted truncate">${esc(o.vehicle)} · ${esc(o.date_issued)}</span></span>
        <span class="text-right shrink-0"><span class="block text-sm font-bold">${money(o.grand_total ?? o.net_amount)}</span>
          <span class="block text-[10px] text-muted font-mono">${esc(o.invoice_no)}</span></span>
      </button>`).join('') : emptyState('file','No sales yet','Sales will appear here.');
  }).catch(fail('recent-list'));
}

/* ------------------------------------------------------------------ Stock */
let invFilter = '';
function moduleInventory(content){
  content.innerHTML = `
    <div class="flex gap-2 mb-3">
      <input id="inv-search" type="search" oninput="renderInventory()" placeholder="Search brand, model, chassis or engine no…" class="input-field flex-1"/>
      <button onclick="bikeForm(0)" class="btn-primary px-4 rounded-xl text-sm shrink-0">➕ Add</button>
    </div>
    <div id="inv-chips" class="flex gap-2 overflow-x-auto pb-2 mb-3"></div>
    <div id="inv-list" class="${GRID}">${skeleton()}</div>`;
  Promise.all([refreshInventory(), refreshVendors()]).then(renderInventory).catch(fail('inv-list'));
}
function setInvFilter(f){ invFilter = f; renderInventory(); }
function renderInventory(){
  const list = $('inv-list'); if(!list) return;
  const q = ($('inv-search')?.value || '').toLowerCase().trim();
  const count = s => inventoryCache.filter(i => !s || i.status === s).length;
  $('inv-chips').innerHTML = ['','Available','Reserved','At Branch','Sold'].map(s =>
    `<button onclick="setInvFilter('${s}')" class="chip ${invFilter===s?'active':''}">${s||'All'} · ${count(s)}</button>`).join('');
  const rows = inventoryCache.filter(i => (!invFilter || i.status === invFilter) &&
    (!q || `${i.brand} ${i.model} ${i.chassis_no} ${i.engine_no}`.toLowerCase().includes(q)));
  if(!rows.length){ list.innerHTML = emptyState('bike','No matching vehicles','Add a vehicle or import a purchase order.'); return; }
  list.innerHTML = rows.map(i => `
    <div class="surface rounded-2xl p-4">
      <div class="flex justify-between items-start gap-2">
        <div class="min-w-0"><p class="font-bold">${esc(i.brand)} ${esc(i.model)}</p><p class="text-[11px] opacity-60">${esc(i.year)} · ${esc(i.color) || '—'} · ${esc(i.vendor || 'No vendor')}</p></div>
        ${statusPill(i.status)}
      </div>
      <div class="flex flex-wrap gap-1.5 my-3"><span class="vin-plate">${esc(i.chassis_no)}</span><span class="vin-plate">${esc(i.engine_no)}</span></div>
      <div class="text-xs space-y-1">
        ${row('Price', `<b class="font-mono">${i.sales_price ? money(i.sales_price) : '—'}</b>`)}
        ${row('Cost', `<span class="font-mono">${money(i.cost_price)}</span>`)}
        ${row('PDI', statusPill(i.pdi_status))}
        ${i.held_for ? row('Held', `<span class="font-mono">${esc(i.held_for)}</span>`) : ''}
        ${i.status === 'At Branch' && i.branch_dn ? row('Dispatch', `<span class="font-mono">${esc(i.branch_dn)}</span>`) : ''}
        ${i.status === 'Available' && i.returned_from_branch ? row('Returned from branch', `<span class="font-mono">${esc(i.returned_from_branch)}</span>`) : ''}
      </div>
      <div class="grid grid-cols-2 gap-2 mt-3">
        <button onclick="bikeForm(${i.id})" class="btn-ghost text-xs">Edit</button>
        <button onclick="openDoc('/api/documents/pdi/${i.id}')" class="btn-ghost text-xs">🔧 PDI</button>
      </div>
    </div>`).join('');
}

function bikeForm(id){
  const b = id ? bikeById(id) : {};
  if(!b) return;
  const vopts = `<option value="">— No vendor —</option>` + vendorCache.map(v=>`<option value="${v.id}" ${b.vendor_id===v.id?'selected':''}>${esc(v.name)}</option>`).join('');
  const pdi = ['Pending','Passed','Failed'].map(s=>`<option ${b.pdi_status===s?'selected':''}>${s}</option>`).join('');
  openModal(id ? 'Edit Vehicle' : 'Add Vehicle', `
    <div class="grid grid-cols-2 gap-3">
      <div><label class="field-label">Brand *</label><input id="f-brand" class="input-field" value="${esc(b.brand||'')}"></div>
      <div><label class="field-label">Model *</label><input id="f-model" class="input-field" value="${esc(b.model||'')}"></div>
      <div><label class="field-label">Year *</label><input id="f-year" type="number" inputmode="numeric" class="input-field" value="${esc(b.year||new Date().getFullYear())}"></div>
      <div><label class="field-label">Color</label><input id="f-color" class="input-field" value="${esc(b.color||'')}"></div>
      <div class="col-span-2"><label class="field-label">Chassis No *</label><input id="f-chassis" class="input-field" value="${esc(b.chassis_no||'')}"></div>
      <div class="col-span-2"><label class="field-label">Engine No *</label><input id="f-engine" class="input-field" value="${esc(b.engine_no||'')}"></div>
      <div><label class="field-label">Cost Price (LKR)</label><input id="f-cost" type="number" inputmode="decimal" class="input-field" value="${esc(b.cost_price||0)}"></div>
      <div><label class="field-label">Sales Price (LKR)</label><input id="f-sales" type="number" inputmode="decimal" class="input-field" value="${esc(b.sales_price||0)}"></div>
      <div class="col-span-2"><label class="field-label">Vendor</label><select id="f-vendor" class="input-field">${vopts}</select></div>
      <div><label class="field-label">PDI Status</label><select id="f-pdi" class="input-field">${pdi}</select></div>
      <div><label class="field-label">Odometer (km)</label><input id="f-odo" type="number" inputmode="numeric" class="input-field" value="${esc(b.odometer||0)}"></div>
      <div><label class="field-label">Import Batch Ref</label><input id="f-batch" class="input-field" value="${esc(b.import_batch_ref||'')}"></div>
      <div><label class="field-label">PDI Job Card No</label><input id="f-job" class="input-field" value="${esc(b.pdi_job_card_no||'')}"></div>
    </div>`,
    `<button onclick="closeModal()" class="btn-ghost px-4 text-sm">Cancel</button>
     <button onclick="saveBike(${id||0})" class="btn-primary px-5 rounded-xl text-sm">Save</button>`);
}
async function saveBike(id){
  const payload = {
    brand:$('f-brand').value, model:$('f-model').value, year:$('f-year').value,
    color:$('f-color').value, chassis_no:$('f-chassis').value, engine_no:$('f-engine').value,
    cost_price:$('f-cost').value, sales_price:$('f-sales').value, odometer:$('f-odo').value,
    vendor_id:$('f-vendor').value || null, pdi_status:$('f-pdi').value,
    import_batch_ref:$('f-batch').value, pdi_job_card_no:$('f-job').value,
  };
  try{
    const data = id ? await send(`/api/inventory/${id}`, payload, 'PUT') : await send('/api/inventory', payload);
    showToast(data.message); closeModal(); await refreshInventory(); renderInventory();
  }catch(e){ showToast(e.message, 'error'); }
}

/* --------------------------------------------- Sell / Reserve shared form */
function bikeOptions(){
  const a = inventoryCache.filter(i => i.status === 'Available');
  return a.length ? a.map(i=>`<option value="${i.id}">${esc(i.brand)} ${esc(i.model)} — ${esc(i.chassis_no)}</option>`).join('')
    : '<option value="">No available stock</option>';
}
function custOptions(sel){
  return customerCache.length
    ? '<option value="">— Select customer —</option>' + customerCache.map(c=>`<option value="${c.id}" ${c.id==sel?'selected':''}>${esc(c.name)} (${c.is_reseller?'Reseller':'Retail'})</option>`).join('')
    : '<option value="">No customers — tap ＋ New</option>';
}
/* The price is the bike's sales price (the HO PC does not take a price at the till) */
function dealForm(p, extraHtml, submitLabel, submitFn){
  return `
    <div class="space-y-4">
      <div><label class="field-label">Vehicle</label><select id="${p}-bike" onchange="bikeChanged('${p}')" class="input-field"><option>Loading…</option></select>
        <div id="${p}-bike-info" class="text-[11px] opacity-60 mt-1.5"></div></div>
      <div><label class="field-label">Customer</label>
        <div class="flex gap-2"><select id="${p}-cust" class="input-field"></select>
          <button onclick="customerForm(0)" class="btn-ghost px-3 shrink-0 text-sm">＋ New</button></div></div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="field-label">Price (LKR)</label><input id="${p}-price" type="number" class="input-field" readonly></div>
        <div><label class="field-label">Discount (LKR)</label><input id="${p}-disc" type="number" inputmode="decimal" value="0" class="input-field" oninput="dealCalc('${p}')"></div>
      </div>
      ${extraHtml}
      <div id="${p}-summary" class="surface rounded-2xl p-4 text-sm space-y-1.5"></div>
      <button id="${p}-submit" onclick="${submitFn}()" class="btn-primary w-full rounded-xl py-3 uppercase tracking-wider text-sm">${submitLabel}</button>
    </div>`;
}
function fillDeal(p){
  return Promise.all([refreshInventory(), refreshCustomers()]).then(()=>{
    if(!$(`${p}-bike`)) return;
    $(`${p}-bike`).innerHTML = bikeOptions();
    $(`${p}-cust`).innerHTML = custOptions();
    bikeChanged(p);
  }).catch(e => showToast(e.message, 'error'));
}
function bikeChanged(p){
  const b = bikeById($(`${p}-bike`).value);
  $(`${p}-price`).value = b ? b.sales_price : '';
  $(`${p}-bike-info`).innerText = b ? `${b.year} · ${b.color || '—'} · Engine ${b.engine_no} · PDI ${b.pdi_status}` : '';
  if(p === 'sale' && b && $('sale-odo')) $('sale-odo').value = b.odometer || 0;
  dealCalc(p);
}
function dealCalc(p){
  const sum = $(`${p}-summary`); if(!sum) return;
  const b = bikeById($(`${p}-bike`).value);
  if(!b){ sum.innerHTML = '<p class="opacity-50 text-center">Select a vehicle.</p>'; $(`${p}-submit`).disabled = true; return; }
  const price = num(`${p}-price`), disc = num(`${p}-disc`), net = price - disc;
  let html = row('Price', `<span class="font-mono">${money(price)}</span>`) + row('Discount', `<span class="font-mono">- ${money(disc)}</span>`) +
    `<div class="flex justify-between items-center pt-2 border-t border-black/10"><span class="font-bold text-[#D31D24]">NET</span><span class="font-display font-bold text-lg text-[#D31D24]">${money(net)}</span></div>`;
  if(p === 'res'){
    const adv = num('res-adv');
    html += row('Advance', `<span class="font-mono text-green-600">- ${money(adv)}</span>`) +
      row('<b>Balance due</b>', `<b class="font-mono" style="color:#2563eb">${money(Math.max(net - adv, 0))}</b>`);
  }
  const bad = disc > price ? 'Discount cannot exceed the sales price.' : '';
  if(bad) html += `<p class="below-cost pt-1">${bad}</p>`;
  sum.innerHTML = html;
  $(`${p}-submit`).disabled = !!bad;
}

/* ------------------------------------------------------------------- Sell */
function moduleSales(content){
  content.innerHTML = '<div id="sell-body" class="max-w-xl"></div>';
  $('sell-body').innerHTML = dealForm('sale', `
    <div class="grid grid-cols-2 gap-3">
      <div><label class="field-label">Payment</label><select id="sale-pay" class="input-field">${payOptions()}</select></div>
      <div><label class="field-label">Odometer at delivery (km)</label><input id="sale-odo" type="number" inputmode="numeric" value="0" class="input-field"></div>
    </div>`, 'Issue Invoice', 'processSale');
  fillDeal('sale');
}
async function processSale(){
  const bike = $('sale-bike').value, cust = $('sale-cust').value;
  if(!bike || !cust) return showToast('Select a vehicle and a customer.', 'error');
  const btn = $('sale-submit'); btn.disabled = true;
  try{
    const data = await send('/api/sales/create', {inventory_id:bike, customer_id:cust,
      discount:$('sale-disc').value || 0, odometer:$('sale-odo').value || 0, payment_method:$('sale-pay').value});
    showToast(data.message);
    saleDoneModal(data.order_id, data.invoice_no, 'sales');
  }catch(e){ showToast(e.message, 'error'); btn.disabled = false; }
}
function saleDoneModal(oid, invoiceNo, back){
  openModal('Invoice issued', `${TICK}<p class="text-sm text-center">Invoice <b class="font-mono">${esc(invoiceNo)}</b> issued. Print the documents or share them with the customer.</p>`,
    `<button onclick="openDoc('/api/documents/invoice/${oid}')" class="btn-primary px-4 rounded-xl text-sm">🧾 Invoice</button>
     <button onclick="openDoc('/api/documents/agreement/${oid}')" class="btn-primary px-4 rounded-xl text-sm">📜 Agreement</button>
     <button onclick="shareOrderForm(${oid})" class="btn-ghost px-4 text-sm">📤 Share</button>
     <button onclick="closeModal();openFeature('${back}')" class="btn-ghost px-4 text-sm">Done</button>`);
}


/* ----------------------------------------------------------- Reservations */
let reservationCache = [];
function moduleReservations(content){
  content.innerHTML = `
    <div class="grid gap-6 lg:grid-cols-2">
      <div>${dealForm('res', `
        <div class="grid grid-cols-2 gap-3">
          <div><label class="field-label">Advance (LKR)</label><input id="res-adv" type="number" inputmode="decimal" value="0" class="input-field" oninput="dealCalc('res')"></div>
          <div><label class="field-label">Advance paid via</label><select id="res-pay" class="input-field">${payOptions()}</select></div>
        </div>
        <div><label class="field-label">Note (optional)</label><input id="res-note" class="input-field" placeholder="e.g. collect by Fri"></div>`,
        'Reserve Bike', 'processReservation')}</div>
      <div><h3 class="${H3}">Reservations</h3><div id="res-list" class="grid gap-3">${skeleton(2)}</div></div>
    </div>`;
  fillDeal('res');
  renderReservationsList('res-list');
}
async function processReservation(){
  const bike = $('res-bike').value, cust = $('res-cust').value;
  if(!bike || !cust) return showToast('Select a bike and a customer.', 'error');
  try{
    const data = await send('/api/reservations/create', {inventory_id:bike, customer_id:cust, discount:$('res-disc').value || 0, advance:num('res-adv'), payment_method:$('res-pay').value, notes:$('res-note').value});
    showToast(data.message);
    const msg = data.invoice_no
      ? `Reservation <b class="font-mono">${esc(data.reservation_no)}</b> is fully paid — Invoice <b class="font-mono">${esc(data.invoice_no)}</b> issued.`
      : `Reservation <b class="font-mono">${esc(data.reservation_no)}</b> created. Add payments over time — the invoice is issued automatically once the balance reaches zero.`;
    openModal('🔖 Reservation created', `<p class="text-sm">${msg}</p>`,
      `<button onclick="openDoc('/api/documents/reservation/${data.reservation_id}')" class="btn-primary px-4 rounded-xl text-sm">🧾 Receipt</button>
       <button onclick="shareResForm(${data.reservation_id})" class="btn-ghost px-4 text-sm">📤 Share</button>
       <button onclick="closeModal();openFeature('reservations')" class="btn-ghost px-4 text-sm">Done</button>`);
  }catch(e){ showToast(e.message, 'error'); }
}
function resCard(r){
  return `
    <div class="surface rounded-2xl p-4">
      <div class="flex justify-between items-start gap-2">
        <div class="min-w-0"><p class="font-mono text-xs font-bold">${esc(r.reservation_no)}</p><p class="font-semibold">${esc(r.customer_name)}</p>
          <p class="text-[11px] opacity-60">${esc(r.vehicle)} · ${esc(r.chassis_no)} · ${esc(r.date_created)}</p></div>
        ${statusPill(r.status)}
      </div>
      <div class="text-xs space-y-1 mt-3">
        ${row('Net', `<span class="font-mono">${money(r.net_amount)}</span>`)}
        ${row('Paid', `<span class="font-mono text-green-600">${money(r.paid_amount)}</span>`)}
        ${row('<b>Balance</b>', `<b class="font-mono" style="color:#2563eb">${money(r.balance_amount)}</b>`)}
        ${r.invoice_no ? row('Invoice', `<span class="font-mono">${esc(r.invoice_no)}</span>`) : ''}
      </div>
      <div class="grid grid-cols-2 gap-2 mt-3">
        <button onclick="openDoc('/api/documents/reservation/${r.id}')" class="btn-ghost text-xs">🧾 Receipt</button>
        <button onclick="shareResForm(${r.id})" class="btn-ghost text-xs" style="color:#16a34a;border-color:rgba(22,163,74,.45)">📤 Share${r.whatsapp_sent ? ' ✓' : ''}</button>
        ${r.status==='Active' ? `<button onclick="paymentForm(${r.id})" class="btn-ghost text-xs">💵 Add payment</button>
          <button onclick="cancelReservation(${r.id})" class="btn-ghost text-xs">Cancel</button>` : ''}
        ${r.sales_order_id ? `<button onclick="openDoc('/api/documents/invoice/${r.sales_order_id}')" class="btn-ghost text-xs">🧾 Invoice</button>` : ''}
      </div>
    </div>`;
}
function renderReservationsList(boxId){
  api('/api/reservations').then(data=>{
    reservationCache = data;
    const box = $(boxId); if(!box) return;
    box.innerHTML = data.length ? data.map(resCard).join('') : emptyState('bookmark','No reservations yet','A cash advance is optional.');
  }).catch(fail(boxId));
}
function paymentForm(id){
  const r = reservationCache.find(x=>x.id===id) || {};
  const ledger = (r.payments||[]).map(p=>`<div class="flex justify-between text-[11px] py-0.5"><span class="opacity-60">${esc(p.date)} · ${esc(p.method)}${p.reference?' · '+esc(p.reference):''}</span><span class="font-mono">${money(p.amount)}</span></div>`).join('') || '<p class="text-[11px] opacity-40">No payments yet.</p>';
  openModal(`Add Payment — ${r.reservation_no || ''}`, `
    <div class="surface rounded-xl p-3 mb-3 text-xs space-y-1">
      ${row('Net', `<span class="font-mono">${money(r.net_amount)}</span>`)}
      ${row('Paid to date', `<span class="font-mono text-green-600">${money(r.paid_amount)}</span>`)}
      ${row('<b style="color:#2563eb">Balance due</b>', `<b class="font-mono" style="color:#2563eb">${money(r.balance_amount)}</b>`)}
    </div>
    <div class="mb-3"><p class="field-label">Payment ledger</p><div class="surface rounded-lg p-2 max-h-32 overflow-y-auto">${ledger}</div></div>
    <div class="grid grid-cols-2 gap-3">
      <div><label class="field-label">Amount (LKR) *</label><input id="pay-amt" type="number" inputmode="decimal" class="input-field" value="${esc(r.balance_amount||0)}"></div>
      <div><label class="field-label">Method</label><select id="pay-method" class="input-field">${payOptions()}</select></div>
    </div>
    <div class="mt-3"><label class="field-label">Reference (optional)</label><input id="pay-ref" class="input-field" placeholder="Receipt / DO no."></div>
    <p class="text-[11px] opacity-50 mt-2">Paying the full balance issues the invoice automatically.</p>`,
    `<button onclick="closeModal()" class="btn-ghost px-4 text-sm">Close</button>
     <button onclick="doAddPayment(${id})" class="btn-primary px-5 rounded-xl text-sm">Record Payment</button>`);
}
async function doAddPayment(id){
  const amount = num('pay-amt');
  if(!(amount > 0)) return showToast('Enter a payment amount.', 'error');
  try{
    const data = await send(`/api/reservations/${id}/payment`, {amount, method:$('pay-method').value, reference:$('pay-ref').value});
    showToast(data.message); closeModal();
    if(data.invoice_no) saleDoneModal(data.order_id, data.invoice_no, currentModule);
    else openFeature(currentModule);
  }catch(e){ showToast(e.message, 'error'); }
}
async function cancelReservation(id){
  const r = reservationCache.find(x=>x.id===id) || {};
  if(!confirm(`Cancel reservation ${r.reservation_no} and release the bike? Recorded payments stay on file.`)) return;
  try{
    showToast((await send(`/api/reservations/${id}/cancel`, {})).message);
    openFeature(currentModule);
  }catch(e){ showToast(e.message, 'error'); }
}

/* ----------------------------------------------------------------- Branch
   HO <-> Ehaliyagoda link (LINK_SPEC.md). Orders arrive and answers leave on Sync. */
let branchTab = 'orders', branchOrders = [];
function moduleBranch(content){
  content.innerHTML = `<div id="br-seg"></div><div id="br-body" class="${GRID}">${skeleton()}</div>`;
  switchBranchTab(branchTab);
}
function switchBranchTab(t){
  branchTab = t;
  $('br-seg').innerHTML = segHtml([['orders','Orders'],['at','At branch'],['acct','Account']], t, 'switchBranchTab');
  $('br-body').innerHTML = skeleton();
  if(t === 'orders') api('/api/branch/orders').then(d => { branchOrders = d; renderBranchOrders(); }).catch(fail('br-body'));
  else api('/api/branch/account').then(a => { if($('br-body')) $('br-body').innerHTML = t === 'at' ? atBranchHtml(a) : branchAccountHtml(a); }).catch(fail('br-body'));
}
function lineHtml(l){
  return l.chassis_no ? `<span class="vin-plate">${esc(l.chassis_no)}</span>`
    : `<span class="chip">${esc(l.brand)} ${esc(l.model)}${l.color ? ' · ' + esc(l.color) : ''} × ${esc(l.qty)}</span>`;
}
function renderBranchOrders(){
  const box = $('br-body'); if(!box) return;
  box.innerHTML = branchOrders.length ? branchOrders.map(o => `
    <div class="surface rounded-2xl p-4">
      <div class="flex justify-between items-start gap-2">
        <div class="min-w-0"><p class="font-mono text-xs font-bold">${esc(o.order_no)}</p>
          <p class="font-semibold">${o.kind === 'customer' ? 'Customer pre-order' : 'Restock'}</p>
          <p class="text-[11px] opacity-60">${esc(o.date)}</p></div>
        ${statusPill(o.status)}
      </div>
      <div class="flex flex-wrap gap-1.5 my-3">${o.lines.map(lineHtml).join('')}</div>
      <div class="text-xs space-y-1">
        ${o.customer ? row('Customer', `${esc(o.customer.name)}${o.customer.phone ? ' · <span class="font-mono">' + esc(o.customer.phone) + '</span>' : ''}`) : ''}
        ${o.advance ? row('Advance', `<span class="font-mono text-green-600">${money(o.advance.amount)}</span> · ${esc(o.advance.method)}`) : ''}
        ${o.notes ? row('Note', esc(o.notes)) : ''}
        ${o.bikes.length ? row('Bikes', `<span class="font-mono">${o.bikes.map(esc).join(', ')}</span>`) : ''}
        ${o.dn_no ? row('Dispatch note', `<span class="font-mono">${esc(o.dn_no)}</span>`) : ''}
        ${o.reason ? row('Reason', esc(o.reason)) : ''}
        ${o.status === 'New' ? o.problems.map(p => `<p class="below-cost">⚠ ${esc(p)}</p>`).join('') : ''}
      </div>
      <div class="grid grid-cols-2 gap-2 mt-3">
        ${o.status === 'New' ? `<button onclick="acceptBranchForm(${o.id})" class="btn-primary rounded-xl text-xs">Accept</button>` : ''}
        ${o.status === 'Accepted' ? `<button onclick="dispatchBranchOrder(${o.id})" class="btn-primary rounded-xl text-xs">🚚 Dispatch</button>` : ''}
        ${['New','Accepted'].includes(o.status) ? `<button onclick="rejectBranchForm(${o.id})" class="btn-ghost text-xs" style="color:#dc2626">Reject</button>` : ''}
        ${o.dispatch_id ? `<button onclick="openDoc('/api/documents/dispatch/${o.dispatch_id}')" class="btn-ghost text-xs col-span-2">📄 Dispatch note</button>` : ''}
      </div>
    </div>`).join('') : emptyState('box','No branch orders yet','Orders from Ehaliyagoda arrive when you tap Sync.');
}
/* Exact bikes are already held; each model line gets one select per unit (same brand + model, colour matches first) */
async function acceptBranchForm(id){
  const o = branchOrders.find(x => x.id === id); if(!o) return;
  try{ await refreshInventory(); }catch(e){ return showToast(e.message, 'error'); }
  const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
  let k = 0;
  const units = o.lines.map(l => {
    if(l.chassis_no) return `<div class="flex justify-between items-center text-xs">${lineHtml(l)}<span class="opacity-60">held</span></div>`;
    const opts = inventoryCache.filter(b => (b.status === 'Available' || b.held_for === o.order_no) && same(b.brand, l.brand) && same(b.model, l.model))
      .sort((a, b) => same(b.color, l.color) - same(a.color, l.color));
    return Array.from({length: Math.max(parseInt(l.qty, 10) || 1, 1)}, (_, u) => `
      <div><label class="field-label">${esc(l.brand)} ${esc(l.model)}${l.color ? ' · ' + esc(l.color) : ''} — unit ${u + 1}</label>
        <select id="acc-${k++}" class="input-field">${opts.length ? opts.map((b, j) => `<option value="${b.id}" ${j === u ? 'selected' : ''}>${esc(b.chassis_no)} · ${esc(b.color) || '—'} · ${money(b.sales_price)}</option>`).join('')
          : '<option value="">No matching bike in stock</option>'}</select></div>`).join('');
  }).join('');
  openModal(`Accept ${o.order_no}`, `<div class="space-y-3">${units}</div>
    <p class="text-[11px] opacity-60 mt-3">The bikes are held for the branch until you dispatch them.</p>`,
    `<button onclick="closeModal()" class="btn-ghost px-4 text-sm">Cancel</button>
     <button onclick="acceptBranchOrder(${id}, ${k})" class="btn-primary px-5 rounded-xl text-sm">Accept</button>`);
}
async function acceptBranchOrder(id, n){
  const bikes = Array.from({length: n}, (_, i) => $(`acc-${i}`).value);
  if(bikes.some(b => !b)) return showToast('Pick a bike for every unit.', 'error');
  if(new Set(bikes).size !== bikes.length) return showToast('The same bike is picked twice.', 'error');
  try{ showToast((await send(`/api/branch/orders/${id}/accept`, {bikes})).message); closeModal(); switchBranchTab('orders'); }
  catch(e){ showToast(e.message, 'error'); }
}
function rejectBranchForm(id){
  const o = branchOrders.find(x => x.id === id) || {};
  openModal(`Reject ${o.order_no || ''}`, `
    <label class="field-label">Reason for the branch *</label><input id="rej-reason" class="input-field" placeholder="e.g. sold already">
    <p class="text-[11px] opacity-60 mt-2">Held bikes go back to Available. The branch sees the reason on Sync.</p>`,
    `<button onclick="closeModal()" class="btn-ghost px-4 text-sm">Cancel</button>
     <button onclick="rejectBranchOrder(${id})" class="btn-primary px-5 rounded-xl text-sm">Reject</button>`);
}
async function rejectBranchOrder(id){
  const reason = $('rej-reason').value.trim();
  if(!reason) return showToast('Give a reason for the branch.', 'error');
  try{ showToast((await send(`/api/branch/orders/${id}/reject`, {reason})).message); closeModal(); switchBranchTab('orders'); }
  catch(e){ showToast(e.message, 'error'); }
}
async function dispatchBranchOrder(id){
  const o = branchOrders.find(x => x.id === id) || {};
  if(!confirm(`Dispatch ${o.bikes.length} bike(s) for ${o.order_no} to the branch? They leave HO stock.`)) return;
  try{
    const d = await send(`/api/branch/orders/${id}/dispatch`, {});
    showToast(d.message);
    openModal('🚚 Dispatched', `${TICK}<p class="text-sm text-center">Dispatch note <b class="font-mono">${esc(d.dn_no)}</b> made. Send the bikes with a printed copy; the branch receives them on Sync.</p>`,
      `<button onclick="openDoc('/api/documents/dispatch/${d.dispatch_id}')" class="btn-primary px-4 rounded-xl text-sm">📄 Dispatch note</button>
       <button onclick="closeModal();switchBranchTab('orders')" class="btn-ghost px-4 text-sm">Done</button>`);
  }catch(e){ showToast(e.message, 'error'); }
}
function atBranchHtml(a){
  if(!a.at_branch.length) return emptyState('box','No bikes at the branch','Dispatched bikes show here.');
  return a.at_branch.map(b => `
    <div class="surface rounded-2xl p-4">
      <div class="flex justify-between items-start gap-2">
        <div class="min-w-0"><p class="font-bold">${esc(b.brand)} ${esc(b.model)}</p><p class="text-[11px] opacity-60">${esc(b.color) || '—'}${b.dn_no ? ' · ' + esc(b.dn_no) : ''}</p></div>
        ${statusPill(b.status)}
      </div>
      <div class="flex flex-wrap gap-1.5 my-3"><span class="vin-plate">${esc(b.chassis_no)}</span></div>
      <div class="text-xs space-y-1">
        ${b.ho_price != null ? row('HO price', `<span class="font-mono">${money(b.ho_price)}</span>`) : ''}
        ${row('Branch price', `<b class="font-mono">${b.sales_price != null ? money(b.sales_price) : '—'}</b>`)}
        ${row('Branch cost', b.cost_price != null ? `<span class="font-mono">${money(b.cost_price)}</span>${b.cost_mode ? ` <span class="opacity-60">(${b.cost_mode === 'fixed' ? money(b.margin) : esc(b.margin) + '%'} margin)</span>` : ''}` : '—')}
      </div>
    </div>`).join('') + `<p class="text-[11px] opacity-50 col-span-full">Branch figures as of ${esc(a.updated_at || 'the last Sync')}.</p>`;
}
function branchAccountHtml(a){
  if(!a.synced) return emptyState('bank','No branch account yet','It arrives when the branch and HO have both synced.');
  const list = (rows, fn, none) => rows.length ? rows.map(fn).join('') : `<p class="text-[11px] opacity-40">${none}</p>`;
  return `
    <div class="card-dark rounded-3xl p-5 col-span-full">
      <p class="text-xs font-medium opacity-70">${esc(a.branch_name)} owes Head Office</p>
      <p class="text-[1.9rem] leading-tight font-extrabold tracking-tight mt-1 break-words">${money(a.owed)}</p>
      <p class="text-xs opacity-60 mt-1">Bikes sold at cost − payments · updated ${esc(a.updated_at || '—')}</p>
    </div>
    <div class="surface rounded-2xl p-4">
      <h3 class="${H3}">Sold at the branch · ${a.sold.length}</h3>
      ${list(a.sold, x => `<div class="flex justify-between gap-2 text-xs py-1.5 border-b border-black/5">
        <span>${esc(x.brand)} ${esc(x.model)} · <span class="font-mono">${esc(x.chassis_no)}</span><br><span class="opacity-60 font-mono">${esc(x.invoice_no)} · ${esc(String(x.date || '').slice(0, 10))}</span></span>
        <span class="font-mono shrink-0 text-right">${money(x.cost)}${x.reg_fee ? `<br><span class="opacity-60">incl. registration ${money(x.reg_fee)}</span>` : ''}</span></div>`, 'No branch sales yet.')}
    </div>
    <div class="surface rounded-2xl p-4">
      <h3 class="${H3}">Payments to HO · ${a.payments.length}</h3>
      ${list(a.payments, x => `<div class="flex justify-between gap-2 text-xs py-1.5 border-b border-black/5">
        <span><span class="font-mono">${esc(x.payment_no)}</span> · ${esc(x.method)}${x.reference ? ' · ' + esc(x.reference) : ''}<br><span class="opacity-60">${esc(String(x.date || '').slice(0, 10))}</span></span>
        <span class="font-mono text-green-600 shrink-0">${money(x.amount)}</span></div>`, 'No payments yet.')}
    </div>
    <p class="text-[11px] opacity-50 col-span-full">Read-only: the branch records sales and payments.</p>`;
}

/* ------------------------------------------- Documents (Legal Print Deck) */
let docOrders = [];
function moduleDocs(content){
  content.innerHTML = `
    <input id="doc-search" type="search" oninput="renderDocs()" placeholder="🔍 Invoice no, customer, model, chassis or engine no…" class="input-field mb-4"/>
    <div id="doc-list" class="${GRID}">${skeleton()}</div>`;
  api('/api/orders').then(d=>{ docOrders = d; renderDocs(); }).catch(fail('doc-list'));
}
function renderDocs(){
  const list = $('doc-list'); if(!list) return;
  const q = ($('doc-search')?.value || '').toLowerCase().trim();
  const rows = docOrders.filter(o => !q ||
    `${o.invoice_no} ${o.customer_name} ${o.vehicle} ${o.chassis_no} ${o.engine_no}`.toLowerCase().includes(q));
  if(!docOrders.length){ list.innerHTML = emptyState('file','No invoices yet','Record a sale to print its documents.'); return; }
  if(!rows.length){ list.innerHTML = emptyState('search','No match',`Nothing matches “${q}”.`); return; }
  list.innerHTML = rows.map(o => `
    <div class="surface rounded-2xl p-4">
      <div class="flex justify-between items-start gap-2">
        <div class="min-w-0">
          <p class="font-mono text-xs font-bold text-[#D31D24]">${esc(o.invoice_no)}</p>
          <p class="font-semibold">${esc(o.customer_name)}</p>
          <p class="text-[11px] opacity-60">${esc(o.vehicle)} · ${esc(o.chassis_no)}</p>
          <p class="text-[11px] opacity-60">${esc(o.date_issued)} · ${money(o.net_amount)} · ${esc(o.payment_method)}</p>
        </div>
        <div class="flex flex-col items-end gap-1 shrink-0">
          <span class="status-pill ${o.is_reseller?'pill-pending':'pill-available'}">${o.is_reseller?'Reseller':'Retail'}</span>
          ${o.whatsapp_sent ? '<span class="status-pill pill-passed">✓ Shared</span>' : ''}
        </div>
      </div>
      <div class="grid grid-cols-3 gap-2 mt-3">
        <button onclick="openDoc('/api/documents/invoice/${o.id}')" class="btn-primary rounded-xl text-xs">🧾 Invoice</button>
        <button onclick="openDoc('/api/documents/agreement/${o.id}')" class="btn-primary rounded-xl text-xs">📜 ${o.is_reseller?'Distribution':'Sale'}</button>
        <button onclick="openDoc('/api/documents/pdi/${o.inventory_id}')" class="btn-ghost text-xs">🔧 PDI</button>
        <button onclick="shareOrderForm(${o.id})" class="btn-ghost text-xs col-span-2" style="color:#16a34a;border-color:rgba(22,163,74,.45)">📤 Share</button>
        <button onclick="shareLog('/api/share/log/order/${o.id}')" class="btn-ghost text-xs">Log</button>
      </div>
    </div>`).join('');
}


async function findOrder(oid){
  if(!docOrders.some(o => o.id === oid)) docOrders = await api('/api/orders');
  const o = docOrders.find(o => o.id === oid);
  if(!o) throw new Error('Sale not found.');
  return o;
}
/* ------------------------------------------------------------------ Share
   Replaces "Send on WhatsApp": the route builds the WhatsApp copies first, then the Share button
   hands the PDFs to the phone's share sheet (→ WhatsApp). Fallback: download + wa.me chat link. */
let shareCtx = null;
async function shareOrderForm(oid){
  try{
    const [o, s] = await Promise.all([findOrder(oid), api('/api/settings')]);
    shareCtx = {kind:'order', id:oid, route:`/api/share/order/${oid}`};
    const c = (await refreshCustomers()).find(x => x.id === o.customer_id) || {};
    shareModal('Share invoice', `${o.invoice_no} · ${o.customer_name} · ${o.vehicle}`, c.phone,
      (s.wa_message || '').split('{vehicle}').join(o.vehicle), true);
  }catch(e){ showToast(e.message, 'error'); }
}
async function shareResForm(rid){
  try{
    const [r, s, custs] = await Promise.all([api(`/api/reservations/${rid}`), api('/api/settings'), refreshCustomers()]);
    const c = custs.find(x => x.id === r.customer_id) || {};
    shareCtx = {kind:'reservation', id:rid, route:`/api/share/reservation/${rid}`};
    shareModal('Share advance receipt', `${r.reservation_no} · ${r.customer_name} · ${r.vehicle}`, c.phone,
      (s.wa_reservation_message || '').split('{vehicle}').join(r.vehicle), false);
  }catch(e){ showToast(e.message, 'error'); }
}
function shareModal(title, sub, phone, msg, docs){
  openModal(title, `
    <p class="text-xs opacity-70 mb-3">${esc(sub)}</p>
    <div class="space-y-3">
      <div><label class="field-label">Customer WhatsApp number</label>
        <div class="flex gap-2"><input id="sh-phone" type="tel" inputmode="tel" class="input-field" value="${esc(phone)}" placeholder="07X XXX XXXX" onchange="prepareShare()">
          <button onclick="copyPhone()" class="btn-ghost px-3 shrink-0 text-sm">📋 Copy</button></div>
        <p class="text-[11px] opacity-70 mt-1">Pick the customer in WhatsApp.</p></div>
      ${docs ? `<div><p class="field-label">Documents</p>
        <label class="check-row"><input type="checkbox" id="sh-invoice" checked onchange="prepareShare()"> Invoice</label>
        <label class="check-row"><input type="checkbox" id="sh-agreement" checked onchange="prepareShare()"> Agreement</label></div>` : ''}
      <div><label class="field-label">Message</label><textarea id="sh-msg" rows="3" class="input-field">${esc(msg)}</textarea></div>
      <div id="sh-status" class="text-xs"></div>
    </div>`,
    `<button onclick="closeModal()" class="btn-ghost px-4 text-sm">Close</button>
     <button id="sh-go" onclick="doShare()" class="btn-primary px-5 rounded-xl text-sm" disabled>Preparing…</button>`);
  prepareShare();
}
async function prepareShare(){
  const c = shareCtx; if(!c || !$('sh-go')) return;
  const documents = c.kind === 'order' ? ['invoice', 'agreement'].filter(d => $('sh-' + d).checked) : ['reservation'];
  const seq = c.seq = (c.seq || 0) + 1, go = $('sh-go'), status = $('sh-status');
  c.ready = null; go.disabled = true; go.style.display = ''; go.innerText = 'Preparing…'; status.innerHTML = '';
  if(!documents.length){ go.innerText = '📤 Share'; status.innerHTML = '<span class="below-cost">Tick at least one document.</span>'; return; }
  try{
    const body = {phone:$('sh-phone').value.trim(), message:$('sh-msg').value};
    if(c.kind === 'order') body.documents = documents;
    const d = await send(c.route, body);
    if(c !== shareCtx || seq !== c.seq || !$('sh-go')) return;   // modal closed or a newer prepare started
    const files = (d.files || []).map(f => pdfFile(f.blob, f.filename));
    c.ready = {...d, raw:d.files || [], files, documents};
    go.disabled = false; go.innerText = '📤 Share';
    if(!canShareFiles(files)){
      go.style.display = 'none';   // inline: .btn-primary's display would beat Tailwind's .hidden
      status.innerHTML = `
        <div class="rounded-xl p-3 border border-[#e8a33d]/40 space-y-2">
          <p class="opacity-80">This browser can't share files. Download the PDF${files.length > 1 ? 's' : ''}, open the chat, then attach ${files.length > 1 ? 'them' : 'it'}.</p>
          <div class="grid grid-cols-2 gap-2">
            <button onclick="downloadShareFiles()" class="btn-ghost text-xs">⬇️ Download PDF${files.length > 1 ? 's' : ''}</button>
            <button onclick="openWaChat()" class="btn-primary rounded-xl text-xs">Open WhatsApp chat</button>
          </div>
        </div>`;
    }
  }catch(e){
    if(c !== shareCtx || seq !== c.seq || !$('sh-go')) return;
    go.innerText = '📤 Share'; status.innerHTML = `<span class="below-cost">${esc(e.message)}</span>`;
  }
}
function doShare(){
  const r = shareCtx && shareCtx.ready; if(!r) return;
  // no await before navigator.share: it must run inside the tap's user gesture
  navigator.share({files:r.files, text:$('sh-msg').value})
    .then(() => logShare('shared'), e => logShare(e && e.name === 'AbortError' ? 'cancelled' : 'failed', e && e.message));
}
function downloadShareFiles(){ (shareCtx && shareCtx.ready ? shareCtx.ready.raw : []).forEach(f => saveBlob(f.blob, f.filename)); }
function openWaChat(){
  const r = shareCtx && shareCtx.ready; if(!r) return;
  window.open(`${String(r.wa_url || 'https://wa.me/').split('?')[0]}?text=${encodeURIComponent($('sh-msg').value)}`, '_blank', 'noopener');
  logShare('shared');
}
function copyPhone(){
  const el = $('sh-phone'), v = el.value.trim();
  if(!v) return showToast('No number to copy.', 'error');
  (navigator.clipboard ? navigator.clipboard.writeText(v) : Promise.reject(new Error('no clipboard')))
    .then(() => showToast('Number copied.'), () => { el.select(); showToast('Copy failed — long-press the number to copy it.', 'warning'); });
}
async function logShare(status, error){
  const c = shareCtx, r = c && c.ready; if(!r) return;
  const body = {to_number:r.phone || ($('sh-phone') ? $('sh-phone').value.trim() : ''), documents:r.documents.join(','), status};
  if(error) body.error = String(error);
  body[c.kind === 'order' ? 'sales_order_id' : 'reservation_id'] = c.id;
  try{ await send('/api/share/log', body); }catch(e){ return showToast(e.message, 'error'); }
  if(status === 'failed') return showToast(`Share failed: ${error || 'unknown error'}`, 'error');
  if(status !== 'shared') return;
  showToast('Shared.'); closeModal();
  const x = docOrders.find(x => x.id === c.id); if(c.kind === 'order' && x) x.whatsapp_sent = true;
  if(c.kind === 'order') renderDocs();
  else if(currentModule === 'reservations' || currentModule === 'summary') openFeature(currentModule);
}
async function shareLog(url){
  try{
    const logs = await api(url);
    openModal('Share log', logs.length ? logs.map(l => `
      <div class="py-2 border-b border-black/5 text-xs">
        <div class="flex justify-between gap-2"><span class="font-mono">${esc(l.to_number) || '—'}</span>${statusPill(l.status)}</div>
        <div class="opacity-70">${esc(l.documents)} · ${esc(l.date)}</div>
        ${l.error ? `<div class="text-[#dc2626]">${esc(l.error)}</div>` : ''}
      </div>`).join('') : emptyState('share','Nothing shared yet','Shares for this sale will be listed here.'),
      `<button onclick="closeModal()" class="btn-ghost px-4 text-sm">Close</button>`);
  }catch(e){ showToast(e.message, 'error'); }
}
/* --------------------------------------------------------------- Purchase */
let purchaseRows = [];
const ACT = 'btn-primary px-4 rounded-xl text-sm';
const GHO = 'btn-ghost px-4 text-sm';

function vendorOptions(){
  return `<option value="">— No vendor —</option>` +
    vendorCache.map(v=>`<option value="${v.id}">${esc(v.name)}</option>`).join('');
}
function modulePurchase(content){
  content.innerHTML = `
    <div class="flex gap-2 mb-5">
      <button id="tab-manual" onclick="switchPurchaseTab('manual')" class="${ACT}">➕ Enter bikes</button>
      <button id="tab-excel" onclick="switchPurchaseTab('excel')" class="${GHO}">📥 Excel upload</button>
    </div>
    <div id="purchase-body">${skeleton(2)}</div>`;
  refreshVendors().catch(e => showToast(e.message, 'error')).then(() => switchPurchaseTab('manual'));
}
function switchPurchaseTab(tab){
  if(!$('tab-manual')) return;
  $('tab-manual').className = tab==='manual' ? ACT : GHO;
  $('tab-excel').className  = tab==='excel'  ? ACT : GHO;
  tab==='manual' ? renderManualPurchase() : renderExcelPurchase();
}
function renderManualPurchase(){
  if(!purchaseRows.length) purchaseRows = [blankRow()];
  $('purchase-body').innerHTML = `
    <div class="grid grid-cols-1 md:grid-cols-2 gap-3 mb-4">
      <div><label class="field-label">Vendor</label><select id="mp-vendor" class="input-field">${vendorOptions()}</select></div>
      <div><label class="field-label">Batch Reference</label><input id="mp-ref" class="input-field" placeholder="e.g. LC-2026-12"></div>
    </div>
    <div id="mp-rows" class="space-y-3"></div>
    <div class="grid grid-cols-2 gap-2 mt-4">
      <button onclick="addPurchaseRow()" class="btn-ghost text-sm">＋ Add bike</button>
      <button onclick="savePurchase()" class="btn-primary rounded-xl text-sm">Save Purchase</button>
    </div>`;
  renderPurchaseRows();
}
function blankRow(){ return {brand:'',model:'',year:new Date().getFullYear(),chassis_no:'',engine_no:'',color:'',cost_price:'',sales_price:''}; }
const PFIELDS = [['brand','Brand *'],['model','Model *'],['year','Year *','numeric'],['color','Color'],
  ['chassis_no','Chassis No *'],['engine_no','Engine No *'],['cost_price','Cost (LKR)','decimal'],['sales_price','Sales Price (LKR)','decimal']];
function renderPurchaseRows(){
  $('mp-rows').innerHTML = purchaseRows.map((r,i)=>`
    <div class="surface rounded-2xl p-3">
      <div class="flex justify-between items-center mb-2"><span class="text-xs font-bold opacity-60">Bike ${i+1}</span>
        ${purchaseRows.length>1 ? `<button onclick="removePurchaseRow(${i})" class="tap px-3 text-xs font-bold text-[#dc2626]">✕ Remove</button>` : ''}</div>
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-2">${PFIELDS.map(([k,l,m])=>`
        <div><label class="field-label">${l}</label><input class="input-field" ${m?`type="number" inputmode="${m}"`:''} data-i="${i}" data-k="${k}" value="${esc(r[k])}" oninput="editPurchase(this)"></div>`).join('')}</div>
    </div>`).join('');
}
function editPurchase(el){ purchaseRows[+el.dataset.i][el.dataset.k] = el.value; }
function addPurchaseRow(){ purchaseRows.push(blankRow()); renderPurchaseRows(); }
function removePurchaseRow(i){ purchaseRows.splice(i,1); renderPurchaseRows(); }
async function savePurchase(){
  const items = purchaseRows.filter(r=>r.brand||r.model||r.chassis_no||r.engine_no);
  if(!items.length) return showToast('Add at least one bike.', 'error');
  try{
    const data = await send('/api/purchase/manual', {vendor_id:$('mp-vendor').value||null, reference:$('mp-ref').value, items});
    showToast(data.message, data.errors && data.errors.length ? 'warning' : 'success');
    purchaseRows = [];
    if(data.errors && data.errors.length) renderManualPurchase(); else openFeature('inventory');
  }catch(e){ showToast(e.message, 'error'); }
}
function renderExcelPurchase(){
  $('purchase-body').innerHTML = `
    <div class="grid grid-cols-1 md:grid-cols-5 gap-6">
      <div class="md:col-span-3 dropzone rounded-2xl p-5 md:p-8 text-center" id="dropzone">
        <div class="text-3xl mb-3">📥</div>
        <p class="text-sm font-bold mb-1">Choose the purchase .xlsx</p>
        <p class="text-xs opacity-60 mb-4">.xlsx only — one row per bike.</p>
        <input type="file" id="xlsx-file" accept=".xlsx" class="block mx-auto text-xs file:mr-3 file:py-3 file:px-4 file:rounded-xl file:border-0 file:bg-[#D31D24] file:text-white file:font-bold cursor-pointer"/>
        <p id="file-chosen" class="text-[11px] font-mono opacity-60 mt-3"></p>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-4 text-left">
          <div><label class="field-label">Vendor</label><select id="po-vendor" class="input-field">${vendorOptions()}</select></div>
          <div><label class="field-label">Batch Reference</label><input id="po-ref" class="input-field" placeholder="e.g. LC-2026-12"></div>
        </div>
        <button onclick="uploadSpreadsheet()" class="mt-5 w-full btn-primary rounded-xl text-sm">Import</button>
        <div id="upload-status" class="mt-3 text-xs"></div>
      </div>
      <div class="md:col-span-2 surface rounded-2xl p-4">
        <p class="text-xs font-bold mb-2 text-[#D31D24]">Columns (header optional)</p>
        <ul class="text-[11px] space-y-1.5 font-mono opacity-80">
          <li>1 · Brand</li><li>2 · Model</li><li>3 · Year of Manufacture</li>
          <li>4 · Chassis No <span class="opacity-50">(unique)</span></li>
          <li>5 · Engine No <span class="opacity-50">(unique)</span></li>
          <li>6 · Color</li><li>7 · Cost</li><li>8 · Sales Price</li>
        </ul>
        <p class="text-[11px] opacity-50 mt-3">No header row? Columns are matched by this order. Duplicate chassis numbers are skipped.</p>
      </div>
    </div>`;
  const fi = $('xlsx-file');
  fi.addEventListener('change', ()=>{ $('file-chosen').innerText = fi.files[0] ? '📄 '+fi.files[0].name : ''; });
  const dz = $('dropzone');
  ['dragover','dragleave','drop'].forEach(evt => dz.addEventListener(evt, e=>{
    e.preventDefault(); dz.classList.toggle('drag', evt==='dragover');
    if(evt==='drop' && e.dataTransfer.files[0]){ fi.files = e.dataTransfer.files; $('file-chosen').innerText = '📄 '+e.dataTransfer.files[0].name; }
  }));
}
async function uploadSpreadsheet(){
  const fileInput = $('xlsx-file'), status = $('upload-status');
  if(!fileInput.files[0]) return showToast('Choose a spreadsheet to import.', 'error');
  status.innerHTML = `<div class="opacity-70">Importing…</div>`;
  try{
    const data = await send('/api/purchase/bulk-upload', {rows: await readXlsxRows(fileInput.files[0]), filename: fileInput.files[0].name,
      vendor_id: $('po-vendor').value || null, reference: $('po-ref').value});
    showToast(data.message); openFeature('inventory');
  }catch(e){ status.innerHTML = ''; showToast(e.message, 'error'); }
}
/* -------------------------------------------------------------- Customers */
function moduleCustomers(content){
  content.innerHTML = `
    <div class="flex gap-2 mb-4">
      <input id="cust-search" type="search" oninput="renderCustomers()" placeholder="Search name, phone or NIC…" class="input-field flex-1">
      <button onclick="customerForm(0)" class="btn-primary px-4 rounded-xl text-sm shrink-0">➕ Add</button>
    </div>
    <div id="cust-list" class="${GRID}">${skeleton()}</div>`;
  refreshCustomers().then(renderCustomers).catch(fail('cust-list'));
}
function renderCustomers(){
  const list = $('cust-list'); if(!list) return;
  const q = ($('cust-search')?.value || '').toLowerCase().trim();
  const rows = customerCache.filter(c => !q || `${c.name} ${c.phone} ${c.nic}`.toLowerCase().includes(q));
  if(!rows.length){ list.innerHTML = emptyState('user', customerCache.length ? 'No match' : 'No customers yet', 'Add a customer to sell or reserve.'); return; }
  list.innerHTML = rows.map(c => `
    <div class="surface rounded-2xl p-4">
      <div class="flex justify-between items-start gap-2"><p class="font-semibold">${esc(c.name)}</p>${c.is_reseller ? '<span class="status-pill pill-reserved shrink-0">Reseller</span>' : ''}</div>
      <div class="text-xs space-y-1 mt-2">
        ${row('Phone', `<span class="font-mono">${esc(c.phone) || '—'}</span>`)}
        ${row('NIC', esc(c.nic) || '—')}
        ${row('License', esc(c.license_no) || '—')}
        ${c.address ? `<p class="opacity-60">${esc(c.address)}</p>` : ''}
      </div>
      <div class="grid grid-cols-2 gap-2 mt-3">
        <button onclick="customerForm(${c.id})" class="btn-ghost text-xs">Edit</button>
        <button onclick="deleteCustomer(${c.id})" class="btn-ghost text-xs" style="color:#dc2626">Delete</button>
      </div>
    </div>`).join('');
}
function customerForm(id){
  const c = id ? customerCache.find(x=>x.id===id) : {};
  openModal(id ? 'Edit Customer' : 'New Customer', `
    <div class="grid grid-cols-2 gap-3">
      <div class="col-span-2"><label class="field-label">Name *</label><input id="c-name" class="input-field" value="${esc(c.name||'')}"></div>
      <div><label class="field-label">Phone (WhatsApp)</label><input id="c-phone" type="tel" inputmode="tel" class="input-field" value="${esc(c.phone||'')}" placeholder="07X XXX XXXX"></div>
      <div><label class="field-label">NIC</label><input id="c-nic" class="input-field" value="${esc(c.nic||'')}"></div>
      <div class="col-span-2"><label class="field-label">Address</label><input id="c-address" class="input-field" value="${esc(c.address||'')}"></div>
      <div class="col-span-2"><label class="field-label">Riding License No</label><input id="c-license" class="input-field" value="${esc(c.license_no||'')}"></div>
      <label class="check-row col-span-2"><input type="checkbox" id="c-reseller" ${c.is_reseller?'checked':''}> Reseller (gets the Distribution Agreement)</label>
    </div>`,
    `<button onclick="closeModal()" class="btn-ghost px-4 text-sm">Cancel</button>
     <button onclick="saveCustomer(${id||0})" class="btn-primary px-5 rounded-xl text-sm">Save</button>`);
}
async function saveCustomer(id){
  const payload = {name:$('c-name').value, phone:$('c-phone').value, address:$('c-address').value,
    nic:$('c-nic').value, license_no:$('c-license').value, is_reseller:$('c-reseller').checked};
  try{
    const data = id ? await send(`/api/customers/${id}`, payload, 'PUT') : await send('/api/customers', payload);
    showToast(data.message); closeModal();
    await refreshCustomers();
    renderCustomers();
    // opened from Sell / Reserve: refresh the picker and select the new customer
    ['sale-cust', 'res-cust'].forEach(s => { if($(s)) $(s).innerHTML = custOptions(data.id || $(s).value); });
  }catch(e){ showToast(e.message, 'error'); }
}
async function deleteCustomer(id){
  const c = customerCache.find(x=>x.id===id) || {};
  if(!confirm(`Delete customer "${c.name}"? This cannot be undone.`)) return;
  try{
    showToast((await send(`/api/customers/${id}`, null, 'DELETE')).message);
    await refreshCustomers(); renderCustomers();
  }catch(e){ showToast(e.message, 'error'); }
}

/* ---------------------------------------------------------------- Summary */
let summaryPOs = [], summarySOs = [];
function moduleSummary(content){
  content.innerHTML = `
    <div class="flex gap-2 mb-5 overflow-x-auto pb-1">
      <button id="sm-tab-p" onclick="switchSummaryTab('p')" class="chip">🛒 Purchases</button>
      <button id="sm-tab-s" onclick="switchSummaryTab('s')" class="chip">💰 Sales</button>
      <button id="sm-tab-r" onclick="switchSummaryTab('r')" class="chip">🔖 Reservations</button>
    </div>
    <div id="summary-body" class="${GRID}"></div>`;
  refreshVendors().catch(()=>{}).then(()=>switchSummaryTab('p'));
}
function switchSummaryTab(t){
  ['p','s','r'].forEach(k => $(`sm-tab-${k}`)?.classList.toggle('active', k === t));
  $('summary-body').innerHTML = skeleton();
  if(t==='p') renderSummaryPurchases();
  else if(t==='s') renderSummarySales();
  else renderReservationsList('summary-body');
}
function renderSummaryPurchases(){
  api('/api/purchase-orders').then(data=>{
    summaryPOs = data;
    const box = $('summary-body'); if(!box) return;
    box.innerHTML = data.length ? data.map(p => `
      <details class="surface rounded-2xl p-4" ontoggle="loadPO(this, ${p.id})">
        <summary class="cursor-pointer list-none">
          <div class="flex justify-between gap-2"><span class="font-mono text-xs font-bold">PO-${p.id}</span><span class="text-[11px] opacity-60">${esc(p.date_created)}</span></div>
          <p class="font-semibold">${esc(p.reference)}</p>
          <p class="text-xs opacity-70">${esc(p.vendor)} · ${p.item_count} bike(s)</p>
        </summary>
        <div class="po-items mt-3 text-xs">Loading…</div>
        <button onclick="poForm(${p.id})" class="btn-ghost w-full mt-3 text-xs">Edit PO</button>
      </details>`).join('') : emptyState('file','No purchases yet','Add bikes in Purchase.');
  }).catch(fail('summary-body'));
}
function loadPO(el, id){
  if(!el.open || el.dataset.loaded) return;
  el.dataset.loaded = '1';
  api(`/api/purchase-orders/${id}`).then(po => {
    el.querySelector('.po-items').innerHTML = (po.items||[]).map(i => `
      <div class="flex justify-between items-center gap-2 py-1.5 border-b border-black/5">
        <span>${esc(i.brand)} ${esc(i.model)} · <span class="font-mono">${esc(i.chassis_no)}</span><br><span class="opacity-60 font-mono">${money(i.cost_price)} → ${money(i.sales_price)}</span></span>
        ${statusPill(i.status)}
      </div>`).join('') || '<p class="opacity-50">No bikes.</p>';
  }).catch(e => showToast(e.message, 'error'));
}
function poForm(id){
  const p = summaryPOs.find(x=>x.id===id) || {};
  const vopts = `<option value="">— No vendor —</option>` + vendorCache.map(v=>`<option value="${v.id}" ${p.vendor_id===v.id?'selected':''}>${esc(v.name)}</option>`).join('');
  openModal(`Edit PO-${id}`, `
    <div class="space-y-3">
      <div><label class="field-label">Reference</label><input id="po-e-ref" class="input-field" value="${esc(p.reference||'')}"></div>
      <div><label class="field-label">Vendor</label><select id="po-e-vendor" class="input-field">${vopts}</select></div>
      <div><label class="field-label">Notes</label><input id="po-e-notes" class="input-field" value="${esc(p.notes||'')}"></div>
    </div>`,
    `<button onclick="closeModal()" class="btn-ghost px-4 text-sm">Cancel</button>
     <button onclick="savePO(${id})" class="btn-primary px-5 rounded-xl text-sm">Save</button>`);
}
async function savePO(id){
  try{
    const data = await send(`/api/purchase-orders/${id}`, {reference:$('po-e-ref').value, vendor_id:$('po-e-vendor').value||null, notes:$('po-e-notes').value}, 'PUT');
    showToast(data.message); closeModal(); switchSummaryTab('p');
  }catch(e){ showToast(e.message, 'error'); }
}
function renderSummarySales(){
  api('/api/orders').then(data=>{
    summarySOs = data;
    const box = $('summary-body'); if(!box) return;
    box.innerHTML = data.length ? data.map(o => `
      <div class="surface rounded-2xl p-4">
        <div class="flex justify-between gap-2"><span class="font-mono text-xs font-bold">${esc(o.invoice_no)}</span><span class="text-[11px] opacity-60">${esc(o.date_issued)}</span></div>
        <p class="font-semibold">${esc(o.customer_name)}</p>
        <p class="text-[11px] opacity-60">${esc(o.vehicle)} · ${esc(o.chassis_no)}</p>
        <div class="text-xs space-y-1 mt-2">
          ${row('Gross', `<span class="font-mono">${money(o.gross_amount)}</span>`)}
          ${row('Discount', `<span class="font-mono">${money(o.discount_amount)}</span>`)}
          ${row('<b>Net</b>', `<b class="font-mono">${money(o.net_amount)}</b>`)}
          ${row('Payment', esc(o.payment_method))}
        </div>
        <div class="grid grid-cols-2 gap-2 mt-3">
          <button onclick="soForm(${o.id})" class="btn-ghost text-xs">Edit</button>
          <button onclick="openDoc('/api/documents/invoice/${o.id}')" class="btn-ghost text-xs">🧾 Invoice</button>
        </div>
      </div>`).join('') : emptyState('bag','No sales yet','Record a sale in Sell.');
  }).catch(fail('summary-body'));
}
async function soForm(id){
  const o = summarySOs.find(x=>x.id===id) || {};
  try{ await Promise.all([refreshCustomers(), refreshInventory()]); }catch(e){ return showToast(e.message, 'error'); }
  openModal(`Edit ${o.invoice_no}`, `
    <input type="hidden" id="so-bike" value="${o.inventory_id}">
    <div class="space-y-3">
      <p class="text-xs opacity-70">${esc(o.vehicle)} · ${esc(o.chassis_no)}</p>
      <div><label class="field-label">Customer</label><select id="so-cust" class="input-field">${custOptions(o.customer_id)}</select></div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="field-label">Price (LKR)</label><input id="so-price" type="number" class="input-field" value="${esc(o.gross_amount)}" readonly></div>
        <div><label class="field-label">Discount (LKR)</label><input id="so-disc" type="number" inputmode="decimal" class="input-field" value="${esc(o.discount_amount||0)}" oninput="dealCalc('so')"></div>
        <div><label class="field-label">Odometer (km)</label><input id="so-odo" type="number" inputmode="numeric" class="input-field" value="${esc(o.odometer_at_delivery||0)}"></div>
        <div><label class="field-label">Payment</label><select id="so-pay" class="input-field">${payOptions(o.payment_method)}</select></div>
      </div>
      <div id="so-summary" class="surface rounded-2xl p-3 text-sm space-y-1"></div>
    </div>`,
    `<button onclick="closeModal()" class="btn-ghost px-4 text-sm">Cancel</button>
     <button id="so-submit" onclick="saveSO(${id})" class="btn-primary px-5 rounded-xl text-sm">Save</button>`);
  dealCalc('so');
}
async function saveSO(id){
  if(!$('so-cust').value) return showToast('Select a customer.', 'error');
  try{
    const data = await send(`/api/orders/${id}`, {customer_id:$('so-cust').value,
      discount:$('so-disc').value || 0, odometer:$('so-odo').value || 0, payment_method:$('so-pay').value}, 'PUT');
    showToast(data.message); closeModal(); switchSummaryTab('s');
  }catch(e){ showToast(e.message, 'error'); }
}
function segHtml(opts, cur, fn){
  return `<div class="seg" role="tablist">${opts.map(([k,l]) => `<button role="tab" aria-selected="${cur===k}" onclick="${fn}('${k}')" class="${cur===k?'active':''}">${l}</button>`).join('')}</div>`;
}
function moduleVendors(content){
  content.innerHTML = `
    <div class="flex gap-2 mb-4">
      <input id="sup-search" type="search" oninput="renderVendors()" placeholder="Search vendor, contact or phone…" class="input-field flex-1">
      <button onclick="vendorForm(0)" class="btn-primary px-4 rounded-xl text-sm shrink-0">➕ Add</button>
    </div>
    <div id="sup-list" class="${GRID}">${skeleton()}</div>`;
  refreshVendors().then(renderVendors).catch(fail('sup-list'));
}
function renderVendors(){
  const list = $('sup-list'); if(!list) return;
  const q = ($('sup-search')?.value || '').toLowerCase().trim();
  const rows = vendorCache.filter(v => !q || `${v.name} ${v.contact_person} ${v.phone}`.toLowerCase().includes(q));
  if(!rows.length){ list.innerHTML = emptyState('truck', vendorCache.length ? 'No match' : 'No vendors yet', 'Add the importers and brands you buy bikes from.'); return; }
  list.innerHTML = rows.map(v => `
    <div class="surface rounded-2xl p-4">
      <p class="font-semibold">${esc(v.name)}</p>
      <div class="text-xs space-y-1 mt-2">
        ${row('Contact', esc(v.contact_person) || '—')}
        ${row('Phone', `<span class="font-mono">${esc(v.phone) || '—'}</span>`)}
        ${v.address ? `<p class="opacity-60">${esc(v.address)}</p>` : ''}
      </div>
      <div class="grid grid-cols-2 gap-2 mt-3">
        <button onclick="vendorForm(${v.id})" class="btn-ghost text-xs">Edit</button>
        <button onclick="deleteVendor(${v.id})" class="btn-ghost text-xs" style="color:#dc2626">Delete</button>
      </div>
    </div>`).join('');
}
function vendorForm(id){
  const v = id ? vendorCache.find(x => x.id === id) : {};
  if(!v) return;
  openModal(id ? 'Edit Vendor' : 'New Vendor', `
    <div class="grid grid-cols-2 gap-3">
      <div class="col-span-2"><label class="field-label">Name *</label><input id="v-name" class="input-field" value="${esc(v.name)}"></div>
      <div><label class="field-label">Contact person</label><input id="v-contact" class="input-field" value="${esc(v.contact_person)}"></div>
      <div><label class="field-label">Phone</label><input id="v-phone" type="tel" inputmode="tel" class="input-field" value="${esc(v.phone)}"></div>
      <div class="col-span-2"><label class="field-label">Address</label><input id="v-address" class="input-field" value="${esc(v.address)}"></div>
    </div>`,
    `<button onclick="closeModal()" class="btn-ghost px-4 text-sm">Cancel</button>
     <button onclick="saveVendor(${id || 0})" class="btn-primary px-5 rounded-xl text-sm">Save</button>`);
}
async function saveVendor(id){
  const payload = {name:$('v-name').value.trim(), contact_person:$('v-contact').value.trim(), phone:$('v-phone').value.trim(), address:$('v-address').value.trim()};
  if(!payload.name) return showToast('Vendor name is required.', 'error');
  try{
    const data = id ? await send(`/api/vendors/${id}`, payload, 'PUT') : await send('/api/vendors', payload);
    showToast(data.message); closeModal();
    await refreshVendors(); renderVendors();
  }catch(e){ showToast(e.message, 'error'); }
}
async function deleteVendor(id){
  const v = vendorCache.find(x => x.id === id) || {};
  if(!confirm(`Delete vendor "${v.name}"? This cannot be undone.`)) return;
  try{
    showToast((await send(`/api/vendors/${id}`, null, 'DELETE')).message);
    await refreshVendors(); renderVendors();
  }catch(e){ showToast(e.message, 'error'); }  // backend explains when the vendor is linked to bikes / POs
}

/* ============================================================ PHASE 3: money */
const VOUCHER_METHODS = ['Cash', 'Bank Transfer', 'Cheque', 'Card'];

/* ---------------------------------------------------------------- Leasing */
function moduleLeasing(content){
  content.innerHTML = `
    <div class="surface rounded-2xl p-4 mb-4 text-xs flex items-start gap-2">
      <span class="text-lg">🏦</span>
      <p class="opacity-70">A one-off <b>proforma leasing invoice</b> a customer takes to a leasing company before buying. It is <b>not a sale</b> and is not stored — make a fresh copy each time.</p>
    </div>
    <div class="grid gap-6 lg:grid-cols-2 max-w-4xl">
      <div class="space-y-3">
        <div><label class="field-label">Vehicle</label><select id="ls-bike-id" onchange="updateLeasePreview()" class="input-field"><option>Loading…</option></select></div>
        <div class="grid grid-cols-2 gap-3">
          <div><label class="field-label">Applicant Name</label><input id="ls-applicant" class="input-field" placeholder="Customer applying"></div>
          <div><label class="field-label">Leasing Company *</label><input id="ls-company" class="input-field" placeholder="e.g. LB Finance"></div>
          <div><label class="field-label">Down Payment (LKR)</label><input id="ls-down" type="number" inputmode="decimal" value="0" class="input-field" oninput="updateLeasePreview()"></div>
          <div><label class="field-label">Lease Term (months)</label><input id="ls-term" type="number" inputmode="numeric" class="input-field" placeholder="e.g. 48"></div>
        </div>
        <div><label class="field-label">Notes (optional)</label><input id="ls-notes" class="input-field" placeholder="Any remark for the leasing company"></div>
      </div>
      <div>
        <div id="ls-terminal" class="surface rounded-2xl p-4 text-sm space-y-1.5"></div>
        <button onclick="generateLeasing()" class="btn-primary w-full rounded-xl py-3 uppercase tracking-wider text-sm mt-3">Generate Leasing Invoice</button>
      </div>
    </div>`;
  refreshInventory().then(()=>{
    if(!$('ls-bike-id')) return;
    $('ls-bike-id').innerHTML = bikeOptions();
    updateLeasePreview();
  }).catch(e => showToast(e.message, 'error'));
}
function updateLeasePreview(){
  const term = $('ls-terminal'); if(!term) return;
  const b = bikeById($('ls-bike-id').value);
  if(!b){ term.innerHTML = '<p class="opacity-50 text-center">Select a vehicle.</p>'; return; }
  const price = Number(b.sales_price) || 0, down = num('ls-down'), finance = Math.max(price - down, 0);
  term.innerHTML = `<p class="font-bold">${esc(b.brand)} ${esc(b.model)}</p><p class="text-[11px] opacity-60 font-mono pb-1">${esc(b.chassis_no)}</p>` +
    row('Vehicle price', `<span class="font-mono">${money(price)}</span>`) +
    row('Down payment', `<span class="font-mono text-green-600">- ${money(down)}</span>`) +
    `<div class="flex justify-between items-center pt-2 border-t border-black/10"><span class="font-bold" style="color:#2563eb">AMOUNT TO FINANCE</span><span class="font-display font-bold text-lg" style="color:#2563eb">${money(finance)}</span></div>`;
}
function generateLeasing(){
  const bike = $('ls-bike-id').value, company = $('ls-company').value.trim();
  if(!bike) return showToast('Select a vehicle.', 'error');
  if(!company) return showToast('Enter the leasing company name.', 'error');
  const p = new URLSearchParams({inventory_id:bike, leasing_company:company, applicant:$('ls-applicant').value.trim(),
    down_payment:$('ls-down').value || 0, term_months:$('ls-term').value || '', notes:$('ls-notes').value.trim()});
  openDoc('/api/documents/leasing?' + p.toString());
}

/* --------------------------------------------------------------- Settings */
function moduleSettings(content){
  const card = 'surface rounded-2xl p-4';
  content.innerHTML = `
    <div class="grid gap-5 lg:grid-cols-2">
      <div class="${card}">
        <h3 class="${H3}">📤 Share messages</h3>
        <div id="set-form" class="space-y-3">${skeleton(2)}</div>
        <button onclick="saveSettings()" class="btn-primary w-full rounded-xl mt-4 text-sm">Save messages</button>
      </div>
      <div class="space-y-5">
        <div class="${card}"><h3 class="${H3}">🔒 PIN lock</h3><div id="pin-box"></div></div>
        <div id="sync-card"></div>
      </div>
    </div>`;
  api('/api/settings').then(s => {
    if(!$('set-form')) return;
    $('set-form').innerHTML =
      `<div><label class="field-label">Invoice + agreement — {vehicle} = brand + model</label><textarea id="set-wa_message" rows="4" class="input-field">${esc(s.wa_message)}</textarea></div>
       <div><label class="field-label">Advance receipt</label><textarea id="set-wa_reservation_message" rows="3" class="input-field">${esc(s.wa_reservation_message)}</textarea></div>`;
  }).catch(fail('set-form'));
  renderPinBox();
  const sc = $('sync-card');
  try{
    if(window.Sync && typeof Sync.renderCard === 'function') Sync.renderCard(sc);
    else sc.innerHTML = `<div class="${card} text-xs opacity-60">Backups &amp; Sync is not available.</div>`;
  }catch(e){ sc.innerHTML = `<div class="${card} text-xs below-cost">Backups &amp; Sync failed to load: ${esc(e.message)}</div>`; }
}
async function saveSettings(){
  const payload = {};
  ['wa_message', 'wa_reservation_message'].forEach(k => { const el = $('set-' + k); if(el) payload[k] = el.value.trim(); });
  try{ showToast((await send('/api/settings', payload, 'PUT')).message); }catch(e){ showToast(e.message, 'error'); }
}

/* ---------------------------------------------------------------- PIN lock
   Optional 4–6 digit PIN, kept as its SHA-256 hash in settings.pin_hash (written via Store.tx). */
const PIN_RE = /^\d{4,6}$/;
const RELOCK_MS = 5 * 60e3;
let hiddenAt = 0;
function pinHash(){ return ((window.Store && Store.state && Store.state.settings) || {}).pin_hash || ''; }
async function sha256(s){
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(s)));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}
function pinInput(id, ph){ return `<input id="${id}" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="off" placeholder="${ph}" class="input-field">`; }
function renderPinBox(){
  const box = $('pin-box'); if(!box) return;
  const has = !!pinHash();
  box.innerHTML = `
    <p class="text-[11px] opacity-60 mb-3">${has ? 'The app asks for the PIN when it opens and after 5 minutes in the background.' : 'Optional: lock the app with a 4–6 digit PIN.'}</p>
    <div class="space-y-3">${has ? pinInput('pin-cur', 'Current PIN') : ''}${pinInput('pin-new', has ? 'New PIN (4–6 digits)' : 'PIN (4–6 digits)')}${pinInput('pin-rep', 'Repeat PIN')}</div>
    <div class="grid ${has ? 'grid-cols-2' : ''} gap-2 mt-3">
      <button onclick="savePin()" class="btn-ghost text-sm">${has ? 'Change PIN' : 'Set PIN'}</button>
      ${has ? '<button onclick="removePin()" class="btn-ghost text-sm" style="color:#dc2626">Remove PIN</button>' : ''}
    </div>`;
}
async function currentPinOk(){
  if(!pinHash() || await sha256($('pin-cur').value) === pinHash()) return true;
  showToast('Current PIN is wrong.', 'error'); return false;
}
async function setPinHash(h){ await Store.tx(d => { d.settings.pin_hash = h; }); updateBadges(); renderPinBox(); }
async function savePin(){
  const p = $('pin-new').value, r = $('pin-rep').value;
  if(!PIN_RE.test(p)) return showToast('PIN must be 4–6 digits.', 'error');
  if(p !== r) return showToast('The two PINs do not match.', 'error');
  try{ if(!(await currentPinOk())) return; await setPinHash(await sha256(p)); showToast('PIN saved.'); }
  catch(e){ showToast(e.message, 'error'); }
}
async function removePin(){
  try{
    if(!(await currentPinOk())) return;
    if(!confirm('Remove the PIN? Anyone holding this phone can then open the app.')) return;
    await setPinHash(''); showToast('PIN removed.');
  }catch(e){ showToast(e.message, 'error'); }
}
function showLock(){
  if(!pinHash() || $('lock-screen')) return;
  const el = document.createElement('div');
  el.id = 'lock-screen';
  el.className = 'fixed inset-0 flex flex-col items-center justify-center p-6 text-center';
  el.innerHTML = `
    <img src="./img/logo-day.png" alt="Prestige Bikes" class="logo-day h-10 w-auto mb-6"><img src="./img/logo.png" alt="Prestige Bikes" class="logo-night h-10 w-auto mb-6">
    <p class="font-display text-xl font-bold mb-1">Enter PIN</p>
    <p class="text-xs opacity-60 mb-5">Prestige Bikes — Head Office</p>
    <form onsubmit="event.preventDefault();tryUnlock(false)" class="w-full max-w-xs space-y-3">
      <input id="lock-pin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="off" aria-label="PIN"
        class="input-field text-center text-2xl tracking-[.4em]" oninput="if(this.value.length>=4)tryUnlock(true)">
      <button class="btn-primary w-full rounded-xl text-sm">Unlock</button>
    </form>
    <p id="lock-err" class="text-xs below-cost mt-3 min-h-[1rem]"></p>
    <button onclick="forgotPin()" class="link-btn tap mt-2">Forgot PIN?</button>
    <p id="lock-help" class="text-xs opacity-70 max-w-xs mt-2"></p>`;
  document.body.appendChild(el);
  setTimeout(() => $('lock-pin') && $('lock-pin').focus(), 50);
}
async function tryUnlock(auto){
  const el = $('lock-pin'); if(!el) return;
  if(await sha256(el.value) === pinHash()){ $('lock-screen').remove(); return; }
  if(!auto || el.value.length >= 6){ buzz([30, 60, 30]); $('lock-err').innerText = 'Wrong PIN.'; el.value = ''; }
}
function forgotPin(){
  $('lock-help').innerText = 'The PIN cannot be recovered. Clear this site\'s data in the browser settings (this erases the data on this phone), ' +
    'then open the app again and restore your latest backup file, or set up GitHub again in Settings → Backups & Sync and tap Sync.';
}

/* ------------------------------------------------- header badges + resume */
let badgeKey = '';
let syncBusy = 0, syncedFlash = 0;
function updateBadges(){
  const box = $('net-badges'); if(!box) return;
  const m = (window.Store && Store.state && Store.state.meta) || {};
  const off = !navigator.onLine, uns = (m.rev || 0) > (m.synced_rev || 0), old = !!(window.Sync && Sync.status && Sync.status().remote_newer), key = `${off}${uns}${old}${syncBusy}${syncedFlash}`;
  if(key === badgeKey) return;
  badgeKey = key;
  box.innerHTML = (off ? '<span class="status-pill pill-sold">Offline</span>' : '') +
    (syncBusy ? `<span class="status-pill pill-reserved badge-in">${icon('refresh','spin')}Syncing</span>`
    : syncedFlash ? `<span class="status-pill pill-passed badge-in">✓ Synced</span>`
    : old ? `<button onclick="pullSync()" class="status-pill pill-failed badge-in" title="Another phone saved newer data: tap to sync">${icon('refresh','w-3 h-3')} Old data</button>`
    : uns ? `<button onclick="pullSync()" class="status-pill pill-pending badge-in" title="Changes not on GitHub yet: tap to sync"><span class="pulse-dot">●</span> Sync</button>`
    : (window.Sync && Sync.status && Sync.status().configured && !off) ? `<button onclick="pullSync()" class="status-pill pill-passed badge-in" title="Sync with GitHub">${icon('refresh','w-3 h-3')} Sync</button>` : '');
}
function setSyncBusy(on, ok){
  syncBusy = Math.max(0, syncBusy + (on ? 1 : -1));
  const m = (window.Store && Store.state && Store.state.meta) || {};
  if(!syncBusy && ok && (m.rev || 0) <= (m.synced_rev || 0)){ syncedFlash = 1; setTimeout(() => { syncedFlash = 0; updateBadges(); }, 2500); }
  updateBadges();
}
window.addEventListener('ho:sync-busy', e => setSyncBusy(e.detail === true, e.detail === 'done'));   // sync.js sends true, then 'done' or false

/* Pull down on the Home page to run a GitHub sync */
/* One Sync (header button, pull-down on Home, Settings card): sync.js shows the result and the spinner */
async function pullSync(){
  if(!(window.Sync && Sync.syncNow)) return;
  await Sync.syncNow();
  if(currentModule === 'dashboard') loadStats();
}
let ptr = null, pull = null;
document.addEventListener('touchstart', e => {
  if(currentModule !== 'dashboard' || window.scrollY > 0 || syncBusy || $('lock-screen')) return;
  if($('modal-root').firstElementChild || $('sheet-root').firstElementChild) return;
  if(!ptr){
    ptr = document.createElement('div'); ptr.id = 'ptr'; ptr.setAttribute('aria-hidden','true'); ptr.innerHTML = icon('refresh');
    document.body.appendChild(ptr);
  }
  pull = {y0: e.touches[0].clientY, d: 0};
}, {passive:true});
document.addEventListener('touchmove', e => {
  if(!pull) return;
  pull.d = Math.min(Math.max(0, e.touches[0].clientY - pull.y0) * 0.5, 90);
  if(pull.d > 0){
    ptr.classList.remove('ptr-back');
    ptr.style.transform = `translateY(${pull.d - 56}px) rotate(${pull.d * 4}deg)`;
    ptr.style.opacity = Math.min(pull.d / 60, 1);
  }
}, {passive:true});
function endPull(){
  if(!pull) return;
  const d = pull.d; pull = null;
  ptr.classList.add('ptr-back');
  if(d >= 60){
    buzz(15); ptr.classList.add('ptr-busy');
    ptr.style.transform = 'translateY(24px)'; ptr.style.opacity = 1;
    pullSync().finally(() => { ptr.classList.remove('ptr-busy'); ptr.style.transform = ''; ptr.style.opacity = ''; });
  } else { ptr.style.transform = ''; ptr.style.opacity = ''; }
}
document.addEventListener('touchend', endPull, {passive:true});
document.addEventListener('touchcancel', endPull, {passive:true});
/* On open, on return and when back online: get newer data first, then the daily backup.
   Data is only swapped on the Home page with nothing open, so a half-filled form is never lost. */
let checking = false;
async function runAutoDaily(){
  if(checking || !window.Sync) return;
  checking = true;
  try{
    const s = Sync.status();
    if(s.configured && s.online){
      const r = await Sync.checkRemote(() => currentModule === 'dashboard' && !$('modal-root').firstElementChild && !$('sheet-root').firstElementChild);
      if(r.updated) showToast('Updated with newer data from another phone.');
      else if(r.remote_newer && !s.remote_newer) showToast('This phone has old data. Tap "Old data" at the top before you sell.', 'warning');
    }
  }catch(e){ /* offline or GitHub down: shown in Settings, checked again next time */ }
  try{ await Sync.autoDaily(); }catch(e){}
  checking = false;
  updateBadges();
}
document.addEventListener('visibilitychange', () => {
  if(document.hidden){ hiddenAt = Date.now(); return; }
  if(hiddenAt && Date.now() - hiddenAt > RELOCK_MS) showLock();
  hiddenAt = 0;
  runAutoDaily(); updateBadges();
});
window.addEventListener('online', () => { updateBadges(); runAutoDaily(); });
window.addEventListener('offline', updateBadges);
// Sync restored / downloaded data: every module reloads from Server on open, so only refresh what Settings shows
window.addEventListener('ho:data-replaced', () => {
  updateBadges(); renderPinBox();
  if(!$('modal-root').firstElementChild && currentModule !== 'settings') openFeature(currentModule);   // show what Sync brought in
});

/* sw.js activates new versions at once (skipWaiting); the open page keeps the old files until reloaded */
function registerSW(){
  if(!('serviceWorker' in navigator)) return;
  const hadController = !!navigator.serviceWorker.controller;
  let shown = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if(!hadController || shown) return;   // first install: the page is already current
    shown = true;
    const el = document.createElement('div');
    el.className = 'toast surface warning'; el.style.pointerEvents = 'auto'; el.style.cursor = 'pointer';
    el.setAttribute('role', 'button');
    el.innerText = 'New version available, tap to reload';
    el.onclick = () => location.reload();
    $('toast-stack').appendChild(el);
  });
  navigator.serviceWorker.register('./sw.js').catch(e => console.warn('Service worker not registered:', e));
}

/* ------------------------------------------------------------------- boot */
(async function boot(){
  try { if(localStorage.getItem('pb-dark')==='1') toggleDark(); } catch(e){}
  try{
    await Store.load();
  }catch(e){
    $('module-content').innerHTML = `<p class="text-sm below-cost">Could not open the data on this phone: ${esc(e.message)}</p>`;
    registerSW();
    return;
  }
  runAutoDaily();
  showLock();
  openFeature('dashboard');
  updateBadges();
  setInterval(updateBadges, 5000);   // Sync changes rev/synced_rev outside api()
  registerSW();
})();
