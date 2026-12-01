// Gridline Private — static client. Data lives only in the owner's Google account.
// Access token is held in memory only (never localStorage), revoked on sign-out / idle.
import { CONFIG } from './config.js';

const SCOPES = [
  'openid', 'email',
  'https://www.googleapis.com/auth/drive.file',      // only files this app creates
  'https://www.googleapis.com/auth/gmail.readonly',  // read recruiter mail, never send/modify
].join(' ');

export const COLUMNS = ['ID', 'Company', 'Role', 'Location', 'Comp', 'Source', 'Contact', 'Status',
  'Fit', 'Next Action', 'Next Date', 'Dossier URL', 'Notes', 'Updated'];
export const STATUSES = ['Identified', 'Researching', 'Contacted', 'Applied', 'Interviewing',
  'Offer', 'On Hold', 'Declined', 'Closed'];
const TABLE_COLS = ['Company', 'Role', 'Location', 'Comp', 'Status', 'Fit', 'Next Action', 'Next Date', 'Notes'];
const SHEET = 'Opportunities';
const LAST_COL = String.fromCharCode(64 + COLUMNS.length); // N

const S = { token: null, email: null, folderId: null, sheetId: null, rows: [], editRow: null, idleTimer: null };
const $ = (id) => document.getElementById(id);

// ---------- utils ----------
export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
export function safeUrl(u) {
  try { const x = new URL(u); return x.protocol === 'https:' ? x.href : ''; } catch { return ''; }
}
export function newId() {
  return 'OP-' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 5).toUpperCase();
}
function toast(msg, ms = 2600) {
  const t = $('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), ms);
}

async function api(url, opts = {}) {
  if (!S.token) throw new Error('Not signed in');
  const res = await fetch(url, { ...opts, headers: { Authorization: `Bearer ${S.token}`, ...(opts.headers || {}) } });
  if (res.status === 401) { signOut('Session expired. Sign in again.'); throw new Error('401'); }
  if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 300)}`);
  return res.status === 204 ? null : res.json();
}
const json = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

// ---------- auth ----------
let tokenClient = null;
function initAuth() {
  if (!window.google?.accounts?.oauth2) return setTimeout(initAuth, 150);
  if (CONFIG.GOOGLE_CLIENT_ID.startsWith('REPLACE_')) { $('gate-msg').textContent = 'App not configured (GOOGLE_CLIENT_ID).'; return; }
  tokenClient = google.accounts.oauth2.initTokenClient({
    client_id: CONFIG.GOOGLE_CLIENT_ID,
    scope: SCOPES,
    hint: CONFIG.ALLOWED_EMAIL,
    callback: onToken,
    error_callback: (e) => { $('gate-msg').textContent = 'Sign-in cancelled' + (e?.type ? ` (${e.type})` : ''); },
  });
  $('signin').disabled = false;
}

async function onToken(resp) {
  if (resp.error) { $('gate-msg').textContent = 'Sign-in failed: ' + resp.error; return; }
  if (!google.accounts.oauth2.hasGrantedAllScopes(resp,
    'https://www.googleapis.com/auth/drive.file', 'https://www.googleapis.com/auth/gmail.readonly')) {
    $('gate-msg').textContent = 'Drive and Gmail permissions are both required.';
    google.accounts.oauth2.revoke(resp.access_token, () => {});
    return;
  }
  S.token = resp.access_token;
  try {
    const me = await api('https://www.googleapis.com/oauth2/v3/userinfo');
    const ok = me.email_verified && me.email.toLowerCase() === CONFIG.ALLOWED_EMAIL.toLowerCase();
    if (!ok) { signOut('This account is not authorized.'); return; }
    S.email = me.email;
    $('who').textContent = me.email;
    $('gate').hidden = true; $('nav').hidden = false; $('signout').hidden = false;
    armIdle();
    await ensureStore();
    show('register');
  } catch (e) {
    if (S.token) $('gate-msg').textContent = 'Startup error: ' + e.message;
  }
}

function signOut(msg = '') {
  if (S.token && window.google?.accounts?.oauth2) google.accounts.oauth2.revoke(S.token, () => {});
  Object.assign(S, { token: null, email: null, folderId: null, sheetId: null, rows: [], editRow: null });
  clearTimeout(S.idleTimer);
  for (const v of ['register', 'inbox', 'dossiers']) $('view-' + v).hidden = true;
  $('reg').querySelector('tbody').innerHTML = ''; $('mail').innerHTML = ''; $('docs').innerHTML = '';
  $('nav').hidden = true; $('signout').hidden = true; $('who').textContent = '';
  if ($('edit').open) $('edit').close();
  $('gate').hidden = false; $('gate-msg').textContent = msg;
}

function armIdle() {
  clearTimeout(S.idleTimer);
  S.idleTimer = setTimeout(() => signOut('Signed out after inactivity.'), CONFIG.IDLE_MINUTES * 60000);
}

// ---------- Drive store ----------
async function findByProp(value) {
  const q = `appProperties has { key='gridline' and value='${value}' } and trashed=false`;
  const r = await api('https://www.googleapis.com/drive/v3/files?' + new URLSearchParams({ q, fields: 'files(id,name)', spaces: 'drive' }));
  return r.files[0]?.id || null;
}

async function ensureStore() {
  S.folderId = await findByProp('folder');
  if (!S.folderId) {
    const f = await api('https://www.googleapis.com/drive/v3/files?fields=id', json('POST', {
      name: CONFIG.DRIVE_FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder', appProperties: { gridline: 'folder' },
    }));
    S.folderId = f.id;
  }
  S.sheetId = await findByProp('register');
  if (!S.sheetId) {
    const f = await api('https://www.googleapis.com/drive/v3/files?fields=id', json('POST', {
      name: CONFIG.REGISTER_NAME, mimeType: 'application/vnd.google-apps.spreadsheet',
      parents: [S.folderId], appProperties: { gridline: 'register' },
    }));
    S.sheetId = f.id;
    const meta = await api(`https://sheets.googleapis.com/v4/spreadsheets/${S.sheetId}?fields=sheets.properties`);
    await api(`https://sheets.googleapis.com/v4/spreadsheets/${S.sheetId}:batchUpdate`, json('POST', { requests: [
      { updateSheetProperties: { properties: { sheetId: meta.sheets[0].properties.sheetId, title: SHEET, gridProperties: { frozenRowCount: 1 } }, fields: 'title,gridProperties.frozenRowCount' } },
    ] }));
    await api(`https://sheets.googleapis.com/v4/spreadsheets/${S.sheetId}/values/${SHEET}!A1:${LAST_COL}1?valueInputOption=RAW`,
      json('PUT', { values: [COLUMNS] }));
    toast('Created register in your Google Drive');
  }
  $('sheet-link').href = `https://docs.google.com/spreadsheets/d/${S.sheetId}/edit`;
  $('folder-link').href = `https://drive.google.com/drive/folders/${S.folderId}`;
}

