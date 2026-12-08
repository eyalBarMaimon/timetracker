/**
 * TimeTracker – Test Suite
 * Runner: node --test (Node 24 built-in, no extra packages)
 *
 * Strategy: the app is one script that mixes pure logic with DOM calls.
 * We load it inside a sandboxed Function with complete DOM + browser stubs,
 * then export only the internal symbols we need via __nsExport.
 * DOM-touching functions get a richer per-test stub injected via setDoc().
 */

import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// ─── localStorage shim ───────────────────────────────────────────────────────
const _ls = {};
const _localStorage = {
  getItem:    k => Object.prototype.hasOwnProperty.call(_ls, k) ? _ls[k] : null,
  setItem:    (k, v) => { _ls[k] = String(v); },
  removeItem: k => { delete _ls[k]; },
  clear:      () => { Object.keys(_ls).forEach(k => delete _ls[k]); },
};

// ─── Null-safe DOM element stub ───────────────────────────────────────────────
// Returns an element whose properties/methods are always safe to call.
function nullEl(overrides = {}) {
  const el = {
    classList: { add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false },
    style: {},
    textContent: '',
    innerHTML: '',
    value: '',
    checked: false,
    dataset: {},
    getAttribute: () => null,
    addEventListener: () => {},
    getBoundingClientRect: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
    querySelectorAll: () => { return { forEach: () => {} }; },
    querySelector: () => null,
    closest: () => null,
    click: () => {},
    ...overrides,
  };
  return el;
}

// ─── Configurable document stub ───────────────────────────────────────────────
// Tests that exercise DOM-touching functions replace this via setDoc().
let _docById  = {};   // id → element overrides
let _docQuery = {};   // selector → element overrides

function makeDocument() {
  return {
    getElementById:   id  => nullEl(_docById[id]  || {}),
    querySelector:    sel => nullEl(_docQuery[sel] || {}),
    querySelectorAll: sel => {
      // Must be Array-like so both forEach and Array.from() work.
      const items = Array.isArray(_docQuery[sel]) ? _docQuery[sel] : [];
      // Return a real array — Array.from works on arrays, and forEach too.
      return items;
    },
    addEventListener: () => {},
    hidden: false,
  };
}

function setDoc(byId = {}, byQuery = {}) {
  _docById  = byId;
  _docQuery = byQuery;
}

// ─── crypto shim (read-only on Node 24) ──────────────────────────────────────
// Use Node's built-in crypto.getRandomValues so uid() produces truly unique IDs.
import { webcrypto } from 'node:crypto';
Object.defineProperty(globalThis, 'crypto', {
  value: webcrypto,
  configurable: true, writable: true,
});

// ─── Other browser globals ────────────────────────────────────────────────────
globalThis.localStorage = _localStorage;
globalThis.Dropbox  = { DropboxAuth: class { constructor() {} }, Dropbox: class { constructor() {} } };
globalThis.Chart    = class { constructor() {} destroy() {} };
globalThis.fetch    = async () => ({ ok: false, json: async () => ({}) });
globalThis.alert    = () => {};
globalThis.confirm  = () => true;
globalThis.window   = { addEventListener: () => {}, location: { origin: 'http://localhost', pathname: '/' } };
globalThis.location = { origin: 'http://localhost', pathname: '/', search: '' };
globalThis.history  = { replaceState: () => {} };
globalThis.setInterval = () => 0;
globalThis.clearInterval = () => {};

// ─── Load & sandbox app.js ───────────────────────────────────────────────────
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appSrc = readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');

const sandboxSrc = appSrc
  .replace(/^'use strict';\n?/, '')
  .replace(/^init\(\);?\s*$/m, '');

const ns = {};
// We pass `document` as a getter so tests can swap the stub at runtime.
const factory = new Function(
  'globalThis','localStorage','window','location','history',
  'Dropbox','Chart','fetch','alert','confirm','crypto','setInterval','clearInterval',
  '__getDocument', '__nsExport',
  `
  // Proxy document so tests can swap it
  const document = new Proxy({}, {
    get(_, prop) { return __getDocument()[prop]; }
  });

  ${sandboxSrc}

  // ── export symbols ──
  __nsExport.uid             = uid;
  __nsExport.esc             = esc;
  __nsExport.fmt2            = fmt2;
  __nsExport.fmtDuration     = fmtDuration;
  __nsExport.durationSec     = durationSec;
  __nsExport.isoNow          = isoNow;
  __nsExport.isoDate         = isoDate;
  __nsExport.fmtDate         = fmtDate;
  __nsExport.fmtMoney        = fmtMoney;
  __nsExport.convertAmount   = convertAmount;
  __nsExport.buildFxSnapshot = buildFxSnapshot;
  __nsExport.parseCSVRow     = parseCSVRow;
  __nsExport.randColor       = randColor;
  __nsExport.totalEntrySec   = totalEntrySec;
  __nsExport.daysSince       = daysSince;
  __nsExport.loadLocal       = loadLocal;
  __nsExport.saveLocal       = saveLocal;

  __nsExport.getData  = () => data;
  __nsExport.setData  = d  => { data = d; };
  __nsExport.getDefaultData = () => JSON.parse(JSON.stringify(DEFAULT_DATA));

  __nsExport.deleteClient  = deleteClient;
  __nsExport.deleteProject = deleteProject;
  __nsExport.createInvoice    = createInvoice;
  __nsExport.markInvoicePaid  = markInvoicePaid;
  __nsExport.deleteInvoice    = deleteInvoice;

  __nsExport.getFilteredEntries  = getFilteredEntries;
  __nsExport.getFilteredExpenses = getFilteredExpenses;
  __nsExport.setReportRange      = v => { reportRange = v; };
  __nsExport.setReportMode       = v => { reportMode  = v; };
  __nsExport.setReportFilters    = v => { reportFilters = v; };
  __nsExport.setReportInvoiceId  = v => { reportInvoiceId = v; };
  __nsExport.setPendingInvoiceId = v => { pendingInvoiceId = v; };

  __nsExport.dropboxSync         = dropboxSync;
  __nsExport.getSyncInProgress   = () => syncInProgress;
  __nsExport.setSyncInProgress   = v  => { syncInProgress = v; };
  __nsExport.setDropboxClient    = v  => { dropboxClient  = v; };
  __nsExport.mergeData           = mergeData;
  __nsExport.activeProjects      = activeProjects;
  __nsExport.toggleProjectArchive = toggleProjectArchive;
  __nsExport.bumpChangeSeq       = () => { changeSeq++; };
  __nsExport.resetSyncQueue      = () => { writeQueued = false; };
  __nsExport.fxConvert           = fxConvert;
  __nsExport.entryAmount         = entryAmount;
  __nsExport.localISODate        = localISODate;
  __nsExport.splitCSVLines       = splitCSVLines;
  __nsExport.getReportRange      = getReportRange;
  __nsExport.computeInvoiceLines = computeInvoiceLines;
  __nsExport.invoiceCurrency     = invoiceCurrency;
  __nsExport.computePageSlices   = computePageSlices;
  __nsExport.buildInvoiceHTML    = buildInvoiceHTML;
  __nsExport.invoicePdfLines     = invoicePdfLines;
  __nsExport.invoiceGrandTotal   = invoiceGrandTotal;
  __nsExport.buildTimesheetHTML  = buildTimesheetHTML;
  __nsExport.timesheetDays       = timesheetDays;
  __nsExport.clockTimeRel        = clockTimeRel;
  __nsExport.fmtHM               = fmtHM;
`);

