/*
 * js/pdf.js: the Head Office documents, a port of the PC pdf_fill.py (A4 595x842, Helvetica).
 * pdf-lib 1.17.1 only (vendor/pdf-lib.min.js, global PDFLib). pdf-lib and reportlab share the bottom-left
 * origin, so every coordinate below is copied straight from pdf_fill.py.
 * Classic script: sets globalThis.PDF. Every builder is async and returns a Blob (application/pdf).
 */
(function () {
  'use strict';
  const G = globalThis;
  const PAGE_W = 595, PAGE_H = 842, M = 45;
  const COMPANY = 'Auto Village';
  const BRAND = [0.827, 0.114, 0.141];   // #D31D24
  const HEADER = [0.04, 0.04, 0.05];     // near-black header band
  const WHITE = [1, 1, 1], INK = [0.1, 0.1, 0.1], GREY = [0.45, 0.45, 0.45], RULE = [0.85, 0.85, 0.85];
  const GREEN = [0.09, 0.5, 0.18];
  const LOGO = './img/logo_invoice.jpg', LOGO_DOC = './img/logo_doc.jpg';
  const PDI_TEMPLATE = './templates/PDI.pdf';
  const SALE_TEMPLATE = './templates/sale_agreement.pdf', DIST_TEMPLATE = './templates/distribution_agreement.pdf';

  // ---------------------------------------------------------------- assets
  let loader = async (path) => {
    const r = await fetch(path);
    if (!r.ok) throw new Error(`Could not load ${path} (${r.status})`);
    return new Uint8Array(await r.arrayBuffer());
  };
  const cache = new Map();
  function asset(path) {
    if (!cache.has(path)) cache.set(path, loader(path).catch((e) => { cache.delete(path); throw e; }));
    return cache.get(path);
  }

  // ---------------------------------------------------------------- values
  const v = (x) => (x === null || x === undefined) ? '' : String(x).trim();
  const num = (x) => { const n = Number(x || 0); return Number.isFinite(n) ? n : 0; };
  function money(n) {   // _money: f'{float(n):,.0f}'
    const x = Number(n ?? 0);
    return Number.isFinite(x) ? x.toLocaleString('en-US', { maximumFractionDigits: 0 }) : String(n);
  }
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const pad = (n) => String(n).padStart(2, '0');
  function toDate(x) {   // local 'YYYY-MM-DD[T ]HH:MM:SS[.ffffff]' -> Date; missing -> now
    if (x instanceof Date) return x;
    const m = v(x).match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/);
    return m ? new Date(+m[1], m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)) : new Date();
  }
  const dmy = (d) => `${pad(d.getDate())} ${MON[d.getMonth()]} ${d.getFullYear()}`;       // %d %b %Y
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;     // %Y-%m-%d
  const vehicle = (b) => [v(b.brand), v(b.model)].filter(Boolean).join(' ');
  const rgb = (c) => G.PDFLib.rgb(c[0], c[1], c[2]);

  // ---------------------------------------------------------------- drawing (reportlab canvas calls)
  async function pen(pdf, page) {
    const { StandardFonts } = G.PDFLib;
    const regular = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const ok = new Set(regular.getCharacterSet());   // WinAnsi: anything else (e.g. Sinhala) becomes '?'
    const clean = (s) => Array.from(String(s ?? '').replace(/[\r\n\t]+/g, ' ').replace(/[\x00-\x1f\x7f]/g, ''))
      .map((ch) => ok.has(ch.codePointAt(0)) ? ch : '?').join('');
    const st = { fill: [0, 0, 0], stroke: [0, 0, 0], font: regular, size: 12 };
    // reportlab stringWidth has no kerning; pdf-lib's widthOfTextAtSize adds it, so sum single glyphs
    const width = (t, f = st.font, z = st.size) => Array.from(t).reduce((a, ch) => a + f.widthOfTextAtSize(ch, z), 0);
    const c = {
      page, clean, regular, width,
      fill(col) { st.fill = col; },
      stroke(col) { st.stroke = col; },
      font(isBold, size) { st.font = isBold ? bold : regular; st.size = size; },
      text(s, x, y, align) {   // align: undefined (drawString) | 'right' | 'centre'
        const t = clean(s);
        if (!t) return;
        const w = align ? width(t) : 0;
        c.page.drawText(t, { x: align === 'right' ? x - w : align === 'centre' ? x - w / 2 : x, y,
          size: st.size, font: st.font, color: rgb(st.fill) });
      },
      rect(x, y, w, h) { c.page.drawRectangle({ x, y, width: w, height: h, color: rgb(st.fill) }); },
      line(x1, y1, x2, y2) { c.page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 1, color: rgb(st.stroke) }); },
      async image(path, x, y, w, h) {   // drawImage(preserveAspectRatio=True, anchor='c'); false if it can't load
        try {
          const img = await pdf.embedJpg(await asset(path));
          const k = Math.min(w / img.width, h / img.height), iw = img.width * k, ih = img.height * k;
          c.page.drawImage(img, { x: x + (w - iw) / 2, y: y + (h - ih) / 2, width: iw, height: ih });
          return true;
        } catch (e) { return false; }
      },
    };
    return c;
  }
  const blob = async (pdf) => new Blob([await pdf.save()], { type: 'application/pdf' });

  // ---------------------------------------------------------------- generated sheets (invoice, receipt, leasing)
  async function sheet() {
    const pdf = await G.PDFLib.PDFDocument.create();
    return [pdf, await pen(pdf, pdf.addPage([PAGE_W, PAGE_H]))];
  }

  // title: [text, size, y]; lines: font size + [[text, y]...] under it (right-aligned, white)
  async function header(c, fallback, title, size, lines) {
    c.fill(HEADER);
    c.rect(0, PAGE_H - 110, PAGE_W, 110);
    if (!await c.image(LOGO, M, PAGE_H - 92, 150, 52)) {
      c.fill(WHITE); c.font(true, 22); c.text(fallback, M, PAGE_H - 75);
    }
    c.fill(WHITE);
    c.font(true, title[1]); c.text(title[0], PAGE_W - M, PAGE_H - title[2], 'right');
    c.font(false, size);
    for (const [t, y] of lines) c.text(t, PAGE_W - M, PAGE_H - y, 'right');
  }

  function parties(c, leftLabel, rightLabel, rightName, rightLines) {
    const y = PAGE_H - 140;
    c.fill(GREY); c.font(true, 8);
    c.text(leftLabel, M, y);
    c.text(rightLabel, PAGE_W / 2 + 10, y);
    c.fill(INK); c.font(true, 11);
    c.text(COMPANY, M, y - 16);
    c.text(rightName, PAGE_W / 2 + 10, y - 16);
    c.font(false, 9);
    ['Indian Brand-New Bike Importers', 'Sri Lanka'].forEach((t, i) => c.text(t, M, y - 32 - i * 13));
    rightLines.forEach((t, i) => c.text(t, PAGE_W / 2 + 10, y - 32 - i * 13));
  }

  function buyerLines(cu) {
    const out = [];
    if (v(cu.address)) out.push(cu.address);
    if (v(cu.phone)) out.push('Tel: ' + cu.phone);
    if (v(cu.nic)) out.push('NIC: ' + cu.nic);
    out.push(cu.is_reseller ? 'Reseller' : 'Retail Customer');
    return out;
  }

  // vehicle table; returns the y of the rule under it
  function table(c, band, left, right, rows) {
    let y = PAGE_H - 240;
    c.fill(band); c.rect(M, y, PAGE_W - 2 * M, 22);
    c.fill(WHITE); c.font(true, 9);
    c.text(left, M + 8, y + 7);
    c.text(right, PAGE_W - M - 8, y + 7, 'right');
    y -= 4;
    c.fill(INK);
    rows.forEach(([desc, amt], i) => {
      const ry = y - 16 - i * 16;
      c.font(i === 0, i === 0 ? 9.5 : 8.5);
      if (i !== 0) c.fill([0.35, 0.35, 0.35]);
      c.text(desc, M + 8, ry);
      if (amt) { c.fill(INK); c.text(amt, PAGE_W - M - 8, ry, 'right'); }
    });
    const bottom = y - 16 - rows.length * 16 - 4;
    c.stroke(RULE); c.line(M, bottom, PAGE_W - M, bottom);
    return bottom;
  }

  // totals block: rows are [label, value, bold, color] or ['rule', width]; returns the y after the last row
  function totals(c, top, labelOff, rows) {
    let ty = top - 22;
    for (const [label, value, b, col] of rows) {
      if (label === 'rule') { c.stroke(RULE); c.line(PAGE_W - M - value, ty + 8, PAGE_W - M, ty + 8); continue; }
      c.font(b, b ? 11 : 9.5); c.fill(col || INK);
      c.text(label, PAGE_W - M - labelOff, ty, 'right');
      c.text(value, PAGE_W - M - 8, ty, 'right');
      ty -= 18;
    }
    return ty;
  }

  function labelled(c, y, label, value) {   // small grey caption with a value under it
    c.fill(GREY); c.font(true, 8); c.text(label, M, y);
    c.fill(INK); c.font(false, 10); c.text(value, M, y - 14);
  }

  function signFoot(c, rightSign, band, foot) {
    const sy = 130;
    c.stroke([0.6, 0.6, 0.6]);
    c.line(M, sy, M + 180, sy);
    c.line(PAGE_W - M - 180, sy, PAGE_W - M, sy);
    c.fill([0.4, 0.4, 0.4]); c.font(false, 8);
    c.text(`Authorized Signature & Stamp (${COMPANY})`, M, sy - 12);
    c.text(rightSign, PAGE_W - M - 180, sy - 12);
    c.fill(band); c.rect(0, 0, PAGE_W, 26);
    c.fill(WHITE); c.font(false, 7.5);
    c.text(foot, PAGE_W / 2, 9, 'centre');
  }

  const vehicleRows = (b, price, colourLine) => [
    [`${vehicle(b)}${v(b.year) ? ` (${v(b.year)})` : ''}`, money(price)],
    [`Chassis / VIN: ${v(b.chassis_no)}`, ''],
    [`Engine No: ${v(b.engine_no)}`, ''],
    [colourLine || `Colour: ${v(b.color) || '-'}`, ''],
  ];

  // fill_invoice
  async function invoice({ order, customer, bike }) {
    const o = order || {}, cu = customer || {}, b = bike || {};
    const [pdf, c] = await sheet();
    await header(c, 'PRESTIGE BIKES', ['INVOICE', 26, 62], 10, [[o.invoice_no, 80], [dmy(toDate(o.date_issued)), 94]]);
    parties(c, 'FROM', 'BILL TO', cu.name, buyerLines(cu));
    const bottom = table(c, BRAND, 'DESCRIPTION', 'AMOUNT (LKR)', vehicleRows(b, o.gross_amount,
      `Colour: ${v(b.color) || '-'}    Odometer: ${money(o.odometer_at_delivery || 0)} km`));
    const ty = totals(c, bottom, 110, [
      ['Subtotal', money(o.gross_amount)],
      ['Discount', '- ' + money(o.discount_amount)],
      ['rule', 230],
      ['TOTAL PAYABLE', money(o.net_amount), true, BRAND],
    ]);
    labelled(c, ty - 16, 'PAYMENT METHOD', v(o.payment_method) || 'Cash');
    signFoot(c, 'Customer Signature', BRAND,
      'DMT registration & insurance required before leaving showroom · Warranty per Vehicle Sale Agreement · Thank you for your business');
    return blob(pdf);
  }

  // fill_reservation_invoice
  async function reservation({ res, customer, bike }) {
    const r = res || {}, cu = customer || {}, b = bike || {};
    const [pdf, c] = await sheet();
    await header(c, 'PRESTIGE BIKES', ['ADVANCE RECEIPT', 21, 58], 9,
      [['Reservation / Partial Invoice', 74], [r.reservation_no, 88], [dmy(toDate(r.date_created)), 100]]);
    parties(c, 'FROM', 'RESERVED FOR', cu.name, buyerLines(cu));
    const bottom = table(c, HEADER, 'RESERVED VEHICLE', 'PRICE (LKR)', vehicleRows(b, r.gross_amount));
    const ty = totals(c, bottom, 130, [
      ['Subtotal', money(r.gross_amount)],
      ['Discount', '- ' + money(r.discount_amount)],
      ['Net Vehicle Price', money(r.net_amount)],
      ['rule', 250],
      ['Paid To Date', '- ' + money(num(r.net_amount) - num(r.balance_amount)), false, GREEN],
      ['BALANCE DUE', money(r.balance_amount), true, BRAND],
    ]);
    const py = ty - 16;
    labelled(c, py, 'ADVANCE PAID VIA', v(r.payment_method) || 'Cash');
    const noteY = py - 50;
    c.fill([0.97, 0.93, 0.86]); c.rect(M, noteY - 6, PAGE_W - 2 * M, 30);
    c.fill([0.6, 0.42, 0.05]); c.font(true, 8.5);
    c.text('VEHICLE RESERVED — held against the advance above. Balance payable on delivery; ' +
      'this is not a final tax invoice.', M + 10, noteY + 8);
    signFoot(c, 'Customer Signature', HEADER,
      'Advance is adjusted against the final invoice on delivery · Reservation subject to showroom terms · Thank you');
    return blob(pdf);
  }

  // fill_leasing_invoice
  async function leasing({ bike, params }) {
    const b = bike || {}, p = params || {}, now = new Date();
    const ref = v(p.ref) || `LEASE-PRO-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-` +
      `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const price = num(p.price || b.sales_price), down = Math.max(num(p.down_payment), 0);
    const term = p.term_months;
    const [pdf, c] = await sheet();
    await header(c, COMPANY, ['LEASING INVOICE', 19, 56], 9,
      [['Proforma for Leasing Facility', 72], [ref, 86], [dmy(now), 98]]);
    parties(c, 'FROM (DEALER)', 'TO (LEASING COMPANY)', v(p.leasing_company) || 'Leasing Company',
      [`Applicant: ${v(p.applicant) || '—'}`]);
    const bottom = table(c, HEADER, 'VEHICLE DESCRIPTION', 'PRICE (LKR)', vehicleRows(b, price));
    const ty = totals(c, bottom, 150, [
      ['Total Vehicle Price', money(price)],
      ['Customer Down Payment', '- ' + money(down), false, GREEN],
      ['rule', 260],
      ['AMOUNT TO FINANCE', money(Math.max(price - down, 0)), true, BRAND],
      ...(term ? [['Proposed Lease Term', `${term} months`]] : []),
    ]);
    const noteY = ty - 26;
    c.fill([0.90, 0.94, 1.0]); c.rect(M, noteY - 10, PAGE_W - 2 * M, 44);
    c.fill([0.15, 0.30, 0.6]); c.font(true, 8.5);
    c.text('PROFORMA INVOICE — issued solely to facilitate a leasing application before purchase.', M + 10, noteY + 18);
    c.font(false, 8);
    c.text('This is NOT a sale, tax invoice, or delivery order. The vehicle is not allocated until the lease is', M + 10, noteY + 5);
    c.text(`approved and a final invoice is issued by ${COMPANY}. Prices valid for 7 days.`, M + 10, noteY - 6);
    if (v(p.notes)) {
      c.fill(GREY); c.font(true, 8); c.text('NOTES', M, noteY - 30);
      c.fill(INK); c.font(false, 9); c.text(Array.from(String(p.notes)).slice(0, 110).join(''), M, noteY - 44);
    }
    signFoot(c, 'Leasing Company Officer', HEADER,
      `Proforma for leasing facilitation only · Subject to lease approval · ${COMPANY}`);
    return blob(pdf);
  }

  // dispatch note: HO -> branch stock transfer (no prices owed until the branch sells)
  async function dispatchNote({ note }) {
    const n = note || {}, bikes = n.bikes || [];
    const [pdf, c] = await sheet();
    await header(c, 'PRESTIGE BIKES', ['DISPATCH NOTE', 22, 60], 10, [[n.dn_no, 80], [dmy(toDate(n.date)), 94]]);
    parties(c, 'FROM', 'TO', v(n.branch_name) || 'Prestige Bikes — Ehaliyagoda Branch',
      ['Stock transfer from Head Office', `Branch order: ${v(n.order_no) || '-'}`]);
    const fit = (t, w) => { let s = c.clean(t); while (s && c.width(s) > w) s = s.slice(0, -1); return s; };
    const cols = [['#', 8, 14], ['VEHICLE', 26, 140], ['CHASSIS NO', 172, 110], ['ENGINE NO', 288, 100], ['COLOUR', 394, 60]];
    const band = (y) => {   // table header band at y (bottom edge)
      c.fill(BRAND); c.rect(M, y, PAGE_W - 2 * M, 22);
      c.fill(WHITE); c.font(true, 8.5);
      for (const [t, x] of cols) c.text(t, M + x, y + 7);
      c.text('PRICE (LKR)', PAGE_W - M - 8, y + 7, 'right');
    };
    let y = PAGE_H - 240;
    band(y);
    y -= 18;
    bikes.forEach((b, i) => {
      if (y < 60) {   // continuation page
        c.page = pdf.addPage([PAGE_W, PAGE_H]);
        c.fill(HEADER); c.rect(0, PAGE_H - 50, PAGE_W, 50);
        c.fill(WHITE); c.font(true, 12); c.text(`DISPATCH NOTE ${v(n.dn_no)} (continued)`, M, PAGE_H - 32);
        y = PAGE_H - 90; band(y); y -= 18;
      }
      c.fill(INK); c.font(false, 8.5);
      const cells = [String(i + 1), `${vehicle(b)}${v(b.year) ? ` (${v(b.year)})` : ''}`, v(b.chassis_no), v(b.engine_no), v(b.color) || '-'];
      cols.forEach(([, x, w], k) => c.text(fit(cells[k], w), M + x, y));
      c.text(money(b.sales_price), PAGE_W - M - 8, y, 'right');
      c.stroke(RULE); c.line(M, y - 6, PAGE_W - M, y - 6);
      y -= 18;
    });
    if (y < 180) { c.page = pdf.addPage([PAGE_W, PAGE_H]); y = PAGE_H - 60; }   // totals + signatures need room
    c.fill(BRAND); c.font(true, 11);
    c.text(`TOTAL (${bikes.length} bike${bikes.length === 1 ? '' : 's'})`, PAGE_W - M - 130, y - 6, 'right');
    c.text(money(bikes.reduce((s, b) => s + num(b.sales_price), 0)), PAGE_W - M - 8, y - 6, 'right');
    c.fill(GREY); c.font(false, 8);
    c.text('Prices are Head Office sales prices. This is a stock transfer, not a sale or tax invoice.', M, y - 26);
    const sy = 110;
    c.stroke([0.6, 0.6, 0.6]);
    c.line(M, sy, M + 180, sy);
    c.line(PAGE_W - M - 180, sy, PAGE_W - M, sy);
    c.fill([0.4, 0.4, 0.4]); c.font(false, 8);
    c.text('Dispatched by (Head Office)', M, sy - 12);
    c.text('Received by (Branch)', PAGE_W - M - 180, sy - 12);
    c.fill(HEADER); c.rect(0, 0, PAGE_W, 26);
    c.fill(WHITE); c.font(false, 7.5);
    c.text(`${COMPANY} · Head Office to branch stock transfer · Check every chassis and engine number on arrival`, PAGE_W / 2, 9, 'centre');
    return blob(pdf);
  }

  // ---------------------------------------------------------------- template overlays (_merge)
  // ops per page index: ['text', x, y, value, size, maxW?] | ['box', x0, y0, x1, y1] | ['logo', yBottom, yTop]
  async function overlay(template, pageOps) {
    const pdf = await G.PDFLib.PDFDocument.load(await asset(template));
    const pages = pdf.getPages(), c = await pen(pdf, null);
    for (const [i, ops] of Object.entries(pageOps)) {
      c.page = pages[i];
      for (const op of ops) {
        if (op[0] === 'box') {
          c.fill(WHITE); c.rect(op[1], op[2], op[3] - op[1], op[4] - op[2]);
        } else if (op[0] === 'logo') {   // _logo_ops: black cover over the old logo + the current one
          const [, y0, y1] = op, h = 210 / 5.126;
          c.fill([0, 0, 0]); c.rect(186, y0 - 5, 409 - 186, y1 - y0 + 10);
          await c.image(LOGO_DOC, 192.6, (y0 + y1) / 2 - h / 2, 210, h);
        } else {
          const [, x, y, value, size, maxW] = op;
          const t = c.clean(value);
          if (!t.trim()) continue;
          let z = size;   // _fit_size
          while (maxW && z > 6 && c.width(t, c.regular, z) > maxW) z -= 0.5;
          c.fill([0.06, 0.06, 0.06]); c.font(false, z); c.text(t, x, y);
        }
      }
    }
    return blob(pdf);
  }

  // fill_pdi
  async function pdi({ bike }) {
    const b = bike || {}, today = new Date();
    return overlay(PDI_TEMPLATE, { 0: [
      ['text', 118, 761, vehicle(b), 9, 175],
      ['text', 390, 761, b.chassis_no, 9, 165],
      ['text', 118, 741, b.engine_no, 9, 175],
      ['text', 390, 743, b.color, 9, 165],
      ['text', 168, 717, b.import_batch_ref, 9, 120],
      ['text', 388, 721, pad(today.getDate()), 9],          // PDI date: day blank
      ['text', 418, 721, pad(today.getMonth() + 1), 9],     // month blank (before the preprinted 2026)
      ['text', 390, 697, b.pdi_job_card_no, 9, 165],
    ] });
  }

  // fill_agreement: reseller -> distribution agreement, otherwise vehicle sale agreement
  async function agreement({ order, customer, bike }) {
    const o = order || {}, cu = customer || {}, b = bike || {};
    const d = ymd(toDate(o.date_issued));
    const odo = money(o.odometer_at_delivery || b.odometer || 0) + ' km';
    if (cu.is_reseller) {
      return overlay(DIST_TEMPLATE, {
        0: [
          ['logo', 724.9, 773.9],
          ['box', 177, 599, 248, 615],                       // cover "Prestige Bikes" (Supplier)
          ['text', 179, 603, COMPANY, 12],
          ['box', 176, 569, 333, 587],                       // cover [Insert Reseller Company Name]
          ['text', 179, 573, cu.name, 11, 150],
        ],
        1: [
          ['box', 42, 147, 250, 160],                        // cover "For: Prestige Bikes (Supplier)"
          ['text', 42, 152, `For: ${COMPANY} (Supplier)`, 11],
          ['text', 75, 121, d, 10],                          // Supplier date
          ['text', 330, 121, d, 10],                         // Reseller date
        ],
        2: [   // Part B: end-customer bundle
          ['logo', 657.4, 706.4],
          ['box', 177, 531, 280, 546],                       // cover "Prestige Bikes" (Original Importer)
          ['text', 179, 535, COMPANY, 11],
          ['box', 176, 503, 520, 519],                       // cover Selling Dealer placeholder
          ['text', 179, 506, cu.name, 10, 330],
          ['text', 205, 478, cu.name, 9, 330],               // Buyer Name
          ['text', 205, 397, vehicle(b), 9, 120],
          ['text', 418, 397, b.chassis_no, 9, 135],
          ['text', 205, 366, b.engine_no, 9, 120],
          ['text', 418, 366, odo, 9, 135],
        ],
        3: [
          ['text', 98, 281, cu.name, 9, 150],                // Buyer Full Name
          ['text', 75, 263, d, 10],                          // Buyer date
          ['text', 330, 248, d, 10],                         // Dealer date
        ],
      });
    }
    return overlay(SALE_TEMPLATE, {
      0: [
        ['logo', 724.9, 773.9],
        ['box', 177, 599, 248, 615],                         // cover "Prestige Bikes" (Seller)
        ['text', 179, 603, COMPANY, 12],
        ['text', 205, 574, cu.name, 11, 320],
        ['text', 210, 433, vehicle(b), 9, 95],
        ['text', 205, 391, b.chassis_no, 9, 98],
        ['text', 210, 348, b.year, 9, 95],
        ['text', 418, 391, b.engine_no, 9, 135],
        ['text', 418, 352, odo, 9, 135],
      ],
      2: [
        ['box', 42, 204, 232, 216],                          // cover "Seller (Prestige Bikes Representative)"
        ['text', 42, 209, `Seller (${COMPANY} Representative)`, 9.5],
        ['text', 78, 178, d, 10],                            // Seller date
        ['text', 333, 178, d, 10],                           // Buyer date
      ],
    });
  }

  G.PDF = {
    invoice, reservation, leasing, agreement, pdi, dispatchNote,
    setAssetLoader(fn) { loader = fn; cache.clear(); },
  };
})();
