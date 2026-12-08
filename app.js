/* ===== TimeTracker SPA ===== */
'use strict';

// ── Default data structure ──────────────────────────────────────────────────
const DEFAULT_DATA = {
  clients: [], projects: [], entries: [], expenses: [], invoices: [],
  runningEntry: null, favorites: [],
  settings: {
    baseCurrency: 'ILS', displayCurrency: 'ILS', fxMarkup: 4,
    weekStartDay: 'sunday', dropboxConnected: false, dropboxAppKey: '',
    invoiceCounter: 0, invoiceYear: 0,
    business: { name: '', taxId: '', address: '', contact: '', payment: '', footer: '',
                title: 'Invoice', dueDays: 30, vatPct: 0 }
  }
};

// Business details with defaults filled in (older data files have no `business`)
function getBusiness() {
  return Object.assign({}, DEFAULT_DATA.settings.business, data.settings.business || {});
}

const APP_VERSION = '1.6.0';
const CURRENCIES = ['ILS','USD','EUR','GBP','JPY','CHF','CAD','AUD','SEK','NOK','DKK','PLN','CZK','HUF','RON'];
const CURRENCY_SYMBOLS = { ILS:'₪', USD:'$', EUR:'€', GBP:'£', JPY:'¥', CHF:'Fr', CAD:'CA$', AUD:'A$', SEK:'kr', NOK:'kr', DKK:'kr', PLN:'zł', CZK:'Kč', HUF:'Ft', RON:'lei' };
const CATEGORY_ICONS = { travel:'✈', software:'💻', hardware:'🖥', hosting:'☁', food:'🍔', accommodation:'🏨', phone:'📱', other:'📦' };

// ── State ───────────────────────────────────────────────────────────────────
let data = JSON.parse(JSON.stringify(DEFAULT_DATA));
let timerInterval = null;
let currentTab = 'timer';
let reportRange = { preset: 'month', start: null, end: null };
let reportFilters = { client: '', project: '' };
let reportMode = 'normal'; // 'normal' | 'uninvoiced' | 'invoice'
let reportInvoiceId = null;
let dailyChart = null;
let donutChart = null;
let dropboxClient = null;
let syncPending = false;
let syncInProgress = false;
let writeQueued = false;   // a sync was requested while another one was running
let changeSeq = 0;         // bumps on every local change; guards reads from clobbering it
let pendingEntryEdit = null;   // id being edited (null = new)
let pendingExpenseEdit = null;
let pendingClientEdit = null;
let pendingProjectEdit = null;
let pendingInvoiceId = null;
let invoiceFilter = 'all';
let _pendingImport = null;

// ── Utilities ────────────────────────────────────────────────────────────────
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
function esc(s) { return String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function fmt2(n) { return String(Math.floor(n)).padStart(2, '0'); }
function fmtDuration(seconds) {
  if (!seconds || seconds < 0) return '0:00:00';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  return `${h}:${fmt2(m)}:${fmt2(s)}`;
}
function durationSec(start, end) {
  return Math.max(0, (new Date(end) - new Date(start)) / 1000);
}
function isoNow() { const n = new Date(); return new Date(n - n.getTimezoneOffset() * 60000).toISOString().slice(0, 19); }
function isoDate(dt) { return dt ? dt.slice(0, 10) : ''; }
// YYYY-MM-DD in the device's local time zone (toISOString() is UTC and shifts dates in Israel)
function localISODate(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function toDatetimeLocal(iso) { return iso ? iso.slice(0, 16) : ''; }
function fromDatetimeLocal(val) { return val ? val + ':00' : ''; }

function fmtDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

// ── Mini Date Picker ──────────────────────────────────────────────────────────
let _pickerTarget = null; // 'start' | 'end'
let _pickerYear = 0;
let _pickerMonth = 0;

function openDatePicker(target) {
  _pickerTarget = target;
  const iso = target === 'start' ? reportRange.start : reportRange.end;
  const ref = iso ? new Date(iso + 'T00:00:00') : new Date();
  _pickerYear = ref.getFullYear();
  _pickerMonth = ref.getMonth();
  renderDatePicker();
  const picker = document.getElementById('mini-date-picker');
  picker.classList.remove('hidden');
  const btn = document.getElementById('range-' + target);
  const r = btn.getBoundingClientRect();
  picker.style.top = (r.bottom + 6) + 'px';
  picker.style.left = r.left + 'px';
}

function closeDatePicker() {
  document.getElementById('mini-date-picker').classList.add('hidden');
  _pickerTarget = null;
}

function renderDatePicker() {
  const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  const DAYS = ['Su','Mo','Tu','We','Th','Fr','Sa'];
  const today = localISODate();
  const selStart = reportRange.start;
  const selEnd   = reportRange.end;

  const first = new Date(_pickerYear, _pickerMonth, 1).getDay(); // 0=Sun
  const daysInMonth = new Date(_pickerYear, _pickerMonth + 1, 0).getDate();

  let cells = '';
  // day-of-week headers (Sun first)
  DAYS.forEach(d => { cells += `<div class="dp-cell dp-hdr">${d}</div>`; });
  // blank cells before first
  for (let i = 0; i < first; i++) cells += `<div class="dp-cell"></div>`;
  // day cells
  for (let d = 1; d <= daysInMonth; d++) {
    const iso = `${_pickerYear}-${String(_pickerMonth+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
    let cls = 'dp-cell dp-day';
    if (iso === today) cls += ' dp-today';
    if (iso === selStart || iso === selEnd) cls += ' dp-sel';
    else if (selStart && selEnd && iso > selStart && iso < selEnd) cls += ' dp-range';
    cells += `<div class="${cls}" data-iso="${iso}">${d}</div>`;
  }

  document.getElementById('mini-date-picker').innerHTML = `
    <div class="dp-header">
      <button class="dp-nav" id="dp-prev">‹</button>
      <span class="dp-title">${MONTHS[_pickerMonth]} ${_pickerYear}</span>
      <button class="dp-nav" id="dp-next">›</button>
    </div>
    <div class="dp-grid">${cells}</div>
    <div class="dp-footer">
      <button class="dp-close">Close</button>
    </div>`;

  document.getElementById('dp-prev').onclick = e => { e.stopPropagation(); _pickerMonth--; if (_pickerMonth < 0) { _pickerMonth = 11; _pickerYear--; } renderDatePicker(); };
  document.getElementById('dp-next').onclick = e => { e.stopPropagation(); _pickerMonth++; if (_pickerMonth > 11) { _pickerMonth = 0; _pickerYear++; } renderDatePicker(); };
  document.querySelector('#mini-date-picker .dp-close').onclick = closeDatePicker;
  document.querySelectorAll('#mini-date-picker .dp-day').forEach(el => {
    el.onclick = e => {
      e.stopPropagation();
      const iso = el.dataset.iso;
      if (_pickerTarget === 'start') {
        reportRange.start = iso;
        document.getElementById('range-start').textContent = fmtDate(iso);
      } else {
        reportRange.end = iso;
        document.getElementById('range-end').textContent = fmtDate(iso);
      }
      closeDatePicker();
      renderReports();
    };
  });
}
function currSym(c) { return CURRENCY_SYMBOLS[c] || c; }

function fmtMoney(amount, currency) {
  if (!amount && amount !== 0) return '—';
  return `${currSym(currency)} ${Math.round(amount).toLocaleString('en-US')}`;
}

function getProject(id) { return data.projects.find(p => p.id === id); }
// Archived projects are hidden from pickers; keepId keeps the one already selected on an item
function activeProjects(keepId) { return data.projects.filter(p => !p.archived || p.id === keepId); }
function projectOptions(list) {
  return list.map(p => `<option value="${p.id}">${esc(p.name)}${p.archived ? ' (archived)' : ''}</option>`).join('');
}
function getClient(id) { return data.clients.find(c => c.id === id); }
function getProjectColor(projectId) { const p = getProject(projectId); return (p && p.color) ? p.color : '#888'; }

// Rate and currency are stored on the client, not the project
function getClientRate(projectId) {
  const proj   = getProject(projectId);
  const client = proj ? getClient(proj.clientId) : null;
  return {
    rate:     (client && client.hourlyRate) || 0,
    currency: (client && client.currency)  || data.settings.baseCurrency
  };
}

function totalEntrySec(entries) { return entries.reduce((s,e) => s + durationSec(e.start, e.end), 0); }

// ── FX Rates ─────────────────────────────────────────────────────────────────
async function fetchFxRates(base, date) {
  const d = date || localISODate();
  const cacheKey = `fx_rate_${base}_${d}`;
  const cached = JSON.parse(localStorage.getItem(cacheKey) || 'null');
  if (cached && (Date.now() - cached.fetchedAt < 60 * 60 * 1000)) return cached.rates;

  try {
    const url = `https://api.frankfurter.dev/v1/${d === localISODate() ? 'latest' : d}?base=${base}`;
    const resp = await fetch(url);
    if (!resp.ok) throw new Error('FX fetch failed');
    const json = await resp.json();
    const rates = json.rates || {};
    localStorage.setItem(cacheKey, JSON.stringify({ rates, fetchedAt: Date.now() }));
    localStorage.setItem('fx_last_fetch', new Date().toLocaleString());
    const el = document.getElementById('last-rate-fetch');
    if (el) el.textContent = localStorage.getItem('fx_last_fetch') || '—';
    return rates;
  } catch { return null; }
}

async function buildFxSnapshot(base, date) {
  const rates = await fetchFxRates(base, date);
  const markup = data.settings.fxMarkup ?? 4;   // ?? so a 0% markup is respected
  const displayCurrency = data.settings.displayCurrency || 'USD';
  const midpoint = rates ? (rates[displayCurrency] || 1) : 1;
  const effectiveRate = midpoint * (1 + markup / 100);
  return {
    date, base,
    midpointRate: midpoint, markupPct: markup, effectiveRate,
    rates: rates || {}
  };
}

function convertAmount(amount, fxSnap, displayCurrency) {
  if (!fxSnap || !fxSnap.rates) return null;
  const base = fxSnap.base;
  if (base === displayCurrency) return amount;
  const rate = fxSnap.effectiveRate || (fxSnap.rates[displayCurrency] || 1);
  return amount * rate;
}

// Rate from → to using a snapshot's table (rates are "1 base = X currency").
function crossRate(base, rates, from, to) {
  const r = c => (c === base ? 1 : rates && rates[c]);
  const a = r(from), b = r(to);
  return a && b ? b / a : null;
}

// Fallback: any cached rate table on this device that knows both currencies
function cachedCrossRate(from, to) {
  try {
    if (typeof localStorage.length !== 'number') return null;
    let best = null, bestDate = '';
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      const m = k && k.match(/^fx_rate_([A-Z]{3})_(\d{4}-\d{2}-\d{2})$/);
      if (!m || m[2] < bestDate) continue;
      const cached = JSON.parse(localStorage.getItem(k) || 'null');
      const r = cached && crossRate(m[1], cached.rates, from, to);
      if (r) { best = r; bestDate = m[2]; }
    }
    return best;
  } catch { return null; }
}

// Convert between any two currencies. Uses the item's own snapshot (rate of its
// date) when it has both currencies, otherwise the newest cached rates.
// Markup is applied only when a real conversion happens. Returns null if no rate is known.
function fxConvert(amount, from, to, snap) {
  if (!amount || !from || !to || from === to) return amount;
  const markupPct = snap && snap.markupPct != null ? snap.markupPct : (data.settings.fxMarkup ?? 4);
  let r = snap && snap.rates ? crossRate(snap.base, snap.rates, from, to) : null;
  if (r == null) r = cachedCrossRate(from, to);
  return r == null ? null : amount * r * (1 + markupPct / 100);
}

// Amount of a time entry in its client's currency (0 if not billable or no rate)
function entryAmount(e) {
  if (!e.billable) return 0;
  const { rate } = getClientRate(e.projectId);
  return rate ? (durationSec(e.start, e.end) / 3600) * rate : 0;
}

// ── Persistence ───────────────────────────────────────────────────────────────
let _quotaWarned = false;
function saveLocal() {
  try {
    localStorage.setItem('timetracker_data', JSON.stringify(data));
    _quotaWarned = false;
    return true;
  } catch (e) {
    // Usually QuotaExceededError (≈5MB limit) — most often caused by receipt images
    if (!_quotaWarned) {
      _quotaWarned = true;
      alert('Could not save on this device — browser storage is full.\n' +
            'Remove some receipt images (or large expenses) and try again.' +
            (dropboxClient ? '\nYour changes will still be synced to Dropbox.' : ''));
    }
    return false;
  }
}

function loadLocal() {
  const raw = localStorage.getItem('timetracker_data');
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      data = Object.assign(JSON.parse(JSON.stringify(DEFAULT_DATA)), parsed);
      // ensure required fields
      if (!data.settings) data.settings = DEFAULT_DATA.settings;
      if (!data.expenses) data.expenses = [];
      if (!data.invoices) data.invoices = [];
      if (!data.favorites) data.favorites = [];
    } catch { data = JSON.parse(JSON.stringify(DEFAULT_DATA)); }
  }
}

async function save() {
  changeSeq++;
  saveLocal();
  await dropboxSync('write');
}

// ── Dropbox Sync ─────────────────────────────────────────────────────────────
function setSyncStatus(state, msg) {
  const el = document.getElementById('sync-status');
  if (!el) return;
  el.className = 'sync-status';
  if (state === 'ok') { el.className += ' sync-ok'; el.textContent = '✓ Synced'; }
  else if (state === 'loading') { el.className += ' sync-loading'; el.textContent = '⟳ Syncing…'; }
  else { el.className += ' sync-error'; el.textContent = '✗ ' + (msg || 'Offline'); }
}

function makeDropboxClient(key, accessToken, refreshToken, expiresAt) {
  const authOpts = { clientId: key, accessToken };
  if (refreshToken) authOpts.refreshToken = refreshToken;
  if (expiresAt)    authOpts.accessTokenExpiresAt = new Date(expiresAt);
  const auth = new Dropbox.DropboxAuth(authOpts);
  return new Dropbox.Dropbox({ auth });
}

function initDropbox() {
  const key = data.settings.dropboxAppKey;
  if (!key) return;
  const token = localStorage.getItem('dropbox_token');
  if (token) {
    try {
      const refresh   = localStorage.getItem('dropbox_refresh_token') || undefined;
      const expiresAt = localStorage.getItem('dropbox_token_expires_at') || undefined;
      dropboxClient = makeDropboxClient(key, token, refresh, expiresAt);
      updateDropboxUI(true);
    } catch { dropboxClient = null; }
  }
}

async function dropboxOAuth() {
  // Read directly from the input so a click right after typing works (no race with 'change' event)
  const keyInput = document.getElementById('dropbox-app-key');
  const key = (keyInput ? keyInput.value.trim() : '') || data.settings.dropboxAppKey || '';
  if (!key) { alert('Please enter your Dropbox App Key first.'); return; }
  // Dropbox App Keys are ~15 alphanumeric chars. Anything much longer is the wrong value.
  if (key.length > 50) {
    alert('That doesn\'t look like a Dropbox App Key — it\'s too long.\n\nThe App Key is a short code (~15 characters) found at:\ndropbox.com/developers/apps → your app → "App key"\n\nDo NOT paste the App Secret or any other credentials.');
    return;
  }
  // Save the validated key
  data.settings.dropboxAppKey = key;
  saveLocal();

  const redirectUri = location.origin + location.pathname;
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  // PKCE S256: send only the SHA-256 hash of the verifier; fall back to plain if SubtleCrypto is unavailable
  let challenge = verifier, method = 'plain';
  if (crypto.subtle) {
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    challenge = base64url(new Uint8Array(hash));
    method = 'S256';
  }
  localStorage.setItem('dropbox_verifier', verifier);
  const params = new URLSearchParams({
    client_id: key, response_type: 'code',
    redirect_uri: redirectUri, token_access_type: 'offline',
    code_challenge: challenge, code_challenge_method: method
  });
  window.location.href = `https://www.dropbox.com/oauth2/authorize?${params}`;
}

function base64url(arr) {
  return btoa(String.fromCharCode(...arr)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=/g,'');
}