export function rowsFromValues(values) {
  const [header, ...data] = values || [];
  const idx = COLUMNS.map((c) => (header || []).indexOf(c));
  return data.map((r, i) => {
    const o = { _row: i + 2 };
    COLUMNS.forEach((c, k) => { o[c] = idx[k] >= 0 ? (r[idx[k]] ?? '') : ''; });
    return o;
  }).filter((o) => COLUMNS.some((c) => o[c] !== ''));
}

async function loadRows() {
  const r = await api(`https://sheets.googleapis.com/v4/spreadsheets/${S.sheetId}/values/${SHEET}!A1:${LAST_COL}`);
  S.rows = rowsFromValues(r.values);
}

async function saveRow(obj) {
  obj.Updated = new Date().toISOString().slice(0, 10);
  if (!obj.ID) obj.ID = newId();
  const values = [COLUMNS.map((c) => obj[c] ?? '')];
  if (obj._row) {
    await api(`https://sheets.googleapis.com/v4/spreadsheets/${S.sheetId}/values/${SHEET}!A${obj._row}:${LAST_COL}${obj._row}?valueInputOption=RAW`,
      json('PUT', { values }));
  } else {
    await api(`https://sheets.googleapis.com/v4/spreadsheets/${S.sheetId}/values/${SHEET}!A1:${LAST_COL}1:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      json('POST', { values }));
  }
}

// ---------- views ----------
function show(view) {
  for (const v of ['register', 'inbox', 'dossiers']) $('view-' + v).hidden = v !== view;
  document.querySelectorAll('#nav button').forEach((b) => b.classList.toggle('on', b.dataset.view === view));
  if (view === 'register') renderRegister(true);
  if (view === 'inbox' && !$('mail').children.length) runMail();
  if (view === 'dossiers') loadDocs();
}

export function filterRows(rows, status, text) {
  const t = (text || '').toLowerCase();
  return rows.filter((r) => (!status || r.Status === status) &&
    (!t || ['Company', 'Role', 'Location', 'Notes', 'Contact', 'Source'].some((c) => String(r[c]).toLowerCase().includes(t))));
}

async function renderRegister(reload) {
  try { if (reload) await loadRows(); } catch (e) { toast('Load failed: ' + e.message); return; }
  const rows = filterRows(S.rows, $('f-status').value, $('f-text').value);
  $('count').textContent = `${rows.length} of ${S.rows.length}`;
  $('reg').querySelector('thead').innerHTML = '<tr>' + TABLE_COLS.map((c) => `<th>${esc(c)}</th>`).join('') + '</tr>';
  $('reg').querySelector('tbody').innerHTML = rows.map((r) => `<tr data-row="${r._row}">` + TABLE_COLS.map((c) =>
    c === 'Status' ? `<td><span class="pill">${esc(r[c])}</span></td>`
      : `<td${c === 'Notes' || c === 'Next Action' ? ' class="wrap"' : ''}>${esc(r[c])}</td>`).join('') + '</tr>').join('')
    || `<tr><td colspan="${TABLE_COLS.length}" class="muted">No opportunities yet.</td></tr>`;
}

const FIELD_TYPES = { Status: 'select', Notes: 'textarea', 'Next Action': 'textarea', 'Next Date': 'date', Fit: 'number', 'Dossier URL': 'url' };
function openEdit(row) {
  S.editRow = row ? { ...row } : { Status: 'Identified' };
  $('edit-title').textContent = row ? `${row.Company || 'Opportunity'} (${row.ID})` : 'New opportunity';
  $('edit-fields').innerHTML = COLUMNS.filter((c) => !['ID', 'Updated'].includes(c)).map((c) => {
    const v = esc(S.editRow[c]); const t = FIELD_TYPES[c]; const full = t === 'textarea' ? ' class="full"' : '';
    let input;
    if (t === 'select') input = `<select name="${esc(c)}">${STATUSES.map((s) => `<option${s === S.editRow[c] ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select>`;
    else if (t === 'textarea') input = `<textarea name="${esc(c)}">${v}</textarea>`;
    else if (t === 'number') input = `<input type="number" min="0" max="10" step="1" name="${esc(c)}" value="${v}">`;
    else input = `<input type="${t || 'text'}" name="${esc(c)}" value="${v}"${c === 'Company' || c === 'Role' ? ' required' : ''}>`;
    return `<label${full}>${esc(c === 'Fit' ? 'Fit (0-10)' : c)}${input}</label>`;
  }).join('');
  $('mk-dossier').hidden = !row;
  $('edit').showModal();
}

function readForm() {
  const fd = new FormData($('edit-form'));
  for (const [k, v] of fd.entries()) S.editRow[k] = String(v).trim();
  return S.editRow;
}

async function createDossier() {
  const r = readForm();
  const body = [`Dossier: ${r.Company} — ${r.Role}`, `Opportunity ID: ${r.ID}`, `Location: ${r.Location}`, `Compensation: ${r.Comp}`,
    `Source: ${r.Source}`, `Contact: ${r.Contact}`, '', 'Company overview', '', 'Role mandate', '', 'Fit assessment', '',
    'Risks / red flags', '', 'Interview prep', '', 'Notes', r.Notes].join('\n');
  const boundary = 'gl' + Math.random().toString(36).slice(2);
  const meta = { name: `Dossier - ${r.Company} - ${r.Role}`, mimeType: 'application/vnd.google-apps.document', parents: [S.folderId], appProperties: { gridline: 'dossier', opp: r.ID } };
  const multipart = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n${body}\r\n--${boundary}--`;
  const f = await api('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink',
    { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body: multipart });
  r['Dossier URL'] = f.webViewLink;
  await saveRow(r);
  $('edit').close();
  toast('Dossier created and linked');
  await renderRegister(true);
  window.open(f.webViewLink, '_blank', 'noopener,noreferrer');
}

async function runMail() {
  const list = $('mail');
  list.innerHTML = '<li class="muted">Searching…</li>';
  try {
    const r = await api('https://gmail.googleapis.com/gmail/v1/users/me/messages?' + new URLSearchParams({ q: $('q').value, maxResults: '30' }));
    const ids = (r.messages || []).map((m) => m.id);
    const msgs = await Promise.all(ids.map((id) => api(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`)));
    list.innerHTML = msgs.map((m, i) => {
      const h = Object.fromEntries((m.payload?.headers || []).map((x) => [x.name, x.value]));
      return `<li><div class="main"><strong>${esc(h.Subject || '(no subject)')}</strong>
        <div class="sub">${esc(h.From)} · ${esc(h.Date)}</div><div class="sub">${esc(decodeSnippet(m.snippet))}</div></div>
        <a href="https://mail.google.com/mail/u/0/#all/${esc(m.threadId)}" target="_blank" rel="noopener noreferrer">Open</a>
        <button data-mail="${i}">Add to register</button></li>`;
    }).join('') || '<li class="muted">No matching mail.</li>';
    list._msgs = msgs;
  } catch (e) { list.innerHTML = `<li class="muted">Gmail error: ${esc(e.message)}</li>`; }
}
function decodeSnippet(s) { const t = document.createElement('textarea'); t.innerHTML = s || ''; return t.value; }