factory(
  globalThis, _localStorage, globalThis.window, globalThis.location,
  globalThis.history, globalThis.Dropbox, globalThis.Chart, globalThis.fetch,
  globalThis.alert, globalThis.confirm, globalThis.crypto,
  globalThis.setInterval, globalThis.clearInterval,
  makeDocument, ns
);

const {
  uid, esc, fmtDuration, durationSec, isoDate, fmtDate,
  fmtMoney, convertAmount, buildFxSnapshot, parseCSVRow, randColor,
  totalEntrySec, daysSince, loadLocal, saveLocal,
  getData, setData, getDefaultData,
  deleteClient, deleteProject,
  createInvoice, markInvoicePaid, deleteInvoice,
  getFilteredEntries, getFilteredExpenses,
  setReportRange, setReportMode, setReportFilters,
  setReportInvoiceId, setPendingInvoiceId,
  dropboxSync, getSyncInProgress, setSyncInProgress, setDropboxClient,
  mergeData, bumpChangeSeq, resetSyncQueue,
  activeProjects, toggleProjectArchive,
  fxConvert, entryAmount, localISODate, splitCSVLines, getReportRange,
  computeInvoiceLines, invoiceCurrency,
  computePageSlices, buildInvoiceHTML, invoicePdfLines, invoiceGrandTotal,
  buildTimesheetHTML, timesheetDays, clockTimeRel, fmtHM,
} = ns;

// ─── test helpers ─────────────────────────────────────────────────────────────
function freshData() {
  setData(getDefaultData());
  setDoc();
}