async function handleDropboxCallback() {
  const params = new URLSearchParams(location.search);
  const code = params.get('code');
  if (!code) return;
  history.replaceState({}, '', location.pathname);

  const key = data.settings.dropboxAppKey;
  const verifier = localStorage.getItem('dropbox_verifier');
  const redirectUri = location.origin + location.pathname;

  try {
    const resp = await fetch('https://api.dropboxapi.com/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code, grant_type: 'authorization_code', client_id: key,
        redirect_uri: redirectUri, code_verifier: verifier
      })
    });
    const json = await resp.json();
    localStorage.removeItem('dropbox_verifier');   // single-use
    if (json.access_token) {
      const expiresAt = new Date(Date.now() + (json.expires_in || 14400) * 1000).toISOString();
      localStorage.setItem('dropbox_token', json.access_token);
      if (json.refresh_token) localStorage.setItem('dropbox_refresh_token', json.refresh_token);
      localStorage.setItem('dropbox_token_expires_at', expiresAt);
      dropboxClient = makeDropboxClient(key, json.access_token, json.refresh_token, expiresAt);
      data.settings.dropboxConnected = true;
      saveLocal();
      updateDropboxUI(true);
      await dropboxSync('read');
    } else {
      setSyncStatus('error', 'Auth failed');
    }
  } catch { setSyncStatus('error', 'Auth failed'); }
}

// ── Multi-device merge ───────────────────────────────────────────────────────
// Several devices can edit at the same time. Instead of overwriting the whole
// Dropbox file, every sync does a 3-way merge per item (by id):
//   base   = what this device last synced (stored in localStorage)
//   local  = this device's current data
//   remote = what is in Dropbox now
// An item changed/added/deleted locally since base → local version wins;
// otherwise the remote version is taken. Upload uses the file revision, so if
// another device wrote in between, we re-download and merge again.
const DROPBOX_PATH = '/ClaudeCode/timetracker_data.json';
const SYNC_COLLECTIONS = ['clients', 'projects', 'entries', 'expenses', 'invoices', 'favorites'];
const DEVICE_SETTINGS = ['dropboxConnected', 'dropboxAppKey'];   // never taken from other devices

function sameJSON(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
function clone(x) { return x === undefined ? undefined : JSON.parse(JSON.stringify(x)); }

function loadSyncBase() {
  try { return JSON.parse(localStorage.getItem('timetracker_base') || 'null'); } catch { return null; }
}
function saveSyncBase(b) {
  try { localStorage.setItem('timetracker_base', JSON.stringify(b)); }
  catch { localStorage.removeItem('timetracker_base'); }   // quota: fall back to safe union merge
}

// base === null means "no sync history": union of both, remote wins on overlap.
function mergeList(baseList, localList, remoteList) {
  const byId = l => new Map((l || []).map(x => [x.id, x]));
  const B = baseList ? byId(baseList) : null, L = byId(localList), R = byId(remoteList);
  const pick = id => {
    const l = L.get(id);
    const localChanged = B ? !sameJSON(l, B.get(id)) : (l !== undefined && !R.has(id));
    return localChanged ? l : R.get(id);
  };
  const out = [], seen = new Set();
  for (const x of (remoteList || [])) { seen.add(x.id); const v = pick(x.id); if (v) out.push(v); }
  for (const x of (localList || []))  { if (seen.has(x.id)) continue; seen.add(x.id); const v = pick(x.id); if (v) out.push(v); }
  return out;
}

function mergeValue(base, hasBase, local, remote) {
  if (hasBase) return sameJSON(local, base) ? remote : local;
  return remote !== undefined ? remote : local;
}

function mergeData(base, local, remote) {
  const out = {};
  const keys = new Set([...Object.keys(local || {}), ...Object.keys(remote || {})]);
  keys.forEach(k => {
    if (SYNC_COLLECTIONS.includes(k)) {
      out[k] = mergeList(base ? (base[k] || []) : null, local[k], remote[k]);
    } else if (k === 'settings') {
      const ls = local.settings || {}, rs = remote.settings || {}, bs = base ? (base.settings || {}) : null;
      const sk = new Set([...Object.keys(ls), ...Object.keys(rs)]);
      out.settings = {};
      sk.forEach(f => {
        out.settings[f] = DEVICE_SETTINGS.includes(f) ? ls[f] : mergeValue(bs && bs[f], !!bs, ls[f], rs[f]);
        if (out.settings[f] === undefined) delete out.settings[f];
      });
    } else {
      out[k] = mergeValue(base && base[k], !!base, local[k], remote[k]);
      if (out[k] === undefined) delete out[k];
    }
  });
  SYNC_COLLECTIONS.forEach(k => { if (!out[k]) out[k] = []; });
  return clone(out);
}

async function dropboxSync() {
  if (!dropboxClient) return;
  if (syncInProgress) { writeQueued = true; return; }   // never drop a sync; run it right after
  syncInProgress = true;
  setSyncStatus('loading');
  const seqAtStart = changeSeq;
  const localAtStart = clone(data);
  try {
    for (let attempt = 0; ; attempt++) {
      let remote = null, rev = null;
      try {
        const resp = await dropboxClient.filesDownload({ path: DROPBOX_PATH });
        remote = JSON.parse(await resp.result.fileBlob.text());
        rev = resp.result.rev || null;
      } catch (e) {
        if (!(e && e.status === 409)) throw e;   // 409 on download = file does not exist yet
      }
      const merged = remote ? mergeData(loadSyncBase(), localAtStart, remote) : clone(localAtStart);
      if (!remote || !sameJSON(merged, remote)) {
        try {
          await dropboxClient.filesUpload({
            path: DROPBOX_PATH,
            contents: JSON.stringify(merged, null, 2),
            mode: rev ? { '.tag': 'update', update: rev } : { '.tag': 'add' }
          });
        } catch (e) {
          // 409 on upload = another device wrote since our download → merge again
          if (e && e.status === 409 && attempt < 3) continue;
          throw e;
        }
      }
      saveSyncBase(merged);
      // Keep edits made on this device while the sync was running
      const next = changeSeq === seqAtStart ? merged : mergeData(localAtStart, data, merged);
      if (changeSeq !== seqAtStart) writeQueued = true;
      const changed = !sameJSON(next, data);
      data = Object.assign(clone(DEFAULT_DATA), next);
      saveLocal();
      if (changed) { renderAll(); renderSettings(); syncTimerUI(); }
      break;
    }
    syncPending = false;
    setSyncStatus('ok');
  } catch (e) {
    if (e && (e.status === 401 || e.status === 400)) {
      // Token expired and could not be refreshed — force reconnect
      localStorage.removeItem('dropbox_token');
      localStorage.removeItem('dropbox_refresh_token');
      localStorage.removeItem('dropbox_token_expires_at');
      dropboxClient = null;
      data.settings.dropboxConnected = false;
      saveLocal();
      updateDropboxUI(false);
      setSyncStatus('error', 'Session expired — reconnect Dropbox in Settings');
    } else {
      setSyncStatus('error');
      syncPending = true;
    }
  } finally {
    syncInProgress = false;
  }
  if (writeQueued && dropboxClient) {
    writeQueued = false;
    await dropboxSync();
  }
}

function updateDropboxUI(connected) {
  const connectBtn = document.getElementById('dropbox-connect-btn');
  const disconnectBtn = document.getElementById('dropbox-disconnect-btn');
  const syncNowBtn = document.getElementById('dropbox-sync-now-btn');
  const statusEl = document.getElementById('dropbox-status');
  if (connected) {
    connectBtn.classList.add('hidden');
    disconnectBtn.classList.remove('hidden');
    if (syncNowBtn) syncNowBtn.classList.remove('hidden');
    if (statusEl) statusEl.textContent = '✓ Connected';
  } else {
    connectBtn.classList.remove('hidden');
    disconnectBtn.classList.add('hidden');
    if (syncNowBtn) syncNowBtn.classList.add('hidden');
    if (statusEl) statusEl.textContent = '';
  }
}

// ── Navigation ───────────────────────────────────────────────────────────────
function updateFabVisibility() {
  document.getElementById('fab-expense').classList.toggle('hidden', currentTab !== 'entries');
}

function switchTab(tab) {
  currentTab = tab;
  document.querySelectorAll('.tab-panel').forEach(el => el.classList.remove('active'));
  document.getElementById('tab-' + tab)?.classList.add('active');
  document.querySelectorAll('.nav-btn[data-tab]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tab);
  });
  updateFabVisibility();

  if (tab === 'reports') renderReports();
  if (tab === 'invoices') renderInvoices();
  if (tab === 'entries') renderEntries();
  if (tab === 'timer') renderTimerEntries();
  if (tab === 'settings') renderSettings();
}

// ── Timer ─────────────────────────────────────────────────────────────────────
let timerProjectId = null;
let timerBillable = true;

function startTimer() {
  const note = document.getElementById('timer-note').value.trim();
  const entry = {
    id: uid(), projectId: timerProjectId, start: isoNow(), end: null,
    note, billable: timerBillable, tags: [], invoiceId: null, paymentStatus: 'uninvoiced'
  };
  data.runningEntry = entry;
  localStorage.setItem('running_start', entry.start);
  showRunningBar();
  startTick();
  save();   // sync so other devices see the running timer
}

function stopTimer() {
  if (!data.runningEntry) return;
  // Record the entry and clear the timer immediately (synchronously) so a
  // second click cannot create a duplicate while the FX rate is being fetched.
  const entry = Object.assign({}, data.runningEntry, { end: isoNow() });
  data.runningEntry = null;
  data.entries.unshift(entry);
  localStorage.removeItem('running_start');
  syncTimerUI();
  document.getElementById('timer-note').value = '';
  setTimerProject(null);
  renderAll();
  save();
  // Attach the FX snapshot in the background (works offline too — it is optional)
  buildFxSnapshot(data.settings.baseCurrency, isoDate(entry.start)).then(snap => {
    const e = data.entries.find(x => x.id === entry.id);
    if (e && !e.fxSnapshot) { e.fxSnapshot = snap; save(); }
  }).catch(() => {});
}

// Show/hide the running bar to match data.runningEntry (it can change through sync)
function syncTimerUI() {
  const bar = document.getElementById('running-bar');
  if (data.runningEntry) {
    showRunningBar();
    if (!timerInterval) startTick();
  } else {
    clearInterval(timerInterval);
    timerInterval = null;
    bar.classList.add('hidden');
    document.getElementById('start-bar').classList.remove('hidden');
  }
}

function startTick() {
  clearInterval(timerInterval);
  timerInterval = setInterval(updateRunningDisplay, 1000);
  updateRunningDisplay();
}

function updateRunningDisplay() {
  const entry = data.runningEntry;
  if (!entry) return;
  const sec = (Date.now() - new Date(entry.start)) / 1000;
  document.getElementById('running-display').textContent = fmtDuration(sec);
}

function showRunningBar() {
  const bar = document.getElementById('running-bar');
  const startBarEl = document.getElementById('start-bar');
  bar.classList.remove('hidden');
  startBarEl.classList.add('hidden');
  const entry = data.runningEntry;
  const noteEl = document.getElementById('running-note-display');
  const projEl = document.getElementById('running-project-display');
  noteEl.textContent = (entry && entry.note) ? entry.note : 'No description';
  const proj = entry ? getProject(entry.projectId) : null;
  projEl.textContent = proj ? proj.name : '—';
  if (entry) {
    const d = new Date(entry.start);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    document.getElementById('running-start-time').value = `${hh}:${mm}`;
  }
}

function setTimerProject(projectId) {
  timerProjectId = projectId;
  const btn = document.getElementById('timer-project-btn');
  if (projectId) {
    const p = getProject(projectId);
    const color = getProjectColor(projectId);
    btn.innerHTML = `<span style="color:${color}">●</span> ${p ? esc(p.name) : 'Project'} ✕`;
    btn.classList.add('active');
  } else {
    btn.innerHTML = '📁 Select project';
    btn.classList.remove('active');
  }
}

function replayEntry(entry) {
  document.getElementById('timer-note').value = entry.note || '';
  timerBillable = entry.billable !== false;
  setTimerProject(entry.projectId);
  updateBillableBtn();
  switchTab('timer');
}

function updateBillableBtn() {
  const btn = document.getElementById('timer-billable-btn');
  if (timerBillable) {
    btn.classList.add('billable-on');
    btn.classList.remove('billable-off');
  } else {
    btn.classList.remove('billable-on');
    btn.classList.add('billable-off');
  }
}

// ── Render Timer Tab ──────────────────────────────────────────────────────────
function renderTimerEntries() {
  renderFavorites();
  const container = document.getElementById('timer-entries-list');
  const allItems = [...data.entries, ...data.expenses].sort((a, b) => {
    const da = a.start || a.date;
    const db = b.start || b.date;
    return db < da ? -1 : db > da ? 1 : 0;
  });
  container.innerHTML = renderGroupedItems(allItems, true);
  bindEntryRowEvents(container);
}

function renderGroupedItems(items, showReplay) {
  if (!items.length) return '<div class="empty-state"><div class="empty-icon">⏱</div>No entries yet. Start the timer!</div>';
  const groups = {};
  items.forEach(item => {
    const d = item.start ? isoDate(item.start) : item.date;
    if (!groups[d]) groups[d] = [];
    groups[d].push(item);
  });
  const dates = Object.keys(groups).sort((a,b) => b.localeCompare(a));
  return dates.map(date => {
    const dayItems = groups[date];
    const timeEntries = dayItems.filter(i => i.start && i.end);
    const totalSec = totalEntrySec(timeEntries);
    return `<div class="date-group">
      <div class="date-group-header">
        <span>${fmtDate(date)}</span>
        <span>${fmtDuration(totalSec)}</span>
      </div>
      ${dayItems.map(item => renderItemRow(item, showReplay)).join('')}
    </div>`;
  }).join('');
}

function renderItemRow(item, showReplay) {
  const isExpense = !item.start;
  if (isExpense) return renderExpenseRow(item);
  const color = getProjectColor(item.projectId);
  const proj = getProject(item.projectId);
  const sec = durationSec(item.start, item.end);
  const payDot = `<span class="pay-dot pay-${item.paymentStatus || 'uninvoiced'}"></span>`;
  const billableIcon = item.billable ? '<span class="billable-icon">$</span>' : '';
  return `<div class="entry-row" data-id="${item.id}" data-type="entry">
    <span class="project-dot" style="background:${color}"></span>
    <div class="entry-middle">
      <div class="entry-note${!item.note ? ' empty' : ''}">${esc(item.note) || '+ Add description'}</div>
      <div class="entry-project">${proj ? esc(proj.name) : '—'} ${payDot}</div>
    </div>
    <div class="entry-right">
      ${billableIcon}
      <span class="entry-duration">${fmtDuration(sec)}</span>
    </div>
    ${showReplay ? `<button class="replay-btn" data-replay="${item.id}" title="Restart">▶</button>` : ''}
  </div>`;
}

function renderExpenseRow(exp) {
  const color = getProjectColor(exp.projectId);
  const proj = getProject(exp.projectId);
  const icon = CATEGORY_ICONS[exp.category] || '📦';
  const payDot = `<span class="pay-dot pay-${exp.paymentStatus || 'uninvoiced'}"></span>`;
  return `<div class="entry-row expense-row" data-id="${exp.id}" data-type="expense">
    <span class="project-dot" style="background:${color}"></span>
    <div class="entry-middle">
      <div class="entry-note">${icon} ${esc(exp.description) || 'Expense'}</div>
      <div class="entry-project">${proj ? esc(proj.name) : '—'} ${payDot}</div>
    </div>
    <div class="entry-right">
      <span class="entry-duration">${fmtMoney(exp.amount, exp.currency)}</span>
      ${exp.billable ? '<span class="billable-icon">$</span>' : ''}
    </div>
  </div>`;
}

function bindEntryRowEvents(container) {
  container.querySelectorAll('.entry-row[data-type="entry"]').forEach(row => {
    row.addEventListener('click', e => {
      if (e.target.closest('.replay-btn')) return;
      openEntryModal(row.dataset.id);
    });
  });
  container.querySelectorAll('.entry-row[data-type="expense"]').forEach(row => {
    row.addEventListener('click', () => openExpenseModal(row.dataset.id));
  });
  container.querySelectorAll('.replay-btn').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const entry = data.entries.find(x => x.id === btn.dataset.replay);
      if (entry) replayEntry(entry);
    });
  });
}

