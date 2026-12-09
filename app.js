/* FALCON Team — تطبيق متابعة تقارير الفريق اليومية */
'use strict';

const F = window.FALCON_FORMS;
const BUCKET = 'report-photos';
const MAX_PHOTOS = 5;
let sb = null;      // Supabase client
let me = null;      // profile of the signed-in user
const state = {};

/* ───────────── helpers ───────────── */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => ymd(new Date());
const addDays = (s, n) => { const d = new Date(s + 'T12:00:00'); d.setDate(d.getDate() + n); return ymd(d); };
const fmtDate = s => new Date(s + 'T12:00:00').toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long' });
const fmtShort = s => new Date(s + 'T12:00:00').toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' });
const fmtTime = iso => new Date(iso).toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit' });
const fmtNum = n => Number(n || 0).toLocaleString('ar-EG');
const roleName = r => F.ROLES[r] || r;
const loading = () => '<div class="loading"><span class="spin"></span></div>';
const isNative = () => { try { return !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()); } catch (e) { return false; } };

function plugin(name, globalName) {
  try { const g = window[globalName]; if (g && g[name]) return g[name]; } catch (e) { /* ignore */ }
  try { const P = window.Capacitor && window.Capacitor.Plugins; if (P && P[name]) return P[name]; } catch (e) { /* ignore */ }
  return null;
}

function toast(msg, bad) {
  const t = document.createElement('div');
  t.className = 'toast' + (bad ? ' bad' : '');
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.classList.add('show'), 10);
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, bad ? 4200 : 2600);
}

function busy(btn, on) {
  if (!btn) return;
  if (on) { btn.dataset.txt = btn.innerHTML; btn.innerHTML = '<span class="spin sm"></span>'; btn.disabled = true; }
  else { btn.innerHTML = btn.dataset.txt || btn.innerHTML; btn.disabled = false; }
}

function errMsg(e) {
  const m = (e && (e.message || e.error_description)) || String(e);
  if (/Invalid login credentials/i.test(m)) return 'الإيميل أو الباسورد غلط';
  if (/already registered|already been registered/i.test(m)) return 'الإيميل ده متسجل قبل كده';
  if (/Email not confirmed/i.test(m)) return 'لازم تأكد الإيميل الأول من الرسالة اللي وصلتك';
  if (/Failed to fetch|NetworkError|Load failed|network/i.test(m)) return 'مفيش اتصال بالإنترنت، جرّب تاني';
  if (/Password should be/i.test(m)) return 'الباسورد لازم يكون 6 حروف على الأقل';
  if (/row-level security|permission denied/i.test(m)) return 'مالكش صلاحية للعملية دي';
  if (/duplicate key/i.test(m)) return 'فيه تقرير متسجل لنفس اليوم بالفعل';
  return m;
}
const errBox = e => `<div class="banner warn">${esc(errMsg(e))}</div>`;

/* ───────────── config ───────────── */
function getConfig() {
  const c = window.FALCON_CONFIG || {};
  let url = c.SUPABASE_URL, key = c.SUPABASE_ANON_KEY;
  if (!url || url.startsWith('__')) { url = localStorage.getItem('falcon_sb_url'); key = localStorage.getItem('falcon_sb_key'); }
  return url && key ? { url, key } : null;
}

/* ───────────── boot ───────────── */
const app = $('#app');

async function boot() {
  const cfg = getConfig();
  if (!cfg) return renderSetup();
  if (!window.supabase || !window.supabase.createClient) {
    app.innerHTML = `<div class="center-page"><div class="card">${errBox('مكتبة Supabase مش محمّلة — اتأكد من الإنترنت وافتح التطبيق تاني')}</div></div>`;
    return;
  }
  sb = window.supabase.createClient(cfg.url, cfg.key, { auth: { persistSession: true, autoRefreshToken: true } });
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return renderAuth();
  await loadMe();
}

async function loadMe() {
  app.innerHTML = loading();
  const { data: { user }, error: uErr } = await sb.auth.getUser();
  if (uErr || !user) return renderAuth();
  const { data, error } = await sb.from('profiles').select('*').eq('id', user.id).maybeSingle();
  if (error) { app.innerHTML = `<div class="center-page"><div class="card">${errBox(error)}<button class="btn primary block" data-act="reload">حاول تاني</button></div></div>`; return; }
  me = data;
  if (!me || !me.active || me.role === 'pending') return renderPending();
  if (me.role === 'admin') return renderAdmin('today');
  renderEmployee('today');
  scheduleReminders();
}

/* ───────────── setup / auth / pending ───────────── */
function brand() {
  return `<div class="brand"><div class="logo">F</div><div><div class="bname">FALCON</div><div class="bsub">متابعة الفريق</div></div></div>`;
}

function renderSetup() {
  app.innerHTML = `<div class="center-page">${brand()}
    <form id="setupForm" class="card">
      <h3 class="sec">إعداد الاتصال لأول مرة</h3>
      <p class="muted">الصق بيانات مشروع Supabase (من Project Settings ← API).</p>
      <label class="lbl">Project URL</label><input name="url" dir="ltr" required placeholder="https://xxxx.supabase.co">
      <label class="lbl">anon / publishable key</label><textarea name="key" dir="ltr" rows="3" required></textarea>
      <button class="btn primary block">حفظ ومتابعة</button>
    </form></div>`;
  $('#setupForm').onsubmit = e => {
    e.preventDefault();
    localStorage.setItem('falcon_sb_url', e.target.url.value.trim().replace(/\/$/, ''));
    localStorage.setItem('falcon_sb_key', e.target.key.value.trim());
    boot();
  };
}

