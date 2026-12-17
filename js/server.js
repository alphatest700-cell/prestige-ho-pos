/* Server: the Head Office PC Flask routes (POS/app.py + models.py to_dict) as a local function over Store.state.
   Server.request(method, path, body) -> {status, data} | {status, blob, filename}. Same paths, JSON, rules,
   messages and numbering as the PC. Every mutation runs inside Store.tx, so a failing route changes nothing. */
(function () {
  'use strict';

  class HttpError extends Error {
    constructor(status, data) { super(data.error); this.status = status; this.data = data; }
  }
  const fail = (error, status = 400) => { throw new HttpError(status, { error }); };
  class Doc { constructor(blob, filename) { this.blob = blob; this.filename = filename; } }

  // =========================================================================
  // Python semantics (copied from the branch app)
  // =========================================================================
  /** Python round(x, n): half-to-even on the double's exact decimal value. */
  function round(x, n = 2) {
    if (!Number.isFinite(x) || Math.abs(x) >= 1e15) return x;
    const [int, frac] = Math.abs(x).toFixed(100).split('.');
    if (!/^50*$/.test(frac.slice(n))) return Number(x.toFixed(n));
    const kept = frac.slice(0, n);
    const lastDigit = Number((int + kept).slice(-1));
    return lastDigit % 2 === 0 ? Math.sign(x) * Number(`${int}.${kept}`) : Number(x.toFixed(n));
  }
  const truthy = v => !(v == null || v === '' || v === 0 || v === false ||
    (typeof v === 'object' && Object.keys(v).length === 0));
  function pyInt(v) {
    if (typeof v === 'boolean') return +v;
    if (typeof v === 'number' && Number.isFinite(v)) return Math.trunc(v);
    if (typeof v === 'string' && /^\s*[+-]?\d+\s*$/.test(v)) return parseInt(v, 10);
    throw new TypeError(`invalid int: ${v}`);
  }
  function pyFloat(v) {
    if (typeof v === 'boolean') return +v;
    if (typeof v === 'number') return v;
    if (typeof v === 'string') {
      const t = v.trim().toLowerCase();
      if (/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/.test(t)) return Number(t);
    }
    throw new TypeError(`invalid float: ${v}`);
  }
  const fl = v => pyFloat(truthy(v) ? v : 0);                          // float(v or 0)
  const str = v => (v == null ? '' : String(v));
  const txt = v => (truthy(v) ? String(v).trim() : '');                // (d.get(k) or '').strip()
  const has = (d, k) => Object.prototype.hasOwnProperty.call(d, k);
  const getd = (d, k, dflt) => (has(d, k) ? d[k] : dflt);              // d.get(k, default)
  const fkId = v => { const n = truthy(v) ? Number(v) : NaN; return Number.isInteger(n) ? n : null; };
  const fmt0 = x => round(x, 0).toLocaleString('en-US', { maximumFractionDigits: 0 });   // f'{x:,.0f}'
  const sumBy = (rows, f) => rows.reduce((s, r) => s + f(r), 0);
  const byIdDesc = (a, b) => b.id - a.id;
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const safe = s => [...str(s)].map(ch => (/[\p{L}\p{N}]/u.test(ch) ? ch : '_')).join('');
  const quote = s => encodeURIComponent(s)
    .replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase()).replace(/%2F/g, '/');
  /** werkzeug secure_filename, close enough for a label. */
  const secureFilename = s => str(s).split(/[\\/]/).pop().replace(/\s+/g, '_').replace(/[^A-Za-z0-9_.-]/g, '').replace(/^[._]+/, '');

  const now = () => Store.now();
  const ymd = s => (s ? s.slice(0, 10) : '');
  const ymdhm = s => (s ? s.slice(0, 16).replace('T', ' ') : '');

  // ---- rows
  const get = (st, t, id) => (id == null ? undefined : st[t].find(r => r.id === id));
  const need = row => row || fail('Not found.', 404);                   // get_or_404
  const insert = (st, t, row) => { const r = { id: Store.nextId(st, t), ...row }; st[t].push(r); return r; };
  const tx = fn => Store.tx(fn);
  const S = () => Store.state;
  const clone = o => structuredClone(o);

  // =========================================================================
  // models.py: numbering + to_dict
  // =========================================================================
  function nextSeq(st, table, field, prefix) {
    const P = prefix.toUpperCase();                                    // SQLite LIKE is case-insensitive
    let last = null;
    for (const r of st[table]) if (str(r[field]).toUpperCase().startsWith(P) && (!last || r.id > last.id)) last = r;
    let seq = 1;
    if (last && last[field]) {
      const tail = last[field].split('-').pop();
      seq = /^\s*[+-]?\d+\s*$/.test(tail) ? parseInt(tail, 10) + 1 : st[table].length + 1;
    }
    return prefix + String(seq).padStart(4, '0');
  }
  const year = () => new Date().getFullYear();
  const nextReservationNo = st => nextSeq(st, 'reservations', 'reservation_no', `RES-${year()}-`);
  const nextInvoiceNo = st => nextSeq(st, 'sales_orders', 'invoice_no', `PRESTIGE-${year()}-`);

  const vendorDict = v => ({ id: v.id, name: v.name, contact_person: v.contact_person || '', phone: v.phone || '',
                             address: v.address || '' });
  const customerDict = c => ({ id: c.id, name: c.name, phone: c.phone || '', address: c.address || '',
                               nic: c.nic || '', license_no: c.license_no || '', is_reseller: !!c.is_reseller });
  const poBikes = (st, po) => st.inventory.filter(b => b.purchase_order_id === po.id);
  function poDict(st, po) {
    const v = get(st, 'vendors', po.vendor_id);
    return { id: po.id, reference: po.reference || `PO-${po.id}`, vendor: v ? v.name : '—', vendor_id: po.vendor_id,
             item_count: poBikes(st, po).length, date_created: ymdhm(po.date_created), notes: po.notes || '' };
  }
  function bikeDict(st, b) {
    const v = get(st, 'vendors', b.vendor_id);
    return { id: b.id, brand: b.brand, model: b.model, year: b.year, chassis_no: b.chassis_no, engine_no: b.engine_no,
             color: b.color || '', cost_price: b.cost_price, sales_price: b.sales_price, odometer: b.odometer || 0,
             import_batch_ref: b.import_batch_ref || '', pdi_job_card_no: b.pdi_job_card_no || '',
             vendor_id: b.vendor_id, vendor: v ? v.name : '', status: b.status, pdi_status: b.pdi_status,
             held_for: b.held_for || null, branch_dn: b.branch_dn || null, returned_from_branch: b.returned_from_branch || null };
  }
  const shared = (st, key, id) => st.share_log.some(l => l[key] === id && l.status === 'shared');
  function orderDict(st, o) {
    const c = get(st, 'customers', o.customer_id), b = get(st, 'inventory', o.inventory_id);
    return { id: o.id, invoice_no: o.invoice_no, customer_id: o.customer_id, customer_name: c ? c.name : 'Unknown',
             is_reseller: c ? !!c.is_reseller : false, inventory_id: o.inventory_id,
             vehicle: b ? `${b.brand} ${b.model}` : 'Unknown', chassis_no: b ? b.chassis_no : '',
             engine_no: b ? b.engine_no : '', gross_amount: o.gross_amount, discount_amount: o.discount_amount,
             net_amount: o.net_amount, payment_method: o.payment_method,
             odometer_at_delivery: o.odometer_at_delivery || 0, date_issued: ymd(o.date_issued),
             whatsapp_sent: shared(st, 'sales_order_id', o.id) };
  }
  const resPayments = (st, r) => st.payments.filter(p => p.reservation_id === r.id).sort((a, b) => a.id - b.id);
  const paidTotal = (st, r) => round(sumBy(resPayments(st, r), p => p.amount), 2);
  const paymentDict = p => ({ id: p.id, amount: p.amount, method: p.method || 'Cash', reference: p.reference || '',
                              date: ymdhm(p.date_created) });
  function resDict(st, r) {
    const c = get(st, 'customers', r.customer_id), b = get(st, 'inventory', r.inventory_id);
    const order = get(st, 'sales_orders', r.sales_order_id), paid = paidTotal(st, r);
    return { id: r.id, reservation_no: r.reservation_no, customer_id: r.customer_id,
             customer_name: c ? c.name : 'Unknown', is_reseller: c ? !!c.is_reseller : false,
             inventory_id: r.inventory_id, vehicle: b ? `${b.brand} ${b.model}` : 'Unknown',
             chassis_no: b ? b.chassis_no : '', gross_amount: r.gross_amount, discount_amount: r.discount_amount,
             net_amount: r.net_amount, advance_amount: r.advance_amount, paid_amount: paid,
             balance_amount: round(r.net_amount - paid, 2), payment_method: r.payment_method, status: r.status,
             sales_order_id: r.sales_order_id, invoice_no: order ? order.invoice_no : null,
             payments: resPayments(st, r).map(paymentDict), date_created: ymd(r.date_created),
             whatsapp_sent: shared(st, 'reservation_id', r.id) };
  }

  // =========================================================================
  // Router
  // =========================================================================
  const routes = [];
  const on = (method, pattern, fn) => routes.push({
    method, fn, re: new RegExp('^' + pattern.replace(/<(\w+)>/g, '(?<$1>\\d+)') + '$') });

  async function request(method, path, body) {
    const url = new URL(path, 'http://local');
    const m = String(method || 'GET').toUpperCase();
    let otherMethod = false;
    for (const r of routes) {
      const hit = r.re.exec(url.pathname);
      if (!hit) continue;
      if (r.method !== m) { otherMethod = true; continue; }
      const params = {};
      for (const k in hit.groups || {}) params[k] = Number(hit.groups[k]);
      const d = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
      try {
        const out = await r.fn(params, d, url.searchParams);
        return out instanceof Doc ? { status: 200, blob: out.blob, filename: out.filename } : { status: 200, data: out };
      } catch (e) {
        if (e instanceof HttpError) return { status: e.status, data: e.data };
        return { status: 500, data: { error: (e && e.message) || 'Unexpected error.' } };
      }
    }
    return otherMethod ? { status: 405, data: { error: 'Method not allowed.' } }
                       : { status: 404, data: { error: 'Not found.' } };
  }

  // =========================================================================
  // DASHBOARD + SETTINGS
  // =========================================================================
  on('GET', '/api/dashboard/stats', () => {
    const st = S(), count = s => st.inventory.filter(b => b.status === s).length;
    const acct = (st.link.branch && st.link.branch.account) || {};
    const soldThere = new Set((acct.sold || []).map(x => x.chassis_no));   // HO keeps them 'At Branch' after a branch sale
    return { total: st.inventory.length, available: count('Available'), reserved: count('Reserved'),
             sold: count('Sold'), revenue: sumBy(st.sales_orders, o => o.net_amount),
             at_branch: st.inventory.filter(b => b.status === 'At Branch' && !soldThere.has(b.chassis_no)).length,
             branch_owes: Number(acct.owed) || 0 };
  });
  on('GET', '/api/dashboard/recent', () => {
    const st = S();
    return [...st.sales_orders].sort((a, b) => cmp(str(b.date_issued), str(a.date_issued)) || b.id - a.id)
      .slice(0, 8).map(o => orderDict(st, o));
  });
  const settingsOf = st => {
    const s = {};
    for (const k in Store.DEFAULT_SETTINGS) s[k] = st.settings[k] ?? Store.DEFAULT_SETTINGS[k];
    return s;
  };
  on('GET', '/api/settings', () => settingsOf(S()));
  on('PUT', '/api/settings', (p, d) => tx(st => {
    for (const k in d) if (has(Store.DEFAULT_SETTINGS, k)) st.settings[k] = str(d[k]).trim();   // never pin/gh/meta
    return { message: 'Settings saved.' };
  }));

  // =========================================================================
  // VENDORS
  // =========================================================================
  on('GET', '/api/vendors', () => [...S().vendors].sort((a, b) => cmp(a.name, b.name)).map(vendorDict));
  const vendorFields = d => ({ name: txt(d.name), contact_person: txt(d.contact_person), phone: txt(d.phone),
                               address: txt(d.address) });
  on('POST', '/api/vendors', (p, d) => tx(st => {
    if (!txt(d.name)) fail('Vendor name is required.');
    const v = insert(st, 'vendors', { ...vendorFields(d), created_at: now() });
    return { message: 'Vendor created.', id: v.id };
  }));
  on('PUT', '/api/vendors/<vid>', ({ vid }, d) => tx(st => {
    const v = need(get(st, 'vendors', vid));
    if (!txt(d.name)) fail('Vendor name is required.');
    Object.assign(v, vendorFields(d));
    return { message: 'Vendor updated.' };
  }));
  on('DELETE', '/api/vendors/<vid>', ({ vid }) => tx(st => {
    const v = need(get(st, 'vendors', vid));
    const bikes = st.inventory.filter(b => b.vendor_id === vid).length;
    const pos = st.purchase_orders.filter(po => po.vendor_id === vid).length;
    if (bikes || pos) {
      const bits = [];
      if (bikes) bits.push(`${bikes} vehicle(s)`);
      if (pos) bits.push(`${pos} purchase order(s)`);
      fail(`Cannot delete "${v.name}" — linked to ${bits.join(' and ')}. Reassign or remove those first.`);
    }
    st.vendors = st.vendors.filter(x => x.id !== vid);
    return { message: `Vendor "${v.name}" deleted.` };
  }));

  // =========================================================================
  // CUSTOMERS
  // =========================================================================
  on('GET', '/api/customers', () => [...S().customers].sort((a, b) => cmp(a.name, b.name)).map(customerDict));
  const customerFields = d => ({ name: txt(d.name), phone: txt(d.phone), address: txt(d.address), nic: txt(d.nic),
                                 license_no: txt(d.license_no), is_reseller: truthy(d.is_reseller) });
  on('POST', '/api/customers', (p, d) => tx(st => {
    if (!txt(d.name)) fail('Customer name is required.');
    const c = insert(st, 'customers', { ...customerFields(d), created_at: now() });
    return { message: 'Customer created.', id: c.id };
  }));
  on('PUT', '/api/customers/<cid>', ({ cid }, d) => tx(st => {
    const c = need(get(st, 'customers', cid));
    if (!txt(d.name)) fail('Customer name is required.');
    Object.assign(c, customerFields(d));
    return { message: 'Customer updated.' };
  }));
  on('DELETE', '/api/customers/<cid>', ({ cid }) => tx(st => {
    const c = need(get(st, 'customers', cid));
    const orders = st.sales_orders.filter(o => o.customer_id === cid).length;
    const resv = st.reservations.filter(r => r.customer_id === cid).length;
    if (orders || resv) {
      const bits = [];
      if (orders) bits.push(`${orders} invoice(s)`);
      if (resv) bits.push(`${resv} reservation(s)`);
      fail(`Cannot delete "${c.name}" — linked to ${bits.join(' and ')}.`);
    }
    st.customers = st.customers.filter(x => x.id !== cid);
    return { message: `Customer "${c.name}" deleted.` };
  }));

  // =========================================================================
  // INVENTORY
  // =========================================================================
  on('GET', '/api/inventory', () => { const st = S(); return [...st.inventory].sort(byIdDesc).map(b => bikeDict(st, b)); });
  on('GET', '/api/inventory/<iid>', ({ iid }) => bikeDict(S(), need(get(S(), 'inventory', iid))));

  /** _validate_bike_payload: returns the cleaned row or throws a 400. */
  function validateBike(st, d, existing) {
    for (const f of ['brand', 'model', 'year', 'chassis_no', 'engine_no'])
      if (str(getd(d, f, '')).trim() === '') fail(`Field "${f}" is required.`);
    let yr;
    try { yr = pyInt(d.year); } catch (e) { fail('Year must be a number.'); }
    const numOf = (v, name) => { try { return fl(v); } catch (e) { fail(`${name} must be a number.`); } };
    const cost = numOf(d.cost_price, 'Cost'), sales = numOf(d.sales_price, 'Sales price'), odo = numOf(d.odometer, 'Odometer');
    const chassis = str(d.chassis_no).trim(), engine = str(d.engine_no).trim();
    const dupC = st.inventory.find(b => b.chassis_no === chassis);
    if (dupC && (!existing || dupC.id !== existing.id)) fail(`Chassis no. ${chassis} already exists.`);
    const dupE = st.inventory.find(b => b.engine_no === engine);
    if (dupE && (!existing || dupE.id !== existing.id)) fail(`Engine no. ${engine} already exists.`);
    return { brand: str(d.brand).trim(), model: str(d.model).trim(), year: yr, chassis_no: chassis, engine_no: engine,
             color: str(getd(d, 'color', '')).trim(), cost_price: cost, sales_price: sales, odometer: odo,
             vendor_id: fkId(d.vendor_id), import_batch_ref: str(getd(d, 'import_batch_ref', '')).trim(),
             pdi_job_card_no: str(getd(d, 'pdi_job_card_no', '')).trim(), pdi_status: getd(d, 'pdi_status', 'Pending') };
  }
  const newBike = (st, clean, extra = {}) =>
    insert(st, 'inventory', { purchase_order_id: null, ...clean, status: 'Available', created_at: now(), ...extra });
  /** Sales, reservations and leasing take only 'Available' bikes (branch holds and dispatched bikes included). */
  function needAvailable(bike, reservedMsg) {
    if (bike.status === 'At Branch') fail('This vehicle is at the branch.');
    if (bike.held_for) fail(`This vehicle is held for branch order ${bike.held_for}.`);
    if (bike.status === 'Sold') fail('This vehicle is already sold.');
    if (bike.status === 'Reserved') fail(reservedMsg);
    if (bike.status !== 'Available') fail(`This vehicle is ${str(bike.status).toLowerCase()}.`);
  }

  on('POST', '/api/inventory', (p, d) => tx(st => {
    const bike = newBike(st, validateBike(st, d));
    return { message: 'Vehicle added to inventory.', id: bike.id };
  }));
  on('PUT', '/api/inventory/<iid>', ({ iid }, d) => tx(st => {
    const bike = need(get(st, 'inventory', iid));
    const clean = validateBike(st, d, bike);
    // the branch link matches bikes by chassis no., so it is frozen once a bike is held for / sent to the branch
    if ((bike.held_for || bike.status === 'At Branch') && (clean.chassis_no !== bike.chassis_no || clean.engine_no !== bike.engine_no))
      fail('Chassis and engine numbers cannot change while the bike is held for or at the branch.');
    Object.assign(bike, clean);
    // status edits never touch sold, dispatched or branch-held bikes, and never make a bike 'At Branch'
    if (has(d, 'status') && !['Sold', 'At Branch'].includes(bike.status) && !bike.held_for && d.status !== 'At Branch')
      bike.status = d.status;
    return { message: 'Vehicle updated.' };
  }));

  // =========================================================================
  // PURCHASE: Excel (rows from SheetJS) + manual
  // =========================================================================
  const EXPECTED_ORDER = ['Brand', 'Model', 'Year of Manufacture', 'Chassis No', 'Engine No', 'Color', 'Cost', 'Sales Price'];
  const REQUIRED_FIELDS = {
    'Brand': ['brand'], 'Model': ['model'], 'Year of Manufacture': ['yearofmanufacture', 'year', 'manufactureyear'],
    'Chassis No': ['chassisno', 'chassisnumber', 'chassis'], 'Engine No': ['engineno', 'enginenumber', 'engine'],
    'Color': ['color', 'colour'], 'Cost': ['cost', 'costprice'], 'Sales Price': ['salesprice', 'price', 'sellingprice'],
  };
  const normalize = s => [...str(s).toLowerCase()].filter(ch => /[\p{L}\p{N}]/u.test(ch)).join('');
  function resolveColumns(columns) {
    const lookup = {};
    columns.forEach((c, i) => { lookup[normalize(c)] = i; });
    const resolved = {}, missing = [];
    for (const [field, aliases] of Object.entries(REQUIRED_FIELDS)) {
      const a = aliases.find(x => has(lookup, x));
      if (a !== undefined) resolved[field] = lookup[a]; else missing.push(field);
    }
    return [resolved, missing];
  }
  const blank = v => v == null || (typeof v === 'number' && Number.isNaN(v)) || String(v).trim() === '';

  on('POST', '/api/purchase/bulk-upload', (p, d) => {
    const rows = Array.isArray(d.rows) ? d.rows.filter(r => Array.isArray(r)) : null;
    if (!rows || !rows.length) fail('No file attached.');
    const vendorId = fkId(d.vendor_id), reference = txt(d.reference);
    let header = rows[0].map(c => str(c).trim()), data = rows.slice(1);
    let [resolved, missing] = resolveColumns(header), headerless = false;
    // Real Prestige files often have NO header row: re-read mapping columns by position.
    if (missing.length === EXPECTED_ORDER.length && header.length >= EXPECTED_ORDER.length) {
      header = EXPECTED_ORDER.concat(header.slice(EXPECTED_ORDER.length).map((_, i) => `extra_${i}`));
      data = rows;
      [resolved, missing] = resolveColumns(header);
      headerless = true;
    }
    if (missing.length) fail(`Missing/unrecognized column(s): ${missing.join(', ')}. Found: ${header.join(', ')}`);
    return tx(st => {
      const po = insert(st, 'purchase_orders', { reference: reference || null, vendor_id: vendorId,
        source_file: secureFilename(d.filename) || 'upload.xlsx', notes: null, date_created: now() });
      let count = 0, skipped = 0;
      const cell = (r, f) => r[resolved[f]];
      for (const r of data) {
        const chassisVal = cell(r, 'Chassis No');
        if (blank(chassisVal)) { skipped++; continue; }
        const chassis = str(chassisVal).trim();
        if (st.inventory.some(b => b.chassis_no === chassis)) { skipped++; continue; }
        let row;
        try {
          const yr = pyFloat(cell(r, 'Year of Manufacture'));
          if (!Number.isFinite(yr)) throw new TypeError('year');
          row = { purchase_order_id: po.id, vendor_id: vendorId, brand: str(cell(r, 'Brand')).trim(),
                  model: str(cell(r, 'Model')).trim(), year: Math.trunc(yr), chassis_no: chassis,
                  engine_no: str(cell(r, 'Engine No')).trim(), color: str(cell(r, 'Color')).trim(),
                  cost_price: blank(cell(r, 'Cost')) ? 0 : pyFloat(cell(r, 'Cost')),
                  sales_price: blank(cell(r, 'Sales Price')) ? 0 : pyFloat(cell(r, 'Sales Price')),
                  odometer: 0, import_batch_ref: reference || null, pdi_job_card_no: null, pdi_status: 'Pending' };
        } catch (e) { skipped++; continue; }
        // the PC's UNIQUE(engine_no) constraint fails the whole import
        if (st.inventory.some(b => b.engine_no === row.engine_no))
          fail('Import failed: UNIQUE constraint failed: inventory.engine_no', 500);
        newBike(st, row);
        count++;
      }
      if (count === 0) fail('No valid new rows found to import.');
      let msg = `Purchase order #${po.id} created. Added ${count} vehicle(s).`;
      if (skipped) msg += ` Skipped ${skipped} row(s) (duplicate/blank/invalid).`;
      if (headerless) msg += ' Note: file had no header row — columns matched by position ' +
        '(Brand, Model, Year, Chassis, Engine, Color, Cost, Sales Price).';
      return { message: msg };
    });
  });

  on('GET', '/api/purchase-orders', () => { const st = S(); return [...st.purchase_orders].sort(byIdDesc).map(po => poDict(st, po)); });
  on('GET', '/api/purchase-orders/<pid>', ({ pid }) => {
    const st = S(), po = need(get(st, 'purchase_orders', pid));
    return { ...poDict(st, po), source_file: po.source_file || '',
             items: poBikes(st, po).map(b => ({ id: b.id, brand: b.brand, model: b.model, year: b.year,
               chassis_no: b.chassis_no, engine_no: b.engine_no, color: b.color || '', cost_price: b.cost_price,
               sales_price: b.sales_price, status: b.status })) };
  });
  on('PUT', '/api/purchase-orders/<pid>', ({ pid }, d) => tx(st => {
    const po = need(get(st, 'purchase_orders', pid));
    po.reference = txt(d.reference) || null;
    po.vendor_id = fkId(d.vendor_id);
    po.notes = txt(d.notes) || null;
    return { message: `Purchase order #${po.id} updated.` };
  }));

  on('POST', '/api/purchase/manual', (p, d) => tx(st => {
    const items = truthy(d.items) ? d.items : [];
    if (!items.length) fail('Add at least one vehicle to the purchase.');
    const vendorId = fkId(d.vendor_id), reference = txt(d.reference);
    const po = insert(st, 'purchase_orders', { reference: reference || null, vendor_id: vendorId,
      source_file: 'manual entry', notes: null, date_created: now() });
    let added = 0;
    const errors = [];
    items.forEach((raw, i) => {
      let clean;
      try { clean = validateBike(st, raw || {}); } catch (e) {
        if (!(e instanceof HttpError)) throw e;
        errors.push(`Row ${i + 1}: ${e.data.error}`);
        return;
      }
      clean.vendor_id = vendorId || clean.vendor_id;
      clean.import_batch_ref = clean.import_batch_ref || reference || null;
      newBike(st, clean, { purchase_order_id: po.id });
      added++;
    });
    if (added === 0) fail('No vehicles saved. ' + errors.join(' '));
    let msg = `Purchase order #${po.id} created with ${added} vehicle(s).`;
    if (errors.length) msg += ' Some rows were skipped: ' + errors.join(' | ');
    return { message: msg, po_id: po.id, errors };
  }));

  // =========================================================================
  // RESERVATIONS (advance / partial invoice)
  // =========================================================================
  on('GET', '/api/reservations', () => { const st = S(); return [...st.reservations].sort(byIdDesc).map(r => resDict(st, r)); });
  on('GET', '/api/reservations/<rid>', ({ rid }) => resDict(S(), need(get(S(), 'reservations', rid))));

  /** _settle_if_paid: issue the invoice once fully paid. Returns the invoice no or null. */
  function settleIfPaid(st, res) {
    if (res.status !== 'Active') { const o = get(st, 'sales_orders', res.sales_order_id); return o ? o.invoice_no : null; }
    if (paidTotal(st, res) + 0.01 < res.net_amount) return null;
    const bike = get(st, 'inventory', res.inventory_id);
    const order = insert(st, 'sales_orders', { invoice_no: nextInvoiceNo(st), customer_id: res.customer_id,
      inventory_id: res.inventory_id, gross_amount: res.gross_amount, discount_amount: res.discount_amount,
      net_amount: res.net_amount, odometer_at_delivery: (bike ? bike.odometer : 0) || 0,
      payment_method: 'Reservation settled', date_issued: now() });
    if (bike) bike.status = 'Sold';
    res.status = 'Completed';
    res.sales_order_id = order.id;
    res.balance_amount = 0;
    return order.invoice_no;
  }

  on('POST', '/api/reservations/create', (p, d) => tx(st => {
    let invId, custId, discount, advance;
    try { invId = pyInt(d.inventory_id); custId = pyInt(d.customer_id); discount = fl(d.discount); advance = fl(d.advance); }
    catch (e) { fail('Invalid vehicle, customer, discount, or advance value.'); }
    const bike = get(st, 'inventory', invId);
    if (!bike) fail('Selected vehicle does not exist.');
    needAvailable(bike, 'This vehicle is already reserved.');
    if (!get(st, 'customers', custId)) fail('Selected customer does not exist.');
    if (discount < 0 || advance < 0) fail('Discount and advance cannot be negative.');
    if (discount > bike.sales_price) fail('Discount cannot exceed the sales price.');
    const net = round(bike.sales_price - discount, 2);
    if (advance > net) fail('Advance cannot exceed the net amount.');
    const method = getd(d, 'payment_method', 'Cash');
    const res = insert(st, 'reservations', { reservation_no: nextReservationNo(st), customer_id: custId,
      inventory_id: bike.id, gross_amount: bike.sales_price, discount_amount: discount, net_amount: net,
      advance_amount: advance, balance_amount: net - advance, payment_method: method, status: 'Active',
      sales_order_id: null, notes: txt(d.notes) || null, date_created: now() });
    bike.status = 'Reserved';
    if (advance > 0)
      insert(st, 'payments', { reservation_id: res.id, amount: advance, method, reference: 'Opening advance', date_created: now() });
    const invoiceNo = settleIfPaid(st, res);
    let msg = `Reservation ${res.reservation_no} created.`;
    if (invoiceNo) msg += ` Fully paid — Invoice ${invoiceNo} issued.`;
    return { message: msg, reservation_no: res.reservation_no, reservation_id: res.id, invoice_no: invoiceNo };
  }));

  on('POST', '/api/reservations/<rid>/payment', ({ rid }, d) => tx(st => {
    const res = need(get(st, 'reservations', rid));
    if (res.status !== 'Active') fail(`Reservation is already ${res.status.toLowerCase()}.`);
    let amount;
    try { amount = round(fl(d.amount), 2); } catch (e) { fail('Payment amount must be a number.'); }
    if (!(amount > 0)) fail('Payment amount must be greater than zero.');
    const balance = round(res.net_amount - paidTotal(st, res), 2);
    if (amount > balance + 0.01) fail(`Payment exceeds the outstanding balance (${round(balance, 0).toFixed(0)}).`);
    const method = str(truthy(d.method) ? d.method : 'Cash').trim();
    insert(st, 'payments', { reservation_id: res.id, amount, method, reference: txt(d.reference) || null, date_created: now() });
    res.balance_amount = round(res.net_amount - paidTotal(st, res), 2);
    const invoiceNo = settleIfPaid(st, res);
    const paid = paidTotal(st, res);
    let msg = `${method} payment of ${fmt0(amount)} recorded.`;
    if (invoiceNo) msg += ` Reservation fully paid — Invoice ${invoiceNo} issued.`;
    return { message: msg, paid_amount: paid, balance_amount: round(res.net_amount - paid, 2),
             invoice_no: invoiceNo, order_id: res.sales_order_id };
  }));

  on('POST', '/api/reservations/<rid>/cancel', ({ rid }) => tx(st => {
    const res = need(get(st, 'reservations', rid));
    if (res.status !== 'Active') fail(`Reservation is already ${res.status.toLowerCase()}.`);
    res.status = 'Cancelled';
    const bike = get(st, 'inventory', res.inventory_id);
    if (bike && bike.status === 'Reserved') bike.status = 'Available';
    return { message: `Reservation ${res.reservation_no} cancelled; vehicle released. ` +
                      'Recorded payments are retained for your records.' };
  }));

  // =========================================================================
  // SALES / INVOICING
  // =========================================================================
  on('POST', '/api/sales/create', (p, d) => tx(st => {
    let invId, custId, discount;
    try { invId = pyInt(d.inventory_id); custId = pyInt(d.customer_id); discount = fl(d.discount); }
    catch (e) { fail('Invalid vehicle, customer, or discount value.'); }
    if (discount < 0) fail('Discount cannot be negative.');
    const bike = get(st, 'inventory', invId);
    if (!bike) fail('Selected vehicle does not exist.');
    needAvailable(bike, 'This vehicle is reserved — complete it from Reservations.');
    if (!get(st, 'customers', custId)) fail('Selected customer does not exist.');
    if (discount > bike.sales_price) fail('Discount cannot exceed the sales price.');
    let odo;
    try { odo = pyFloat(truthy(d.odometer) ? d.odometer : bike.odometer || 0); } catch (e) { fail('Invalid odometer value.'); }
    const order = insert(st, 'sales_orders', { invoice_no: nextInvoiceNo(st), customer_id: custId, inventory_id: bike.id,
      gross_amount: bike.sales_price, discount_amount: discount, net_amount: bike.sales_price - discount,
      odometer_at_delivery: odo, payment_method: getd(d, 'payment_method', 'Cash'), date_issued: now() });
    bike.status = 'Sold';
    return { message: `Invoice ${order.invoice_no} recorded.`, invoice_no: order.invoice_no, order_id: order.id };
  }));

  on('GET', '/api/orders', () => { const st = S(); return [...st.sales_orders].sort(byIdDesc).map(o => orderDict(st, o)); });

  on('PUT', '/api/orders/<oid>', ({ oid }, d) => tx(st => {
    const order = need(get(st, 'sales_orders', oid));
    let discount, odo;
    try { discount = fl(getd(d, 'discount', order.discount_amount)); odo = fl(getd(d, 'odometer', order.odometer_at_delivery)); }
    catch (e) { fail('Discount and odometer must be numbers.'); }
    if (discount < 0) fail('Discount cannot be negative.');
    if (discount > order.gross_amount) fail('Discount cannot exceed the gross amount.');
    if (truthy(d.customer_id)) {
      let cust;
      try { cust = get(st, 'customers', pyInt(d.customer_id)); } catch (e) { cust = null; }
      if (!cust) fail('Selected customer does not exist.');
      order.customer_id = cust.id;
    }
    order.discount_amount = discount;
    order.net_amount = order.gross_amount - discount;
    order.odometer_at_delivery = odo;
    if (truthy(d.payment_method)) order.payment_method = d.payment_method;
    return { message: `Invoice ${order.invoice_no} updated.` };
  }));

  // =========================================================================
  // DOCUMENTS (js/pdf.js)
  // =========================================================================
  const PDF = () => globalThis.PDF;
  function orderParts(st, oid) {
    const order = need(get(st, 'sales_orders', oid));
    const customer = need(get(st, 'customers', order.customer_id)), bike = need(get(st, 'inventory', order.inventory_id));
    return { order: clone(order), customer: clone(customer), bike: clone(bike) };
  }
  function resParts(st, rid) {
    const res = need(get(st, 'reservations', rid));
    const customer = need(get(st, 'customers', res.customer_id)), bike = need(get(st, 'inventory', res.inventory_id));
    return { res: clone(res), customer: clone(customer), bike: clone(bike) };
  }
  const agreementName = p => `${p.customer.is_reseller ? 'Distribution' : 'Sale'}_Agreement_${p.order.invoice_no}.pdf`;

  on('GET', '/api/documents/pdi/<iid>', async ({ iid }) => {
    const bike = need(get(S(), 'inventory', iid));
    return new Doc(await PDF().pdi({ bike: clone(bike) }), `PDI_${bike.chassis_no}.pdf`);
  });
  on('GET', '/api/documents/agreement/<oid>', async ({ oid }) => {
    const parts = orderParts(S(), oid);
    return new Doc(await PDF().agreement(parts), agreementName(parts));
  });
  on('GET', '/api/documents/invoice/<oid>', async ({ oid }) => {
    const parts = orderParts(S(), oid);
    return new Doc(await PDF().invoice(parts), `Invoice_${parts.order.invoice_no}.pdf`);
  });
  on('GET', '/api/documents/reservation/<rid>', async ({ rid }) => {
    const parts = resParts(S(), rid);
    return new Doc(await PDF().reservation(parts), `Reservation_${parts.res.reservation_no}.pdf`);
  });
  on('GET', '/api/documents/leasing', async (p, d, q) => {
    let iid;
    try { iid = pyInt(q.get('inventory_id')); } catch (e) { fail('Bad request.'); }
    const bike = need(get(S(), 'inventory', iid));
    needAvailable(bike, 'This vehicle is reserved.');
    const params = { leasing_company: str(q.get('leasing_company')).trim(), applicant: str(q.get('applicant')).trim(),
                     down_payment: q.get('down_payment') || 0, term_months: str(q.get('term_months')).trim(),
                     price: q.get('price') || bike.sales_price, notes: str(q.get('notes')).trim() };
    return new Doc(await PDF().leasing({ bike: clone(bike), params }), 'Leasing_Proforma.pdf');
  });

  // =========================================================================
  // SHARE: build the PDFs, the phone's share sheet sends them (WhatsApp etc.)
  // =========================================================================
  /** Sri Lankan mobile -> 94XXXXXXXXX, else null. */
  function waNumber(phone) {
    const p = [...str(phone)].filter(ch => !' +-'.includes(ch)).join('');
    if (!/^\d+$/.test(p)) return null;
    if (p.length === 10 && p.startsWith('07')) return '94' + p.slice(1);
    if (p.length === 9 && p.startsWith('7')) return '94' + p;
    if (p.length === 11 && p.startsWith('947')) return p;
    return null;
  }
  const shareOut = (files, text, phone) => ({ files, text, phone, wa_url: `https://wa.me/${phone || ''}?text=${quote(text)}` });
  const fillVehicle = (tpl, b) => tpl.split('{vehicle}').join(`${b.brand} ${b.model}`);

  on('POST', '/api/share/order/<oid>', async ({ oid }, d) => {
    const st = S(), parts = orderParts(st, oid);
    const docs = truthy(d.documents) ? d.documents : ['invoice', 'agreement'];
    if (!Array.isArray(docs) || docs.some(x => !['invoice', 'agreement'].includes(x)))
      fail('Documents must be "invoice" and/or "agreement".');
    const phone = waNumber(truthy(d.phone) ? d.phone : parts.customer.phone);
    const text = txt(d.message) || fillVehicle(settingsOf(st).wa_message, parts.bike);
    const files = [];
    if (docs.includes('invoice')) files.push({ blob: await PDF().invoice(parts), filename: `Invoice_${parts.order.invoice_no}.pdf` });
    if (docs.includes('agreement')) files.push({ blob: await PDF().agreement(parts), filename: agreementName(parts) });
    return shareOut(files, text, phone);
  });
  on('POST', '/api/share/reservation/<rid>', async ({ rid }, d) => {
    const st = S(), parts = resParts(st, rid);
    const phone = waNumber(truthy(d.phone) ? d.phone : parts.customer.phone);
    const text = txt(d.message) || fillVehicle(settingsOf(st).wa_reservation_message, parts.bike);
    const files = [{ blob: await PDF().reservation(parts), filename: `Reservation_${parts.res.reservation_no}.pdf` }];
    return shareOut(files, text, phone);
  });
  on('POST', '/api/share/log', (p, d) => tx(st => {
    if (!['shared', 'cancelled', 'failed'].includes(d.status)) fail('Status must be shared, cancelled or failed.');
    const owner = {};
    try {
      if (truthy(d.sales_order_id)) owner.sales_order_id = need(get(st, 'sales_orders', pyInt(d.sales_order_id))).id;
      else if (truthy(d.reservation_id)) owner.reservation_id = need(get(st, 'reservations', pyInt(d.reservation_id))).id;
    } catch (e) { if (e instanceof HttpError) throw e; }
    if (!owner.sales_order_id && !owner.reservation_id) fail('Give a sales_order_id or reservation_id.');
    const docs = Array.isArray(d.documents) ? d.documents.join(',') : str(d.documents);
    const row = insert(st, 'share_log', { sales_order_id: owner.sales_order_id || null,
      reservation_id: owner.reservation_id || null, to_number: txt(d.to_number) || null, documents: docs,
      status: d.status, error: txt(d.error).slice(0, 500) || null, date_created: now() });
    return { message: 'Share logged.', id: row.id };
  }));
  const shareLogDict = l => ({ to_number: l.to_number, documents: l.documents, status: l.status, error: l.error || '',
                               date: ymdhm(l.date_created) });
  on('GET', '/api/share/log/order/<oid>', ({ oid }) =>
    S().share_log.filter(l => l.sales_order_id === oid).sort(byIdDesc).map(shareLogDict));
  on('GET', '/api/share/log/reservation/<rid>', ({ rid }) =>
    S().share_log.filter(l => l.reservation_id === rid).sort(byIdDesc).map(shareLogDict));

  // =========================================================================
  // BRANCH LINK (LINK_SPEC.md): ho.json <-> ehaliyagoda.json, the Branch screen, dispatch notes
  // =========================================================================
  const BRANCH_NAME = 'Prestige Bikes — Ehaliyagoda Branch';
  const arr = x => (Array.isArray(x) ? x : []);
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const byChassis = (st, ch) => st.inventory.find(b => b.chassis_no === ch);
  const heldFor = (st, no) => st.inventory.filter(b => b.held_for === no);
  function release(st, no) {
    for (const b of heldFor(st, no)) { b.status = 'Available'; b.held_for = null; }
  }
  const nextDnNo = st => nextSeq(st, 'dispatch_notes', 'dn_no', `HO-DN-${year()}-`);
  const bikeSnap = b => ({ ho_id: b.id, brand: b.brand, model: b.model, year: b.year, color: b.color || '',
    chassis_no: b.chassis_no, engine_no: b.engine_no, sales_price: b.sales_price, pdi_status: b.pdi_status,
    pdi_job_card_no: b.pdi_job_card_no || '', import_batch_ref: b.import_batch_ref || '', odometer: b.odometer || 0 });

  function build() {
    const st = S();
    return {
      v: 1, from: 'ho',
      stock: st.inventory.filter(b => b.status === 'Available' || (b.status === 'Reserved' && b.held_for))
        .sort((a, b) => a.id - b.id)
        .map(b => ({ ho_id: b.id, brand: b.brand, model: b.model, year: b.year, color: b.color || '',
                     chassis_no: b.chassis_no, engine_no: b.engine_no, sales_price: b.sales_price,
                     pdi_status: b.pdi_status, odometer: b.odometer || 0, held_for: b.held_for || null })),
      orders: Object.fromEntries(st.branch_orders.map(o =>
        [o.order_no, { status: o.status, reason: o.reason || '', bikes: o.bikes, dn_no: o.dn_no || null }])),
      dispatches: st.dispatch_notes.map(n => ({ dn_no: n.dn_no, order_no: n.order_no, date: n.date, bikes: n.bikes })),
      returns_received: arr(st.link.returns_done),
    };
  }

  /** Applies the branch file to st (a draft); returns notes. Deterministic, so the same file changes nothing twice. */
  function applyBranch(st, f) {
    const notes = [];
    let fresh = 0;
    for (const o of arr(f.orders)) {
      if (!o || !txt(o.order_no)) continue;
      const row = st.branch_orders.find(r => r.order_no === o.order_no);
      if (!row) {
        if (o.status !== 'Sent' && o.status !== 'Cancelled') continue;
        const problems = [];
        if (o.status === 'Sent') {
          for (const l of arr(o.lines)) {
            if (!l || typeof l !== 'object' || !txt(l.chassis_no)) continue;
            const b = byChassis(st, l.chassis_no);
            if (b && b.status === 'Available') { b.status = 'Reserved'; b.held_for = o.order_no; }
            else if (!b) problems.push(`${l.chassis_no}: not in HO stock.`);
            else if (b.held_for !== o.order_no)
              problems.push(`${l.chassis_no}: ${b.held_for ? `held for ${b.held_for}` : str(b.status).toLowerCase()}.`);
          }
          fresh++;
        }
        insert(st, 'branch_orders', { order_no: o.order_no, kind: o.kind === 'customer' ? 'customer' : 'restock',
          status: o.status === 'Sent' ? 'New' : 'Cancelled', date: str(o.date), lines: clone(arr(o.lines).filter(l => l && typeof l === 'object')),
          customer: o.customer || null, advance: o.advance || null, notes: str(o.notes), problems, reason: '',
          bikes: [], dn_no: null });
      } else if (o.status === 'Cancelled' && ['New', 'Accepted'].includes(row.status)) {
        row.status = 'Cancelled';
        release(st, row.order_no);
        notes.push(`Branch cancelled ${row.order_no}`);
      }
    }
    if (fresh) notes.push(`${fresh} new branch order${fresh === 1 ? '' : 's'}`);
    for (const dn of arr(f.received)) {
      const row = st.branch_orders.find(r => r.dn_no === dn && r.status === 'Dispatched');
      if (row) { row.status = 'Received'; notes.push(`Branch received ${dn}`); }
    }
    st.link.returns_done = arr(st.link.returns_done);
    for (const r of arr(f.returns)) {
      if (!r || !txt(r.note_no) || st.link.returns_done.includes(r.note_no)) continue;
      let n = 0;
      for (const ch of arr(r.chassis)) {
        const b = byChassis(st, ch);
        if (b && b.status === 'At Branch') { b.status = 'Available'; b.returned_from_branch = r.note_no; n++; }
      }
      st.link.returns_done.push(r.note_no);
      notes.push(`Return ${r.note_no}: ${plural(n, 'bike')} back in stock`);
    }
    st.link.branch = { branch_name: txt(f.branch_name) || BRANCH_NAME, account: f.account || null,
                       updated_at: f.updated_at || null };
    return notes;
  }

  async function apply(f) {
    if (!f || typeof f !== 'object' || f.from !== 'ehaliyagoda') throw new Error('ehaliyagoda.json is not a branch link file.');
    const probe = clone(S());
    const notes = applyBranch(probe, f);
    if (JSON.stringify(probe) === JSON.stringify(S())) return [];
    await tx(st => applyBranch(st, f));
    return notes;
  }

  const branchOrderDict = (st, o) => {
    const dn = o.dn_no ? st.dispatch_notes.find(n => n.dn_no === o.dn_no) : null;
    return { id: o.id, order_no: o.order_no, kind: o.kind, status: o.status, date: ymdhm(o.date), lines: o.lines,
             customer: o.customer, advance: o.advance, notes: o.notes || '', problems: o.problems || [],
             reason: o.reason || '', bikes: o.bikes || [], dn_no: o.dn_no || null, dispatch_id: dn ? dn.id : null };
  };
  on('GET', '/api/branch/orders', () => { const st = S(); return [...st.branch_orders].sort(byIdDesc).map(o => branchOrderDict(st, o)); });

  const same = (a, b) => str(a).trim().toLowerCase() === str(b).trim().toLowerCase();
  const pyIntOr = (v, dflt) => { try { return pyInt(v); } catch (e) { return dflt; } };
  on('POST', '/api/branch/orders/<id>/accept', ({ id }, d) => tx(st => {
    const o = need(get(st, 'branch_orders', id));
    if (o.status !== 'New') fail(`Order ${o.order_no} is ${o.status.toLowerCase()}.`);
    const free = b => b.status === 'Available' || b.held_for === o.order_no;
    const exact = [];
    for (const l of o.lines.filter(l => txt(l.chassis_no))) {
      const b = byChassis(st, l.chassis_no);
      if (!b || !free(b)) fail(`${l.chassis_no} is no longer available. Reject the order.`);
      exact.push(b);
    }
    let ids;
    try { ids = arr(d.bikes).map(pyInt); } catch (e) { fail('Invalid bike selection.'); }
    if (new Set(ids).size !== ids.length) fail('The same bike is picked twice.');
    let pool = [];
    for (const i of ids) {
      const b = get(st, 'inventory', i);
      if (!b) fail('Selected vehicle does not exist.');
      if (exact.includes(b)) continue;
      if (!free(b)) fail(`${b.chassis_no} is not available.`);
      pool.push(b);
    }
    // model lines: colour matches first, then any bike of the same brand + model
    const want = o.lines.filter(l => !txt(l.chassis_no)).map(l => ({ l, n: Math.max(pyIntOr(l.qty, 1), 1), got: [] }));
    for (const colourMust of [true, false]) {
      for (const w of want) {
        while (w.got.length < w.n) {
          const b = pool.find(b => same(b.brand, w.l.brand) && same(b.model, w.l.model) && (!colourMust || !txt(w.l.color) || same(b.color, w.l.color)));
          if (!b) break;
          w.got.push(b); pool = pool.filter(x => x !== b);
        }
      }
    }
    const short = want.find(w => w.got.length < w.n);
    if (short) fail(`Pick ${short.n} bike(s) for ${short.l.brand} ${short.l.model}${txt(short.l.color) ? ` (${short.l.color})` : ''}.`);
    if (pool.length) fail(`${pool[0].chassis_no} does not match any line of the order.`);
    const bikes = exact.concat(...want.map(w => w.got));
    for (const b of bikes) { b.status = 'Reserved'; b.held_for = o.order_no; }
    o.status = 'Accepted'; o.bikes = bikes.map(b => b.chassis_no); o.problems = [];
    return { message: `Order ${o.order_no} accepted: ${plural(bikes.length, 'bike')} held for the branch.` };
  }));
  on('POST', '/api/branch/orders/<id>/reject', ({ id }, d) => tx(st => {
    const o = need(get(st, 'branch_orders', id));
    if (!['New', 'Accepted'].includes(o.status)) fail(`Order ${o.order_no} is ${o.status.toLowerCase()}.`);
    if (!txt(d.reason)) fail('Give a reason for the branch.');
    release(st, o.order_no);
    o.status = 'Rejected'; o.reason = txt(d.reason); o.bikes = [];
    return { message: `Order ${o.order_no} rejected.` };
  }));

  on('POST', '/api/branch/orders/<id>/dispatch', ({ id }) => tx(st => {
    const o = need(get(st, 'branch_orders', id));
    if (o.status !== 'Accepted') fail('Only an accepted order can be dispatched.');
    const bikes = o.bikes.map(ch => byChassis(st, ch));
    if (!bikes.length || bikes.some(b => !b || b.held_for !== o.order_no)) fail('A bike of this order is no longer held. Reject the order.');
    const dn = insert(st, 'dispatch_notes', { dn_no: nextDnNo(st), order_no: o.order_no, branch_order_id: o.id, date: now(),
      branch_name: (st.link.branch && st.link.branch.branch_name) || BRANCH_NAME, bikes: bikes.map(bikeSnap) });
    for (const b of bikes) { b.status = 'At Branch'; b.held_for = null; b.branch_dn = dn.dn_no; }
    o.status = 'Dispatched'; o.dn_no = dn.dn_no;
    return { message: `Dispatch note ${dn.dn_no}: ${plural(bikes.length, 'bike')} sent to the branch.`,
             dn_no: dn.dn_no, dispatch_id: dn.id };
  }));

  on('GET', '/api/documents/dispatch/<id>', async ({ id }) => {
    const note = need(get(S(), 'dispatch_notes', id));
    return new Doc(await PDF().dispatchNote({ note: clone(note) }), `DispatchNote_${note.dn_no}.pdf`);
  });

  on('GET', '/api/branch/account', () => {
    const st = S(), br = st.link.branch || {}, a = br.account || {};
    const theirs = new Map(arr(a.at_branch).map(x => [x.chassis_no, x]));
    const soldThere = new Map(arr(a.sold).map(x => [x.chassis_no, x]));
    const atBranch = st.inventory.filter(b => b.status === 'At Branch').map(b => {
      const t = theirs.get(b.chassis_no) || {}; theirs.delete(b.chassis_no);
      return { id: b.id, brand: b.brand, model: b.model, color: b.color || '', chassis_no: b.chassis_no,
               dn_no: b.branch_dn || null, ho_price: b.sales_price,
               status: t.status || (soldThere.has(b.chassis_no) ? 'Sold' : 'At Branch'),
               sales_price: t.sales_price ?? null, cost_price: t.cost_price ?? null, cost_mode: t.cost_mode || null,
               margin: t.margin ?? null };
    });
    for (const t of theirs.values())   // known to the branch only (e.g. an HO row edited away)
      atBranch.push({ id: null, brand: t.brand, model: t.model, color: t.color || '', chassis_no: t.chassis_no, dn_no: null,
                      ho_price: null, status: t.status, sales_price: t.sales_price ?? null, cost_price: t.cost_price ?? null,
                      cost_mode: t.cost_mode || null, margin: t.margin ?? null });
    return { branch_name: br.branch_name || BRANCH_NAME, updated_at: br.updated_at ? ymdhm(br.updated_at) : null,
             synced: !!br.account, owed: Number(a.owed) || 0, margin_pct: a.margin_pct ?? null, sold: arr(a.sold),
             payments: arr(a.payments), at_branch: atBranch };
  });

  globalThis.Server = { request, waNumber, round, link: { own: 'ho.json', peer: 'ehaliyagoda.json', build, apply } };
})();