// ── Entries Tab ───────────────────────────────────────────────────────────────
function renderEntries() {
  const search = document.getElementById('entries-search').value.toLowerCase();
  const clientFilter = document.getElementById('entries-filter-client').value;
  const projFilter = document.getElementById('entries-filter-project').value;

  let entries = data.entries.filter(e => {
    if (clientFilter) {
      const p = getProject(e.projectId);
      if (!p || p.clientId !== clientFilter) return false;
    }
    if (projFilter && e.projectId !== projFilter) return false;
    if (search) {
      const note = (e.note || '').toLowerCase();
      const pName = (getProject(e.projectId)?.name || '').toLowerCase();
      if (!note.includes(search) && !pName.includes(search)) return false;
    }
    return true;
  });
  let expenses = data.expenses.filter(exp => {
    if (clientFilter) {
      const p = getProject(exp.projectId);
      if (!p || p.clientId !== clientFilter) return false;
    }
    if (projFilter && exp.projectId !== projFilter) return false;
    if (search) {
      const desc = (exp.description || '').toLowerCase();
      if (!desc.includes(search)) return false;
    }
    return true;
  });

  const allItems = [...entries, ...expenses].sort((a,b) => {
    const da = a.start || (a.date + 'T00:00:00');
    const db = b.start || (b.date + 'T00:00:00');
    return db < da ? -1 : db > da ? 1 : 0;
  });

  populateFilterDropdowns();

  const container = document.getElementById('entries-list');
  container.innerHTML = renderGroupedItems(allItems, false);
  bindEntryRowEvents(container);
}

function populateFilterDropdowns() {
  ['entries-filter-client', 'report-client-filter', 'invoice-client'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    const cur = el.value;
    const isInvoice = id === 'invoice-client';
    el.innerHTML = isInvoice
      ? data.clients.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')
      : `<option value="">All Clients</option>` + data.clients.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
    el.value = cur;
  });
  ['entries-filter-project', 'report-project-filter'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    const cur = el.value;
    const sorted = [...data.projects].sort((a, b) => (!!a.archived) - (!!b.archived));
    el.innerHTML = `<option value="">All Projects</option>` + projectOptions(sorted);
    el.value = cur;
  });
}

// ── Entry Modal ───────────────────────────────────────────────────────────────
function openEntryModal(id) {
  pendingEntryEdit = id || null;
  const entry = id ? data.entries.find(e => e.id === id) : null;

  document.getElementById('entry-modal-title').textContent = entry ? 'Edit Entry' : 'Add Entry';
  document.getElementById('entry-note').value = entry ? (entry.note || '') : '';
  document.getElementById('entry-billable').checked = entry ? (entry.billable !== false) : true;
  document.getElementById('entry-tags').value = entry && entry.tags ? entry.tags.join(', ') : '';
  document.getElementById('entry-delete-btn').classList.toggle('hidden', !entry);

  // Populate project select
  const projSel = document.getElementById('entry-project');
  projSel.innerHTML = `<option value="">— No project —</option>` +
    projectOptions(activeProjects(entry ? entry.projectId : timerProjectId));
  projSel.value = entry ? (entry.projectId || '') : (timerProjectId || '');

  if (entry) {
    document.getElementById('entry-start').value = toDatetimeLocal(entry.start);
    document.getElementById('entry-end').value = toDatetimeLocal(entry.end);
    document.getElementById('entry-date').value = isoDate(entry.start);
    const sec = durationSec(entry.start, entry.end);
    document.getElementById('entry-duration-display').textContent = fmtDuration(sec);

    const disp = data.settings.displayCurrency;
    if (entry.fxSnapshot && entry.fxSnapshot.base !== disp) {
      const snap = entry.fxSnapshot;
      document.getElementById('entry-fx-info').classList.remove('hidden');
      document.getElementById('entry-fx-info').textContent =
        `FX: ${snap.base}→${disp} @ ${snap.midpointRate?.toFixed(4)} midpoint + ${snap.markupPct}% = ${snap.effectiveRate?.toFixed(4)} (${snap.date})`;
    } else {
      document.getElementById('entry-fx-info').classList.add('hidden');
    }
  } else {
    const now = toDatetimeLocal(isoNow());
    document.getElementById('entry-start').value = now;
    document.getElementById('entry-end').value = now;
    document.getElementById('entry-date').value = now.slice(0, 10);
    document.getElementById('entry-duration-display').textContent = '0:00:00';
    document.getElementById('entry-fx-info').classList.add('hidden');
  }

  updateEntryDuration();
  setModalLock('modal-entry', 'entry', entry);
  showModal('modal-entry');
}

// Items on an invoice are read-only, so the invoice and its items never disagree.
// To change one, delete the invoice first (its items return to "uninvoiced").
function setModalLock(modalId, prefix, item) {
  const inv = item && item.invoiceId ? data.invoices.find(i => i.id === item.invoiceId) : null;
  const locked = !!inv;
  document.querySelectorAll(`#${modalId} .modal-body input, #${modalId} .modal-body select`)
    .forEach(el => { el.disabled = locked; });
  document.getElementById(`${prefix}-save-btn`).classList.toggle('hidden', locked);
  if (locked) document.getElementById(`${prefix}-delete-btn`).classList.add('hidden');
  const info = document.getElementById(`${prefix}-lock-info`);
  if (info) {
    info.classList.toggle('hidden', !locked);
    info.textContent = locked
      ? `🔒 On invoice ${inv.number} (${inv.status}). Delete that invoice to edit this item.`
      : '';
  }
}

function updateEntryDuration() {
  const s = document.getElementById('entry-start').value;
  const e = document.getElementById('entry-end').value;
  const disp = document.getElementById('entry-duration-display');
  const endEl = document.getElementById('entry-end');
  if (s) document.getElementById('entry-date').value = s.slice(0, 10);
  if (s && e) {
    const bad = new Date(e) < new Date(s);
    disp.textContent = bad ? 'End is before start' : fmtDuration(durationSec(fromDatetimeLocal(s), fromDatetimeLocal(e)));
    disp.classList.toggle('invalid', bad);
    endEl.classList.toggle('invalid', bad);
  }
}

// Changing the Date field moves both start and end to that day (keeping their times)
function onEntryDateChange() {
  const d = document.getElementById('entry-date').value;
  if (!d) return;
  const startEl = document.getElementById('entry-start');
  const endEl = document.getElementById('entry-end');
  const s = startEl.value, e = endEl.value;
  if (s) {
    const dayShift = e ? Math.round((new Date(e.slice(0, 10)) - new Date(s.slice(0, 10))) / 86400000) : 0;
    startEl.value = d + s.slice(10);
    if (e) {
      const endDay = new Date(d + 'T00:00:00Z');
      endDay.setUTCDate(endDay.getUTCDate() + dayShift);
      endEl.value = endDay.toISOString().slice(0, 10) + e.slice(10);
    }
  }
  updateEntryDuration();
}

async function saveEntry() {
  const start = fromDatetimeLocal(document.getElementById('entry-start').value);
  const end = fromDatetimeLocal(document.getElementById('entry-end').value);
  if (!start || !end) { alert('Please fill in start and end times.'); return; }
  if (new Date(end) < new Date(start)) {
    alert('End time is before start time — please fix the times.');
    document.getElementById('entry-end').focus();
    return;
  }
  const note = document.getElementById('entry-note').value.trim();
  const projectId = document.getElementById('entry-project').value || null;
  const billable = document.getElementById('entry-billable').checked;
  const tags = document.getElementById('entry-tags').value.split(',').map(t => t.trim()).filter(Boolean);
  const dateStr = isoDate(start);
  const existing = pendingEntryEdit ? data.entries.find(e => e.id === pendingEntryEdit) : null;
  if (existing && existing.invoiceId) { alert('This entry is on an invoice and cannot be changed.'); return; }

  // Keep the rate the entry was recorded with; only re-fetch when its date changes
  let fxSnap = existing && existing.fxSnapshot && isoDate(existing.start) === dateStr ? existing.fxSnapshot : null;
  if (!fxSnap) { try { fxSnap = await buildFxSnapshot(data.settings.baseCurrency, dateStr); } catch {} }

  if (existing) {
    Object.assign(existing, { start, end, note, projectId, billable, tags, fxSnapshot: fxSnap });
  } else {
    data.entries.unshift({
      id: uid(), projectId, start, end, note, billable, tags,
      invoiceId: null, paymentStatus: 'uninvoiced', fxSnapshot: fxSnap
    });
  }
  closeModal('modal-entry');
  renderAll();
  save();
}

function deleteEntry(id) {
  const idx = data.entries.findIndex(e => e.id === id);
  if (idx === -1) return;
  const removed = data.entries[idx];
  if (removed.invoiceId) { alert('This entry is on an invoice and cannot be deleted.'); return; }
  data.entries.splice(idx, 1);
  closeModal('modal-entry');
  renderAll();
  save();
  showToast('Entry deleted', () => {
    if (!data.entries.some(e => e.id === removed.id)) data.entries.splice(Math.min(idx, data.entries.length), 0, removed);
    renderAll();
    save();
  });
}

// Small bottom toast with an optional Undo action
let _toastTimer = null;
function showToast(msg, onUndo) {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.className = 'toast hidden';
    document.body.appendChild(el);
  }
  el.innerHTML = `<span>${esc(msg)}</span>` + (onUndo ? '<button class="toast-undo">Undo</button>' : '');
  el.classList.remove('hidden');
  clearTimeout(_toastTimer);
  const hide = () => el.classList.add('hidden');
  if (onUndo) el.querySelector('.toast-undo').onclick = () => { clearTimeout(_toastTimer); hide(); onUndo(); };
  _toastTimer = setTimeout(hide, 6000);
}

// ── Expense Modal ─────────────────────────────────────────────────────────────
function openExpenseModal(id) {
  pendingExpenseEdit = id || null;
  const exp = id ? data.expenses.find(e => e.id === id) : null;

  document.getElementById('expense-modal-title').textContent = exp ? 'Edit Expense' : 'Add Expense';
  document.getElementById('expense-date').value = exp ? exp.date : localISODate();
  document.getElementById('expense-desc').value = exp ? (exp.description || '') : '';
  document.getElementById('expense-amount').value = exp ? exp.amount : '';
  document.getElementById('expense-billable').checked = exp ? (exp.billable !== false) : true;
  document.getElementById('expense-delete-btn').classList.toggle('hidden', !exp);

  const projSel = document.getElementById('expense-project');
  projSel.innerHTML = `<option value="">— No project —</option>` +
    projectOptions(activeProjects(exp ? exp.projectId : timerProjectId));
  projSel.value = exp ? (exp.projectId || '') : (timerProjectId || '');

  const catSel = document.getElementById('expense-category');
  catSel.value = exp ? (exp.category || 'other') : 'other';

  const currSel = document.getElementById('expense-currency');
  currSel.innerHTML = CURRENCIES.map(c => `<option value="${c}">${c}</option>`).join('');
  currSel.value = exp ? (exp.currency || data.settings.baseCurrency) : data.settings.baseCurrency;

  const preview = document.getElementById('expense-receipt-preview');
  if (exp && exp.receipt) {
    preview.classList.remove('hidden');
    preview.innerHTML = exp.receipt.startsWith('data:image/')
      ? `<img src="${esc(exp.receipt)}" alt="Receipt">`
      : `<a href="${esc(exp.receipt)}" target="_blank" rel="noopener">📄 Open receipt</a>`;
  } else {
    preview.classList.add('hidden');
    preview.innerHTML = '';
  }

  setModalLock('modal-expense', 'expense', exp);
  showModal('modal-expense');
}

async function saveExpense() {
  const date = document.getElementById('expense-date').value;
  const projectId = document.getElementById('expense-project').value || null;
  const category = document.getElementById('expense-category').value;
  const description = document.getElementById('expense-desc').value.trim();
  const amount = parseFloat(document.getElementById('expense-amount').value) || 0;
  const currency = document.getElementById('expense-currency').value;
  const billable = document.getElementById('expense-billable').checked;

  const existing = pendingExpenseEdit ? data.expenses.find(e => e.id === pendingExpenseEdit) : null;
  if (existing && existing.invoiceId) { alert('This expense is on an invoice and cannot be changed.'); return; }
  if (!date) { alert('Please choose a date.'); return; }

  let receipt = existing ? (existing.receipt || '') : '';
  const fileInput = document.getElementById('expense-receipt');
  if (fileInput.files && fileInput.files[0]) {
    try { receipt = await receiptToDataURL(fileInput.files[0]); }
    catch (err) { alert(err.message); return; }
    fileInput.value = '';
  }

  // Keep the recorded rate unless the date or currency changed
  let fxSnap = existing && existing.fxSnapshot && existing.date === date && existing.currency === currency
    ? existing.fxSnapshot : null;
  if (!fxSnap) { try { fxSnap = await buildFxSnapshot(currency, date); } catch {} }

  if (existing) {
    Object.assign(existing, { date, projectId, category, description, amount, currency, billable, receipt, fxSnapshot: fxSnap });
  } else {
    data.expenses.push({
      id: uid(), projectId, date, category, description, amount, currency, billable, receipt,
      invoiceId: null, paymentStatus: 'uninvoiced', fxSnapshot: fxSnap
    });
  }
  closeModal('modal-expense');
  renderAll();
  save();
}

function deleteExpense(id) {
  const idx = data.expenses.findIndex(e => e.id === id);
  if (idx === -1) return;
  const removed = data.expenses[idx];
  if (removed.invoiceId) { alert('This expense is on an invoice and cannot be deleted.'); return; }
  data.expenses.splice(idx, 1);
  closeModal('modal-expense');
  renderAll();
  save();
  showToast('Expense deleted', () => {
    if (!data.expenses.some(e => e.id === removed.id)) data.expenses.splice(Math.min(idx, data.expenses.length), 0, removed);
    renderAll();
    save();
  });
}

// Images are shrunk to <=1400px JPEG so receipts don't fill browser storage
// (~5MB) and the Dropbox sync file. PDFs are kept as-is, up to 1MB.
async function receiptToDataURL(file) {
  if (!file.type.startsWith('image/')) {
    if (file.size > 1024 * 1024) throw new Error('Receipt PDF is larger than 1MB. Please attach a photo or a smaller file.');
    return fileToBase64(file);
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('Could not read the receipt image.'));
      i.src = url;
    });
    const MAX = 1400;
    const scale = Math.min(1, MAX / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.7);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// ── Client Modal ──────────────────────────────────────────────────────────────
function openClientModal(id) {
  pendingClientEdit = id || null;
  const client = id ? getClient(id) : null;
  document.getElementById('client-name').value  = client ? client.name  : '';
  document.getElementById('client-rate').value  = client ? (client.hourlyRate || 0) : 0;
  document.getElementById('client-color').value = client ? client.color : '#4f8ef7';
  document.getElementById('client-billing').value = client ? (client.billingInfo || '') : '';

  const currSel = document.getElementById('client-currency');
  currSel.innerHTML = CURRENCIES.map(c => `<option value="${c}">${c}</option>`).join('');
  currSel.value = client ? (client.currency || data.settings.baseCurrency) : data.settings.baseCurrency;

  document.getElementById('client-delete-btn').classList.toggle('hidden', !client);
  showModal('modal-client');
}

function saveClient() {
  const name       = document.getElementById('client-name').value.trim();
  const hourlyRate = parseFloat(document.getElementById('client-rate').value) || 0;
  const currency   = document.getElementById('client-currency').value;
  const color      = document.getElementById('client-color').value;
  const billingInfo = document.getElementById('client-billing').value.trim();
  if (!name) { alert('Client name is required.'); return; }
  if (pendingClientEdit) {
    const idx = data.clients.findIndex(c => c.id === pendingClientEdit);
    if (idx !== -1) data.clients[idx] = Object.assign(data.clients[idx], { name, hourlyRate, currency, color, billingInfo });
  } else {
    data.clients.push({ id: uid(), name, hourlyRate, currency, color, billingInfo });
  }
  closeModal('modal-client');
  renderSettings();
  save();
}

function deleteClient(id) {
  if (!confirm('Delete this client? All projects will be unlinked.')) return;
  // Collect projects belonging to this client so we can clear entries/expenses too
  const clientProjectIds = data.projects.filter(p => p.clientId === id).map(p => p.id);
  data.clients = data.clients.filter(c => c.id !== id);
  data.projects.forEach(p => { if (p.clientId === id) p.clientId = null; });
  // Clear project reference on entries/expenses for the unlinked projects
  clientProjectIds.forEach(pid => {
    data.entries.forEach(e => { if (e.projectId === pid) e.projectId = null; });
    data.expenses.forEach(exp => { if (exp.projectId === pid) exp.projectId = null; });
  });
  closeModal('modal-client');
  renderAll();
  renderSettings();
  save();
}