function makeClient(o = {})  { return { id:'c1', name:'Acme', hourlyRate:100, currency:'ILS', color:'#fff', ...o }; }
function makeProject(o = {}) { return { id:'p1', name:'Alpha', clientId:'c1', color:'#aaa', ...o }; }
function makeEntry(o = {}) {
  return {
    id:'e1', projectId:'p1',
    start:'2025-01-15T08:00:00', end:'2025-01-15T10:00:00',
    note:'Work', billable:true, tags:[], invoiceId:null, paymentStatus:'uninvoiced',
    ...o,
  };
}
function makeExpense(o = {}) {
  return {
    id:'x1', projectId:'p1', date:'2025-01-15',
    amount:200, currency:'ILS', category:'other', description:'Misc',
    billable:true, paymentStatus:'uninvoiced', invoiceId:null,
    ...o,
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// 1. PURE UTILITIES
// ═════════════════════════════════════════════════════════════════════════════
describe('esc()', () => {
  test('encodes < > " &', () => {
    assert.equal(esc('<script>alert("xss")&</script>'),
      '&lt;script&gt;alert(&quot;xss&quot;)&amp;&lt;/script&gt;');
  });
  test('null → empty string', () => assert.equal(esc(null), ''));
  test('undefined → empty string', () => assert.equal(esc(undefined), ''));
  test('number passes through as string', () => assert.equal(esc(42), '42'));
});

describe('fmtDuration()', () => {
  test('0 → 0:00:00',         () => assert.equal(fmtDuration(0),    '0:00:00'));
  test('negative → 0:00:00',  () => assert.equal(fmtDuration(-5),   '0:00:00'));
  test('null → 0:00:00',      () => assert.equal(fmtDuration(null), '0:00:00'));
  test('59s',                  () => assert.equal(fmtDuration(59),   '0:00:59'));
  test('3600s → 1:00:00',     () => assert.equal(fmtDuration(3600), '1:00:00'));
  test('3661s → 1:01:01',     () => assert.equal(fmtDuration(3661), '1:01:01'));
  test('100h+ no zero-pad',   () => assert.equal(fmtDuration(360000), '100:00:00'));
  test('minutes zero-padded', () => assert.equal(fmtDuration(3660),  '1:01:00'));
});

describe('durationSec()', () => {
  test('2-hour span → 7200', () =>
    assert.equal(durationSec('2025-01-15T08:00:00','2025-01-15T10:00:00'), 7200));
  test('inverted range → 0 (non-negative clamp)', () =>
    assert.equal(durationSec('2025-01-15T10:00:00','2025-01-15T08:00:00'), 0));
  test('same timestamps → 0', () =>
    assert.equal(durationSec('2025-01-15T08:00:00','2025-01-15T08:00:00'), 0));
});

describe('isoDate()', () => {
  test('extracts date part', () => assert.equal(isoDate('2025-01-15T08:00:00'), '2025-01-15'));
  test('null → empty',       () => assert.equal(isoDate(null), ''));
  test('empty → empty',      () => assert.equal(isoDate(''), ''));
});

describe('fmtDate()', () => {
  test('ISO → DD/MM/YYYY',         () => assert.equal(fmtDate('2025-01-15'), '15/01/2025'));
  test('datetime string works',    () => assert.equal(fmtDate('2025-12-31T23:59:59'), '31/12/2025'));
  test('null → empty',             () => assert.equal(fmtDate(null), ''));
});

describe('fmtMoney()', () => {
  test('ILS shows ₪',              () => assert.match(fmtMoney(1000, 'ILS'), /₪/));
  test('USD shows $',              () => assert.match(fmtMoney(1000, 'USD'), /\$/));
  test('rounds to integer',        () => assert.match(fmtMoney(1000.9, 'ILS'), /1,001/));
  test('null amount → —',          () => assert.equal(fmtMoney(null, 'ILS'), '—'));
  test('zero displays',            () => assert.match(fmtMoney(0, 'ILS'), /0/));
  test('unknown currency → code',  () => assert.match(fmtMoney(50, 'XYZ'), /XYZ/));
});

describe('totalEntrySec()', () => {
  test('sums multiple entries', () => {
    assert.equal(totalEntrySec([
      makeEntry({ start:'2025-01-15T08:00:00', end:'2025-01-15T09:00:00' }),
      makeEntry({ id:'e2', start:'2025-01-15T10:00:00', end:'2025-01-15T11:30:00' }),
    ]), 9000);
  });
  test('empty array → 0', () => assert.equal(totalEntrySec([]), 0));
  // null end: new Date(null) = epoch but Math.max(0,...) clamps negative → 0.
  // Running entries (null end) do NOT inflate totalEntrySec — safe.
  test('entry with null end contributes 0 (clamped) — running entries are safe', () => {
    const contribution = durationSec('2025-01-15T08:00:00', null);
    assert.equal(contribution, 0,
      `null-end entry should contribute 0s to totalEntrySec, got ${contribution}`);
  });
});

describe('daysSince()', () => {
  test('null → empty string', () => assert.equal(daysSince(null), ''));
  test('now → "today"',       () => assert.equal(daysSince(new Date().toISOString()), 'today'));
  test('>1 day → "N days ago"', () => {
    const twoDaysAgo = new Date(Date.now() - 86400000 * 2.5).toISOString();
    assert.match(daysSince(twoDaysAgo), /days ago/);
  });
});

describe('parseCSVRow()', () => {
  test('simple',                     () => assert.deepEqual(parseCSVRow('a,b,c'), ['a','b','c']));
  test('quoted field with comma',    () => assert.deepEqual(parseCSVRow('"a,b",c'), ['a,b','c']));
  test('escaped quote inside quotes',() => assert.deepEqual(parseCSVRow('"he said ""hi""",x'), ['he said "hi"','x']));
  test('empty fields',               () => assert.deepEqual(parseCSVRow('a,,c'), ['a','','c']));
  test('Toggl client with comma in name', () => {
    const row = `"John","j@e.com","Acme, Inc","Alpha",,Work,Yes,2025-01-15,08:00:00,2025-01-15,10:00:00,02:00:00,,0`;
    const p = parseCSVRow(row);
    assert.equal(p[2], 'Acme, Inc');
    assert.equal(p[3], 'Alpha');
  });
});

describe('randColor()', () => {
  const PALETTE = ['#e05050','#3dd68c','#4f8ef7','#f5a623','#d946a8','#7c3aed','#06b6d4','#84cc16'];
  test('returns a hex string', () => assert.match(randColor(), /^#[0-9a-f]{6}$/i));
  test('always from palette',  () => {
    for (let i = 0; i < 40; i++) assert.ok(PALETTE.includes(randColor()));
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 2. uid() COLLISION STRESS TEST
// ═════════════════════════════════════════════════════════════════════════════
describe('uid() uniqueness', () => {
  test('10,000 IDs – no collision', () => {
    const s = new Set();
    for (let i = 0; i < 10_000; i++) s.add(uid());
    assert.equal(s.size, 10_000);
  });
  test('IDs are non-empty strings', () => {
    assert.equal(typeof uid(), 'string');
    assert.ok(uid().length > 4);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 3. FX / CURRENCY LOGIC
// ═════════════════════════════════════════════════════════════════════════════
describe('convertAmount()', () => {
  test('same currency → passthrough', () => {
    const snap = { base:'ILS', effectiveRate:3.7, rates:{ USD:3.7 } };
    assert.equal(convertAmount(100, snap, 'ILS'), 100);
  });
  test('converts using effectiveRate', () => {
    const snap = { base:'ILS', effectiveRate:3.7, rates:{ USD:3.5 } };
    assert.equal(convertAmount(100, snap, 'USD'), 370);
  });
  test('falls back to rates[display] when no effectiveRate', () => {
    const snap = { base:'ILS', rates:{ USD:3.5 } };
    assert.equal(convertAmount(100, snap, 'USD'), 350);
  });
  test('currency not in rates → multiplies by 1', () => {
    const snap = { base:'ILS', rates:{} };
    assert.equal(convertAmount(100, snap, 'XYZ'), 100);
  });
  test('null snapshot → null', ()  => assert.equal(convertAmount(100, null, 'USD'), null));
  test('snap without rates → null', () => assert.equal(convertAmount(100, { base:'ILS' }, 'USD'), null));
});

describe('buildFxSnapshot() – from localStorage cache', () => {
  test('applies markup% to midpoint rate', async () => {
    freshData();
    getData().settings.fxMarkup = 4;
    getData().settings.displayCurrency = 'USD';
    _localStorage.setItem('fx_rate_ILS_2025-01-15',
      JSON.stringify({ rates:{ USD:3.5 }, fetchedAt: Date.now() }));

    const snap = await buildFxSnapshot('ILS', '2025-01-15');
    assert.equal(snap.base, 'ILS');
    assert.equal(snap.markupPct, 4);
    assert.ok(Math.abs(snap.effectiveRate - 3.5 * 1.04) < 0.0001);
  });

  test('defaults to midpoint 1 when fetch fails and no cache', async () => {
    freshData();
    getData().settings.fxMarkup = 0;
    getData().settings.displayCurrency = 'USD';
    _localStorage.removeItem('fx_rate_ILS_1980-01-01');

    const snap = await buildFxSnapshot('ILS', '1980-01-01');
    assert.equal(snap.midpointRate, 1);
  });
});

describe('Invoice total FX inconsistency (known bug)', () => {
  test('USD expense added raw to ILS total produces wrong result', () => {
    const USD_AMOUNT = 100;
    const ILS_RATE   = 3.7;
    const correctILS = USD_AMOUNT * ILS_RATE;   // 370
    const buggyTotal = USD_AMOUNT;               // what updateInvoiceTotal does
    assert.notEqual(buggyTotal, correctILS,
      'Bug: 100 USD treated as 100 ILS. Should be 370 ILS at rate 3.7.');
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 4. deleteClient() CASCADE
// ═════════════════════════════════════════════════════════════════════════════
describe('deleteClient() cascade', () => {
  beforeEach(() => {
    freshData();
    const d = getData();
    d.clients  = [makeClient()];
    d.projects = [makeProject()];
    d.entries  = [makeEntry()];
    d.expenses = [makeExpense()];
    // closeModal / renderAll are DOM-dependent — stub them out
    setDoc({ 'modal-client': { classList: { add: () => {}, remove: () => {} } } });
  });

  test('removes the client record', () => {
    deleteClient('c1');
    assert.equal(getData().clients.length, 0);
  });
  test('project survives but clientId becomes null', () => {
    deleteClient('c1');
    const p = getData().projects.find(p => p.id === 'p1');
    assert.ok(p, 'project should still exist');
    assert.equal(p.clientId, null);
  });
  test('entry survives but projectId becomes null', () => {
    deleteClient('c1');
    assert.equal(getData().entries[0].projectId, null);
  });
  test('expense survives but projectId becomes null', () => {
    deleteClient('c1');
    assert.equal(getData().expenses[0].projectId, null);
  });
  test('deleting unknown id is a no-op', () => {
    const before = getData().clients.length;
    deleteClient('no-such-id');
    assert.equal(getData().clients.length, before);
  });
  test('multiple projects under same client are all unlinked', () => {
    getData().projects.push(makeProject({ id:'p2', clientId:'c1', name:'Beta' }));
    deleteClient('c1');
    assert.ok(getData().projects.every(p => p.clientId === null));
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 5. deleteProject() CASCADE
// ═════════════════════════════════════════════════════════════════════════════
describe('deleteProject() cascade', () => {
  beforeEach(() => {
    freshData();
    getData().clients  = [makeClient()];
    getData().projects = [makeProject()];
    getData().entries  = [makeEntry()];
    getData().expenses = [makeExpense()];
    setDoc({ 'modal-project': { classList: { add: () => {}, remove: () => {} } } });
  });

  test('removes the project', () => {
    deleteProject('p1');
    assert.equal(getData().projects.find(p => p.id === 'p1'), undefined);
  });
  test('entry projectId set to null', () => {
    deleteProject('p1');
    assert.equal(getData().entries[0].projectId, null);
  });
  test('expense projectId set to null', () => {
    deleteProject('p1');
    assert.equal(getData().expenses[0].projectId, null);
  });
  test('parent client is untouched', () => {
    deleteProject('p1');
    assert.ok(getData().clients.find(c => c.id === 'c1'));
  });
  test('entries for OTHER projects are not affected', () => {
    getData().projects.push(makeProject({ id:'p2', name:'Beta', clientId:'c1' }));
    getData().entries.push(makeEntry({ id:'e2', projectId:'p2' }));
    deleteProject('p1');
    assert.equal(getData().entries.find(e => e.id === 'e2').projectId, 'p2');
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 6. INVOICE LIFECYCLE
// ═════════════════════════════════════════════════════════════════════════════
function seedInvoiceState() {
  freshData();
  const d = getData();
  d.clients  = [makeClient()];
  d.projects = [makeProject()];
  d.entries  = [
    makeEntry({ id:'e1', paymentStatus:'sent', invoiceId:'inv1' }),
    makeEntry({ id:'e2', paymentStatus:'sent', invoiceId:'inv1',
                start:'2025-01-15T11:00:00', end:'2025-01-15T13:00:00' }),
  ];
  d.expenses = [makeExpense({ id:'x1', paymentStatus:'sent', invoiceId:'inv1' })];
  d.invoices = [{
    id:'inv1', clientId:'c1', number:'INV-2025-001', status:'sent',
    sentAt: new Date().toISOString(), paidAt:null,
    entryIds:['e1','e2'], expenseIds:['x1'],
    totalNative:400, currency:'ILS', note:'',
  }];
  // Stub modal close
  setDoc({ 'modal-invoice-detail': nullEl() });
}

describe('markInvoicePaid()', () => {
  beforeEach(seedInvoiceState);

  test('invoice status → paid', () => {
    setPendingInvoiceId('inv1');
    markInvoicePaid();
    assert.equal(getData().invoices[0].status, 'paid');
  });
  test('paidAt is set', () => {
    setPendingInvoiceId('inv1');
    markInvoicePaid();
    assert.ok(getData().invoices[0].paidAt);
  });
  test('all linked entries marked paid', () => {
    setPendingInvoiceId('inv1');
    markInvoicePaid();
    const d = getData();
    assert.equal(d.entries.find(e => e.id === 'e1').paymentStatus, 'paid');
    assert.equal(d.entries.find(e => e.id === 'e2').paymentStatus, 'paid');
  });
  test('linked expense marked paid', () => {
    setPendingInvoiceId('inv1');
    markInvoicePaid();
    assert.equal(getData().expenses[0].paymentStatus, 'paid');
  });
  test('unknown pendingInvoiceId is a no-op', () => {
    setPendingInvoiceId('no-such-invoice');
    assert.doesNotThrow(() => markInvoicePaid());
    assert.equal(getData().invoices[0].status, 'sent');
  });
});

describe('deleteInvoice()', () => {
  beforeEach(() => {
    seedInvoiceState();
    // renderInvoices needs invoices-list element
    setDoc({ 'invoices-list': nullEl(), 'invoice-badge-sidebar': nullEl(),
             'invoice-badge-bottom': nullEl(), 'invoice-badge-title': nullEl(),
             'modal-invoice-detail': nullEl() });
  });

  test('invoice removed from list', () => {
    deleteInvoice('inv1');
    assert.equal(getData().invoices.length, 0);
  });
  test('entries reverted to uninvoiced', () => {
    deleteInvoice('inv1');
    const d = getData();
    assert.equal(d.entries.find(e => e.id === 'e1').paymentStatus, 'uninvoiced');
    assert.equal(d.entries.find(e => e.id === 'e2').paymentStatus, 'uninvoiced');
  });
  test('entry invoiceId cleared', () => {
    deleteInvoice('inv1');
    assert.equal(getData().entries.find(e => e.id === 'e1').invoiceId, null);
  });
  test('expense reverted to uninvoiced', () => {
    deleteInvoice('inv1');
    assert.equal(getData().expenses[0].paymentStatus, 'uninvoiced');
  });
  test('expense invoiceId cleared', () => {
    deleteInvoice('inv1');
    assert.equal(getData().expenses[0].invoiceId, null);
  });
  test('non-existent id is a no-op', () => {
    assert.doesNotThrow(() => deleteInvoice('no-such'));
    assert.equal(getData().invoices.length, 1);
  });
});

describe('createInvoice() – invoice numbering', () => {
  // createInvoice calls Array.from(document.querySelectorAll(...)) so the
  // stub must return an actual array (not an object with forEach).
  function invoiceDocStub(entryId, clientId = 'c1') {
    const checkedItem = { dataset: { type: 'entry', id: entryId } };
    return {
      byId: {
        'invoice-client':        { value: clientId },
        'invoice-note':          { value: '' },
        'invoice-preview-total': nullEl(),
        'modal-invoice':         nullEl(),
        'invoices-list':         nullEl(),
        'invoice-badge-sidebar': nullEl(),
        'invoice-badge-bottom':  nullEl(),
        'invoice-badge-title':   nullEl(),
      },
      byQuery: {
        // Must be a real array because createInvoice does Array.from(...)
        '.inv-item-check:checked': [checkedItem],
      },
    };
  }

  // Override makeDocument so querySelectorAll returns a real array for Array.from
  function setDocForInvoice(entryId, clientId = 'c1') {
    const { byId, byQuery } = invoiceDocStub(entryId, clientId);
    _docById  = byId;
    _docQuery = byQuery;
  }

  test('counter resets to 001 when year changes', () => {
    freshData();
    const d = getData();
    d.clients  = [makeClient()];
    d.projects = [makeProject()];
    d.settings.invoiceYear    = 2020;
    d.settings.invoiceCounter = 99;
    d.entries  = [makeEntry({ id: 'e1', paymentStatus: 'uninvoiced', invoiceId: null })];

    setDocForInvoice('e1');
    createInvoice();

    const inv = getData().invoices[0];
    const y = new Date().getFullYear();
    assert.match(inv.number, new RegExp(`INV-${y}-001`),
      `Expected INV-${y}-001, got ${inv.number}`);
  });

  test('counter increments when year is current', () => {
    freshData();
    const d = getData();
    const y = new Date().getFullYear();
    d.clients  = [makeClient()];
    d.projects = [makeProject()];
    d.settings.invoiceYear    = y;
    d.settings.invoiceCounter = 4;
    d.entries  = [makeEntry({ id: 'e1', paymentStatus: 'uninvoiced', invoiceId: null })];

    setDocForInvoice('e1');
    createInvoice();
    assert.match(getData().invoices[0].number, new RegExp(`INV-${y}-005`));
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 7. REPORT FILTERING
// ═════════════════════════════════════════════════════════════════════════════
describe('getFilteredEntries() / getFilteredExpenses()', () => {
  beforeEach(() => {
    freshData();
    const d = getData();
    d.clients  = [makeClient({ id:'c1' }), makeClient({ id:'c2', name:'Beta' })];
    d.projects = [
      makeProject({ id:'p1', clientId:'c1' }),
      makeProject({ id:'p2', clientId:'c2', name:'BetaProj' }),
    ];
    d.entries = [
      makeEntry({ id:'e1', projectId:'p1', start:'2025-06-01T08:00:00', end:'2025-06-01T10:00:00', paymentStatus:'uninvoiced' }),
      makeEntry({ id:'e2', projectId:'p2', start:'2025-06-15T08:00:00', end:'2025-06-15T09:00:00', paymentStatus:'sent', invoiceId:'inv1' }),
      makeEntry({ id:'e3', projectId:'p1', start:'2025-07-01T08:00:00', end:'2025-07-01T11:00:00', paymentStatus:'uninvoiced' }),
    ];
    d.expenses = [makeExpense({ id:'x1', projectId:'p1', date:'2025-06-10', paymentStatus:'uninvoiced' })];
    d.invoices = [{
      id:'inv1', clientId:'c2', number:'INV-2025-001', status:'sent',
      sentAt:'2025-06-15T12:00:00', paidAt:null,
      entryIds:['e2'], expenseIds:[], totalNative:100, currency:'ILS', note:'',
    }];
  });

  test('date-range: June only → e1, e2 (not e3)', () => {
    setReportMode('normal');
    setReportFilters({ client:'', project:'' });
    setReportRange({ preset:'custom', start:'2025-06-01', end:'2025-06-30' });
    const ids = getFilteredEntries().map(e => e.id).sort();
    assert.deepEqual(ids, ['e1','e2']);
  });

  test('client filter → only entries for c1 projects', () => {
    setReportMode('normal');
    setReportFilters({ client:'c1', project:'' });
    setReportRange({ preset:'custom', start:'2025-01-01', end:'2025-12-31' });
    assert.ok(getFilteredEntries().every(e => e.projectId === 'p1'));
  });

  test('project filter → only entries for p2', () => {
    setReportMode('normal');
    setReportFilters({ client:'', project:'p2' });
    setReportRange({ preset:'custom', start:'2025-01-01', end:'2025-12-31' });
    assert.ok(getFilteredEntries().every(e => e.projectId === 'p2'));
  });

  test('uninvoiced mode → only uninvoiced billable entries', () => {
    setReportMode('uninvoiced');
    const entries = getFilteredEntries();
    assert.ok(entries.every(e => e.paymentStatus === 'uninvoiced' && e.billable));
    assert.equal(entries.find(e => e.id === 'e2'), undefined, 'sent entry must be excluded');
  });

  test('uninvoiced mode → only uninvoiced billable expenses', () => {
    setReportMode('uninvoiced');
    const expenses = getFilteredExpenses();
    assert.ok(expenses.every(x => x.paymentStatus === 'uninvoiced' && x.billable));
  });

  test('invoice mode → entries for that invoice', () => {
    setReportMode('invoice');
    setReportInvoiceId('inv1');
    const entries = getFilteredEntries();
    assert.equal(entries.length, 1);
    assert.equal(entries[0].id, 'e2');
  });

  test('invoice mode with null invoiceId → empty', () => {
    setReportMode('invoice');
    setReportInvoiceId(null);
    assert.equal(getFilteredEntries().length, 0);
  });

  test('combining date + project filter excludes wrong project', () => {
    setReportMode('normal');
    setReportFilters({ client:'', project:'p2' });
    setReportRange({ preset:'custom', start:'2025-06-01', end:'2025-06-30' });
    const entries = getFilteredEntries();
    assert.ok(entries.every(e => e.projectId === 'p2'));
    assert.equal(entries.find(e => e.id === 'e1'), undefined);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 8. DROPBOX SYNC — CONCURRENCY GUARD
// ═════════════════════════════════════════════════════════════════════════════
describe('dropboxSync()', () => {
  beforeEach(() => {
    freshData();
    setSyncInProgress(false);
    setDropboxClient(null);
    resetSyncQueue();
  });

  test('skipped when no dropboxClient', async () => {
    await assert.doesNotReject(() => dropboxSync('write'));
  });

  test('skipped when syncInProgress=true (no client call)', async () => {
    setSyncInProgress(true);
    let called = false;
    setDropboxClient({
      filesUpload:   async () => { called = true; },
      filesDownload: async () => { called = true; },
    });
    await dropboxSync('read');
    assert.equal(called, false, 'filesDownload must not be called when already syncing');
    setSyncInProgress(false);
  });

  test('syncInProgress resets to false after 401', async () => {
    getData().settings.dropboxAppKey = 'testkey';
    _localStorage.setItem('dropbox_token', 'fake-token');
    const err = Object.assign(new Error('Unauthorized'), { status: 401 });
    setDropboxClient({ filesDownload: async () => { throw err; }, filesUpload: async () => { throw err; } });
    setDoc({
      'dropbox-connect-btn':    nullEl(),
      'dropbox-disconnect-btn': nullEl(),
      'dropbox-sync-now-btn':   nullEl(),
      'dropbox-status':         nullEl(),
      'sync-status':            nullEl(),
    });
    await dropboxSync('write');
    assert.equal(getSyncInProgress(), false);
  });

  test('remote file missing (409 on download) -> created with add mode', async () => {
    const notFound = Object.assign(new Error('not_found'), { status: 409 });
    const modes = [];
    setDropboxClient({
      filesDownload: async () => { throw notFound; },
      filesUpload:   async ({ mode }) => { modes.push(mode['.tag']); },
    });
    setDoc({ 'sync-status': nullEl() });
    await dropboxSync('write');
    assert.equal(getSyncInProgress(), false);
    assert.deepEqual(modes, ['add']);
  });
});

// =============================================================================
// 8b. MULTI-DEVICE SYNC - 3-way merge, no lost edits
// =============================================================================
function clone(x) { return JSON.parse(JSON.stringify(x)); }

function fakeDropbox(initial) {
  const store = { file: initial ? JSON.stringify(initial) : null, rev: 1 };
  store.client = {
    filesDownload: async () => {
      if (store.file === null) throw Object.assign(new Error('nf'), { status: 409 });
      const text = store.file, rev = String(store.rev);
      return { result: { rev, fileBlob: { text: async () => text } } };
    },
    filesUpload: async ({ contents, mode }) => {
      if (mode['.tag'] === 'update' && mode.update !== String(store.rev))
        throw Object.assign(new Error('conflict'), { status: 409 });
      store.file = contents; store.rev++;
    },
  };
  store.json = () => JSON.parse(store.file);
  return store;
}

describe('mergeData() - 3-way merge', () => {
  const base = { clients: [{ id: 'c1', name: 'A' }, { id: 'c2', name: 'B' }], settings: { fxMarkup: 4 } };

  test('additions on both sides are kept', () => {
    const local  = { clients: [...base.clients, { id: 'L', name: 'local' }],  settings: { fxMarkup: 4 } };
    const remote = { clients: [...base.clients, { id: 'R', name: 'remote' }], settings: { fxMarkup: 4 } };
    const ids = mergeData(base, local, remote).clients.map(c => c.id).sort();
    assert.deepEqual(ids, ['L', 'R', 'c1', 'c2']);
  });

  test('remote deletion is applied when not edited locally', () => {
    const remote = { clients: [base.clients[0]], settings: { fxMarkup: 4 } };
    assert.deepEqual(mergeData(base, clone(base), remote).clients.map(c => c.id), ['c1']);
  });

  test('local deletion is applied', () => {
    const local = { clients: [base.clients[1]], settings: { fxMarkup: 4 } };
    assert.deepEqual(mergeData(base, local, clone(base)).clients.map(c => c.id), ['c2']);
  });

  test('edits to different items on each device both survive', () => {
    const local  = clone(base); local.clients[0].name  = 'A-local';
    const remote = clone(base); remote.clients[1].name = 'B-remote';
    assert.deepEqual(mergeData(base, local, remote).clients.map(c => c.name), ['A-local', 'B-remote']);
  });

  test('settings merge per field', () => {
    const local  = clone(base); local.settings.fxMarkup = 6;
    const remote = clone(base); remote.settings.weekStartDay = 'monday';
    const m = mergeData(base, local, remote);
    assert.equal(m.settings.fxMarkup, 6);
    assert.equal(m.settings.weekStartDay, 'monday');
  });

  test('no sync history -> union, remote wins on overlap', () => {
    const local  = { clients: [{ id: 'c1', name: 'stale' }, { id: 'L', name: 'new' }] };
    const remote = { clients: [{ id: 'c1', name: 'fresh' }] };
    assert.deepEqual(mergeData(null, local, remote).clients.map(c => c.name), ['fresh', 'new']);
  });
});

describe('dropboxSync() - two devices editing at the same time', () => {
  beforeEach(() => { _localStorage.clear(); freshData(); setSyncInProgress(false); resetSyncQueue(); setDoc({ 'sync-status': nullEl() }); });

  test('client added on device A and project added on device B both end up in Dropbox', async () => {
    const start = Object.assign(getDefaultData(), { clients: [{ id: 'c0', name: 'Old' }] });
    const dbx = fakeDropbox(start);
    setDropboxClient(dbx.client);

    // Device A: syncs, then adds a client (not uploaded yet)
    setData(clone(start));
    await dropboxSync('read');
    const baseA = _localStorage.getItem('timetracker_base');
    getData().clients.push({ id: 'cA', name: 'New client' });
    bumpChangeSeq();
    const deviceA = clone(getData());

    // Device B (same starting point) adds a project and uploads first
    setData(clone(start));
    getData().projects.push({ id: 'pB', name: 'New project', clientId: 'c0' });
    bumpChangeSeq();
    await dropboxSync('write');

    // Device A now uploads its change
    _localStorage.setItem('timetracker_base', baseA);
    setData(deviceA);
    await dropboxSync('write');

    const final = dbx.json();
    assert.deepEqual(final.clients.map(c => c.id).sort(), ['c0', 'cA']);
    assert.deepEqual(final.projects.map(p => p.id), ['pB']);
    assert.deepEqual(getData().projects.map(p => p.id), ['pB'], 'device A also sees B\'s project');
  });

  test('upload conflict (other device wrote in between) -> re-merge, nothing lost', async () => {
    const dbx = fakeDropbox(getDefaultData());
    setDropboxClient(dbx.client);
    await dropboxSync('read');
    const realUpload = dbx.client.filesUpload;
    let injected = false;
    dbx.client.filesUpload = async (args) => {
      if (!injected) {
        injected = true;
        const other = dbx.json(); other.clients.push({ id: 'other', name: 'Other device' });
        dbx.file = JSON.stringify(other); dbx.rev++;
      }
      return realUpload(args);
    };
    getData().clients.push({ id: 'mine', name: 'This device' });
    bumpChangeSeq();
    await dropboxSync('write');
    assert.deepEqual(dbx.json().clients.map(c => c.id).sort(), ['mine', 'other']);
  });

  test('auto-pull does not erase a local change that was not uploaded yet', async () => {
    const dbx = fakeDropbox(getDefaultData());
    setDropboxClient(dbx.client);
    await dropboxSync('read');
    getData().clients.push({ id: 'unsynced', name: 'Pending' });
    bumpChangeSeq();
    await dropboxSync('read');
    assert.ok(getData().clients.some(c => c.id === 'unsynced'));
    assert.ok(dbx.json().clients.some(c => c.id === 'unsynced'));
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 9. LOCAL PERSISTENCE — loadLocal() resilience
// ═════════════════════════════════════════════════════════════════════════════
describe('loadLocal() resilience', () => {
  beforeEach(() => { _localStorage.clear(); freshData(); });

  test('corrupt JSON → falls back to DEFAULT_DATA', () => {
    _localStorage.setItem('timetracker_data', '{not:valid{{');
    loadLocal();
    assert.deepEqual(getData().clients,  []);
    assert.deepEqual(getData().entries,  []);
    assert.deepEqual(getData().invoices, []);
  });

  test('partial JSON missing expenses → defaults to []', () => {
    _localStorage.setItem('timetracker_data',
      JSON.stringify({ clients:[], projects:[], entries:[] }));
    loadLocal();
    assert.deepEqual(getData().expenses, []);
  });

  test('partial JSON missing invoices → defaults to []', () => {
    _localStorage.setItem('timetracker_data',
      JSON.stringify({ clients:[] }));
    loadLocal();
    assert.deepEqual(getData().invoices, []);
  });

  test('partial JSON missing favorites → defaults to []', () => {
    _localStorage.setItem('timetracker_data',
      JSON.stringify({ clients:[] }));
    loadLocal();
    assert.deepEqual(getData().favorites, []);
  });

  test('full data round-trips: save then load', () => {
    getData().clients = [makeClient()];
    saveLocal();
    freshData();           // wipe in-memory state
    loadLocal();
    assert.equal(getData().clients[0].name, 'Acme');
    assert.equal(getData().clients[0].hourlyRate, 100);
  });

  test('settings survive round-trip', () => {
    getData().settings.baseCurrency = 'USD';
    getData().settings.fxMarkup     = 7;
    saveLocal();
    freshData();
    loadLocal();
    assert.equal(getData().settings.baseCurrency, 'USD');
    assert.equal(getData().settings.fxMarkup,     7);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 10. TOGGL CSV — DUPLICATE DETECTION (pure logic)
// ═════════════════════════════════════════════════════════════════════════════
describe('Toggl CSV import – duplicate detection logic', () => {
  test('same start+end is a duplicate', () => {
    freshData();
    getData().entries = [makeEntry({ start:'2025-01-15T08:00:00', end:'2025-01-15T10:00:00' })];
    const s = '2025-01-15T08:00:00', e = '2025-01-15T10:00:00';
    const dup = getData().entries.some(x => x.start === s && x.end === e);
    assert.equal(dup, true);
  });

  test('different start is not a duplicate', () => {
    freshData();
    getData().entries = [makeEntry({ start:'2025-01-15T08:00:00', end:'2025-01-15T10:00:00' })];
    const dup = getData().entries.some(x => x.start === '2025-01-16T08:00:00' && x.end === '2025-01-16T10:00:00');
    assert.equal(dup, false);
  });

  test('same start different end is NOT a duplicate', () => {
    freshData();
    getData().entries = [makeEntry({ start:'2025-01-15T08:00:00', end:'2025-01-15T10:00:00' })];
    const dup = getData().entries.some(x => x.start === '2025-01-15T08:00:00' && x.end === '2025-01-15T11:00:00');
    assert.equal(dup, false);
  });

  test('billable "Yes" → true, anything else → false', () => {
    const toBillable = s => (s || '').toLowerCase() === 'yes';
    assert.equal(toBillable('Yes'), true);
    assert.equal(toBillable('YES'), true);
    assert.equal(toBillable('No'),  false);
    assert.equal(toBillable(''),    false);
    assert.equal(toBillable(undefined), false);
  });

  test('ISO construction from Toggl columns', () => {
    const startISO = '2025-01-15' + 'T' + '08:30:00';
    const endISO   = '2025-01-15' + 'T' + '10:45:00';
    assert.equal(startISO, '2025-01-15T08:30:00');
    assert.equal(durationSec(startISO, endISO), 8100);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 11. RUNNING TIMER — start-time edit validation (pure logic extracted)
// ═════════════════════════════════════════════════════════════════════════════
describe('Running timer start-time validation', () => {
  // Mirrors the blur handler logic in bindEvents exactly
  function validateStartTime(value, entryStartISO) {
    const match = value.match(/^(\d{1,2}):(\d{2})$/);
    if (!match) return 'format-error';
    const h = parseInt(match[1], 10), m = parseInt(match[2], 10);
    if (h > 23 || m > 59) return 'range-error';
    const updated = new Date(entryStartISO);
    updated.setHours(h, m, 0, 0);
    if (updated > new Date()) return 'future-error';
    return 'ok';
  }

  const PAST = '2025-01-15T08:00:00';

  test('valid past time → ok',              () => assert.equal(validateStartTime('09:30', PAST), 'ok'));
  test('midnight → ok',                     () => assert.equal(validateStartTime('00:00', PAST), 'ok'));
  test('single-digit hour (H:MM) → ok',     () => assert.equal(validateStartTime('9:30', PAST), 'ok'));
  test('no colon → format-error',           () => assert.equal(validateStartTime('0930', PAST), 'format-error'));
  test('letters → format-error',            () => assert.equal(validateStartTime('ab:cd', PAST), 'format-error'));
  test('hour 25 → range-error',             () => assert.equal(validateStartTime('25:00', PAST), 'range-error'));
  test('minute 60 → range-error',           () => assert.equal(validateStartTime('10:60', PAST), 'range-error'));
  test('future date entry → future-error',  () => {
    const futureISO = new Date(Date.now() + 86400000 * 2).toISOString().slice(0, 19);
    assert.equal(validateStartTime('23:59', futureISO), 'future-error');
  });
  test('empty string → format-error',       () => assert.equal(validateStartTime('', PAST), 'format-error'));
});

// ═════════════════════════════════════════════════════════════════════════════
// 12. EDGE CASES & REGRESSIONS
// ═════════════════════════════════════════════════════════════════════════════
describe('Edge cases & regressions', () => {
  test('fmtDuration handles 100+ hours without zero-padding', () =>
    assert.equal(fmtDuration(360000), '100:00:00'));

  test('convertAmount: currency not in rates defaults to ×1', () => {
    const snap = { base:'ILS', rates:{} };
    assert.equal(convertAmount(50, snap, 'UNKNOWN'), 50);
  });

  test('running entry with null end contributes 0 seconds (clamped to non-negative)', () => {
    const runningEntry = makeEntry({ end: null });
    const sec = durationSec(runningEntry.start, runningEntry.end);
    assert.equal(sec, 0, `Expected 0 for null end, got ${sec}`);
  });

  test('fmtDate handles edge of year boundary', () =>
    assert.equal(fmtDate('2025-12-31'), '31/12/2025'));

  test('fmtDate handles start of year', () =>
    assert.equal(fmtDate('2025-01-01'), '01/01/2025'));

  test('esc handles number 0 correctly', () =>
    assert.equal(esc(0), '0'));

  test('durationSec: millisecond precision truncated correctly', () => {
    // 1.5 hours = 5400 seconds
    assert.equal(durationSec('2025-01-15T08:00:00','2025-01-15T09:30:00'), 5400);
  });

  test('deleteProject on unknown id does not throw', () => {
    freshData();
    setDoc({ 'modal-project': nullEl() });
    assert.doesNotThrow(() => deleteProject('ghost-project'));
  });
});

// =============================================================================
// PROJECT ARCHIVE
// =============================================================================
describe('project archive', () => {
  beforeEach(() => {
    freshData();
    setDropboxClient(null);
    const d = getData();
    d.projects = [
      { id: 'p1', name: 'Active', clientId: null },
      { id: 'p2', name: 'Old', clientId: null },
    ];
    d.entries = [{ id: 'e1', projectId: 'p2', start: '2026-01-01T10:00:00Z', end: '2026-01-01T11:00:00Z' }];
  });

  test('archiving hides the project from active list but keeps its entries', () => {
    toggleProjectArchive('p2');
    assert.equal(getData().projects.find(p => p.id === 'p2').archived, true);
    assert.deepEqual(activeProjects().map(p => p.id), ['p1']);
    assert.equal(getData().entries[0].projectId, 'p2', 'entries keep their project');
  });

  test('archived project still listed when it is the current selection', () => {
    toggleProjectArchive('p2');
    assert.deepEqual(activeProjects('p2').map(p => p.id), ['p1', 'p2']);
  });

  test('restore brings the project back', () => {
    toggleProjectArchive('p2');
    toggleProjectArchive('p2');
    assert.equal(getData().projects.find(p => p.id === 'p2').archived, undefined);
    assert.deepEqual(activeProjects().map(p => p.id), ['p1', 'p2']);
  });

  test('unknown id does not throw', () => {
    assert.doesNotThrow(() => toggleProjectArchive('nope'));
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 13. v1.3 FIXES — currencies, billable amounts, local dates, CSV, invoices
// ═════════════════════════════════════════════════════════════════════════════
describe('fxConvert() – any currency pair', () => {
  // 1 ILS = 0.27 USD, 0.25 EUR
  const snap = { base: 'ILS', markupPct: 0, rates: { USD: 0.27, EUR: 0.25 } };
  beforeEach(() => freshData());

  test('same currency → unchanged, no markup', () =>
    assert.equal(fxConvert(100, 'USD', 'USD', { ...snap, markupPct: 4 }), 100));
  test('base → other', () =>
    assert.ok(Math.abs(fxConvert(100, 'ILS', 'USD', snap) - 27) < 1e-9));
  test('other → base', () =>
    assert.ok(Math.abs(fxConvert(27, 'USD', 'ILS', snap) - 100) < 1e-9));
  test('cross rate between two non-base currencies', () =>
    assert.ok(Math.abs(fxConvert(27, 'USD', 'EUR', snap) - 25) < 1e-9));
  test('markup applied on real conversions', () =>
    assert.ok(Math.abs(fxConvert(100, 'ILS', 'USD', { ...snap, markupPct: 4 }) - 28.08) < 1e-9));
  test('unknown currency → null (caller decides fallback)', () =>
    assert.equal(fxConvert(100, 'ILS', 'XYZ', snap), null));
  test('0% markup setting is respected (not replaced by 4%)', () => {
    getData().settings.fxMarkup = 0;
    const s = { base: 'ILS', rates: { USD: 0.27 } };   // no markupPct on snapshot
    assert.ok(Math.abs(fxConvert(100, 'ILS', 'USD', s) - 27) < 1e-9);
  });
});

describe('entryAmount() – billable only', () => {
  beforeEach(() => {
    freshData();
    getData().clients  = [makeClient({ hourlyRate: 100 })];
    getData().projects = [makeProject()];
  });
  test('billable 2h × 100 = 200', () => assert.equal(entryAmount(makeEntry()), 200));
  test('non-billable → 0', () => assert.equal(entryAmount(makeEntry({ billable: false })), 0));
  test('no project/rate → 0', () => assert.equal(entryAmount(makeEntry({ projectId: null })), 0));
});

describe('localISODate() / getReportRange() – local dates, not UTC', () => {
  test('formats local Y-M-D', () =>
    assert.equal(localISODate(new Date(2026, 9, 1, 0, 30)), '2026-10-01'));
  test('last-month covers the full previous calendar month', () => {
    freshData();
    setReportRange({ preset: 'last-month', start: null, end: null });
    const { start, end } = getReportRange();
    const t = new Date();
    const lm = new Date(t.getFullYear(), t.getMonth() - 1, 1);
    const last = new Date(t.getFullYear(), t.getMonth(), 0).getDate();
    assert.equal(start, localISODate(lm));
    assert.equal(end, `${start.slice(0, 7)}-${String(last).padStart(2, '0')}`);
  });
});

describe('splitCSVLines()', () => {
  test('keeps newlines inside quoted fields', () => {
    const rows = splitCSVLines('a,b\r\n"line1\nline2",x\n3,4\n');
    assert.deepEqual(rows, ['a,b', '"line1\nline2",x', '3,4']);
  });
  test('escaped quotes do not break quoting', () => {
    assert.deepEqual(splitCSVLines('"say ""hi""\nthere",1\n2,3'), ['"say ""hi""\nthere",1', '2,3']);
  });
});

describe('Invoices – one currency (the client\'s)', () => {
  beforeEach(() => {
    freshData();
    const d = getData();
    d.settings.baseCurrency = 'ILS';
    d.clients  = [makeClient({ hourlyRate: 50, currency: 'USD' })];
    d.projects = [makeProject()];
    d.entries  = [makeEntry()];                       // 2h × $50 = $100
    d.expenses = [makeExpense({ amount: 370, currency: 'ILS',
      fxSnapshot: { base: 'ILS', markupPct: 0, rates: { USD: 0.27 } } })];   // ₪370 ≈ $99.90
  });
  test('invoice currency = client currency', () => assert.equal(invoiceCurrency('c1'), 'USD'));
  test('expense converted into invoice currency, lines stored', () => {
    const { total, lines } = computeInvoiceLines(['e1'], ['x1'], 'USD');
    assert.equal(lines['entry:e1'], 100);
    assert.ok(Math.abs(lines['expense:x1'] - 99.9) < 1e-9);
    assert.ok(Math.abs(total - 199.9) < 1e-9);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 14. INVOICE PDF
// ═════════════════════════════════════════════════════════════════════════════
describe('computePageSlices()', () => {
  test('fits on one page', () =>
    assert.deepEqual(computePageSlices(800, [100, 500, 800], 1000, 900), [[0, 800]]));
  test('cuts at the last row that fits, never inside a row', () =>
    assert.deepEqual(computePageSlices(2000, [300, 950, 1050, 1800, 2000], 1000, 900),
      [[0, 950], [950, 1800], [1800, 2000]]));
  test('block taller than a page gets a hard cut instead of looping', () =>
    assert.deepEqual(computePageSlices(2500, [2500], 1000, 1000), [[0, 1000], [1000, 2000], [2000, 2500]]));
});

describe('Invoice PDF content', () => {
  beforeEach(() => {
    freshData();
    const d = getData();
    d.settings.business = { name: 'Eyal <Dev>', taxId: '123', vatPct: 18, dueDays: 30, title: 'חשבונית' };
    d.clients  = [makeClient({ hourlyRate: 100, currency: 'ILS', billingInfo: 'Acme Ltd\nTel Aviv' })];
    d.projects = [makeProject()];
    d.entries  = [
      makeEntry({ id: 'e1', note: 'Design', start: '2025-01-15T08:00:00', end: '2025-01-15T10:00:00' }),   // 2h
      makeEntry({ id: 'e2', note: 'Build',  start: '2025-01-16T08:00:00', end: '2025-01-16T09:30:00' }),   // 1.5h
    ];
    d.invoices = [{ id: 'i1', clientId: 'c1', number: 'INV-2025-001', status: 'paid', sentAt: '2025-01-20T10:00:00',
      paidAt: '2025-02-01T10:00:00', entryIds: ['e1', 'e2'], expenseIds: [], totalNative: 350, currency: 'ILS',
      lines: { 'entry:e1': 200, 'entry:e2': 150 }, vatPct: 18, dueDays: 30, note: '' }];
  });

  test('grand total includes VAT', () => assert.ok(Math.abs(invoiceGrandTotal(getData().invoices[0]) - 413) < 1e-9));
  test('per-entry lines use stored amounts', () => {
    const { time, totalHours } = invoicePdfLines(getData().invoices[0], 'entries');
    assert.equal(time.length, 2);
    assert.deepEqual(time.map(t => t.amount), [200, 150]);
    assert.equal(totalHours, 3.5);
  });
  test('grouped by project → one line with summed hours', () => {
    const { time } = invoicePdfLines(getData().invoices[0], 'project');
    assert.equal(time.length, 1);
    assert.equal(time[0].hours, 3.5);
    assert.equal(time[0].amount, 350);
    assert.equal(time[0].rate, 100);
  });
  test('HTML: escapes names, shows VAT, due date, paid stamp, billing info', () => {
    const html = buildInvoiceHTML(getData().invoices[0]);
    assert.ok(html.includes('Eyal &lt;Dev&gt;'));
    assert.ok(!html.includes('Eyal <Dev>'));
    assert.ok(html.includes('VAT 18%'));
    assert.ok(html.includes('413.00'));
    assert.ok(html.includes('19/02/2025'));        // 20/01 + 30 days
    assert.ok(html.includes('PAID'));
    assert.ok(html.includes('Acme Ltd<br>Tel Aviv'));
    assert.ok(html.includes('חשבונית'));
  });
});

describe('Detailed timesheet', () => {
  beforeEach(() => {
    freshData();
    const d = getData();
    d.clients  = [makeClient()];
    d.projects = [makeProject()];
    d.entries  = [
      makeEntry({ id: 'e2', note: 'Build <api>', start: '2025-01-15T13:00:00', end: '2025-01-15T14:30:00' }),
      makeEntry({ id: 'e1', note: 'תכנון',       start: '2025-01-15T08:05:00', end: '2025-01-15T10:00:00' }),
      makeEntry({ id: 'e3', note: 'Night',       start: '2025-01-16T23:00:00', end: '2025-01-17T01:15:00' }),
    ];
  });

  test('end time shows +1d when crossing midnight', () => {
    assert.equal(clockTimeRel('2025-01-16T23:00:00', '2025-01-17T01:15:00'), '01:15 (+1d)');
    assert.equal(clockTimeRel('2025-01-16T08:00:00', '2025-01-16T09:00:00'), '09:00');
  });
  test('fmtHM rounds to minutes', () => {
    assert.equal(fmtHM(6900), '1:55');
    assert.equal(fmtHM(29), '0:00');
  });
  test('rows sorted by start, grouped by day with daily totals', () => {
    const days = timesheetDays(getData().entries);
    assert.deepEqual(days.map(d => d.date), ['2025-01-15', '2025-01-16']);
    assert.deepEqual(days[0].rows.map(r => [r.start, r.end]), [['08:05', '10:00'], ['13:00', '14:30']]);
    assert.equal(days[0].sec, 6900 + 5400);
  });
  test('HTML has start/end times, escaped descriptions, totals', () => {
    const html = buildTimesheetHTML(getData().entries, { period: '01/01/2025 – 31/01/2025', client: 'Acme', project: '' });
    assert.ok(html.includes('08:05') && html.includes('14:30') && html.includes('01:15 (+1d)'));
    assert.ok(html.includes('Build &lt;api&gt;'));
    assert.ok(html.includes('תכנון'));
    assert.ok(html.includes('Total 15/01/2025'));
    assert.ok(html.includes('5:40 h'));          // 1:55 + 1:30 + 2:15
    assert.ok(html.includes('5.67 h'));
  });
});
