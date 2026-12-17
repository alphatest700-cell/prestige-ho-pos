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
             vendor_id: b.vendor_id, vendor: v ? v.name : '', status: b.status, pdi_status: b.pdi_status };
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
    return { total: st.inventory.length, available: count('Available'), reserved: count('Reserved'),
             sold: count('Sold'), revenue: sumBy(st.sales_orders, o => o.net_amount) };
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

  on('POST', '/api/inventory', (p, d) => tx(st => {
    const bike = newBike(st, validateBike(st, d));
    return { message: 'Vehicle added to inventory.', id: bike.id };
  }));
  on('PUT', '/api/inventory/<iid>', ({ iid }, d) => tx(st => {
    const bike = need(get(st, 'inventory', iid));
    Object.assign(bike, validateBike(st, d, bike));
    if (has(d, 'status') && bike.status !== 'Sold') bike.status = d.status;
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
    if (bike.status === 'Sold') fail('This vehicle is already sold.');
    if (bike.status === 'Reserved') fail('This vehicle is already reserved.');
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
    if (bike.status === 'Sold') fail('This vehicle is already sold.');
    if (bike.status === 'Reserved') fail('This vehicle is reserved — complete it from Reservations.');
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

  globalThis.Server = { request, waNumber, round };
})();