// ── Project Modal ─────────────────────────────────────────────────────────────
function openProjectModal(id) {
  pendingProjectEdit = id || null;
  const proj = id ? getProject(id) : null;
  document.getElementById('project-name').value = proj ? proj.name : '';
  document.getElementById('project-color').value = proj ? (proj.color || '#4f8ef7') : '#4f8ef7';

  const clientSel = document.getElementById('project-client');
  clientSel.innerHTML = `<option value="">— No client —</option>` +
    data.clients.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
  clientSel.value = proj ? (proj.clientId || '') : '';

  document.getElementById('project-delete-btn').classList.toggle('hidden', !proj);
  const archBtn = document.getElementById('project-archive-btn');
  archBtn.classList.toggle('hidden', !proj);
  archBtn.textContent = proj && proj.archived ? '↩ Restore Project' : '🗄 Archive Project';
  showModal('modal-project');
}

function saveProject() {
  const name     = document.getElementById('project-name').value.trim();
  const clientId = document.getElementById('project-client').value || null;
  const color    = document.getElementById('project-color').value;
  if (!name) { alert('Project name is required.'); return; }
  if (pendingProjectEdit) {
    const idx = data.projects.findIndex(p => p.id === pendingProjectEdit);
    if (idx !== -1) data.projects[idx] = Object.assign(data.projects[idx], { name, clientId, color });
  } else {
    data.projects.push({ id: uid(), name, clientId, color });
  }
  closeModal('modal-project');
  renderSettings();
  save();
}

function deleteProject(id) {
  if (!confirm('Delete this project?')) return;
  data.projects = data.projects.filter(p => p.id !== id);
  // Clear projectId from entries and expenses that referenced this project
  data.entries.forEach(e => { if (e.projectId === id) e.projectId = null; });
  data.expenses.forEach(exp => { if (exp.projectId === id) exp.projectId = null; });
  closeModal('modal-project');
  renderAll();
  renderSettings();
  save();
}

function toggleProjectArchive(id) {
  const proj = getProject(id);
  if (!proj) return;
  if (proj.archived) delete proj.archived;
  else {
    if (timerProjectId === id && data.runningEntry) { alert('This project has a running timer. Stop it before archiving.'); return; }
    proj.archived = true;
    if (timerProjectId === id) setTimerProject(null);
  }
  closeModal('modal-project');
  renderAll();
  renderSettings();
  save();
}

// ── Project Picker ────────────────────────────────────────────────────────────
function openProjectPicker(callback) {
  const list = document.getElementById('project-picker-list');
  const search = document.getElementById('project-search');
  search.value = '';

  function render(q) {
    const filtered = activeProjects().filter(p => !q || p.name.toLowerCase().includes(q));
    if (!filtered.length) { list.innerHTML = '<div class="empty-state">No projects found</div>'; return; }

    const byClient = {};
    filtered.forEach(p => {
      const cid = p.clientId || '__none__';
      if (!byClient[cid]) byClient[cid] = [];
      byClient[cid].push(p);
    });

    list.innerHTML = Object.entries(byClient).map(([cid, projs]) => {
      const client = cid === '__none__' ? null : getClient(cid);
      return `<div class="picker-section">${client ? esc(client.name) : 'No client'}</div>` +
        projs.map(p => `<div class="picker-item" data-proj="${p.id}">
          <span class="project-dot" style="background:${p.color || '#888'}"></span>
          ${esc(p.name)}
        </div>`).join('');
    }).join('');

    list.querySelectorAll('.picker-item').forEach(item => {
      item.addEventListener('click', () => {
        callback(item.dataset.proj);
        closeModal('modal-project-picker');
      });
    });
  }

  render('');
  // Remove any previous listener before adding a new one to prevent accumulation
  if (search._pickerHandler) search.removeEventListener('input', search._pickerHandler);
  const handler = e => render(e.target.value.toLowerCase());
  search._pickerHandler = handler;
  search.addEventListener('input', handler);
  showModal('modal-project-picker');
}

// ── Reports ───────────────────────────────────────────────────────────────────
function getReportRange() {
  const today = new Date();
  const todayStr = localISODate(today);
  if (reportRange.preset === 'today') return { start: todayStr, end: todayStr };
  if (reportRange.preset === 'week') {
    const day = today.getDay();
    const startDay = data.settings.weekStartDay === 'monday' ? 1 : 0;
    const diff = (day - startDay + 7) % 7;
    const start = new Date(today); start.setDate(today.getDate() - diff);
    return { start: localISODate(start), end: todayStr };
  }
  if (reportRange.preset === 'month') {
    return { start: todayStr.slice(0,7) + '-01', end: todayStr };
  }
  if (reportRange.preset === 'last-month') {
    const lm = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    const le = new Date(today.getFullYear(), today.getMonth(), 0);
    return { start: localISODate(lm), end: localISODate(le) };
  }
  return { start: reportRange.start || todayStr.slice(0,7) + '-01', end: reportRange.end || todayStr };
}

function getFilteredEntries() {
  if (reportMode === 'uninvoiced') {
    return data.entries.filter(e => (e.paymentStatus || 'uninvoiced') === 'uninvoiced' && e.billable);
  }
  if (reportMode === 'invoice') {
    return reportInvoiceId ? data.entries.filter(e => e.invoiceId === reportInvoiceId) : [];
  }
  const { start, end } = getReportRange();
  const cf = reportFilters.client;
  const pf = reportFilters.project;
  return data.entries.filter(e => {
    const d = isoDate(e.start);
    if (d < start || d > end) return false;
    if (pf && e.projectId !== pf) return false;
    if (cf) { const p = getProject(e.projectId); if (!p || p.clientId !== cf) return false; }
    return true;
  });
}

function getFilteredExpenses() {
  if (reportMode === 'uninvoiced') {
    return data.expenses.filter(exp => (exp.paymentStatus || 'uninvoiced') === 'uninvoiced' && exp.billable);
  }
  if (reportMode === 'invoice') {
    return reportInvoiceId ? data.expenses.filter(exp => exp.invoiceId === reportInvoiceId) : [];
  }
  const { start, end } = getReportRange();
  const cf = reportFilters.client;
  const pf = reportFilters.project;
  return data.expenses.filter(exp => {
    if (exp.date < start || exp.date > end) return false;
    if (pf && exp.projectId !== pf) return false;
    if (cf) { const p = getProject(exp.projectId); if (!p || p.clientId !== cf) return false; }
    return true;
  });
}

function updateReportModeUI() {
  const isNormal = reportMode === 'normal';
  const isInvoice = reportMode === 'invoice';

  // Show/hide date range and client/project filters
  document.querySelector('.date-filter-row').classList.toggle('hidden', !isNormal);

  // Show/hide invoice selector row
  const invRow = document.getElementById('report-invoice-row');
  invRow.classList.toggle('hidden', !isInvoice);

  // Populate invoice selector if needed
  if (isInvoice) {
    const sel = document.getElementById('report-invoice-select');
    const prev = sel.value;
    const invoices = [...data.invoices].sort((a, b) => (b.sentAt || b.id) < (a.sentAt || a.id) ? -1 : 1);
    sel.innerHTML = '<option value="">— Select Invoice —</option>' +
      invoices.map(inv => {
        const client = data.clients.find(c => c.id === inv.clientId);
        return `<option value="${inv.id}">${esc(inv.number)} · ${client ? esc(client.name) : '—'} · ${fmtMoney(invoiceGrandTotal(inv), inv.currency)}</option>`;
      }).join('');
    if (prev && invoices.find(i => i.id === prev)) sel.value = prev;
    reportInvoiceId = sel.value || null;
  }

  // Mode buttons active state
  document.querySelectorAll('.report-mode-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.mode === reportMode);
  });
}

function renderReports() {
  populateFilterDropdowns();
  updateReportModeUI();
  const entries = getFilteredEntries();
  const expenses = getFilteredExpenses();

  // Date range for chart: use actual entry dates in uninvoiced/invoice modes
  let start, end;
  if (reportMode === 'normal') {
    ({ start, end } = getReportRange());
  } else if (entries.length) {
    const dates = entries.map(e => isoDate(e.start)).sort();
    start = dates[0]; end = dates[dates.length - 1];
  } else {
    const r = getReportRange(); start = r.start; end = r.end;
  }

  // KPIs
  const totalSec = totalEntrySec(entries);
  const billableSec = totalEntrySec(entries.filter(e => e.billable));
  document.getElementById('kpi-total').textContent = fmtDuration(totalSec);
  document.getElementById('kpi-billable').textContent = fmtDuration(billableSec);

  // Total amount
  const disp = data.settings.displayCurrency;
  let totalAmount = 0;
  entries.forEach(e => {
    const native = entryAmount(e);   // billable only, in the client's currency
    if (native) totalAmount += fxConvert(native, getClientRate(e.projectId).currency, disp, e.fxSnapshot) ?? native;
  });
  document.getElementById('kpi-amount').textContent = `${currSym(disp)} ${totalAmount.toLocaleString('en-US', {maximumFractionDigits:0})}`;

  renderDailyChart(entries, start, end);
  renderProjectTable(entries, expenses, disp);
  renderTimesheetTable(entries);
}

function renderDailyChart(entries, start, end) {
  const startD = new Date(start + 'T00:00:00');
  const endD   = new Date(end   + 'T00:00:00');

  // Build ordered day list using local dates to avoid UTC-offset drift
  const dayKeys   = [];
  const dayLabels = [];
  for (let d = new Date(startD); d <= endD; d.setDate(d.getDate() + 1)) {
    const ds = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
    dayKeys.push(ds);
    dayLabels.push(`${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}`);
  }

  // Pre-build a sec map: { date: { projectId: totalSec } } — avoids O(n²) filter-in-loop
  const secMap = {};
  entries.forEach(e => {
    const ds = isoDate(e.start);
    if (!secMap[ds]) secMap[ds] = {};
    const pid = e.projectId || '__none__';
    secMap[ds][pid] = (secMap[ds][pid] || 0) + durationSec(e.start, e.end);
  });

  // One dataset per project that appears in the filtered entries
  const projectIds = [...new Set(entries.map(e => e.projectId).filter(Boolean))];
  const datasets = projectIds.map(pid => {
    const proj = getProject(pid);
    return {
      label: proj?.name || 'Unknown',
      backgroundColor: proj?.color || '#888',
      borderRadius: 4,
      skipNull: true,
      data: dayKeys.map(ds => {
        const sec = secMap[ds]?.[pid] || 0;
        return sec ? sec / 3600 : null;
      })
    };
  });

  // Entries with no project
  const noProjSecs = dayKeys.map(ds => secMap[ds]?.['__none__'] || 0);
  if (noProjSecs.some(Boolean)) {
    datasets.push({ label: 'No project', backgroundColor: '#4a3d5a', borderRadius: 4, skipNull: true,
      data: noProjSecs.map(s => s ? s / 3600 : null) });
  }

  const ctx = document.getElementById('daily-chart').getContext('2d');
  if (dailyChart) dailyChart.destroy();
  dailyChart = new Chart(ctx, {
    type: 'bar',
    data: { labels: dayLabels, datasets },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: {
        legend: { labels: { color: '#a090b0', font: { size: 11 } } },
        tooltip: {
          callbacks: {
            label: c => c.parsed.y ? `${c.dataset.label}: ${fmtDuration(c.parsed.y * 3600)}` : null
          }
        }
      },
      scales: {
        x: { stacked: true, ticks: { color: '#6a5a7a', maxRotation: 45, font: { size: 10 } }, grid: { color: '#2d2440' } },
        y: { stacked: true, ticks: { color: '#6a5a7a', callback: v => v > 0 ? `${v.toFixed(1)}h` : '' }, grid: { color: '#2d2440' } }
      }
    }
  });
}

function renderProjectTable(entries, expenses) {
  const totalSec = totalEntrySec(entries);
  const byProject = {};
  entries.forEach(e => {
    if (!byProject[e.projectId]) byProject[e.projectId] = { entries: [], expenses: [] };
    byProject[e.projectId].entries.push(e);
  });
  expenses.forEach(exp => {
    if (!byProject[exp.projectId]) byProject[exp.projectId] = { entries: [], expenses: [] };
    byProject[exp.projectId].expenses.push(exp);
  });

  const rows = Object.entries(byProject).map(([pid, group]) => {
    const proj   = getProject(pid);
    const client = proj ? getClient(proj.clientId) : null;
    const sec      = totalEntrySec(group.entries);
    const { rate, currency } = getClientRate(pid);
    const nativeTime = rate ? group.entries.reduce((s, e) => s + entryAmount(e), 0) : 0;
    const nativeExp  = group.expenses.filter(e => e.billable).reduce((s, e) =>
      s + (fxConvert(e.amount, e.currency, currency, e.fxSnapshot) ?? e.amount), 0);
    const nativeTotal = nativeTime + nativeExp;
    const pct = totalSec > 0 ? (sec / totalSec * 100) : 0;
    return { pid, proj, client, sec, pct, nativeTime, nativeExp, nativeTotal, currency };
  }).sort((a, b) => {
    const ca = a.client?.name || '';
    const cb = b.client?.name || '';
    return ca !== cb ? ca.localeCompare(cb) : b.sec - a.sec;
  });

  // Donut chart
  const donutCtx = document.getElementById('donut-chart').getContext('2d');
  if (donutChart) donutChart.destroy();
  donutChart = new Chart(donutCtx, {
    type: 'doughnut',
    data: {
      labels: rows.map(r => r.proj ? r.proj.name : 'Unknown'),
      datasets: [{ data: rows.map(r => r.sec / 3600), backgroundColor: rows.map(r => r.proj?.color || '#888'), borderWidth: 0 }]
    },
    options: {
      responsive: true, maintainAspectRatio: false, cutout: '65%',
      plugins: {
        legend: { display: true, position: 'bottom', labels: { color: '#a090b0', font: { size: 11 }, boxWidth: 12, padding: 10 } },
        tooltip: { callbacks: { label: c => `${c.label}: ${fmtDuration(c.parsed * 3600)}` } }
      }
    }
  });

  // Table grouped by client
  const tbody = document.getElementById('project-table-body');
  let html = '';
  let lastClientId = '__sentinel__';
  rows.forEach(r => {
    const cid = r.client?.id || '__none__';
    if (cid !== lastClientId) {
      lastClientId = cid;
      const clientSec = rows.filter(x => (x.client?.id || '__none__') === cid)
                            .reduce((s, x) => s + x.sec, 0);
      html += `<tr class="client-group-row">
        <td colspan="6">
          <span class="project-dot" style="background:${r.client?.color || '#888'}"></span>
          <strong>${r.client ? esc(r.client.name) : 'No client'}</strong>
          <span class="client-group-total">${fmtDuration(clientSec)}</span>
        </td>
      </tr>`;
    }
    html += `<tr>
      <td class="proj-indent"><span class="project-dot" style="background:${r.proj?.color||'#888'}"></span> ${r.proj ? esc(r.proj.name) : 'Unknown'}</td>
      <td class="mono">${fmtDuration(r.sec)}</td>
      <td class="mono">${r.nativeTime > 0 ? fmtMoney(r.nativeTime, r.currency) : '—'}</td>
      <td class="mono">${r.nativeExp  > 0 ? fmtMoney(r.nativeExp,  r.currency) : '—'}</td>
      <td class="mono">${r.nativeTotal > 0 ? fmtMoney(r.nativeTotal, r.currency) : '—'}</td>
      <td>
        <div class="progress-bar-wrap"><div class="progress-bar-fill" style="width:${r.pct}%;background:${r.proj?.color||'var(--accent)'}"></div></div>
        ${r.pct.toFixed(1)}%
      </td>
    </tr>`;
  });
  tbody.innerHTML = html;
}