function renderAuth(mode = 'login') {
  const signup = mode === 'signup';
  app.innerHTML = `<div class="center-page">${brand()}
    <div class="card">
      <div class="seg"><button class="${!signup ? 'on' : ''}" data-act="authMode" data-m="login">دخول</button><button class="${signup ? 'on' : ''}" data-act="authMode" data-m="signup">حساب جديد</button></div>
      <form id="authForm">
        ${signup ? `<label class="lbl">الاسم بالكامل</label><input name="name" required autocomplete="name">
        <label class="lbl">رقم الموبايل</label><input name="phone" type="tel" dir="ltr" inputmode="tel" required>` : ''}
        <label class="lbl">الإيميل</label><input name="email" type="email" dir="ltr" required autocomplete="email">
        <label class="lbl">الباسورد</label><input name="password" type="password" dir="ltr" required minlength="6" autocomplete="${signup ? 'new-password' : 'current-password'}">
        <button class="btn primary block" type="submit">${signup ? 'إنشاء الحساب' : 'دخول'}</button>
      </form>
      ${signup ? '<p class="muted small">بعد إنشاء الحساب، المدير هيفعّله ويحدد وظيفتك.</p>' : ''}
    </div></div>`;
  $('#authForm').onsubmit = async e => {
    e.preventDefault();
    const f = e.target, btn = $('button[type=submit]', f);
    busy(btn, true);
    try {
      const email = f.email.value.trim().toLowerCase(), password = f.password.value;
      if (signup) {
        const { data, error } = await sb.auth.signUp({ email, password, options: { data: { full_name: f.name.value.trim(), phone: f.phone.value.trim() } } });
        if (error) throw error;
        if (!data.session) {
          app.querySelector('.card').innerHTML = `<div class="banner info">اتبعتلك رسالة تأكيد على ${esc(email)} — افتحها وأكّد الإيميل، وبعدين ادخل من هنا.</div><button class="btn primary block" data-act="authMode" data-m="login">رجوع للدخول</button>`;
          return;
        }
      } else {
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
      await loadMe();
    } catch (err) { toast(errMsg(err), true); busy(btn, false); }
  };
}

function renderPending() {
  app.innerHTML = `<div class="center-page">${brand()}
    <div class="card">
      <h3 class="sec">أهلاً ${esc(me ? me.full_name : '')} 👋</h3>
      <div class="banner info">حسابك اتعمل وفي انتظار المدير يفعّله ويحدد وظيفتك. أول ما يتفعل اضغط تحديث.</div>
      <button class="btn primary block" data-act="reload">تحديث</button>
      <button class="btn ghost block" data-act="logout">خروج</button>
    </div></div>`;
}

/* ───────────── shell ───────────── */
function shell(tabs, active) {
  app.innerHTML = `
    <header class="top"><div class="top-in">${brand()}
      <div class="who"><div class="wn">${esc(me.full_name)}</div><div class="wr">${esc(roleName(me.role))}</div></div></div></header>
    <main id="main" class="main"></main>
    <nav class="tabs">${tabs.map(([k, label, ic]) => `<button class="${k === active ? 'on' : ''}" data-act="tab" data-t="${k}"><span class="ic">${ic}</span>${label}</button>`).join('')}</nav>`;
}

const EMP_TABS = [['today', 'تقرير اليوم', '📝'], ['mine', 'تقاريري', '🗂️'], ['settings', 'الإعدادات', '⚙️']];
const ADM_TABS = [['today', 'النهارده', '📅'], ['reports', 'التقارير', '🗂️'], ['stats', 'الأداء', '📊'], ['team', 'الفريق', '👥']];

function renderEmployee(tab, arg) {
  state.tab = tab;
  shell(EMP_TABS, tab);
  if (tab === 'today') viewToday(arg);
  else if (tab === 'mine') viewMine();
  else viewSettings();
}

function renderAdmin(tab) {
  state.tab = tab;
  shell(ADM_TABS, tab);
  ({ today: viewAdminToday, reports: viewAdminReports, stats: viewStats, team: viewTeam })[tab]();
}

/* ───────────── form rendering ───────────── */
function inputHtml(f, v, attr) {
  switch (f.type) {
    case 'number': return `<input type="number" inputmode="decimal" min="0" step="any" ${attr} value="${esc(v ?? '')}">`;
    case 'textarea': return `<textarea rows="3" ${attr}>${esc(v ?? '')}</textarea>`;
    case 'select': return `<select ${attr}><option value="">— اختر —</option>${f.options.map(o => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
    default: return `<input type="text" ${attr} value="${esc(v ?? '')}">`;
  }
}

function repRow(f, r = {}) {
  return `<div class="rep-row"><button type="button" class="x" data-act="delRow" aria-label="حذف">×</button>
    ${f.fields.map(sf => `<label class="lbl sm">${esc(sf.label)}</label>${inputHtml(sf, r[sf.key], `data-k="${sf.key}"`)}`).join('')}</div>`;
}

function fieldHtml(f, v) {
  if (f.type === 'repeater') {
    const rows = Array.isArray(v) && v.length ? v : [{}];
    return `<div class="rep" data-rep="${f.key}"><div class="lbl">${esc(f.label)}</div>
      <div class="rep-rows">${rows.map(r => repRow(f, r)).join('')}</div>
      <button type="button" class="btn ghost sm" data-act="addRow" data-key="${f.key}">＋ ${esc(f.addLabel || 'إضافة')}</button></div>`;
  }
  const wide = f.type === 'textarea' || f.type === 'select' || f.type === 'text';
  return `<div class="fld ${wide ? 'wide' : ''}"><label class="lbl">${esc(f.label)}</label>${inputHtml(f, v, `name="${f.key}"`)}</div>`;
}

function collect(form, role) {
  const data = {};
  for (const f of F.FORMS[role]) {
    if (f.type === 'repeater') {
      const rows = $$(`[data-rep="${f.key}"] .rep-row`, form).map(row => {
        const o = {};
        $$('[data-k]', row).forEach(i => { const val = i.value.trim(); if (val !== '') o[i.dataset.k] = i.type === 'number' ? Number(val) : val; });
        return o;
      }).filter(o => Object.keys(o).length);
      if (rows.length) data[f.key] = rows;
    } else {
      const el = form.elements[f.key]; if (!el) continue;
      const val = el.value.trim();
      if (val !== '') data[f.key] = f.type === 'number' ? Number(val) : val;
    }
  }
  return data;
}

function renderReadOnly(rep) {
  const defs = F.FORMS[rep.role] || [];
  const d = rep.data || {};
  let html = '<div class="ro">';
  for (const f of defs) {
    const v = d[f.key];
    if (v == null || v === '' || (Array.isArray(v) && !v.length)) continue;
    if (f.type === 'repeater') {
      html += `<div class="ro-rep"><div class="ro-k">${esc(f.label)} <span class="pill">${fmtNum(v.length)}</span></div>
        ${v.map(r => `<div class="ro-item">${f.fields.map(sf => (r[sf.key] != null && r[sf.key] !== '') ? `<div><span>${esc(sf.label)}:</span> ${esc(r[sf.key])}</div>` : '').join('')}</div>`).join('')}</div>`;
    } else if (f.type === 'number') {
      html += `<div class="ro-row"><span>${esc(f.label)}</span><b>${fmtNum(v)}</b></div>`;
    } else {
      html += `<div class="ro-blk"><div class="ro-k">${esc(f.label)}</div><div class="ro-v">${esc(v)}</div></div>`;
    }
  }
  if (rep.notes) html += `<div class="ro-blk"><div class="ro-k">ملاحظات إضافية</div><div class="ro-v">${esc(rep.notes)}</div></div>`;
  if (html === '<div class="ro">') html += '<p class="muted">التقرير مفيهوش بيانات.</p>';
  html += '</div>';
  if (rep.photos && rep.photos.length) html += `<div class="lbl">الصور</div><div class="photos" data-photos='${esc(JSON.stringify(rep.photos))}'></div>`;
  return html;
}

function statusChip(s) {
  return ({ submitted: '<span class="chip sub">مستني مراجعة</span>', approved: '<span class="chip ok">معتمد</span>', needs_edit: '<span class="chip warn">مطلوب تعديل</span>' })[s] || '<span class="chip no">لم يرفع</span>';
}

function statusBanner(rep) {
  if (!rep) return '<div class="banner info">لسه مارفعتش تقرير اليوم ده.</div>';
  const cm = rep.manager_comment ? `<div class="cm">💬 ${esc(rep.manager_comment)}</div>` : '';
  if (rep.status === 'approved') return `<div class="banner ok">✓ التقرير معتمد من المدير.${cm}</div>`;
  if (rep.status === 'needs_edit') return `<div class="banner warn">المدير طالب تعديل على التقرير ده.${cm}</div>`;
  return `<div class="banner sub">اترفع الساعة ${fmtTime(rep.updated_at)} ومستني مراجعة المدير. تقدر تعدّله لحد ما يتراجع.</div>`;
}

/* ───────────── photos ───────────── */
async function signed(paths) {
  if (!paths || !paths.length) return {};
  const { data } = await sb.storage.from(BUCKET).createSignedUrls(paths, 3600);
  const m = {};
  (data || []).forEach(d => { if (d.signedUrl) m[d.path] = d.signedUrl; });
  return m;
}

async function fillPhotos(root = document) {
  for (const box of $$('[data-photos]', root)) {
    const paths = JSON.parse(box.dataset.photos);
    const urls = await signed(paths);
    box.innerHTML = paths.map(p => urls[p] ? `<div class="ph"><img src="${esc(urls[p])}" data-act="zoom" alt=""></div>` : '').join('');
  }
}

function compress(file, max = 1280, q = 0.72) {
  return new Promise((res, rej) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      let w = img.naturalWidth, h = img.naturalHeight;
      const s = Math.min(1, max / Math.max(w, h));
      w = Math.round(w * s); h = Math.round(h * s);
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      c.getContext('2d').drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      c.toBlob(b => b ? res(b) : rej(new Error('تعذر معالجة الصورة')), 'image/jpeg', q);
    };
    img.onerror = () => rej(new Error('نوع الصورة مش مدعوم'));
    img.src = url;
  });
}

async function renderPhotoStrip() {
  const box = $('#photos'); if (!box) return;
  const urls = await signed(state.keepPhotos);
  box.innerHTML =
    state.keepPhotos.map(p => `<div class="ph"><img src="${esc(urls[p] || '')}" alt=""><button type="button" class="x" data-act="rmOld" data-p="${esc(p)}">×</button></div>`).join('') +
    state.newFiles.map((f, i) => `<div class="ph"><img src="${f._url}" alt=""><button type="button" class="x" data-act="rmNew" data-i="${i}">×</button></div>`).join('');
  const add = $('#addPhoto');
  if (add) add.style.display = (state.keepPhotos.length + state.newFiles.length >= MAX_PHOTOS) ? 'none' : '';
}

/* ───────────── employee: today ───────────── */
async function viewToday(date) {
  date = date || today();
  state.date = date;
  const main = $('#main');
  main.innerHTML = loading();
  const { data: rep, error } = await sb.from('reports').select('*').eq('user_id', me.id).eq('report_date', date).maybeSingle();
  if (error) { main.innerHTML = errBox(error); return; }
  state.rep = rep;
  state.newFiles = [];
  state.keepPhotos = rep ? [...(rep.photos || [])] : [];
  const locked = rep && rep.status === 'approved';
  const dates = [today(), addDays(today(), -1), addDays(today(), -2)];
  if (!dates.includes(date)) dates.push(date);

  main.innerHTML = `
    <div class="card">
      <label class="lbl">تاريخ التقرير</label>
      <select id="repDate">${dates.map(d => `<option value="${d}" ${d === date ? 'selected' : ''}>${fmtDate(d)}</option>`).join('')}</select>
      ${statusBanner(rep)}
    </div>
    ${locked ? `<div class="card">${renderReadOnly(rep)}</div>` : `
    <form id="repForm" class="card" novalidate>
      <h3 class="sec">تقرير ${esc(roleName(me.role))}</h3>
      <div class="grid">${F.FORMS[me.role].map(f => fieldHtml(f, rep && rep.data ? rep.data[f.key] : undefined)).join('')}</div>
      <label class="lbl">ملاحظات إضافية</label>
      <textarea name="__notes" rows="3">${esc(rep ? rep.notes : '')}</textarea>
      <label class="lbl">صور مرفقة (لحد ${MAX_PHOTOS} صور)</label>
      <div id="photos" class="photos"></div>
      <label class="btn ghost sm file-btn" id="addPhoto">📷 إضافة صورة<input type="file" id="photoIn" accept="image/*" multiple hidden></label>
      <button class="btn primary block" type="submit">${rep ? (rep.status === 'needs_edit' ? 'إرسال التعديل' : 'تحديث التقرير') : 'رفع التقرير'}</button>
    </form>`}`;

  $('#repDate').onchange = e => viewToday(e.target.value);
  if (locked) { fillPhotos(main); return; }
  $('#repForm').onsubmit = submitReport;
  $('#photoIn').onchange = e => {
    const room = MAX_PHOTOS - state.keepPhotos.length - state.newFiles.length;
    const files = Array.from(e.target.files || []).slice(0, Math.max(0, room));
    files.forEach(f => { f._url = URL.createObjectURL(f); state.newFiles.push(f); });
    if (e.target.files.length > files.length) toast(`الحد الأقصى ${MAX_PHOTOS} صور`, true);
    e.target.value = '';
    renderPhotoStrip();
  };
  renderPhotoStrip();
}

async function submitReport(e) {
  e.preventDefault();
  const form = e.target, btn = $('button[type=submit]', form);
  busy(btn, true);
  try {
    const data = collect(form, me.role);
    const notes = form.elements.__notes.value.trim();
    if (!Object.keys(data).length && !notes && !state.newFiles.length && !state.keepPhotos.length) throw new Error('التقرير فاضي — املأ بند واحد على الأقل');
    const date = state.date;
    const uploaded = [];
    for (let i = 0; i < state.newFiles.length; i++) {
      const blob = await compress(state.newFiles[i]);
      const p = `${me.id}/${date}/${Date.now()}_${i}.jpg`;
      const { error } = await sb.storage.from(BUCKET).upload(p, blob, { contentType: 'image/jpeg' });
      if (error) throw error;
      uploaded.push(p);
    }
    const removed = ((state.rep && state.rep.photos) || []).filter(p => !state.keepPhotos.includes(p));
    const row = { data, notes: notes || null, photos: [...state.keepPhotos, ...uploaded] };
    const res = state.rep
      ? await sb.from('reports').update(row).eq('id', state.rep.id)
      : await sb.from('reports').insert({ ...row, user_id: me.id, report_date: date, role: me.role });
    if (res.error) throw res.error;
    if (removed.length) sb.storage.from(BUCKET).remove(removed);
    toast('تم رفع التقرير ✓');
    scheduleReminders();
    viewToday(date);
  } catch (err) { toast(errMsg(err), true); busy(btn, false); }
}

/* ───────────── employee: my reports ───────────── */
async function viewMine() {
  const main = $('#main');
  main.innerHTML = loading();
  const { data, error } = await sb.from('reports').select('id,report_date,status,manager_comment,updated_at')
    .eq('user_id', me.id).order('report_date', { ascending: false }).limit(60);
  if (error) { main.innerHTML = errBox(error); return; }
  const needEdit = data.filter(r => r.status === 'needs_edit').length;
  main.innerHTML = `
    ${needEdit ? `<div class="banner warn">عندك ${fmtNum(needEdit)} تقرير مطلوب فيهم تعديل.</div>` : ''}
    ${data.length ? data.map(r => `
      <button class="card row-card" data-act="openMine" data-d="${r.report_date}">
        <div class="rc-main"><b>${fmtDate(r.report_date)}</b>${r.manager_comment ? `<div class="muted small">💬 ${esc(r.manager_comment)}</div>` : ''}</div>
        ${statusChip(r.status)}
      </button>`).join('') : '<div class="empty">لسه مفيش تقارير.</div>'}`;
}

/* ───────────── employee: settings & reminders ───────────── */
const REM_KEY = 'falcon_reminder';
const remTime = () => { const v = localStorage.getItem(REM_KEY); return v === null ? '20:00' : v; };

function viewSettings() {
  const t = remTime();
  $('#main').innerHTML = `
    <div class="card">
      <h3 class="sec">التذكير اليومي</h3>
      <p class="muted">لو لسه مارفعتش تقرير اليوم، التطبيق هيفكّرك في الميعاد ده (ماعدا الجمعة).</p>
      <label class="switch-row"><span>تشغيل التذكير</span><input type="checkbox" id="remOn" ${t ? 'checked' : ''}></label>
      <label class="lbl">ميعاد التذكير</label>
      <input type="time" id="remTime" value="${esc(t || '20:00')}" ${t ? '' : 'disabled'}>
      <button class="btn primary block" data-act="saveRem">حفظ</button>
      ${isNative() ? '' : '<p class="muted small">التذكير بيشتغل في تطبيق الموبايل بس.</p>'}
    </div>
    <div class="card">
      <h3 class="sec">حسابي</h3>
      <div class="ro-row"><span>الاسم</span><b>${esc(me.full_name)}</b></div>
      <div class="ro-row"><span>الإيميل</span><b dir="ltr">${esc(me.email || '')}</b></div>
      <div class="ro-row"><span>الوظيفة</span><b>${esc(roleName(me.role))}</b></div>
      <button class="btn ghost block" data-act="logout">تسجيل خروج</button>
    </div>`;
  $('#remOn').onchange = e => { $('#remTime').disabled = !e.target.checked; };
}

let remTimer = null;
async function scheduleReminders() {
  const LN = plugin('LocalNotifications', 'capacitorLocalNotifications');
  if (!LN || !isNative() || !me || me.role === 'admin' || me.role === 'pending') return;
  try {
    let perm = await LN.checkPermissions();
    if (perm.display !== 'granted') perm = await LN.requestPermissions();
    if (perm.display !== 'granted') return;
    await LN.cancel({ notifications: [1, 2, 3, 4, 5, 6, 7, 8].map(i => ({ id: 1000 + i })) });
    const t = remTime();
    if (!t) return;
    const [hh, mm] = t.split(':').map(Number);
    const { data: done } = await sb.from('reports').select('id').eq('user_id', me.id).eq('report_date', today()).maybeSingle();
    const now = new Date(), list = [];
    for (let i = 0; i < 8; i++) {
      const d = new Date(); d.setDate(d.getDate() + i); d.setHours(hh, mm, 0, 0);
      if (d <= now || d.getDay() === 5 || (i === 0 && done)) continue;
      list.push({ id: 1001 + i, title: 'FALCON — تقرير اليوم', body: 'متنساش ترفع تقريرك اليومي 📝', schedule: { at: d, allowWhileIdle: true } });
    }
    if (list.length) await LN.schedule({ notifications: list });
  } catch (e) { console.warn('reminders', e); }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') { clearTimeout(remTimer); remTimer = setTimeout(scheduleReminders, 800); }
});

/* ───────────── admin: today ───────────── */
async function viewAdminToday() {
  const main = $('#main');
  const d = state.adate || today();
  main.innerHTML = loading();
  const [p, r] = await Promise.all([
    sb.from('profiles').select('id,full_name,role').eq('active', true).neq('role', 'admin').order('full_name'),
    sb.from('reports').select('id,user_id,status,updated_at').eq('report_date', d)
  ]);
  if (p.error || r.error) { main.innerHTML = errBox(p.error || r.error); return; }
  const byUser = {}; r.data.forEach(x => { byUser[x.user_id] = x; });
  const people = p.data.filter(x => x.role !== 'pending');
  const done = people.filter(x => byUser[x.id]).length;
  const pending = await sb.from('profiles').select('id', { count: 'exact', head: true }).eq('active', false);
  main.innerHTML = `
    <div class="card">
      <label class="lbl">اليوم</label>
      <input type="date" id="adate" value="${d}" max="${today()}">
      <div class="kpis">
        <div class="kpi"><b>${fmtNum(done)}</b><span>رفعوا</span></div>
        <div class="kpi bad"><b>${fmtNum(people.length - done)}</b><span>لسه</span></div>
        <div class="kpi"><b>${people.length ? fmtNum(Math.round(done / people.length * 100)) : 0}٪</b><span>نسبة الالتزام</span></div>
      </div>
    </div>
    ${pending.count ? `<button class="banner warn as-btn" data-act="tab" data-t="team">فيه ${fmtNum(pending.count)} حساب جديد مستني تفعيل ←</button>` : ''}
    ${people.length ? people.map(x => {
      const rep = byUser[x.id];
      return `<button class="card row-card" ${rep ? `data-act="openRep" data-id="${rep.id}"` : 'disabled'}>
        <div class="rc-main"><b>${esc(x.full_name)}</b><div class="muted small">${esc(roleName(x.role))}${rep ? ' · ' + fmtTime(rep.updated_at) : ''}</div></div>
        ${statusChip(rep ? rep.status : null)}</button>`;
    }).join('') : '<div class="empty">مفيش موظفين مفعّلين لسه — روح لتبويب الفريق.</div>'}`;
  $('#adate').onchange = e => { state.adate = e.target.value; viewAdminToday(); };
}

/* ───────────── admin: reports list ───────────── */
async function employeesList() {
  if (state.emps) return state.emps;
  const { data } = await sb.from('profiles').select('id,full_name,role,active').neq('role', 'admin').order('full_name');
  state.emps = data || [];
  return state.emps;
}

async function viewAdminReports() {
  const main = $('#main');
  const f = state.rf || (state.rf = { emp: '', status: '', from: addDays(today(), -6), to: today() });
  main.innerHTML = loading();
  const emps = await employeesList();
  let q = sb.from('reports').select('id,report_date,status,role,user_id,updated_at,manager_comment,profiles(full_name)')
    .gte('report_date', f.from).lte('report_date', f.to).order('report_date', { ascending: false }).order('updated_at', { ascending: false }).limit(300);
  if (f.emp) q = q.eq('user_id', f.emp);
  if (f.status) q = q.eq('status', f.status);
  const { data, error } = await q;
  main.innerHTML = `
    <form id="rf" class="card filters">
      <div class="grid">
        <div class="fld wide"><label class="lbl">الموظف</label><select name="emp"><option value="">الكل</option>${emps.map(e => `<option value="${e.id}" ${e.id === f.emp ? 'selected' : ''}>${esc(e.full_name)}</option>`).join('')}</select></div>
        <div class="fld wide"><label class="lbl">الحالة</label><select name="status">
          <option value="">الكل</option><option value="submitted" ${f.status === 'submitted' ? 'selected' : ''}>مستني مراجعة</option>
          <option value="needs_edit" ${f.status === 'needs_edit' ? 'selected' : ''}>مطلوب تعديل</option><option value="approved" ${f.status === 'approved' ? 'selected' : ''}>معتمد</option></select></div>
        <div class="fld"><label class="lbl">من</label><input type="date" name="from" value="${f.from}"></div>
        <div class="fld"><label class="lbl">إلى</label><input type="date" name="to" value="${f.to}"></div>
      </div>
    </form>
    ${error ? errBox(error) : data.length ? data.map(r => `
      <button class="card row-card" data-act="openRep" data-id="${r.id}">
        <div class="rc-main"><b>${esc(r.profiles ? r.profiles.full_name : '')}</b><div class="muted small">${fmtDate(r.report_date)} · ${esc(roleName(r.role))}</div></div>
        ${statusChip(r.status)}</button>`).join('') : '<div class="empty">مفيش تقارير بالفلتر ده.</div>'}`;
  $('#rf').onchange = e => { const fm = e.currentTarget; state.rf = { emp: fm.emp.value, status: fm.status.value, from: fm.from.value, to: fm.to.value }; viewAdminReports(); };
}

/* ───────────── admin: report detail (modal) ───────────── */
async function openReport(id) {
  openModal(loading());
  const { data: rep, error } = await sb.from('reports').select('*, profiles(full_name)').eq('id', id).single();
  if (error) { setModal(errBox(error)); return; }
  setModal(`
    <div class="m-head"><div><b>${esc(rep.profiles ? rep.profiles.full_name : '')}</b><div class="muted small">${fmtDate(rep.report_date)} · ${esc(roleName(rep.role))} · آخر تحديث ${fmtTime(rep.updated_at)}</div></div>${statusChip(rep.status)}</div>
    ${renderReadOnly(rep)}
    <div class="review">
      <label class="lbl">تعليق المدير</label>
      <textarea id="mComment" rows="3" placeholder="اكتب ملاحظتك للموظف…">${esc(rep.manager_comment || '')}</textarea>
      <div class="btn-row">
        <button class="btn primary" data-act="review" data-id="${rep.id}" data-s="approved">✓ اعتماد</button>
        <button class="btn warn" data-act="review" data-id="${rep.id}" data-s="needs_edit">طلب تعديل</button>
      </div>
    </div>`);
  fillPhotos($('.modal'));
}

async function review(btn) {
  const status = btn.dataset.s;
  const comment = $('#mComment').value.trim();
  if (status === 'needs_edit' && !comment) { toast('اكتب للموظف المطلوب تعديله إيه', true); $('#mComment').focus(); return; }
  busy(btn, true);
  const { error } = await sb.from('reports').update({ status, manager_comment: comment || null }).eq('id', btn.dataset.id);
  if (error) { toast(errMsg(error), true); busy(btn, false); return; }
  toast(status === 'approved' ? 'اتعمد التقرير ✓' : 'اتبعت طلب التعديل');
  closeModal();
  renderAdmin(state.tab);
}

/* modal + Android back button (uses history) */
function openModal(html) {
  closeModal(true);
  const m = document.createElement('div');
  m.className = 'modal-wrap';
  m.innerHTML = `<div class="modal"><button class="m-close" data-act="closeModal" aria-label="إغلاق">×</button><div class="m-body">${html}</div></div>`;
  document.body.appendChild(m);
  m.addEventListener('click', e => { if (e.target === m) closeModal(); });
  document.body.classList.add('noscroll');
  history.pushState({ modal: 1 }, '');
}
function setModal(html) { const b = $('.modal .m-body'); if (b) b.innerHTML = html; }
function closeModal(silent) {
  const m = $('.modal-wrap');
  if (!m) return;
  m.remove();
  document.body.classList.remove('noscroll');
  if (!silent && history.state && history.state.modal) history.back();
}
window.addEventListener('popstate', () => closeModal(true));

/* ───────────── admin: team ───────────── */
async function viewTeam() {
  const main = $('#main');
  main.innerHTML = loading();
  const { data, error } = await sb.from('profiles').select('*').order('active').order('created_at', { ascending: false });
  if (error) { main.innerHTML = errBox(error); return; }
  state.emps = null;
  const roleOpts = sel => Object.keys(F.ROLES).map(k => `<option value="${k}" ${k === sel ? 'selected' : ''}>${esc(F.ROLES[k])}</option>`).join('');
  main.innerHTML = `
    <div class="banner info small">الموظف بيعمل حسابه من التطبيق، وبعدين انت تحدد وظيفته وتفعّله من هنا.</div>
    ${data.map(p => `
      <div class="card member ${p.active ? '' : 'pending'}">
        <div class="m-top"><div><b>${esc(p.full_name || '—')}</b>${p.active ? '' : ' <span class="chip warn">جديد</span>'}
          <div class="muted small" dir="ltr">${esc(p.email || '')}${p.phone ? ' · ' + esc(p.phone) : ''}</div></div></div>
        <div class="m-ctl">
          <select data-role="${p.id}" ${p.id === me.id ? 'disabled' : ''}>${roleOpts(p.role)}</select>
          <label class="switch-row"><span>مفعّل</span><input type="checkbox" data-active="${p.id}" ${p.active ? 'checked' : ''} ${p.id === me.id ? 'disabled' : ''}></label>
          ${p.id === me.id ? '<span class="muted small">(انت)</span>' : `<button class="btn primary sm" data-act="saveMember" data-id="${p.id}">حفظ</button>`}
        </div>
      </div>`).join('')}`;
}

async function saveMember(btn) {
  const id = btn.dataset.id;
  const role = $(`[data-role="${id}"]`).value;
  const active = $(`[data-active="${id}"]`).checked;
  if (active && role === 'pending') { toast('حدد وظيفة الموظف قبل التفعيل', true); return; }
  busy(btn, true);
  const { error } = await sb.from('profiles').update({ role, active }).eq('id', id);
  busy(btn, false);
  if (error) { toast(errMsg(error), true); return; }
  toast('اتحفظ ✓');
  viewTeam();
}

/* ───────────── admin: stats ───────────── */
function periodRange(p) {
  const t = today(), d = new Date();
  if (p === '7') return [addDays(t, -6), t];
  if (p === '30') return [addDays(t, -29), t];
  if (p === 'month') return [ymd(new Date(d.getFullYear(), d.getMonth(), 1)), t];
  const s = new Date(d.getFullYear(), d.getMonth() - 1, 1), e = new Date(d.getFullYear(), d.getMonth(), 0);
  return [ymd(s), ymd(e)];
}

function workingDays(from, to) {
  let n = 0;
  const end = to > today() ? today() : to;
  for (let s = from; s <= end; s = addDays(s, 1)) if (new Date(s + 'T12:00:00').getDay() !== 5) n++;
  return n;
}

async function viewStats() {
  const main = $('#main');
  const p = state.period || '7';
  const [from, to] = periodRange(p);
  main.innerHTML = loading();
  const [emRes, repRes] = await Promise.all([
    sb.from('profiles').select('id,full_name,role').eq('active', true).neq('role', 'admin').neq('role', 'pending').order('full_name'),
    sb.from('reports').select('*, profiles(full_name)').gte('report_date', from).lte('report_date', to).order('report_date')
  ]);
  if (emRes.error || repRes.error) { main.innerHTML = errBox(emRes.error || repRes.error); return; }
  const emps = emRes.data, reps = repRes.data;
  state.statReps = { reps, from, to };
  const wd = workingDays(from, to);
  const per = {};
  emps.forEach(e => { per[e.id] = { e, n: 0, ok: 0, edit: 0, sums: {} }; });
  reps.forEach(r => {
    const x = per[r.user_id]; if (!x) return;
    x.n++; if (r.status === 'approved') x.ok++; if (r.status === 'needs_edit') x.edit++;
    for (const f of (F.FORMS[r.role] || [])) {
      const v = r.data ? r.data[f.key] : null;
      if (f.type === 'number' && v != null) x.sums[f.key] = (x.sums[f.key] || 0) + Number(v);
      if (f.type === 'repeater' && Array.isArray(v)) x.sums[f.key] = (x.sums[f.key] || 0) + v.length;
    }
  });
  const totalRate = emps.length && wd ? Math.round(Object.values(per).reduce((a, x) => a + Math.min(x.n, wd), 0) / (emps.length * wd) * 100) : 0;

  const roleTables = F.EMPLOYEE_ROLES.map(role => {
    const people = emps.filter(e => e.role === role);
    if (!people.length) return '';
    const cols = F.FORMS[role].filter(f => f.type === 'number' || f.type === 'repeater');
    const tot = {};
    const rows = people.map(e => {
      const s = per[e.id].sums;
      cols.forEach(c => { tot[c.key] = (tot[c.key] || 0) + (s[c.key] || 0); });
      return `<tr><td>${esc(e.full_name)}</td>${cols.map(c => `<td>${fmtNum(s[c.key])}</td>`).join('')}</tr>`;
    }).join('');
    return `<div class="card"><h3 class="sec">${esc(roleName(role))}</h3><div class="tbl-wrap"><table class="tbl">
      <thead><tr><th>الموظف</th>${cols.map(c => `<th>${esc(c.type === 'repeater' ? 'عدد ' + c.label : c.label)}</th>`).join('')}</tr></thead>
      <tbody>${rows}${people.length > 1 ? `<tr class="tot"><td>الإجمالي</td>${cols.map(c => `<td>${fmtNum(tot[c.key])}</td>`).join('')}</tr>` : ''}</tbody></table></div></div>`;
  }).join('');

  main.innerHTML = `
    <div class="card">
      <div class="seg">${[['7', '٧ أيام'], ['30', '٣٠ يوم'], ['month', 'الشهر ده'], ['last', 'الشهر اللي فات']].map(([k, l]) => `<button class="${k === p ? 'on' : ''}" data-act="period" data-p="${k}">${l}</button>`).join('')}</div>
      <div class="muted small center">${fmtShort(from)} ← ${fmtShort(to)} · ${fmtNum(wd)} يوم عمل (من غير الجمعة)</div>
      <div class="kpis">
        <div class="kpi"><b>${fmtNum(reps.length)}</b><span>تقرير</span></div>
        <div class="kpi"><b>${fmtNum(totalRate)}٪</b><span>التزام الفريق</span></div>
        <div class="kpi"><b>${fmtNum(reps.filter(r => r.status === 'submitted').length)}</b><span>مستني مراجعة</span></div>
      </div>
      <button class="btn ghost block" data-act="exportCsv">⬇️ تصدير Excel (CSV)</button>
    </div>
    <div class="card"><h3 class="sec">الالتزام برفع التقارير</h3>
      ${emps.length ? emps.map(e => {
        const x = per[e.id]; const rate = wd ? Math.min(100, Math.round(x.n / wd * 100)) : 0;
        return `<div class="bar-row"><div class="bar-top"><span>${esc(e.full_name)}</span><span class="muted small">${fmtNum(x.n)}/${fmtNum(wd)} · معتمد ${fmtNum(x.ok)}${x.edit ? ` · تعديل ${fmtNum(x.edit)}` : ''}</span></div>
          <div class="bar"><i style="width:${rate}%" class="${rate < 60 ? 'low' : rate < 85 ? 'mid' : ''}"></i></div></div>`;
      }).join('') : '<div class="empty">مفيش موظفين مفعّلين.</div>'}
    </div>
    ${roleTables}`;
}

async function exportCsv() {
  const s = state.statReps;
  if (!s || !s.reps.length) { toast('مفيش تقارير في الفترة دي', true); return; }
  const cols = []; const seen = new Set();
  F.EMPLOYEE_ROLES.forEach(r => F.FORMS[r].forEach(f => { if (!seen.has(f.key)) { seen.add(f.key); cols.push(f); } }));
  const statusAr = { submitted: 'مستني مراجعة', approved: 'معتمد', needs_edit: 'مطلوب تعديل' };
  const cell = v => { const t = String(v ?? ''); return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const lines = [['التاريخ', 'الموظف', 'الوظيفة', 'الحالة', ...cols.map(c => c.label), 'ملاحظات', 'تعليق المدير', 'عدد الصور'].map(cell).join(',')];
  s.reps.forEach(r => {
    const d = r.data || {};
    const vals = cols.map(c => {
      const v = d[c.key];
      if (c.type === 'repeater') return Array.isArray(v) ? v.map(x => c.fields.map(sf => x[sf.key]).filter(Boolean).join(' - ')).join(' | ') : '';
      return v ?? '';
    });
    lines.push([r.report_date, r.profiles ? r.profiles.full_name : '', roleName(r.role), statusAr[r.status] || r.status, ...vals, r.notes || '', r.manager_comment || '', (r.photos || []).length].map(cell).join(','));
  });
  const csv = '﻿' + lines.join('\r\n');
  const name = `falcon-reports_${s.from}_${s.to}.csv`;
  const FS = plugin('Filesystem', 'capacitorFilesystem'), SH = plugin('Share', 'capacitorShare');
  if (isNative() && FS && SH) {
    try {
      const w = await FS.writeFile({ path: name, data: csv, directory: 'CACHE', encoding: 'utf8' });
      await SH.share({ title: name, url: w.uri, dialogTitle: 'حفظ أو إرسال الملف' });
    } catch (e) { if (!/cancel/i.test(String(e && e.message))) toast(errMsg(e), true); }
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
}

/* ───────────── actions (event delegation) ───────────── */
const actions = {
  reload: () => (sb ? loadMe() : boot()),
  logout: async () => { try { await sb.auth.signOut(); } catch (e) { /* ignore */ } me = null; Object.keys(state).forEach(k => delete state[k]); renderAuth(); },
  authMode: el => renderAuth(el.dataset.m),
  tab: el => me.role === 'admin' ? renderAdmin(el.dataset.t) : renderEmployee(el.dataset.t),
  addRow: el => {
    const f = F.FORMS[me.role].find(x => x.key === el.dataset.key);
    el.previousElementSibling.insertAdjacentHTML('beforeend', repRow(f));
  },
  delRow: el => {
    const rows = el.closest('.rep-rows');
    if (rows.children.length > 1) el.closest('.rep-row').remove();
    else $$('input,select,textarea', el.closest('.rep-row')).forEach(i => { i.value = ''; });
  },
  rmOld: el => { state.keepPhotos = state.keepPhotos.filter(p => p !== el.dataset.p); renderPhotoStrip(); },
  rmNew: el => { state.newFiles.splice(Number(el.dataset.i), 1); renderPhotoStrip(); },
  openMine: el => renderEmployee('today', el.dataset.d),
  saveRem: () => {
    const on = $('#remOn').checked;
    localStorage.setItem(REM_KEY, on ? ($('#remTime').value || '20:00') : '');
    toast(on ? 'اتحفظ ميعاد التذكير ✓' : 'التذكير اتقفل');
    scheduleReminders();
  },
  openRep: el => openReport(el.dataset.id),
  review: el => review(el),
  closeModal: () => closeModal(),
  saveMember: el => saveMember(el),
  period: el => { state.period = el.dataset.p; viewStats(); },
  exportCsv: () => exportCsv(),
  zoom: el => {
    const z = document.createElement('div');
    z.className = 'zoom';
    z.innerHTML = `<img src="${esc(el.src)}" alt="">`;
    z.onclick = () => z.remove();
    document.body.appendChild(z);
  }
};

document.addEventListener('click', e => {
  const a = e.target.closest('[data-act]');
  if (!a || a.disabled) return;
  const fn = actions[a.dataset.act];
  if (fn) { e.preventDefault(); fn(a, e); }
});

boot().catch(err => {
  app.innerHTML = `<div class="center-page"><div class="card">${errBox(err)}<button class="btn primary block" data-act="reload">حاول تاني</button></div></div>`;
});