async function loadDocs() {
  const list = $('docs');
  list.innerHTML = '<li class="muted">Loading…</li>';
  try {
    const q = `'${S.folderId}' in parents and trashed=false`;
    const r = await api('https://www.googleapis.com/drive/v3/files?' + new URLSearchParams({ q, orderBy: 'modifiedTime desc', fields: 'files(id,name,webViewLink,modifiedTime,mimeType)', pageSize: '100' }));
    list.innerHTML = r.files.map((f) => `<li><div class="main"><strong>${esc(f.name)}</strong><div class="sub">Modified ${esc(f.modifiedTime.slice(0, 10))}</div></div>
      ${safeUrl(f.webViewLink) ? `<a href="${esc(safeUrl(f.webViewLink))}" target="_blank" rel="noopener noreferrer">Open</a>` : ''}</li>`).join('')
      || '<li class="muted">No documents yet. Create one from an opportunity.</li>';
  } catch (e) { list.innerHTML = `<li class="muted">Drive error: ${esc(e.message)}</li>`; }
}

// ---------- wiring ----------
function boot() {
  $('f-status').innerHTML += STATUSES.map((s) => `<option>${esc(s)}</option>`).join('');
  $('q').value = CONFIG.GMAIL_QUERY;
  $('signin').onclick = () => tokenClient?.requestAccessToken({ prompt: '' });
  $('signout').onclick = () => signOut('Signed out.');
  document.querySelectorAll('#nav button').forEach((b) => (b.onclick = () => show(b.dataset.view)));
  $('f-status').onchange = $('f-text').oninput = () => renderRegister(false);
  $('add').onclick = () => openEdit(null);
  $('reg').querySelector('tbody').onclick = (e) => {
    const tr = e.target.closest('tr[data-row]'); if (!tr) return;
    openEdit(S.rows.find((r) => r._row === Number(tr.dataset.row)));
  };
  $('edit-form').onsubmit = async (e) => {
    if (e.submitter?.value !== 'save') return;
    e.preventDefault();
    try { await saveRow(readForm()); $('edit').close(); toast('Saved'); await renderRegister(true); }
    catch (err) { toast('Save failed: ' + err.message, 5000); }
  };
  $('mk-dossier').onclick = () => createDossier().catch((err) => toast('Dossier failed: ' + err.message, 5000));
  $('q-run').onclick = runMail;
  $('q').onkeydown = (e) => { if (e.key === 'Enter') runMail(); };
  $('mail').onclick = (e) => {
    const b = e.target.closest('button[data-mail]'); if (!b) return;
    const m = $('mail')._msgs[Number(b.dataset.mail)];
    const h = Object.fromEntries((m.payload?.headers || []).map((x) => [x.name, x.value]));
    openEdit(null);
    const f = $('edit-form');
    f.elements.Source.value = 'Email';
    f.elements.Contact.value = h.From || '';
    f.elements.Notes.value = `${h.Subject || ''}\nhttps://mail.google.com/mail/u/0/#all/${m.threadId}`;
  };
  $('dos-refresh').onclick = loadDocs;
  for (const ev of ['click', 'keydown']) document.addEventListener(ev, () => S.token && armIdle(), { passive: true });
  initAuth();
}

if (typeof document !== 'undefined' && !globalThis.__GRIDLINE_TEST__) {
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', boot) : boot();
}