// Detailed timesheet table on the Reports tab: one row per entry, daily totals
function renderTimesheetTable(entries) {
  const tbody = document.getElementById('timesheet-table-body');
  if (!tbody) return;
  const days = timesheetDays(entries);
  if (!days.length) {
    tbody.innerHTML = '<tr><td colspan="6" style="color:var(--text3)">No time entries in this range.</td></tr>';
    return;
  }
  const total = days.reduce((s, d) => s + d.sec, 0);
  tbody.innerHTML = days.map(d => d.rows.map((r, i) => `<tr>
      <td class="ts-date">${i === 0 ? `${fmtDate(d.date)} <span class="ts-day">${dayName(d.date)}</span>` : ''}</td>
      <td class="mono">${esc(r.start)}</td>
      <td class="mono">${esc(r.end)}</td>
      <td class="mono">${fmtHM(r.sec)}</td>
      <td dir="auto">${esc(r.project)}</td>
      <td dir="auto">${esc(r.desc) || '<span style="color:var(--text3)">—</span>'}${r.billable ? '' : ' <span class="ts-day">(non-billable)</span>'}</td>
    </tr>`).join('') + `<tr class="ts-day-total"><td colspan="3">Total ${fmtDate(d.date)}</td><td class="mono">${fmtHM(d.sec)}</td><td colspan="2"></td></tr>`
  ).join('') + `<tr class="ts-grand-total"><td colspan="3">Total</td><td class="mono">${fmtHM(total)}</td><td colspan="2">${(total / 3600).toFixed(2)} h</td></tr>`;
}

// ── Export ────────────────────────────────────────────────────────────────────
function exportCSV() {
  const entries = getFilteredEntries().slice().sort((a, b) => a.start < b.start ? -1 : 1);
  const disp = data.settings.displayCurrency;
  const rows = [['Date','Day','Project','Client','Description','Start Time','End Time','Duration','Hours','Billable','Native Amount','Native Currency','Display Amount','Display Currency','FX Rate','Payment Status']];
  entries.forEach(e => {
    const p = getProject(e.projectId);
    const c = p ? getClient(p.clientId) : null;
    const { currency: clientCur } = getClientRate(e.projectId);
    const sec = durationSec(e.start, e.end);
    const native = entryAmount(e);
    const dispAmt = fxConvert(native, clientCur, disp, e.fxSnapshot) ?? native;
    const fxRate = native ? (dispAmt / native).toFixed(4) : '';
    rows.push([
      isoDate(e.start), dayName(e.start), p?.name || '', c?.name || '',
      e.note || '', clockTime(e.start), clockTimeRel(e.start, e.end), fmtDuration(sec), (sec / 3600).toFixed(2),
      e.billable ? 'Yes' : 'No',
      native.toFixed(2), clientCur,
      dispAmt.toFixed(2), disp, fxRate,
      e.paymentStatus || 'uninvoiced'
    ]);
  });
  const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
  // BOM so Excel opens Hebrew text correctly
  downloadFile('\uFEFF' + csv, `timesheet_${reportFileTag()}.csv`, 'text/csv;charset=utf-8');
}

// ── Detailed timesheet ───────────────────────────────────────────────────────
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function dayName(iso) { return iso ? DAY_NAMES[new Date(iso.slice(0, 10) + 'T00:00:00').getDay()] : ''; }
function clockTime(iso) { return iso ? iso.slice(11, 16) : ''; }
// End time; adds "+Nd" when the entry ends on a later day than it started
function clockTimeRel(start, end) {
  if (!end) return '';
  const days = Math.round((new Date(isoDate(end) + 'T00:00:00') - new Date(isoDate(start) + 'T00:00:00')) / 86400000);
  return clockTime(end) + (days > 0 ? ` (+${days}d)` : '');
}
function fmtHM(seconds) {
  const m = Math.round((seconds || 0) / 60);
  return `${Math.floor(m / 60)}:${fmt2(m % 60)}`;
}

// What the report currently shows, as text (for the timesheet header and file name)
function reportScope() {
  if (reportMode === 'uninvoiced') return { period: 'Uninvoiced billable time', client: '', project: '' };
  if (reportMode === 'invoice') {
    const inv = data.invoices.find(i => i.id === reportInvoiceId);
    const c = inv ? getClient(inv.clientId) : null;
    return { period: inv ? `Invoice ${inv.number}` : '', client: c ? c.name : '', project: '' };
  }
  const { start, end } = getReportRange();
  const c = reportFilters.client ? getClient(reportFilters.client) : null;
  const p = reportFilters.project ? getProject(reportFilters.project) : null;
  return {
    period: start === end ? fmtDate(start) : `${fmtDate(start)} – ${fmtDate(end)}`,
    client: c ? c.name : (p ? (getClient(p.clientId)?.name || '') : ''),
    project: p ? p.name : '',
    start, end,
  };
}
function reportFileTag() {
  const sc = reportScope();
  const safe = s => String(s || '').replace(/[\\/:*?"<>|]+/g, '').trim();
  const parts = [sc.client, sc.project].filter(Boolean).map(safe);
  if (reportMode === 'normal') parts.push(sc.start === sc.end ? sc.start : `${sc.start}_${sc.end}`);
  else if (reportMode === 'invoice') parts.push(safe(sc.period));
  else parts.push('uninvoiced');
  return parts.join(' - ').replace(/\s+/g, ' ') || localISODate();
}

// One row per entry, oldest first, grouped by day
function timesheetDays(entries) {
  const days = [];
  entries.slice().sort((a, b) => a.start < b.start ? -1 : 1).forEach(e => {
    const date = isoDate(e.start);
    let day = days[days.length - 1];
    if (!day || day.date !== date) { day = { date, sec: 0, rows: [] }; days.push(day); }
    const p = getProject(e.projectId);
    const sec = durationSec(e.start, e.end);
    day.sec += sec;
    day.rows.push({
      start: clockTime(e.start), end: clockTimeRel(e.start, e.end), sec,
      project: p ? p.name : '—', client: p ? (getClient(p.clientId)?.name || '') : '',
      desc: e.note || '', billable: !!e.billable,
    });
  });
  return days;
}

function buildTimesheetHTML(entries, scope = reportScope()) {
  const biz = getBusiness();
  const days = timesheetDays(entries);
  const total = days.reduce((s, d) => s + d.sec, 0);
  const billable = totalEntrySec(entries.filter(e => e.billable));
  const showClient = !scope.client && new Set(days.flatMap(d => d.rows.map(r => r.client))).size > 1;
  const cols = showClient ? 7 : 6;

  const body = days.map(d => d.rows.map((r, i) => `<tr class="pdf-keep">
      <td class="c-date">${i === 0 ? `${fmtDate(d.date)} <span class="muted">${dayName(d.date)}</span>` : ''}</td>
      <td class="c-time">${esc(r.start)}</td>
      <td class="c-time">${esc(r.end)}</td>
      <td class="c-num">${fmtHM(r.sec)}</td>
      ${showClient ? `<td dir="auto">${esc(r.client)}</td>` : ''}
      <td dir="auto">${esc(r.project)}</td>
      <td class="c-desc" dir="auto">${esc(r.desc)}${r.billable ? '' : ' <span class="muted">(non-billable)</span>'}</td>
    </tr>`).join('') + `<tr class="day-total pdf-keep"><td colspan="3">Total ${fmtDate(d.date)}</td><td class="c-num">${fmtHM(d.sec)}</td><td colspan="${cols - 4}"></td></tr>`
  ).join('');

  const byProject = {};
  entries.forEach(e => { const n = getProject(e.projectId)?.name || '—'; byProject[n] = (byProject[n] || 0) + durationSec(e.start, e.end); });
  const projRows = Object.entries(byProject).sort((a, b) => b[1] - a[1])
    .map(([n, sec]) => `<tr><td dir="auto">${esc(n)}</td><td class="c-num">${fmtHM(sec)}</td><td class="c-num">${(sec / 3600).toFixed(2)}</td></tr>`).join('');

  return `<div class="ts-pdf">
  <style>
    .ts-pdf { width: 794px; box-sizing: border-box; padding: 48px 44px 36px; background: #fff; color: #1f1f24;
              font-family: 'Segoe UI', Arial, 'Helvetica Neue', sans-serif; font-size: 12px; line-height: 1.4; }
    .ts-pdf * { box-sizing: border-box; }
    .ts-pdf .top { display: flex; justify-content: space-between; gap: 24px; align-items: flex-start; }
    .ts-pdf h1 { margin: 0; font-size: 26px; color: #f97316; font-weight: 700; }
    .ts-pdf .biz { font-size: 15px; font-weight: 700; text-align: right; }
    .ts-pdf .muted { color: #6b6b76; }
    .ts-pdf .meta { margin-top: 10px; border-collapse: collapse; }
    .ts-pdf .meta td { padding: 1px 14px 1px 0; }
    .ts-pdf .meta td:first-child { color: #6b6b76; }
    .ts-pdf table.rows { width: 100%; border-collapse: collapse; margin-top: 22px; }
    .ts-pdf table.rows th { text-align: left; font-size: 10.5px; text-transform: uppercase; letter-spacing: .5px; color: #6b6b76;
                            border-bottom: 2px solid #1f1f24; padding: 6px 5px; }
    .ts-pdf table.rows td { padding: 6px 5px; border-bottom: 1px solid #ececf0; vertical-align: top; }
    .ts-pdf .c-date { width: 104px; white-space: nowrap; }
    .ts-pdf .c-time { width: 70px; white-space: nowrap; }
    .ts-pdf .c-num { text-align: right; white-space: nowrap; width: 62px; }
    .ts-pdf th.c-num { text-align: right; }
    .ts-pdf .day-total td { background: #f6f6f8; font-weight: 600; border-bottom: 1px solid #d8d8de; }
    .ts-pdf .summary { display: flex; justify-content: space-between; gap: 32px; margin-top: 24px; align-items: flex-start; }
    .ts-pdf .summary table { border-collapse: collapse; }
    .ts-pdf .summary td, .ts-pdf .summary th { padding: 4px 8px; border-bottom: 1px solid #ececf0; text-align: left; }
    .ts-pdf .summary th { font-size: 10.5px; text-transform: uppercase; color: #6b6b76; }
    .ts-pdf .grand td { font-size: 15px; font-weight: 700; border: none; padding: 3px 8px; }
    .ts-pdf .grand td:first-child { color: #6b6b76; font-weight: 400; font-size: 12px; }
  </style>
  <div class="top pdf-keep">
    <div>
      <h1>Timesheet</h1>
      <table class="meta">
        ${scope.period ? `<tr><td>Period</td><td>${esc(scope.period)}</td></tr>` : ''}
        ${scope.client ? `<tr><td>Client</td><td dir="auto"><strong>${esc(scope.client)}</strong></td></tr>` : ''}
        ${scope.project ? `<tr><td>Project</td><td dir="auto">${esc(scope.project)}</td></tr>` : ''}
        <tr><td>Generated</td><td>${fmtDate(localISODate())}</td></tr>
      </table>
    </div>
    <div class="biz" dir="auto">${esc(biz.name)}${biz.contact ? `<div class="muted" style="font-weight:400;font-size:11.5px">${esc(biz.contact).replace(/\n/g, '<br>')}</div>` : ''}</div>
  </div>
  ${days.length ? `<table class="rows">
    <thead><tr><th>Date</th><th>Start</th><th>End</th><th class="c-num">Duration</th>${showClient ? '<th>Client</th>' : ''}<th>Project</th><th>Description</th></tr></thead>
    <tbody>${body}</tbody>
  </table>
  <div class="summary pdf-keep">
    <table><thead><tr><th>Project</th><th class="c-num">Time</th><th class="c-num">Hours</th></tr></thead><tbody>${projRows}</tbody></table>
    <table>
      <tr class="grand"><td>Total</td><td class="c-num">${fmtHM(total)} h</td></tr>
      <tr class="grand"><td>Decimal</td><td class="c-num">${(total / 3600).toFixed(2)} h</td></tr>
      ${billable !== total ? `<tr class="grand"><td>Billable</td><td class="c-num">${fmtHM(billable)} h</td></tr>` : ''}
      <tr class="grand"><td>Entries</td><td class="c-num">${entries.length}</td></tr>
    </table>
  </div>` : '<p class="muted" style="margin-top:24px">No time entries in this range.</p>'}
</div>`;
}

async function exportTimesheetPDF() {
  try {
    const entries = getFilteredEntries();
    if (!entries.length) { alert('No time entries in the current report to export.'); return; }
    await renderHtmlToPDF(buildTimesheetHTML(entries), `Timesheet - ${reportFileTag()}.pdf`, 'Timesheet', 'export-timesheet-btn');
  } catch (e) {
    alert('Timesheet export failed: ' + (e && e.message ? e.message : e));
  }
}

async function exportPDF() {
  const section = document.getElementById('reports-chart-section');
  if (!section) return;
  try {
    const { jsPDF } = window.jspdf;
    const canvas = await html2canvas(document.getElementById('tab-reports'), { backgroundColor: '#1a1014', scale: 1.5 });
    const pdf = new jsPDF('p', 'pt', 'a4');
    const w = pdf.internal.pageSize.getWidth();
    const h = (canvas.height / canvas.width) * w;
    pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, w, h);
    pdf.save('timetracker_report.pdf');
  } catch (e) { alert('PDF export failed: ' + e.message); }
}

function downloadFile(content, filename, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}

// ── Invoices ──────────────────────────────────────────────────────────────────
function renderInvoices() {
  const overdue = data.invoices.filter(inv => {
    if (inv.status !== 'sent') return false;
    const days = (Date.now() - new Date(inv.sentAt)) / (1000 * 60 * 60 * 24);
    return days > 30;
  }).length;

  ['invoice-badge-sidebar', 'invoice-badge-bottom', 'invoice-badge-title'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    if (overdue > 0) { el.textContent = overdue; el.classList.remove('hidden'); }
    else el.classList.add('hidden');
  });

  const list = document.getElementById('invoices-list');
  let invoices = data.invoices;
  if (invoiceFilter !== 'all') invoices = invoices.filter(inv => inv.status === invoiceFilter);
  invoices = invoices.slice().sort((a,b) => (b.sentAt || b.id) < (a.sentAt || a.id) ? -1 : 1);

  if (!invoices.length) {
    list.innerHTML = '<div class="empty-state"><div class="empty-icon">🧾</div>No invoices yet.</div>';
    return;
  }

  list.innerHTML = invoices.map(inv => {
    const client = getClient(inv.clientId);
    const overdue = inv.status === 'sent' && (Date.now() - new Date(inv.sentAt)) / 86400000 > 30;
    const ago = inv.sentAt ? daysSince(inv.sentAt) : '';
    return `<div class="invoice-row ${inv.status === 'paid' ? 'paid' : ''} ${overdue ? 'overdue' : ''}" data-inv="${inv.id}">
      <span class="invoice-number">${esc(inv.number)}</span>
      <span class="invoice-client">${client ? esc(client.name) : '—'}</span>
      <span class="invoice-amount">${fmtMoney(invoiceGrandTotal(inv), inv.currency)}</span>
      <span class="invoice-status status-${inv.status}">
        ${inv.status === 'paid' ? '✓' : inv.status === 'sent' ? '●' : '○'} ${inv.status.toUpperCase()}
      </span>
      <span class="invoice-meta">${ago}</span>
    </div>`;
  }).join('');

  list.querySelectorAll('.invoice-row').forEach(row => {
    row.addEventListener('click', () => openInvoiceDetail(row.dataset.inv));
  });
}

function daysSince(iso) {
  if (!iso) return '';
  const d = Math.floor((Date.now() - new Date(iso)) / 86400000);
  if (d === 0) return 'today';
  if (d === 1) return '1 day ago';
  return `${d} days ago`;
}

function openInvoiceDetail(id) {
  pendingInvoiceId = id;
  const inv = data.invoices.find(i => i.id === id);
  if (!inv) return;

  const client = getClient(inv.clientId);
  document.getElementById('invoice-detail-number').textContent = inv.number;

  const markPaidBtn = document.getElementById('invoice-mark-paid-btn');
  markPaidBtn.classList.toggle('hidden', inv.status === 'paid');

  const body = document.getElementById('invoice-detail-body');
  const timeEntries = inv.entryIds.map(eid => data.entries.find(e => e.id === eid)).filter(Boolean);
  const expItems = (inv.expenseIds || []).map(eid => data.expenses.find(e => e.id === eid)).filter(Boolean);

  let html = `<div class="invoice-detail-section">
    <h4>Client</h4>
    <div>${client ? esc(client.name) : '—'}</div>
    <div style="color:var(--text3);font-size:12px">${esc(inv.number)} · ${inv.status.toUpperCase()} · ${inv.sentAt ? new Date(inv.sentAt).toLocaleDateString() : '—'}</div>
  </div>`;

  // Amounts frozen when the invoice was created (older invoices: recompute)
  const lineAmt = (type, item) => {
    const stored = inv.lines && inv.lines[type + ':' + item.id];
    if (stored != null) return stored;
    return type === 'entry' ? entryAmount(item)
      : (fxConvert(item.amount, item.currency, inv.currency, item.fxSnapshot) ?? item.amount);
  };

  if (timeEntries.length) {
    const totalSec = totalEntrySec(timeEntries);
    html += `<div class="invoice-detail-section"><h4>Time Entries · ${fmtDuration(totalSec)} (${(totalSec / 3600).toFixed(2)} h)</h4>`;
    timeEntries.forEach(e => {
      const sec = durationSec(e.start, e.end);
      const amt = lineAmt('entry', e);
      html += `<div class="invoice-line">
        <span>${isoDate(e.start)} · ${esc(e.note) || 'No description'} · ${fmtDuration(sec)}</span>
        <span>${amt > 0 ? fmtMoney(amt, inv.currency) : '—'}</span>
      </div>`;
    });
    html += '</div>';
  }

  if (expItems.length) {
    html += `<div class="invoice-detail-section"><h4>Expenses</h4>`;
    expItems.forEach(exp => {
      const amt = lineAmt('expense', exp);
      const orig = exp.currency !== inv.currency ? ` <span style="color:var(--text3)">(${fmtMoney(exp.amount, exp.currency)})</span>` : '';
      html += `<div class="invoice-line">
        <span>${exp.date} · ${CATEGORY_ICONS[exp.category] || ''} ${esc(exp.description) || 'Expense'}${orig}</span>
        <span>${fmtMoney(amt, inv.currency)}</span>
      </div>`;
    });
    html += '</div>';
  }

  if (inv.vatPct) {
    html += `<div class="invoice-line"><span>Subtotal</span><span>${fmtMoney(inv.totalNative, inv.currency)}</span></div>
      <div class="invoice-line"><span>VAT ${inv.vatPct}%</span><span>${fmtMoney(invoiceGrandTotal(inv) - inv.totalNative, inv.currency)}</span></div>`;
  }
  html += `<div class="invoice-total-line">
    <span>Total</span>
    <span>${fmtMoney(invoiceGrandTotal(inv), inv.currency)}</span>
  </div>`;
  if (inv.note) html += `<div style="color:var(--text3);font-size:13px;margin-top:8px">${esc(inv.note)}</div>`;
  if (expItems.some(x => x.currency !== inv.currency)) {
    const markup = data.settings.fxMarkup ?? 4;
    html += `<div class="invoice-footnote">Exchange rate: ECB midpoint + ${markup}% conversion buffer</div>`;
  }

  body.innerHTML = html;
  showModal('modal-invoice-detail');
}

function markInvoicePaid() {
  const inv = data.invoices.find(i => i.id === pendingInvoiceId);
  if (!inv) return;
  inv.status = 'paid';
  inv.paidAt = isoNow();
  inv.entryIds.forEach(eid => {
    const e = data.entries.find(x => x.id === eid);
    if (e) e.paymentStatus = 'paid';
  });
  (inv.expenseIds || []).forEach(eid => {
    const e = data.expenses.find(x => x.id === eid);
    if (e) e.paymentStatus = 'paid';
  });
  closeModal('modal-invoice-detail');
  renderInvoices();
  save();
}

function deleteInvoice(id) {
  const inv = data.invoices.find(i => i.id === id);
  if (!inv) return;
  if (!confirm('Delete this invoice? Entries will be returned to uninvoiced.')) return;
  inv.entryIds.forEach(eid => {
    const e = data.entries.find(x => x.id === eid);
    if (e) { e.paymentStatus = 'uninvoiced'; e.invoiceId = null; }
  });
  (inv.expenseIds || []).forEach(eid => {
    const e = data.expenses.find(x => x.id === eid);
    if (e) { e.paymentStatus = 'uninvoiced'; e.invoiceId = null; }
  });
  data.invoices = data.invoices.filter(i => i.id !== id);
  closeModal('modal-invoice-detail');
  renderInvoices();
  save();
}

function openNewInvoiceModal() {
  populateFilterDropdowns();
  const clientSel = document.getElementById('invoice-client');
  if (data.clients.length === 0) { alert('Add a client first.'); return; }
  clientSel.value = data.clients[0].id;
  renderInvoiceItems();
  showModal('modal-invoice');
}

function renderInvoiceItems() {
  const clientId = document.getElementById('invoice-client').value;
  const selectAll = document.getElementById('invoice-select-all').checked;

  const uninvEntries = data.entries.filter(e => e.paymentStatus === 'uninvoiced' && e.billable);
  const uninvExpenses = data.expenses.filter(exp => exp.paymentStatus === 'uninvoiced' && exp.billable);

  const clientEntries = uninvEntries.filter(e => {
    const p = getProject(e.projectId);
    return p && p.clientId === clientId;
  });
  const clientExpenses = uninvExpenses.filter(exp => {
    const p = getProject(exp.projectId);
    return p && p.clientId === clientId;
  });

  const list = document.getElementById('invoice-items-list');
  if (!clientEntries.length && !clientExpenses.length) {
    list.innerHTML = '<div class="empty-state" style="padding:16px">No uninvoiced billable items for this client.</div>';
    document.getElementById('invoice-preview-total').innerHTML = '';
    return;
  }

  list.innerHTML = [
    ...clientEntries.map(e => {
      const { rate, currency: cur } = getClientRate(e.projectId);
      const sec = durationSec(e.start, e.end);
      const amt = rate ? (sec / 3600) * rate : null;
      return `<div class="invoice-item-row">
        <input type="checkbox" class="inv-item-check" data-type="entry" data-id="${e.id}" ${selectAll ? 'checked' : ''}>
        <span class="invoice-item-desc">${isoDate(e.start)} · ${esc(e.note) || 'No description'} · ${fmtDuration(sec)}</span>
        <span class="invoice-item-amount">${amt !== null ? fmtMoney(amt, cur) : '—'}</span>
      </div>`;
    }),
    ...clientExpenses.map(exp => {
      const cur = invoiceCurrency(clientId);
      const conv = invoiceExpenseAmount(exp, cur);
      const label = exp.currency === cur ? fmtMoney(exp.amount, cur)
        : `${fmtMoney(conv, cur)} <span style="color:var(--text3)">(${fmtMoney(exp.amount, exp.currency)})</span>`;
      return `<div class="invoice-item-row">
        <input type="checkbox" class="inv-item-check" data-type="expense" data-id="${exp.id}" ${selectAll ? 'checked' : ''}>
        <span class="invoice-item-desc">${exp.date} · ${CATEGORY_ICONS[exp.category]||''} ${esc(exp.description) || 'Expense'}</span>
        <span class="invoice-item-amount">${label}</span>
      </div>`;
    })
  ].join('');

  list.querySelectorAll('.inv-item-check').forEach(cb => cb.addEventListener('change', updateInvoiceTotal));
  updateInvoiceTotal();
}

// An invoice is in its client's currency (the currency of the client's hourly rate)
function invoiceCurrency(clientId) {
  const c = getClient(clientId);
  return (c && c.currency) || data.settings.baseCurrency;
}
function invoiceExpenseAmount(exp, currency) {
  return fxConvert(exp.amount, exp.currency, currency, exp.fxSnapshot) ?? exp.amount;
}
// Returns { total, lines } where lines maps "entry:<id>" / "expense:<id>" → amount
function computeInvoiceLines(entryIds, expenseIds, currency) {
  const lines = {};
  let total = 0;
  entryIds.forEach(id => {
    const e = data.entries.find(x => x.id === id);
    if (!e) return;
    const amt = entryAmount(e);
    lines['entry:' + id] = amt; total += amt;
  });
  expenseIds.forEach(id => {
    const exp = data.expenses.find(x => x.id === id);
    if (!exp) return;
    const amt = invoiceExpenseAmount(exp, currency);
    lines['expense:' + id] = amt; total += amt;
  });
  return { total, lines };
}

function updateInvoiceTotal() {
  const checks = Array.from(document.querySelectorAll('.inv-item-check:checked'));
  const currency = invoiceCurrency(document.getElementById('invoice-client').value);
  const { total } = computeInvoiceLines(
    checks.filter(c => c.dataset.type === 'entry').map(c => c.dataset.id),
    checks.filter(c => c.dataset.type === 'expense').map(c => c.dataset.id),
    currency);
  document.getElementById('invoice-preview-total').innerHTML =
    `<div style="display:flex;justify-content:space-between;align-items:center">
      <span>${checks.length} item(s) selected</span>
      <strong>${fmtMoney(total, currency)}</strong>
    </div>`;
}

function createInvoice() {
  const clientId = document.getElementById('invoice-client').value;
  const note = document.getElementById('invoice-note').value.trim();
  const checks = Array.from(document.querySelectorAll('.inv-item-check:checked'));
  const entryIds = checks.filter(c => c.dataset.type === 'entry').map(c => c.dataset.id);
  const expenseIds = checks.filter(c => c.dataset.type === 'expense').map(c => c.dataset.id);

  if (!entryIds.length && !expenseIds.length) { alert('Select at least one item.'); return; }

  const currency = invoiceCurrency(clientId);
  const { total, lines } = computeInvoiceLines(entryIds, expenseIds, currency);

  const year = new Date().getFullYear();
  // Reset counter when the year changes; increment otherwise
  if ((data.settings.invoiceYear || 0) !== year) {
    data.settings.invoiceYear = year;
    data.settings.invoiceCounter = 0;
  }
  data.settings.invoiceCounter = (data.settings.invoiceCounter || 0) + 1;
  const number = `INV-${year}-${String(data.settings.invoiceCounter).padStart(3,'0')}`;
  const now = isoNow();
  const biz = getBusiness();
  const inv = { id: uid(), clientId, number, status: 'sent', sentAt: now, paidAt: null, entryIds, expenseIds,
                totalNative: total, currency, lines, note,
                vatPct: Number(biz.vatPct) || 0, dueDays: Number(biz.dueDays) || 0 };
  data.invoices.push(inv);

  entryIds.forEach(eid => {
    const e = data.entries.find(x => x.id === eid);
    if (e) { e.paymentStatus = 'sent'; e.invoiceId = inv.id; }
  });
  expenseIds.forEach(eid => {
    const exp = data.expenses.find(x => x.id === eid);
    if (exp) { exp.paymentStatus = 'sent'; exp.invoiceId = inv.id; }
  });

  closeModal('modal-invoice');
  renderInvoices();
  renderAll();
  save();
}

// ── Invoice PDF ───────────────────────────────────────────────────────────────
function invoiceGrandTotal(inv) {
  return (inv.totalNative || 0) * (1 + (Number(inv.vatPct) || 0) / 100);
}

function fmtMoneyExact(amount, currency) {
  return `${currSym(currency)} ${(amount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function addDaysISO(iso, days) {
  const d = new Date(iso.slice(0, 10) + 'T00:00:00');
  d.setDate(d.getDate() + days);
  return localISODate(d);
}

// Line items for the PDF. mode 'entries' = one line per time entry,
// 'project' = one line per project (hours summed).
function invoicePdfLines(inv, mode) {
  const stored = (type, item, fallback) => {
    const v = inv.lines && inv.lines[type + ':' + item.id];
    return v != null ? v : fallback;
  };
  const entries = (inv.entryIds || []).map(id => data.entries.find(e => e.id === id)).filter(Boolean)
    .sort((a, b) => a.start < b.start ? -1 : 1);
  const expenses = (inv.expenseIds || []).map(id => data.expenses.find(e => e.id === id)).filter(Boolean)
    .sort((a, b) => a.date < b.date ? -1 : 1);

  const time = [];
  if (mode === 'project') {
    const groups = new Map();
    entries.forEach(e => {
      const key = e.projectId || '__none__';
      if (!groups.has(key)) groups.set(key, { sec: 0, amount: 0, from: isoDate(e.start), to: isoDate(e.start) });
      const g = groups.get(key);
      g.sec += durationSec(e.start, e.end);
      g.amount += stored('entry', e, entryAmount(e));
      g.to = isoDate(e.start);
    });
    groups.forEach((g, pid) => {
      const p = getProject(pid);
      const hours = g.sec / 3600;
      time.push({
        date: g.from === g.to ? fmtDate(g.from) : `${fmtDate(g.from)} – ${fmtDate(g.to)}`,
        desc: p ? p.name : 'Other work',
        hours, rate: hours ? g.amount / hours : 0, amount: g.amount
      });
    });
  } else {
    entries.forEach(e => {
      const hours = durationSec(e.start, e.end) / 3600;
      const amount = stored('entry', e, entryAmount(e));
      const p = getProject(e.projectId);
      time.push({
        date: fmtDate(isoDate(e.start)),
        desc: e.note || (p ? p.name : 'Work'),
        sub: e.note && p ? p.name : '',
        hours, rate: hours ? amount / hours : 0, amount
      });
    });
  }

  const exp = expenses.map(x => ({
    date: fmtDate(x.date),
    desc: x.description || 'Expense',
    sub: x.currency !== inv.currency ? `${fmtMoneyExact(x.amount, x.currency)} converted` : '',
    amount: stored('expense', x, fxConvert(x.amount, x.currency, inv.currency, x.fxSnapshot) ?? x.amount)
  }));
  return { time, exp, totalHours: totalEntrySec(entries) / 3600 };
}

// Self-contained HTML of the invoice page (A4 width = 794 CSS px).
// Rows/blocks marked .pdf-keep are never split across PDF pages.
function buildInvoiceHTML(inv, mode = 'entries') {
  const biz = getBusiness();
  const client = getClient(inv.clientId);
  const cur = inv.currency;
  const { time, exp, totalHours } = invoicePdfLines(inv, mode);
  const vat = Number(inv.vatPct) || 0;
  const sub = inv.totalNative || 0;
  const issue = inv.sentAt ? inv.sentAt.slice(0, 10) : localISODate();
  const dueDays = inv.dueDays != null ? Number(inv.dueDays) : Number(biz.dueDays) || 0;
  const nl = s => esc(s).replace(/\n/g, '<br>');
  const money = a => fmtMoneyExact(a, cur);

  const timeRows = time.map(r => `<tr class="pdf-keep">
      <td class="c-date">${esc(r.date)}</td>
      <td class="c-desc" dir="auto">${esc(r.desc)}${r.sub ? `<div class="sub" dir="auto">${esc(r.sub)}</div>` : ''}</td>
      <td class="c-num">${r.hours.toFixed(2)}</td>
      <td class="c-num">${r.rate ? money(r.rate) : '—'}</td>
      <td class="c-num">${money(r.amount)}</td>
    </tr>`).join('');
  const expRows = exp.map(r => `<tr class="pdf-keep">
      <td class="c-date">${esc(r.date)}</td>
      <td class="c-desc" dir="auto">${esc(r.desc)}${r.sub ? `<div class="sub">${esc(r.sub)}</div>` : ''}</td>
      <td class="c-num"></td><td class="c-num"></td>
      <td class="c-num">${money(r.amount)}</td>
    </tr>`).join('');

  return `<div class="inv-pdf">
  <style>
    .inv-pdf { width: 794px; box-sizing: border-box; padding: 56px 56px 40px; background: #fff; color: #1f1f24;
               font-family: 'Segoe UI', Arial, 'Helvetica Neue', sans-serif; font-size: 13px; line-height: 1.45; }
    .inv-pdf * { box-sizing: border-box; }
    .inv-pdf .top { display: flex; justify-content: space-between; align-items: flex-start; gap: 24px; }
    .inv-pdf .biz-name { font-size: 20px; font-weight: 700; }
    .inv-pdf .muted { color: #6b6b76; }
    .inv-pdf .title { text-align: right; }
    .inv-pdf .title h1 { margin: 0; font-size: 30px; letter-spacing: 1px; color: #f97316; font-weight: 700; }
    .inv-pdf .meta { margin-top: 8px; border-collapse: collapse; margin-left: auto; }
    .inv-pdf .meta td { padding: 1px 0 1px 14px; text-align: right; }
    .inv-pdf .meta td:first-child { color: #6b6b76; }
    .inv-pdf .bill { margin-top: 32px; }
    .inv-pdf .label { font-size: 11px; text-transform: uppercase; letter-spacing: .8px; color: #6b6b76; margin-bottom: 4px; }
    .inv-pdf .client-name { font-size: 15px; font-weight: 600; }
    .inv-pdf table.items { width: 100%; border-collapse: collapse; margin-top: 28px; }
    .inv-pdf table.items th { text-align: left; font-size: 11px; text-transform: uppercase; letter-spacing: .6px;
                              color: #6b6b76; border-bottom: 2px solid #1f1f24; padding: 8px 6px; }
    .inv-pdf table.items td { padding: 9px 6px; border-bottom: 1px solid #e6e6ea; vertical-align: top; }
    .inv-pdf .c-date { width: 118px; white-space: nowrap; }
    .inv-pdf .c-num { text-align: right; white-space: nowrap; width: 92px; }
    .inv-pdf th.c-num { text-align: right; }
    .inv-pdf .sub { color: #6b6b76; font-size: 11.5px; }
    .inv-pdf .section-row td { font-weight: 600; background: #f6f6f8; }
    .inv-pdf .totals { margin-top: 18px; margin-left: auto; width: 300px; border-collapse: collapse; }
    .inv-pdf .totals td { padding: 5px 6px; text-align: right; }
    .inv-pdf .totals td:first-child { color: #6b6b76; }
    .inv-pdf .totals .grand td { border-top: 2px solid #1f1f24; font-size: 16px; font-weight: 700; color: #1f1f24; padding-top: 9px; }
    .inv-pdf .notes { margin-top: 32px; display: flex; gap: 32px; }
    .inv-pdf .notes > div { flex: 1; }
    .inv-pdf .footer { margin-top: 36px; padding-top: 12px; border-top: 1px solid #e6e6ea; color: #6b6b76; font-size: 11.5px; text-align: center; }
    .inv-pdf .stamp { display: inline-block; margin-top: 10px; padding: 4px 14px; border: 2px solid #1a9c5b; color: #1a9c5b;
                      font-weight: 700; letter-spacing: 2px; border-radius: 4px; }
  </style>

  <div class="top pdf-keep">
    <div dir="auto">
      <div class="biz-name">${esc(biz.name) || 'Your Business Name'}</div>
      ${biz.taxId ? `<div class="muted">Tax ID: ${esc(biz.taxId)}</div>` : ''}
      ${biz.address ? `<div class="muted">${nl(biz.address)}</div>` : ''}
      ${biz.contact ? `<div class="muted">${nl(biz.contact)}</div>` : ''}
    </div>
    <div class="title">
      <h1 dir="auto">${esc(biz.title || 'Invoice')}</h1>
      <table class="meta">
        <tr><td>Number</td><td><strong>${esc(inv.number)}</strong></td></tr>
        <tr><td>Date</td><td>${fmtDate(issue)}</td></tr>
        ${dueDays ? `<tr><td>Due</td><td>${fmtDate(addDaysISO(issue, dueDays))}</td></tr>` : ''}
      </table>
      ${inv.status === 'paid' ? `<div class="stamp">PAID${inv.paidAt ? ' · ' + fmtDate(inv.paidAt.slice(0, 10)) : ''}</div>` : ''}
    </div>
  </div>

  <div class="bill pdf-keep" dir="auto">
    <div class="label">Bill to</div>
    <div class="client-name">${client ? esc(client.name) : '—'}</div>
    ${client && client.billingInfo ? `<div class="muted">${nl(client.billingInfo)}</div>` : ''}
  </div>

  <table class="items">
    <thead><tr class="pdf-keep">
      <th class="c-date">Date</th><th>Description</th>
      <th class="c-num">Hours</th><th class="c-num">Rate</th><th class="c-num">Amount</th>
    </tr></thead>
    <tbody>
      ${timeRows}
      ${time.length ? `<tr class="section-row pdf-keep"><td></td><td>Total time</td><td class="c-num">${totalHours.toFixed(2)}</td><td></td><td></td></tr>` : ''}
      ${exp.length ? `<tr class="section-row pdf-keep"><td></td><td>Expenses</td><td></td><td></td><td></td></tr>${expRows}` : ''}
    </tbody>
  </table>

  <table class="totals pdf-keep">
    ${vat ? `<tr><td>Subtotal</td><td>${money(sub)}</td></tr><tr><td>VAT ${vat}%</td><td>${money(sub * vat / 100)}</td></tr>` : ''}
    <tr class="grand"><td>Total ${esc(cur)}</td><td>${money(sub * (1 + vat / 100))}</td></tr>
  </table>

  ${(inv.note || biz.payment) ? `<div class="notes pdf-keep">
    ${biz.payment ? `<div dir="auto"><div class="label">Payment details</div>${nl(biz.payment)}</div>` : ''}
    ${inv.note ? `<div dir="auto"><div class="label">Notes</div>${nl(inv.note)}</div>` : ''}
  </div>` : ''}

  ${biz.footer ? `<div class="footer pdf-keep" dir="auto">${nl(biz.footer)}</div>` : ''}
</div>`;
}

// Choose page cut points (CSS px) so no .pdf-keep block is split.
// firstUsable / nextUsable = content height available on page 1 / later pages.
function computePageSlices(totalHeight, keepBottoms, firstUsable, nextUsable) {
  const bottoms = [...new Set(keepBottoms)].sort((a, b) => a - b);
  const slices = [];
  let y = 0;
  while (y < totalHeight - 1) {
    const limit = y + (slices.length ? nextUsable : firstUsable);
    let end;
    if (limit >= totalHeight) end = totalHeight;
    else {
      const fit = bottoms.filter(b => b > y + 1 && b <= limit);
      end = fit.length ? fit[fit.length - 1] : limit;   // block taller than a page: hard cut
    }
    slices.push([y, end]);
    y = end;
  }
  return slices;
}

// Render an HTML page (794px wide, .pdf-keep blocks kept whole) to a paginated A4 PDF.
async function renderHtmlToPDF(html, filename, footerLabel, btnId) {
  if (!window.jspdf || typeof html2canvas !== 'function') {
    alert('PDF tools could not be loaded (are you offline?). Reload the page and try again.');
    return;
  }
  const btn = btnId ? document.getElementById(btnId) : null;
  const btnText = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.textContent = 'Creating…'; }
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-10000px;top:0;width:794px;background:#fff;';
  host.innerHTML = html;
  document.body.appendChild(host);
  try {
    const page = host.firstElementChild;
    await (document.fonts ? document.fonts.ready : Promise.resolve());
    const top = page.getBoundingClientRect().top;
    const keep = Array.from(page.querySelectorAll('.pdf-keep')).map(el => el.getBoundingClientRect().bottom - top);
    const totalH = page.scrollHeight;

    const SCALE = 2;
    const canvas = await html2canvas(page, { scale: SCALE, backgroundColor: '#ffffff', useCORS: true, logging: false });

    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF('p', 'pt', 'a4');
    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    const ptPerPx = pageW / 794;
    const pagePx = pageH / ptPerPx;          // ≈1123 CSS px per A4 page
    const MARGIN = 40;                        // px top/bottom on continuation pages
    const FOOT = 28;                          // px reserved for the page number
    const slices = computePageSlices(totalH, keep, pagePx - FOOT, pagePx - MARGIN - FOOT);

    slices.forEach(([y0, y1], i) => {
      if (i) pdf.addPage();
      const part = document.createElement('canvas');
      part.width = canvas.width;
      part.height = Math.max(1, Math.round((y1 - y0) * SCALE));
      part.getContext('2d').drawImage(canvas, 0, Math.round(y0 * SCALE), canvas.width, part.height, 0, 0, canvas.width, part.height);
      const offset = i ? MARGIN * ptPerPx : 0;
      pdf.addImage(part.toDataURL('image/jpeg', 0.92), 'JPEG', 0, offset, pageW, (y1 - y0) * ptPerPx);
      if (slices.length > 1) {
        pdf.setFontSize(8);
        pdf.setTextColor(140);
        pdf.text(`${footerLabel} · Page ${i + 1} of ${slices.length}`, pageW / 2, pageH - 14, { align: 'center' });
      }
    });
    pdf.save(filename);
  } catch (e) {
    alert('PDF export failed: ' + (e && e.message ? e.message : e));
  } finally {
    host.remove();
    if (btn) { btn.disabled = false; btn.textContent = btnText; }
  }
}

async function downloadInvoicePDF(id, mode) {
  const inv = data.invoices.find(i => i.id === id);
  if (!inv) return;
  const client = getClient(inv.clientId);
  const safe = s => String(s || '').replace(/[\\/:*?"<>|]+/g, '').trim();
  await renderHtmlToPDF(buildInvoiceHTML(inv, mode),
    `${safe(inv.number)}${client ? ' - ' + safe(client.name) : ''}.pdf`, inv.number, 'invoice-pdf-btn');
}

// ── Settings ──────────────────────────────────────────────────────────────────
function renderSettings() {
  const s = data.settings;
  const keyInput = document.getElementById('dropbox-app-key');
  if (keyInput) keyInput.value = s.dropboxAppKey || '';
  document.getElementById('redirect-uri-display').textContent = location.origin;
  updateDropboxUI(s.dropboxConnected && !!localStorage.getItem('dropbox_token'));

  const baseSel = document.getElementById('base-currency');
  const dispSel = document.getElementById('display-currency');
  if (baseSel) {
    baseSel.innerHTML = CURRENCIES.map(c => `<option value="${c}">${c}</option>`).join('');
    baseSel.value = s.baseCurrency || 'ILS';
  }
  if (dispSel) {
    dispSel.innerHTML = CURRENCIES.map(c => `<option value="${c}">${c}</option>`).join('');
    dispSel.value = s.displayCurrency || 'ILS';
  }

  const markup = document.getElementById('fx-markup');
  if (markup) { markup.value = s.fxMarkup ?? 4; document.getElementById('fx-markup-val').textContent = (s.fxMarkup ?? 4) + '%'; }

  const weekSel = document.getElementById('week-start');
  if (weekSel) weekSel.value = s.weekStartDay || 'sunday';

  const lastFetch = localStorage.getItem('fx_last_fetch');
  const lfEl = document.getElementById('last-rate-fetch');
  if (lfEl) lfEl.textContent = lastFetch || '—';

  const biz = getBusiness();
  document.querySelectorAll('[data-biz]').forEach(el => { el.value = biz[el.dataset.biz] ?? ''; });

  renderClientsList();
  renderProjectsList();
}

function renderClientsList() {
  const list = document.getElementById('clients-list');
  if (!data.clients.length) { list.innerHTML = '<div style="color:var(--text3);font-size:13px">No clients yet.</div>'; return; }
  list.innerHTML = data.clients.map(c => {
    const projCount = data.projects.filter(p => p.clientId === c.id).length;
    const rateStr = c.hourlyRate ? `${currSym(c.currency || data.settings.baseCurrency)}${c.hourlyRate}/hr` : (c.currency || data.settings.baseCurrency);
    return `<div class="crud-item" data-client="${c.id}">
      <span class="crud-color" style="background:${c.color}"></span>
      <span class="crud-name">${esc(c.name)}</span>
      <span class="crud-meta">${projCount} project${projCount !== 1 ? 's' : ''} · ${esc(rateStr)}</span>
    </div>`;
  }).join('');
  list.querySelectorAll('.crud-item').forEach(item => {
    item.addEventListener('click', () => openClientModal(item.dataset.client));
  });
}

function renderProjectsList() {
  const list = document.getElementById('projects-list');
  if (!data.projects.length) { list.innerHTML = '<div style="color:var(--text3);font-size:13px">No projects yet.</div>'; return; }
  const active = data.projects.filter(p => !p.archived);
  const archived = data.projects.filter(p => p.archived);
  const row = p => {
    const client = p.clientId ? getClient(p.clientId) : null;
    const { rate, currency } = getClientRate(p.id);
    const rateStr = rate ? `${currSym(currency)}${rate}/hr` : currency;
    return `<div class="crud-item" data-project="${p.id}">
      <span class="crud-color" style="background:${p.color || '#888'}"></span>
      <span class="crud-name">${esc(p.name)}</span>
      <span class="crud-meta">${client ? esc(client.name) + ' · ' : ''}${esc(rateStr)}</span>
    </div>`;
  };
  list.innerHTML = (active.length ? active.map(row).join('') : '<div style="color:var(--text3);font-size:13px">No active projects.</div>') +
    (archived.length
      ? `<details class="crud-archived"><summary>🗄 Archived (${archived.length})</summary>${archived.map(row).join('')}</details>`
      : '');
  list.querySelectorAll('.crud-item').forEach(item => {
    item.addEventListener('click', () => openProjectModal(item.dataset.project));
  });
}

// ── Favorites ─────────────────────────────────────────────────────────────────
function renderFavorites() {
  const bar = document.getElementById('favorites-bar');
  const favItems = data.favorites.filter(fav => !getProject(fav.projectId)?.archived).map(fav => {
    const p = getProject(fav.projectId);
    const color = getProjectColor(fav.projectId);
    return `<button class="fav-chip" data-fav="${fav.id}" style="border-color:${color}20">
      <span style="color:${color}">●</span> ${p ? esc(p.name) : 'Unknown'}${fav.note ? ' · ' + esc(fav.note) : ''}
      <span class="fav-remove" data-fav-remove="${fav.id}" title="Remove">✕</span>
    </button>`;
  }).join('');
  bar.innerHTML = `<button id="add-fav-btn" class="fav-chip fav-add">+ Favorite</button>` + favItems;

  document.getElementById('add-fav-btn').addEventListener('click', () => {
    if (!timerProjectId) { alert('Select a project first, then add to favorites.'); return; }
    const note = document.getElementById('timer-note').value.trim();
    data.favorites.push({ id: uid(), projectId: timerProjectId, note });
    renderFavorites();
    save();
  });

  bar.querySelectorAll('.fav-chip[data-fav]').forEach(btn => {
    btn.addEventListener('click', e => {
      if (e.target.closest('.fav-remove')) return;
      const fav = data.favorites.find(f => f.id === btn.dataset.fav);
      if (fav) { replayEntry({ projectId: fav.projectId, note: fav.note, billable: true }); }
    });
  });

  bar.querySelectorAll('.fav-remove').forEach(x => {
    x.addEventListener('click', e => {
      e.stopPropagation();
      data.favorites = data.favorites.filter(f => f.id !== x.dataset.favRemove);
      renderFavorites();
      save();
    });
  });
}

// ── Toggl CSV Import ──────────────────────────────────────────────────────────
function handleCSVImport(file) {
  const reader = new FileReader();
  reader.onload = e => {
    const text = e.target.result.replace(/^\uFEFF/, '');   // strip BOM
    const lines = splitCSVLines(text).filter(l => l.trim());
    if (lines.length < 2) { alert('CSV appears empty.'); return; }
    const headers = parseCSVRow(lines[0]);
    const rows = lines.slice(1).map(l => {
      const vals = parseCSVRow(l);
      const obj = {};
      headers.forEach((h, i) => obj[h.trim()] = (vals[i] || '').trim());
      return obj;
    }).filter(r => r['Start date']);

    const newClients = {}, newProjects = {};
    let skipped = 0;
    const toImport = [];

    rows.forEach(r => {
      const startISO = r['Start date'] + 'T' + (r['Start time'] || '00:00:00');
      const endISO = r['End date'] + 'T' + (r['End time'] || '00:00:00');
      const isDuplicate = data.entries.some(e => e.start === startISO && e.end === endISO);
      if (isDuplicate) { skipped++; return; }

      const clientName = r['Client'] || '';
      const projectName = r['Project'] || '';
      let clientId = data.clients.find(c => c.name === clientName)?.id;
      if (!clientId && clientName) {
        if (!newClients[clientName]) {
          newClients[clientName] = { id: uid(), name: clientName, color: randColor() };
        }
        clientId = newClients[clientName].id;
      }
      const projKey = `${clientId}__${projectName}`;
      let projectId = data.projects.find(p => p.name === projectName && p.clientId === clientId)?.id;
      if (!projectId && projectName) {
        if (!newProjects[projKey]) {
          newProjects[projKey] = { id: uid(), clientId: clientId || null, name: projectName, hourlyRate: 0, currency: data.settings.baseCurrency, color: randColor() };
        }
        projectId = newProjects[projKey].id;
      }

      toImport.push({
        id: uid(), projectId: projectId || null, start: startISO, end: endISO,
        note: r['Description'] || '',
        billable: (r['Billable'] || '').toLowerCase() === 'yes',
        tags: r['Tags'] ? r['Tags'].split(',').map(t => t.trim()).filter(Boolean) : [],
        invoiceId: null, paymentStatus: 'uninvoiced'
      });
    });

    // Show preview modal
    const summary = document.getElementById('import-summary');
    summary.innerHTML = `<strong>${toImport.length}</strong> entries to import · <strong>${Object.keys(newClients).length}</strong> new clients · <strong>${Object.keys(newProjects).length}</strong> new projects · <strong>${skipped}</strong> duplicates skipped`;

    const previewList = document.getElementById('import-preview-list');
    previewList.innerHTML = toImport.slice(0, 20).map(e =>
      `<div class="import-preview-row">${isoDate(e.start)} · ${esc(e.note) || 'No description'} · ${fmtDuration(durationSec(e.start, e.end))}</div>`
    ).join('') + (toImport.length > 20 ? `<div class="import-preview-row">… and ${toImport.length - 20} more</div>` : '');

    // Store pending import in module-level variable
    _pendingImport = { newClients: Object.values(newClients), newProjects: Object.values(newProjects), entries: toImport };
    showModal('modal-import');
  };
  reader.readAsText(file);
}

function confirmImport() {
  const imp = _pendingImport;
  if (!imp) return;
  data.clients.push(...imp.newClients);
  data.projects.push(...imp.newProjects);
  data.entries.push(...imp.entries);
  data.entries.sort((a,b) => b.start < a.start ? -1 : 1);
  _pendingImport = null;
  closeModal('modal-import');
  renderAll();
  save();
  alert(`Imported ${imp.entries.length} entries successfully.`);
}

// Split CSV text into records, keeping newlines that are inside quoted fields
function splitCSVLines(text) {
  const out = [];
  let cur = '', inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') inQuotes = !inQuotes;   // "" toggles twice → no net change
    if ((ch === '\n' || ch === '\r') && !inQuotes) {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      out.push(cur); cur = '';
    } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

function parseCSVRow(row) {
  const result = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < row.length; i++) {
    const ch = row[i];
    if (ch === '"') {
      if (inQuotes && row[i+1] === '"') { current += '"'; i++; }
      else inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      result.push(current); current = '';
    } else { current += ch; }
  }
  result.push(current);
  return result;
}

function randColor() {
  const colors = ['#e05050','#3dd68c','#4f8ef7','#f5a623','#d946a8','#7c3aed','#06b6d4','#84cc16'];
  return colors[Math.floor(Math.random() * colors.length)];
}

// ── Modal helpers ─────────────────────────────────────────────────────────────
function showModal(id) {
  document.getElementById(id)?.classList.remove('hidden');
}
function closeModal(id) {
  document.getElementById(id)?.classList.add('hidden');
}

// ── Render All ────────────────────────────────────────────────────────────────
function renderAll() {
  renderTimerEntries();
  renderEntries();
  populateFilterDropdowns();
  if (currentTab === 'reports') renderReports();
  if (currentTab === 'invoices') renderInvoices();
  updateInvoiceBadges();
  updateFabVisibility();
}

function updateInvoiceBadges() {
  const overdue = data.invoices.filter(inv => {
    if (inv.status !== 'sent') return false;
    return (Date.now() - new Date(inv.sentAt)) / 86400000 > 30;
  }).length;
  ['invoice-badge-sidebar','invoice-badge-bottom','invoice-badge-title'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    if (overdue > 0) { el.textContent = overdue; el.classList.remove('hidden'); }
    else el.classList.add('hidden');
  });
}

function exitApp() {
  window.close();
  // Fallback: window.close() is blocked when page wasn't opened by script
  setTimeout(() => {
    if (!document.hidden) alert('Close this tab to exit the app.');
  }, 300);
}

// ── Event Listeners ───────────────────────────────────────────────────────────
function bindEvents() {
  // Exit buttons
  document.getElementById('exit-btn').addEventListener('click', exitApp);
  document.getElementById('exit-btn-mobile').addEventListener('click', exitApp);

  // Tab navigation
  document.querySelectorAll('.nav-btn[data-tab]').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // Start/stop timer
  document.getElementById('start-stop-btn').addEventListener('click', () => {
    if (data.runningEntry) stopTimer();
    else startTimer();
  });
  document.getElementById('stop-btn').addEventListener('click', stopTimer);

  // Change project while timer is running
  document.getElementById('running-project-display').addEventListener('click', () => {
    if (!data.runningEntry) return;
    openProjectPicker(projectId => {
      data.runningEntry.projectId = projectId;
      showRunningBar();
      save();
    });
  });

  // Edit start time while timer is running
  const startTimeInput = document.getElementById('running-start-time');
  startTimeInput.addEventListener('input', e => {
    let v = e.target.value.replace(/[^\d]/g, '');
    if (v.length > 2) v = v.slice(0, 2) + ':' + v.slice(2, 4);
    e.target.value = v;
  });
  startTimeInput.addEventListener('blur', e => {
    if (!data.runningEntry) return;
    const match = e.target.value.match(/^(\d{1,2}):(\d{2})$/);
    if (!match) { showRunningBar(); return; }
    const h = parseInt(match[1], 10), m = parseInt(match[2], 10);
    if (h > 23 || m > 59) { showRunningBar(); return; }
    const updated = new Date(data.runningEntry.start);
    updated.setHours(h, m, 0, 0);
    if (updated > new Date()) { showRunningBar(); return; }
    // Use same local-time ISO format as isoNow() to stay consistent
    data.runningEntry.start = new Date(updated - updated.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
    localStorage.setItem('running_start', data.runningEntry.start);
    updateRunningDisplay();
    save();
  });

  // Project picker for timer
  document.getElementById('timer-project-btn').addEventListener('click', () => {
    openProjectPicker(projectId => {
      setTimerProject(projectId);
    });
  });

  // Billable toggle
  document.getElementById('timer-billable-btn').addEventListener('click', () => {
    timerBillable = !timerBillable;
    updateBillableBtn();
  });

  // Add entry
  document.getElementById('add-entry-btn').addEventListener('click', () => openEntryModal(null));

  // Entry modal save/delete
  document.getElementById('entry-save-btn').addEventListener('click', saveEntry);
  document.getElementById('entry-delete-btn').addEventListener('click', () => deleteEntry(pendingEntryEdit));
  ['input', 'change'].forEach(ev => {
    document.getElementById('entry-start').addEventListener(ev, updateEntryDuration);
    document.getElementById('entry-end').addEventListener(ev, updateEntryDuration);
  });
  document.getElementById('entry-date').addEventListener('change', onEntryDateChange);

  // Expense modal save/delete
  document.getElementById('expense-save-btn').addEventListener('click', saveExpense);
  document.getElementById('expense-delete-btn').addEventListener('click', () => deleteExpense(pendingExpenseEdit));

  // FAB expense
  document.getElementById('fab-expense').addEventListener('click', () => openExpenseModal(null));

  // Client modal
  document.getElementById('add-client-btn').addEventListener('click', () => openClientModal(null));
  document.getElementById('client-save-btn').addEventListener('click', saveClient);
  document.getElementById('client-delete-btn').addEventListener('click', () => deleteClient(pendingClientEdit));

  // Project modal
  document.getElementById('add-project-btn').addEventListener('click', () => openProjectModal(null));
  document.getElementById('project-save-btn').addEventListener('click', saveProject);
  document.getElementById('project-delete-btn').addEventListener('click', () => deleteProject(pendingProjectEdit));
  document.getElementById('project-archive-btn').addEventListener('click', () => toggleProjectArchive(pendingProjectEdit));

  // Modal cancel buttons
  document.querySelectorAll('.modal-cancel[data-close]').forEach(btn => {
    btn.addEventListener('click', () => closeModal(btn.dataset.close));
  });
  document.querySelectorAll('.modal-backdrop').forEach(bd => {
    bd.addEventListener('click', e => {
      const modal = e.target.closest('.modal');
      if (modal) closeModal(modal.id);
    });
  });

  // Reports date presets
  document.querySelectorAll('.preset-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.preset-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      reportRange.preset = btn.dataset.preset;
      document.getElementById('custom-range').classList.toggle('hidden', btn.dataset.preset !== 'custom');
      renderReports();
    });
  });
  document.getElementById('range-start').addEventListener('click', e => { e.stopPropagation(); openDatePicker('start'); });
  document.getElementById('range-end').addEventListener('click', e => { e.stopPropagation(); openDatePicker('end'); });
  document.addEventListener('click', e => {
    if (!document.getElementById('mini-date-picker').classList.contains('hidden') &&
        !document.getElementById('mini-date-picker').contains(e.target)) {
      closeDatePicker();
    }
  });
  document.getElementById('report-client-filter').addEventListener('change', e => {
    reportFilters.client = e.target.value; renderReports();
  });
  document.getElementById('report-project-filter').addEventListener('change', e => {
    reportFilters.project = e.target.value; renderReports();
  });
  document.querySelectorAll('.report-mode-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      reportMode = btn.dataset.mode;
      if (reportMode !== 'invoice') reportInvoiceId = null;
      renderReports();
    });
  });
  document.getElementById('report-invoice-select').addEventListener('change', e => {
    reportInvoiceId = e.target.value || null;
    renderReports();
  });

  // Exports
  document.getElementById('export-csv-btn').addEventListener('click', exportCSV);
  document.getElementById('export-pdf-btn').addEventListener('click', exportPDF);
  document.getElementById('export-timesheet-btn').addEventListener('click', exportTimesheetPDF);
  document.querySelectorAll('.ts-save-pdf').forEach(b => b.addEventListener('click', exportTimesheetPDF));
  document.querySelectorAll('.ts-save-csv').forEach(b => b.addEventListener('click', exportCSV));

  // Invoice
  document.getElementById('new-invoice-btn').addEventListener('click', openNewInvoiceModal);
  document.getElementById('invoice-client').addEventListener('change', renderInvoiceItems);
  document.getElementById('invoice-select-all').addEventListener('change', renderInvoiceItems);
  document.getElementById('invoice-create-btn').addEventListener('click', createInvoice);
  document.getElementById('invoice-mark-paid-btn').addEventListener('click', markInvoicePaid);
  document.getElementById('invoice-delete-btn-detail').addEventListener('click', () => deleteInvoice(pendingInvoiceId));
  document.getElementById('invoice-pdf-btn').addEventListener('click', () =>
    downloadInvoicePDF(pendingInvoiceId, document.getElementById('invoice-pdf-mode').value));

  // Business details (invoice PDF)
  document.querySelectorAll('[data-biz]').forEach(el => {
    el.addEventListener('change', () => {
      const biz = getBusiness();
      const numeric = el.type === 'number';
      biz[el.dataset.biz] = numeric ? (parseFloat(el.value) || 0) : el.value.trim();
      data.settings.business = biz;
      save();
    });
  });

  // Invoice filters
  document.querySelectorAll('.inv-filter-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.inv-filter-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      invoiceFilter = btn.dataset.filter;
      renderInvoices();
    });
  });

  // Entries filters
  document.getElementById('entries-search').addEventListener('input', renderEntries);
  document.getElementById('entries-filter-client').addEventListener('change', renderEntries);
  document.getElementById('entries-filter-project').addEventListener('change', renderEntries);

  // Settings
  document.getElementById('dropbox-app-key').addEventListener('change', e => {
    data.settings.dropboxAppKey = e.target.value.trim();
    saveLocal();
  });
  document.getElementById('dropbox-connect-btn').addEventListener('click', dropboxOAuth);
  document.getElementById('dropbox-sync-now-btn').addEventListener('click', () => dropboxSync('read'));
  document.getElementById('dropbox-disconnect-btn').addEventListener('click', () => {
    if (!confirm('Disconnect Dropbox?')) return;
    localStorage.removeItem('dropbox_token');
    localStorage.removeItem('dropbox_refresh_token');
    localStorage.removeItem('dropbox_token_expires_at');
    localStorage.removeItem('dropbox_verifier');
    dropboxClient = null;
    data.settings.dropboxConnected = false;
    saveLocal();
    updateDropboxUI(false);
  });
  document.getElementById('base-currency').addEventListener('change', e => {
    data.settings.baseCurrency = e.target.value; save();
  });
  document.getElementById('display-currency').addEventListener('change', e => {
    data.settings.displayCurrency = e.target.value; save();
    fetchFxRates(data.settings.baseCurrency);
  });
  document.getElementById('fx-markup').addEventListener('input', e => {
    const val = parseFloat(e.target.value);
    data.settings.fxMarkup = val;
    document.getElementById('fx-markup-val').textContent = val + '%';
    save();
  });
  document.getElementById('week-start').addEventListener('change', e => {
    data.settings.weekStartDay = e.target.value; save();
  });

  // Import data file
  document.getElementById('load-data-file-btn').addEventListener('click', () => {
    const where = dropboxClient ? ' on ALL devices synced through Dropbox' : '';
    if (!confirm(`This will replace all current data${where} with the selected JSON file. Continue?`)) return;
    loadDataFile();
  });
  document.getElementById('load-data-file-input').addEventListener('change', e => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => {
      try {
        const sample = JSON.parse(ev.target.result);
        applyDataFile(sample);
      } catch {
        document.getElementById('load-data-status').textContent = '✗ Invalid JSON file';
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  });
  document.getElementById('import-toggl-btn').addEventListener('click', () => {
    document.getElementById('toggl-csv-input').click();
  });
  document.getElementById('toggl-csv-input').addEventListener('change', e => {
    if (e.target.files[0]) handleCSVImport(e.target.files[0]);
  });
  document.getElementById('import-confirm-btn').addEventListener('click', confirmImport);

  // Keyboard shortcuts: S = start/stop timer, N = new entry, Esc = close modal
  document.addEventListener('keydown', e => {
    const openModal = document.querySelector('.modal:not(.hidden)');
    if (e.key === 'Escape') { if (openModal) closeModal(openModal.id); return; }
    if (e.ctrlKey || e.metaKey || e.altKey || openModal) return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    const k = e.key.toLowerCase();
    if (k === 's') { e.preventDefault(); data.runningEntry ? stopTimer() : startTimer(); }
    else if (k === 'n') { e.preventDefault(); openEntryModal(null); }
  });

  // Warn on close if timer running
  window.addEventListener('beforeunload', e => {
    if (data.runningEntry) { e.preventDefault(); e.returnValue = 'Timer is still running!'; }
  });

  // Reconnect sync on network restore
  window.addEventListener('online', () => {
    if (syncPending) { syncPending = false; dropboxSync('write'); }
  });

  // Pull latest data from Dropbox when tab becomes visible again
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && dropboxClient) {
      dropboxSync('read');
    }
  });

  // Auto-pull from Dropbox every 60 seconds (keeps devices in sync)
  setInterval(() => {
    if (!document.hidden && dropboxClient) {
      dropboxSync('read');
    }
  }, 60_000);
}

// ── Init ──────────────────────────────────────────────────────────────────────
async function init() {
  loadLocal();
  bindEvents();
  initDropbox();
  await handleDropboxCallback();

  // Pull fresh data from Dropbox on every page load (keeps devices in sync)
  if (dropboxClient) {
    await dropboxSync('read');
  }

  // Restore running timer
  if (data.runningEntry) {
    showRunningBar();
    startTick();
  }

  renderAll();
  renderSettings();
  populateFilterDropdowns();
  document.querySelectorAll('.app-version-label').forEach(el => el.textContent = 'v' + APP_VERSION);

  // Fetch FX rates on load
  if (data.settings.baseCurrency) {
    fetchFxRates(data.settings.baseCurrency).catch(() => {});
  }

  // Load sample data if completely empty
  if (!data.entries.length && !data.clients.length) {
    loadSampleData();
  }
}

function loadSampleData() {
  if (localStorage.getItem('timetracker_data_loaded')) return;
  fetch('/timetracker-data.json')
    .then(r => { if (!r.ok) throw new Error(); return r.json(); })
    .then(sample => applyDataFile(sample))
    .catch(() => {});
}

function loadDataFile() {
  document.getElementById('load-data-file-input').click();
}

function applyDataFile(sample) {
  if (sample.clients)   data.clients   = sample.clients;
  if (sample.projects)  data.projects  = sample.projects;
  if (sample.entries)   data.entries   = sample.entries;
  if (sample.expenses)  data.expenses  = sample.expenses;
  if (sample.invoices)  data.invoices  = sample.invoices;
  if (sample.favorites) data.favorites = sample.favorites;
  if (sample.settings)  data.settings  = Object.assign(data.settings, sample.settings);
  localStorage.setItem('timetracker_data_loaded', '1');
  renderAll();
  renderSettings();
  save();   // syncs the replacement (also to other devices when Dropbox is connected)
  const statusEl = document.getElementById('load-data-status');
  if (statusEl) statusEl.textContent = `✓ Loaded ${data.entries.length} entries`;
}

init();
