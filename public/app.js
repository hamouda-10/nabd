/* NABD frontend — vanilla JS SPA (RTL, mobile-first) */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const GOVS = ['القاهرة','الجيزة','الإسكندرية','الدقهلية','البحر الأحمر','البحيرة','الفيوم','الغربية','الإسماعيلية','المنوفية','المنيا','القليوبية','الوادي الجديد','السويس','أسوان','أسيوط','بني سويف','بورسعيد','دمياط','الشرقية','جنوب سيناء','كفر الشيخ','مطروح','الأقصر','قنا','شمال سيناء','سوهاج'];
const BLOODS = ['A+','A-','B+','B-','AB+','AB-','O+','O-'];
const URG = { critical: 'حرج جدًا', urgent: 'مستعجل', normal: 'عادي' };

const state = { user: null, unread: 0, stats: null, notifications: [], history: [] };

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('ar-EG', { day: 'numeric', month: 'long' });
}
function fmtTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' })} — ${d.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}`;
}
function timeAgo(iso) {
  if (!iso) return '';
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (Number.isNaN(diff)) return '';
  if (diff < 60) return 'دلوقتي';
  if (diff < 3600) return `من ${Math.floor(diff / 60)} دقيقة`;
  if (diff < 86400) return `من ${Math.floor(diff / 3600)} ساعة`;
  const days = Math.floor(diff / 86400);
  if (days < 30) return `من ${days} يوم`;
  return fmtDate(iso);
}
function toast(msg, kind = 'ok') {
  const box = $('#toast');
  box.textContent = msg;
  box.className = 'toast ' + kind;
  box.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { box.hidden = true; }, 3800);
}
function openModal(html) {
  $('#modalBox').innerHTML = html;
  $('#modal').hidden = false;
}
function closeModal() { $('#modal').hidden = true; $('#modalBox').innerHTML = ''; }

async function api(path, opts = {}) {
  const res = await fetch('/api' + path, {
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json', 'x-nabd-client': '1' },
    method: opts.method || 'GET',
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  let data = {};
  try { data = await res.json(); } catch (e) { data = {}; }
  if (!res.ok) throw new Error(data.error || 'حصل خطأ، جرّب تاني');
  return data;
}

function go(hash) {
  if (location.hash === hash) render();
  else location.hash = hash;
}

/* ---------------- header + session ---------------- */
function paintHeader() {
  const btn = $('#authBtn');
  if (state.user) {
    btn.textContent = state.user.name.split(' ')[0];
    btn.href = '#/me';
  } else {
    btn.textContent = 'دخول';
    btn.href = '#/login';
  }
  const bell = $('#bellBtn');
  bell.hidden = !state.user;
  const adminBtn = $('#adminBtn');
  if (adminBtn) adminBtn.hidden = !state.user;
  $('#bellDot').hidden = !state.unread;
  $$('[data-nav]').forEach((a) => a.classList.toggle('active', isActiveNav(a.dataset.nav)));
}
function isActiveNav(key) {
  const h = location.hash || '#/';
  if (key === 'home') return h === '#/' || h === '';
  if (key === 'requests') return h.startsWith('#/requests');
  if (key === 'feed') return h.startsWith('#/feed');
  if (key === 'new') return h.startsWith('#/new');
  if (key === 'centers') return h.startsWith('#/centers');
  if (key === 'stories') return h.startsWith('#/stories');
  if (key === 'me') return h.startsWith('#/me') || h.startsWith('#/login') || h.startsWith('#/register');
  return false;
}

async function refreshSession() {
  try {
    const data = await api('/me');
    state.user = data.user || null;
    state.unread = data.unread || 0;
    state.history = data.history || [];
  } catch (e) {
    state.user = null;
  }
  paintHeader();
}

async function loadNotifications() {
  if (!state.user) return;
  try {
    const data = await api('/notifications');
    state.notifications = data.notifications || [];
    state.unread = state.notifications.filter((n) => !n.seen).length;
    $('#bellDot').hidden = !state.unread;
    const list = $('#notifList');
    if (!state.notifications.length) {
      list.innerHTML = '<div class="empty"><b>مفيش إشعارات</b>هتلاقي هنا أي طلب جديد أو متبرع قبل طلبك.</div>';
    } else {
      list.innerHTML = state.notifications.map((n) => `
        <a class="notif-item ${n.seen ? '' : 'unread'}" href="${esc(n.link || '#/')}">
          <b>${esc(n.title)}</b>
          <span>${esc(n.body || '')}</span>
          <span style="display:block;font-size:11px;color:var(--muted-2);margin-top:4px">${esc(timeAgo(n.created_at))}</span>
        </a>`).join('');
    }
  } catch (e) { /* silent */ }
}

function currentTheme() {
  return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
}
function paintThemeIcon() {
  const icon = $('#themeIcon');
  if (!icon) return;
  const light = currentTheme() === 'light';
  icon.innerHTML = light
    ? '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" fill="currentColor"/>'
    : '<path d="M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zm0 2.5v2M12 2.5v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M2.5 12h2M19.5 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>';
}
function setTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  try { localStorage.setItem('nabd_theme', theme); } catch (e) { /* ignore */ }
  const meta = document.querySelector('meta[name=theme-color]');
  if (meta) meta.setAttribute('content', theme === 'light' ? '#f7f3ee' : '#08070c');
  paintThemeIcon();
}

function wireHeader() {
  const themeBtn = $('#themeBtn');
  if (themeBtn) {
    themeBtn.addEventListener('click', () => {
      const next = currentTheme() === 'light' ? 'dark' : 'light';
      setTheme(next);
      toast(next === 'light' ? 'الوضع النهاري ☀️' : 'الوضع الليلي 🌙');
    });
  }
  paintThemeIcon();
  $('#bellBtn').addEventListener('click', async () => {
    const panel = $('#notifPanel');
    panel.hidden = !panel.hidden;
    if (!panel.hidden) await loadNotifications();
  });
  $('#markSeen').addEventListener('click', async () => {
    try {
      await api('/notifications/seen', { method: 'POST', body: {} });
      state.unread = 0;
      $('#bellDot').hidden = true;
      await loadNotifications();
    } catch (e) { toast(e.message, 'bad'); }
  });
  $('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });
  document.addEventListener('click', (e) => {
    const panel = $('#notifPanel');
    if (!panel.hidden && !panel.contains(e.target) && !$('#bellBtn').contains(e.target)) panel.hidden = true;
  });
}

/* ---------------- shared UI bits ---------------- */
function requestCard(r, opts = {}) {
  const badges = [
    `<span class="badge ${r.urgency}">${URG[r.urgency] || ''}</span>`,
    r.status === 'fulfilled' ? '<span class="badge normal">تم التوفير</span>' : '',
    r.status === 'cancelled' ? '<span class="badge">ملغي</span>' : '',
    r.demo ? '<span class="badge demo">بيانات تجريبية</span>' : '',
    r.owner_verified ? '<span class="badge gold">جهة موثّقة</span>' : '',
  ].join('');
  const dist = r.distance_km !== null && r.distance_km !== undefined ? `<span>📍 ${r.distance_km} كم</span>` : '';
  return `
  <article class="card hover">
    <div class="card-top">
      <div class="row" style="gap:12px">
        <div class="btype">${esc(r.blood_type)}</div>
        <div>
          <h3 style="margin:0">${esc(r.hospital_name)}</h3>
          <div class="meta" style="margin-top:2px">
            <span>${esc(r.governorate)}${r.city ? ' — ' + esc(r.city) : ''}</span>
            ${dist}
          </div>
        </div>
      </div>
      <div class="row" style="gap:6px;justify-content:flex-end">${badges}</div>
    </div>
    <div class="meta">
      <span>🩸 ${r.units} كيس</span>
      <span>👥 ${r.accepted_count || 0} متبرع مقبول</span>
      <span>⏱ ${timeAgo(r.created_at)}</span>
      ${r.needed_by ? `<span>📅 مطلوب قبل ${fmtDate(r.needed_by)}</span>` : ''}
    </div>
    <div class="card-actions">
      <a class="btn btn-primary btn-sm" href="#/requests/${esc(r.id)}">${opts.cta || 'تفاصيل الطلب'}</a>
      ${opts.secondary || ''}
    </div>
  </article>`;
}

function emptyBox(title, text, cta = '') {
  return `<div class="empty"><b>${esc(title)}</b><div>${esc(text)}</div>${cta ? `<div style="margin-top:14px">${cta}</div>` : ''}</div>`;
}

function bloodSelect(name, value = '', required = true) {
  return `<select class="input" name="${name}" ${required ? 'required' : ''}>
    <option value="">اختار الفصيلة</option>
    ${BLOODS.map((b) => `<option value="${b}" ${value === b ? 'selected' : ''}>${b}</option>`).join('')}
  </select>`;
}
function govSelect(name, value = '', required = true) {
  return `<select class="input" name="${name}" ${required ? 'required' : ''}>
    <option value="">اختار المحافظة</option>
    ${GOVS.map((g) => `<option value="${g}" ${value === g ? 'selected' : ''}>${g}</option>`).join('')}
  </select>`;
}
function requireLogin(what) {
  return `<div class="notice">لازم تسجل دخول ${what ? esc(what) : ''} <a href="#/login" style="color:var(--gold);font-weight:700">تسجيل الدخول</a></div>`;
}

/* ================= HOME ================= */
function statCard(value, label, key) {
  const shown = Number.isFinite(Number(value)) ? Number(value) : 0;
  return `<div class="stat reveal">
    <b class="count" data-target="${value}" data-key="${key}">${shown}</b>
    <span>${label}</span>
  </div>`;
}

async function pageHome(app) {
  app.innerHTML = `
  <section class="hero-photo">
    <div class="hero-bg" id="heroBg"></div>
    <div class="hero-veil"></div>
    <div class="hero-inner">
      <div class="pulse-line"><i></i> شبكة متبرعين في ٢٧ محافظة — والتبرع بيتأكد بكود</div>
      <h1>كل <span class="grad">كيس دم</span> بينقذ حياة…<br>ويفرق دقايق.</h1>
      <p class="hero-sub">طلبك يوصل لأقرب متبرعين متوافقين معاك في نفس المحافظة، والمتبرع يقبل بضغطة. من غير جروبات ولا لفة على الناس.</p>
      <div class="hero-actions">
        <a class="btn btn-primary btn-lg" href="#/new">اطلب دم دلوقتي</a>
        <a class="btn btn-glass btn-lg" href="#/feed">عندي فصيلة وأقدر أساعد</a>
      </div>
      <div class="hero-stats" id="statsRow">
        ${statCard('—', 'طلبات مفتوحة')}
        ${statCard('—', 'متبرعين متاحين')}
        ${statCard('—', 'تبرعات تمت')}
        ${statCard('—', 'مراكز تبرع')}
      </div>
    </div>
  </section>

  <section class="section">
    <div class="section-head">
      <div><h2>محتاجين مساعدة دلوقتي</h2><p>مرتبة حسب درجة الاستعجال</p></div>
      <a class="btn btn-ghost btn-sm" href="#/requests">كل الطلبات</a>
    </div>
    <div class="grid grid-2" id="homeRequests"><div class="skeleton"></div><div class="skeleton"></div></div>
  </section>

  <section class="section band">
    <div class="band-bg"></div>
    <div class="band-inner">
      <div class="section-head">
        <div><h2>٣ خطوات وبس</h2><p>من الطلب لحد ما التبرع يتسجل في سجلك</p></div>
      </div>
      <div class="grid grid-3 steps">
        <div class="step reveal"><span class="step-n">١</span><h3>انشر الطلب</h3><p>الفصيلة، عدد الأكياس، المستشفى، ودرجة الاستعجال. دقيقة واحدة.</p></div>
        <div class="step reveal"><span class="step-n">٢</span><h3>المتبرع يقبل</h3><p>النظام يرشّح الأقرب والمتوافق، والمتبرع يقبل أو يعتذر. رقمه يظهرلك بعد القبول بس.</p></div>
        <div class="step reveal"><span class="step-n">٣</span><h3>أكّد بكود</h3><p>المتبرع يعرض كود الحضور، وأنت تأكده، فيتسجل التبرع والطلب يتقفل.</p></div>
      </div>
      <div class="row" style="margin-top:18px">
        <a class="btn btn-primary" href="#/new">ابدأ طلب جديد</a>
        <a class="btn btn-glass" href="#/about">اعرف أكتر</a>
      </div>
    </div>
  </section>

  <section class="section split">
    <div class="card photo-card reveal">
      <img src="img/transfusion-800.webp"
           srcset="img/transfusion-480.webp 480w, img/transfusion-800.webp 800w, img/transfusion-1000.webp 1000w"
           sizes="(max-width: 820px) 92vw, 44vw"
           alt="كيس دم متبرع به جاهز للنقل" loading="lazy" decoding="async" width="1000" height="563" />
      <div class="photo-card-body">
        <h3>التبرع بياخد ١٠–١٥ دقيقة</h3>
        <p>كيس واحد ممكن يساعد لحد ٣ مرضى. جسمك بيعوّض السوائل في ساعات، وخلايا الدم الحمراء بترجع طبيعية خلال أسابيع.</p>
        <a class="btn btn-gold btn-sm" href="#/register">سجّل كمتبرع</a>
      </div>
    </div>
    <div class="grid" style="align-content:start">
      <div class="card reveal">
        <h3>توافق الفصائل</h3>
        <p style="font-size:13.5px">O− يتبرع للكل، وAB+ يستقبل من الكل. المنصة بتحسبها تلقائي.</p>
        <div class="grid grid-2" style="margin-top:10px">
          ${[['O−','يتبرع للكل'],['A+','A+, AB+'],['B+','B+, AB+'],['AB+','AB+ بس']].map(([t,d])=>`<div class="list-item"><div class="btype sm">${t}</div><span style="font-size:12.5px;color:var(--muted)">${d}</span></div>`).join('')}
        </div>
        <a class="btn btn-ghost btn-sm" style="margin-top:10px" href="#/about">الجدول كامل</a>
      </div>
      <div class="card reveal">
        <h3>مراكز التبرع</h3>
        <p style="font-size:13.5px">٢٧ نقطة على الخريطة، والمسافة من موقعك بتتحسب لوحدها.</p>
        <a class="btn btn-ghost btn-sm" href="#/centers">افتح الخريطة</a>
      </div>
    </div>
  </section>`;

  // photo hero + parallax
  const bg = $('#heroBg');
  if (bg) {
    const vw = window.innerWidth;
    const heroSrc = vw < 700 ? 'img/hero-portrait-480.webp'
      : vw < 1000 ? 'img/hero-1280.webp'
      : vw < 1600 ? 'img/hero-1920.webp'
      : 'img/hero-wide-1920.webp';
    const img = new Image();
    img.onload = () => { bg.style.backgroundImage = `url('${heroSrc}')`; bg.classList.add('loaded'); };
    img.src = heroSrc;
  }
  wireParallax();
  revealAll();

  try {
    const s = await api('/stats');
    state.stats = s;
    const row = $('#statsRow');
    row.innerHTML = [
      [s.open_requests, 'طلبات مفتوحة'],
      [s.donors_available, 'متبرعين متاحين'],
      [s.donations_done, 'تبرعات تمت'],
      [s.centers, 'مراكز تبرع'],
    ].map(([v, t]) => statCard(v, t)).join('');
    animateCounts(row);
  } catch (e) { /* keep dashes */ }

  try {
    const data = await api('/requests?status=open&limit=4');
    const items = data.requests || [];
    $('#homeRequests').innerHTML = items.length
      ? items.map((r) => requestCard(r)).join('')
      : emptyBox('مفيش طلبات مفتوحة دلوقتي', 'الحمد لله. أول ما حد يحتاج، الطلب يظهر هنا فورًا.', '<a class="btn btn-primary btn-sm" href="#/new">اطلب دم</a>');
    revealAll();
  } catch (e) {
    $('#homeRequests').innerHTML = `<div class="notice red">${esc(e.message)} <button class="btn btn-ghost btn-sm" onclick="render()">جرّب تاني</button></div>`;
  }
}

/* --------- motion helpers --------- */
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function revealAll() {
  const items = $$('.reveal:not(.in)');
  if (reduceMotion || !('IntersectionObserver' in window)) {
    items.forEach((el) => el.classList.add('in'));
    return;
  }
  const io = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add('in');
        io.unobserve(entry.target);
      }
    });
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
  items.forEach((el) => io.observe(el));
}

function animateCounts(root) {
  const nodes = $$('.count', root || document);
  nodes.forEach((node) => {
    const target = Number(node.dataset.target);
    if (!Number.isFinite(target)) { node.textContent = '—'; return; }
    const finalize = () => { node.textContent = String(target); };
    finalize(); // the right number is on screen from the first paint
    if (reduceMotion || target === 0) return;
    const duration = 700;
    let start = 0;
    const tick = (now) => {
      if (!start) start = now;
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      node.textContent = String(Math.round(target * eased));
      if (p < 1) requestAnimationFrame(tick);
      else finalize();
    };
    requestAnimationFrame((now) => { node.textContent = '0'; tick(now); });
    setTimeout(finalize, duration + 500); // hard fallback if frames get throttled
  });
}

let parallaxBound = false;
function wireParallax() {
  if (parallaxBound) return;
  parallaxBound = true;
  const bg = () => $('#heroBg');
  let raf = 0;
  const apply = () => {
    raf = 0;
    const el = bg();
    if (!el) return;
    const y = window.scrollY || 0;
    if (y > 900) return;
    el.style.transform = `translate3d(0, ${Math.round(y * 0.18)}px, 0) scale(1.06)`;
  };
  window.addEventListener('scroll', () => {
    if (reduceMotion || window.innerWidth < 760) return;
    if (!raf) raf = requestAnimationFrame(apply);
  }, { passive: true });
}

/* ================= REQUESTS LIST ================= */
const listFilters = { blood_type: '', gov: '', urgency: '' };

async function pageRequests(app) {
  app.innerHTML = `
    <section class="section">
      <div class="section-head">
        <div><h2>طلبات الدم</h2><p>فلتر بالفصيلة أو المحافظة أو درجة الاستعجال</p></div>
        <a class="btn btn-primary btn-sm" href="#/new">＋ اطلب دم</a>
      </div>
      <div class="card" style="margin-bottom:16px">
        <div class="form-grid">
          <div class="field"><label>الفصيلة</label>${bloodSelect('fBlood', listFilters.blood_type, false)}</div>
          <div class="field"><label>المحافظة</label>${govSelect('fGov', listFilters.gov, false)}</div>
          <div class="field"><label>الاستعجال</label>
            <select class="input" name="fUrg">
              <option value="">الكل</option>
              <option value="critical" ${listFilters.urgency === 'critical' ? 'selected' : ''}>حرج جدًا</option>
              <option value="urgent" ${listFilters.urgency === 'urgent' ? 'selected' : ''}>مستعجل</option>
              <option value="normal" ${listFilters.urgency === 'normal' ? 'selected' : ''}>عادي</option>
            </select>
          </div>
        </div>
        <div class="row" style="margin-top:12px">
          <button class="btn btn-primary btn-sm" id="applyFilters">تطبيق</button>
          <button class="btn btn-ghost btn-sm" id="clearFilters">مسح الفلاتر</button>
        </div>
      </div>
      <div class="grid grid-2" id="reqList"><div class="skeleton"></div><div class="skeleton"></div></div>
    </section>`;

  const load = async () => {
    const params = new URLSearchParams({ status: 'open', limit: '60' });
    if (listFilters.blood_type) params.set('blood_type', listFilters.blood_type);
    if (listFilters.gov) params.set('gov', listFilters.gov);
    if (listFilters.urgency) params.set('urgency', listFilters.urgency);
    const box = $('#reqList');
    box.innerHTML = '<div class="skeleton"></div><div class="skeleton"></div>';
    try {
      const data = await api('/requests?' + params.toString());
      const items = data.requests || [];
      box.innerHTML = items.length
        ? items.map((r) => requestCard(r)).join('')
        : emptyBox('مفيش نتايج بالفلاتر دي', 'جرّب تشيل الفلتر أو توسّع المحافظة.');
    } catch (e) {
      box.innerHTML = `<div class="notice red">${esc(e.message)}</div>`;
    }
  };

  $('#applyFilters').addEventListener('click', () => {
    listFilters.blood_type = $('[name=fBlood]').value;
    listFilters.gov = $('[name=fGov]').value;
    listFilters.urgency = $('[name=fUrg]').value;
    load();
  });
  $('#clearFilters').addEventListener('click', () => {
    listFilters.blood_type = ''; listFilters.gov = ''; listFilters.urgency = '';
    $('[name=fBlood]').value = ''; $('[name=fGov]').value = ''; $('[name=fUrg]').value = '';
    load();
  });
  await load();
}

/* ================= FEED (donor) ================= */
async function pageFeed(app) {
  if (!state.user) {
    app.innerHTML = `<section class="section">${requireLogin('عشان تشوف الطلبات اللي تناسب فصيلتك')}</section>`;
    return;
  }
  app.innerHTML = `
    <section class="section">
      <div class="section-head">
        <div><h2>طلبات تناسبك</h2><p>مطابقة على فصيلة دمك (${esc(state.user.blood_type || 'مش محددة')}) والمحافظة والمسافة</p></div>
        <a class="btn btn-ghost btn-sm" href="#/me">ملفي</a>
      </div>
      <div id="feedNotice"></div>
      <div class="grid grid-2" id="feedList"><div class="skeleton"></div><div class="skeleton"></div></div>
    </section>`;
  try {
    const data = await api('/feed');
    if (data.reason === 'no_blood_type') {
      $('#feedNotice').innerHTML = `<div class="notice">حدّد فصيلة دمك في <a href="#/me" style="color:var(--gold)">ملفك</a> عشان نطابقك مع الطلبات.</div>`;
      $('#feedList').innerHTML = '';
      return;
    }
    if (!data.eligible) {
      $('#feedNotice').innerHTML = `<div class="notice">آخر تبرع ليك كان قريب. الأهلية ترجع بعد ${data.days_left} يوم — شكرًا إنك متبرع ❤️</div>`;
    }
    const items = data.requests || [];
    $('#feedList').innerHTML = items.length
      ? items.map((r) => requestCard(r, { cta: 'شوف وتبرع' })).join('')
      : emptyBox('مفيش طلبات مطابقة دلوقتي', 'أول ما يظهر طلب متوافق مع فصيلتك هتلاقيه هنا وهتوصلك إشعار.');
  } catch (e) {
    $('#feedList').innerHTML = `<div class="notice red">${esc(e.message)}</div>`;
  }
}

/* ================= REQUEST DETAIL ================= */
async function pageRequestDetail(app, id) {
  app.innerHTML = '<div class="skeleton" style="height:220px"></div>';
  let data;
  try {
    data = await api('/requests/' + id);
  } catch (e) {
    app.innerHTML = `<div class="notice red">${esc(e.message)}</div><a class="btn btn-ghost" href="#/requests">رجوع للطلبات</a>`;
    return;
  }
  const r = data.request;
  const isOwner = r.is_owner;
  const my = r.my_response;

  const donorPanel = () => {
    if (isOwner) return '';
    if (!state.user) {
      return `<div class="card"><h3>تقدر تساعد؟</h3><p style="font-size:13.5px">سجّل دخول عشان تقبل الطلب وتوصل لبيانات المستشفى.</p><a class="btn btn-primary" href="#/login">تسجيل الدخول</a></div>`;
    }
    if (my && my.status === 'accepted') {
      return `<div class="card">
        <h3>أنت قبلت الطلب ✅</h3>
        <p style="font-size:13.5px">ورّي الكود ده في ${esc(r.hospital_name)} عشان يتأكد حضورك، وبعدها هيتسجل التبرع في سجلك.</p>
        <div class="qr-wrap" id="qrBox"><div id="qrCode"></div><div class="code-pill">${esc(my.confirm_code)}</div><small style="color:#333">كود الحضور</small></div>
        ${r.contact_phone ? `<div class="notice green" style="margin-top:12px">رقم التواصل مع الجهة: <b dir="ltr">${esc(r.contact_phone)}</b></div>` : ''}
        <div class="card-actions"><a class="btn btn-ghost btn-sm" href="tel:${esc(r.contact_phone || '')}">اتصل</a>
        <a class="btn btn-ghost btn-sm" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(r.hospital_name + ' ' + r.governorate)}" target="_blank" rel="noopener">الاتجاهات</a></div>
      </div>`;
    }
    if (my && my.status === 'declined') {
      return `<div class="card"><h3>أنت اعتذرت عن الطلب ده</h3><p style="font-size:13.5px">تقدر ترجع تقبله لو تقدر تساعد.</p>
        <button class="btn btn-primary btn-sm" id="acceptBtn">أنا أقدر أساعد</button></div>`;
    }
    if (my && my.status === 'donated') {
      return `<div class="card"><div class="notice green">تبرعك اتسجل ✅ شكرًا ليك.</div></div>`;
    }
    return `<div class="card">
      <h3>تقدر تساعد في الطلب ده؟</h3>
      <p style="font-size:13.5px">لو قبلت، هيظهر لصاحب الطلب اسمك ورقمك، وهيظهرلك رقم التواصل مع المستشفى.</p>
      <div class="card-actions">
        <button class="btn btn-primary" id="acceptBtn">أقبل وأتبرع</button>
        <button class="btn btn-ghost" id="declineBtn">مش هقدر</button>
      </div>
    </div>`;
  };

  const ownerPanel = () => {
    if (!isOwner) return '';
    const responses = r.responses || [];
    return `
      <div class="card">
        <h3>لوحة الطلب</h3>
        <p style="font-size:13.5px">رقم التواصل مع الجهة: <b dir="ltr">${esc(r.contact_phone || '')}</b></p>
        <div class="row" style="margin:10px 0">
          <button class="btn btn-ghost btn-sm" id="loadDonors">اقترح متبرعين مناسبين</button>
          ${r.status === 'open' ? `<button class="btn btn-danger btn-sm" id="cancelReq">إلغاء الطلب</button>` : ''}
        </div>
        <div id="donorSuggest"></div>
        <h4 style="margin-top:16px">المتبرعين اللي قبلوا (${responses.filter((x) => x.status !== 'declined').length})</h4>
        <div class="list">
          ${responses.length ? responses.map((x) => `
            <div class="list-item">
              <div>
                <b>${esc(x.name)}</b>
                <div class="meta"><span>${esc(x.blood_type || '')}</span><span>${esc(x.city || x.governorate || '')}</span>${x.distance_km !== null ? `<span>📍 ${x.distance_km} كم</span>` : ''}<span>${x.status === 'accepted' ? 'قبل' : x.status === 'donated' ? 'تبرع ✅' : 'اعتذر'}</span></div>
              </div>
              <div class="row" style="gap:6px">
                ${x.status === 'accepted' ? `<span class="badge gold" dir="ltr">${esc(x.confirm_code)}</span><button class="btn btn-ok btn-sm" data-confirm="${esc(x.donor_id)}">تأكيد الحضور</button>` : ''}
                ${x.status === 'accepted' && x.phone ? `<a class="btn btn-ghost btn-sm" href="tel:${esc(x.phone)}" dir="ltr">${esc(x.phone)}</a>` : ''}
              </div>
            </div>`).join('') : '<div class="empty">لسه مفيش متبرع قبل. اقترح متبرعين وابعتلهم الطلب.</div>'}
        </div>
        <div class="field" style="margin-top:14px">
          <label>أو أكّد بكود الحضور اللي مع المتبرع</label>
          <div class="row"><input class="input" id="confirmCode" placeholder="مثال: 123456" style="max-width:200px" inputmode="numeric" />
          <button class="btn btn-primary btn-sm" id="confirmBtn">تأكيد</button></div>
        </div>
      </div>`;
  };

  app.innerHTML = `
    <section class="section">
      <div class="row" style="margin-bottom:12px"><a class="btn btn-ghost btn-sm" href="#/requests">→ كل الطلبات</a></div>
      <div class="split">
        <div class="grid" style="align-content:start">
          <div class="card">
            <div class="card-top">
              <div class="row" style="gap:14px">
                <div class="btype" style="min-width:64px;height:64px;font-size:20px">${esc(r.blood_type)}</div>
                <div>
                  <h2 style="margin:0;font-size:22px">${esc(r.hospital_name)}</h2>
                  <div class="meta"><span>${esc(r.governorate)}${r.city ? ' — ' + esc(r.city) : ''}</span><span>⏱ ${timeAgo(r.created_at)}</span></div>
                </div>
              </div>
              <div class="row" style="gap:6px">
                <span class="badge ${r.urgency}">${URG[r.urgency]}</span>
                ${r.status === 'fulfilled' ? '<span class="badge normal">تم التوفير</span>' : r.status === 'cancelled' ? '<span class="badge">ملغي</span>' : '<span class="badge">مفتوح</span>'}
                ${r.demo ? '<span class="badge demo">بيانات تجريبية</span>' : ''}
                ${r.owner_verified ? '<span class="badge gold">جهة موثّقة</span>' : ''}
              </div>
            </div>
            <div class="grid grid-2" style="margin-top:8px">
              <div class="list-item"><span>عدد الأكياس</span><b>${r.units}</b></div>
              <div class="list-item"><span>مطلوب قبل</span><b>${r.needed_by ? fmtDate(r.needed_by) : 'أسرع وقت'}</b></div>
              <div class="list-item"><span>المريض</span><b>${esc(r.patient_name || '—')}</b></div>
              <div class="list-item"><span>صاحب الطلب</span><b>${esc(r.owner_name)}</b></div>
            </div>
            ${r.notes ? `<div class="notice" style="margin-top:12px">${esc(r.notes)}</div>` : ''}
            <div class="card-actions">
              <a class="btn btn-ghost btn-sm" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(r.hospital_name + ' ' + r.governorate)}" target="_blank" rel="noopener">📍 الاتجاهات</a>
              <button class="btn btn-ghost btn-sm" id="shareBtn">🔗 شارك الطلب</button>
            </div>
          </div>
          ${ownerPanel()}
        </div>
        <div class="grid" style="align-content:start">
          ${donorPanel()}
          <div class="card">
            <h3>متبرعين قبلوا (${r.accepted_count})</h3>
            ${r.accepted && r.accepted.length ? `<div class="list">${r.accepted.map((a) => `<div class="list-item"><div class="row" style="gap:10px"><div class="avatar sm">${esc((a.name || 'م').charAt(0))}</div><b>${esc(a.name)}</b></div><span class="badge">${esc(a.blood_type || '')}</span></div>`).join('')}</div>` : '<p style="font-size:13px">لسه محدش قبل. كن أول واحد.</p>'}
          </div>
          <div class="notice">المنصة بتنظّم التواصل بس. الأهلية الطبية والتوافق النهائي قرار بنك الدم والمستشفى.</div>
        </div>
      </div>
    </section>`;

  $('#shareBtn').addEventListener('click', async () => {
    const url = location.href;
    try {
      if (navigator.share) await navigator.share({ title: 'طلب دم على نَبْض', url });
      else { await navigator.clipboard.writeText(url); toast('اتنسخ لينك الطلب'); }
    } catch (e) { /* cancelled */ }
  });

  const acceptBtn = $('#acceptBtn');
  if (acceptBtn) {
    acceptBtn.addEventListener('click', async () => {
      acceptBtn.disabled = true;
      try {
        await api(`/requests/${id}/respond`, { method: 'POST', body: { action: 'accept' } });
        toast('تم قبول الطلب ✅');
        render();
      } catch (e) { toast(e.message, 'bad'); acceptBtn.disabled = false; }
    });
  }
  const declineBtn = $('#declineBtn');
  if (declineBtn) {
    declineBtn.addEventListener('click', async () => {
      declineBtn.disabled = true;
      try {
        await api(`/requests/${id}/respond`, { method: 'POST', body: { action: 'decline' } });
        toast('تم الاعتذار، شكرًا ليك');
        render();
      } catch (e) { toast(e.message, 'bad'); declineBtn.disabled = false; }
    });
  }

  if (my && my.status === 'accepted' && window.qrcode) {
    try {
      const qr = window.qrcode(0, 'M');
      qr.addData('NABD:' + my.confirm_code);
      qr.make();
      $('#qrCode').innerHTML = qr.createImgTag(4, 4);
    } catch (e) { /* ignore */ }
  }

  if (isOwner) {
    $('#loadDonors').addEventListener('click', async () => {
      const box = $('#donorSuggest');
      box.innerHTML = '<div class="skeleton" style="height:70px"></div>';
      try {
        const d = await api(`/requests/${id}/donors`);
        const list = d.donors || [];
        box.innerHTML = list.length
          ? `<div class="list">${list.slice(0, 12).map((x) => `<div class="list-item">
              <div><b>${esc(x.name)}</b><div class="meta"><span>${esc(x.blood_type)}</span><span>${esc(x.city || x.governorate || '')}</span>${x.distance_km !== null ? `<span>📍 ${x.distance_km} كم</span>` : ''}<span>${x.donations_count} تبرع</span></div></div>
              <span class="badge gold">تطابق ${x.score}%</span></div>`).join('')}</div>`
          : '<div class="empty">مفيش متبرعين متاحين متوافقين دلوقتي. الطلب هيفضل مفتوح وأي متبرع يقدر يشوفه.</div>';
      } catch (e) { box.innerHTML = `<div class="notice red">${esc(e.message)}</div>`; }
    });
    const confirmBtn = $('#confirmBtn');
    if (confirmBtn) {
      confirmBtn.addEventListener('click', async () => {
        const code = $('#confirmCode').value.trim();
        if (!code) return toast('اكتب الكود الأول', 'bad');
        confirmBtn.disabled = true;
        try {
          const res = await api(`/requests/${id}/confirm`, { method: 'POST', body: { code } });
          toast(res.fulfilled ? 'تم تأكيد التبرع وتوفير الطلب ✅' : 'تم تسجيل تبرع واحد ✅');
          render();
        } catch (e) { toast(e.message, 'bad'); confirmBtn.disabled = false; }
      });
    }
    $$('[data-confirm]').forEach((b) => b.addEventListener('click', async () => {
      b.disabled = true;
      try {
        const res = await api(`/requests/${id}/confirm`, { method: 'POST', body: { donor_id: b.dataset.confirm } });
        toast(res.fulfilled ? 'تم تأكيد التبرع وتوفير الطلب ✅' : 'تم تسجيل تبرع واحد ✅');
        render();
      } catch (e) { toast(e.message, 'bad'); b.disabled = false; }
    }));
    const cancelReq = $('#cancelReq');
    if (cancelReq) cancelReq.addEventListener('click', async () => {
      if (!confirm('متأكد إنك عايز تلغي الطلب؟')) return;
      try {
        await api(`/requests/${id}/close`, { method: 'POST', body: { status: 'cancelled' } });
        toast('تم إلغاء الطلب');
        render();
      } catch (e) { toast(e.message, 'bad'); }
    });
  }
}

/* ================= NEW REQUEST ================= */
async function pageNewRequest(app) {
  if (!state.user) {
    app.innerHTML = `<section class="section">
      <div class="section-head"><div><h2>اطلب دم</h2><p>سجّل طلب موثّق بفصيلة الدم والمكان ودرجة الاستعجال</p></div></div>
      ${requireLogin('عشان تنشر طلب دم')}
      <div class="card" style="margin-top:14px">
        <h3>لسه معندكش حساب؟</h3>
        <p style="font-size:13.5px">التسجيل بياخد دقيقة، من غير أي أسئلة تحقق. سجّل كمريض/أهل مريض أو كمستشفى.</p>
        <a class="btn btn-primary" href="#/register?role=patient">تسجيل جديد</a>
      </div>
    </section>`;
    return;
  }
  app.innerHTML = `
    <section class="section">
      <div class="section-head"><div><h2>طلب دم جديد</h2><p>كل ما البيانات تكون أدق، الترشيح يبقى أسرع</p></div></div>
      <form class="form card" id="reqForm">
        <div class="form-grid">
          <div class="field"><label>فصيلة الدم المطلوبة *</label>${bloodSelect('blood_type')}</div>
          <div class="field"><label>عدد الأكياس *</label><input class="input" type="number" name="units" min="1" max="10" value="1" required /></div>
          <div class="field"><label>درجة الاستعجال *</label>
            <select class="input" name="urgency" required>
              <option value="critical">حرج جدًا — خلال ساعات</option>
              <option value="urgent" selected>مستعجل — خلال يوم</option>
              <option value="normal">عادي — خلال أيام</option>
            </select>
          </div>
          <div class="field"><label>مطلوب قبل</label><input class="input" type="date" name="needed_by" /></div>
          <div class="field"><label>المحافظة *</label>${govSelect('governorate', state.user.governorate || '')}</div>
          <div class="field"><label>المدينة / المركز</label><input class="input" name="city" value="${esc(state.user.city || '')}" placeholder="مثال: طنطا" /></div>
          <div class="field"><label>المستشفى أو المكان *</label><input class="input" name="hospital_name" required placeholder="مثال: مستشفى الجامعة" /></div>
          <div class="field"><label>اسم المريض</label><input class="input" name="patient_name" placeholder="اختياري — هيظهر مختصر للناس" /></div>
          <div class="field"><label>رقم التواصل *</label><input class="input" name="contact_phone" dir="ltr" value="${esc(state.user.phone || '')}" required /></div>
        </div>
        <div class="field">
          <label>تفاصيل إضافية</label>
          <textarea class="input" name="notes" placeholder="مثال: الحالة في الرعاية المركزة، محتاجين التبرع النهاردة، الدور الثالث"></textarea>
        </div>
        <div class="row">
          <button type="button" class="btn btn-ghost btn-sm" id="locBtn">📍 استخدم موقعي الحالي</button>
          <span id="locState" style="font-size:12.5px;color:var(--muted)"></span>
        </div>
        <div class="notice">بيانات التواصل بتظهر للمتبرعين اللي يقبلوا الطلب بس، ومش بتظهر لأي حد تاني.</div>
        <button class="btn btn-primary btn-block" type="submit">انشر الطلب</button>
      </form>
    </section>`;

  let coords = null;
  const grabLocation = () => {
    if (!navigator.geolocation) return;
    $('#locState').textContent = 'بنجيب موقعك تلقائي…';
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        coords = { lat: pos.coords.latitude, lon: pos.coords.longitude };
        $('#locState').textContent = 'تم تحديد موقعك ✅ (بيساعدنا نرشّح الأقرب)';
      },
      () => { $('#locState').textContent = 'مش قادرين نجيب موقعك — عادي، الطلب هيشتغل بالمحافظة'; },
      { timeout: 8000, maximumAge: 600000 }
    );
  };
  $('#locBtn').addEventListener('click', grabLocation);
  grabLocation();

  $('#reqForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const payload = Object.fromEntries(f.entries());
    payload.units = Number(payload.units || 1);
    if (coords) { payload.lat = coords.lat; payload.lon = coords.lon; }
    const btn = e.target.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      const res = await api('/requests', { method: 'POST', body: payload });
      toast(`تم نشر الطلب — اتبعت لـ ${res.notified} متبرع مناسب`);
      go('#/requests/' + res.id);
    } catch (err) {
      toast(err.message, 'bad');
      btn.disabled = false;
    }
  });
}

/* ================= ME ================= */
function badgesFor(n) {
  return [
    { at: 1, label: 'أول قطرة', icon: '🩸' },
    { at: 3, label: 'منقذ', icon: '🏅' },
    { at: 5, label: 'بطل نبض', icon: '🏆' },
    { at: 10, label: 'أسطورة', icon: '👑' },
  ].map((b) => ({ ...b, on: n >= b.at }));
}

async function pageMe(app) {
  if (!state.user) {
    app.innerHTML = `<section class="section">${requireLogin('عشان تشوف ملفك')}</section>`;
    return;
  }
  await refreshSession();
  const u = state.user;
  const history = state.history || [];
  const bs = badgesFor(u.donations_count || 0);
  app.innerHTML = `
    <section class="section">
      <div class="split">
        <div class="grid" style="align-content:start">
          <div class="card">
            <div class="card-top">
              <div>
                <h2 style="margin:0">${esc(u.name)}</h2>
                <div class="meta"><span dir="ltr">${esc(u.phone || '')}</span><span>${esc(u.role === 'donor' ? 'متبرع' : u.role === 'hospital' ? 'مستشفى' : u.role === 'admin' ? 'إدارة' : 'مريض / أهل مريض')}</span>${u.verified ? '<span class="badge gold">موثّق</span>' : ''}</div>
              </div>
              <div class="btype">${esc(u.blood_type || '؟')}</div>
            </div>
            <div class="grid grid-3" style="margin-top:12px">
              <div class="stat"><b>${u.donations_count || 0}</b><span>تبرع مكتمل</span></div>
              <div class="stat"><b>${u.responses_count || 0}</b><span>مرة قبلت</span></div>
              <div class="stat"><b>${u.last_donation ? fmtDate(u.last_donation) : '—'}</b><span>آخر تبرع</span></div>
            </div>
            <div class="card-actions">
              <button class="btn ${u.available ? 'btn-ok' : 'btn-ghost'} btn-sm" id="availBtn">${u.available ? 'متاح للتبرع ✅' : 'مش متاح دلوقتي'}</button>
              <a class="btn btn-ghost btn-sm" href="#/feed">طلبات تناسبني</a>
              <a class="btn btn-gold btn-sm" href="#/admin">لوحة الإدارة</a>
              <button class="btn btn-ghost btn-sm" id="logoutBtn">خروج</button>
            </div>
          </div>
          <div class="card">
            <h3>تعديل بياناتي</h3>
            <form class="form" id="profileForm">
              <div class="form-grid">
                <div class="field"><label>الاسم</label><input class="input" name="name" value="${esc(u.name)}" required /></div>
                <div class="field"><label>فصيلة الدم</label>${bloodSelect('blood_type', u.blood_type || '', false)}</div>
                <div class="field"><label>المحافظة</label>${govSelect('governorate', u.governorate || '', false)}</div>
                <div class="field"><label>المدينة / المركز</label><input class="input" name="city" value="${esc(u.city || '')}" /></div>
                <div class="field"><label>آخر تبرع</label><input class="input" type="date" name="last_donation" value="${esc((u.last_donation || '').slice(0, 10))}" /></div>
                <div class="field"><label>الوزن (كجم)</label><input class="input" type="number" name="weight" value="${esc(u.weight || '')}" /></div>
                ${u.role === 'hospital' ? `<div class="field"><label>اسم المستشفى</label><input class="input" name="hospital_name" value="${esc(u.hospital_name || '')}" /></div>
                <div class="field"><label>رقم الترخيص</label><input class="input" name="license_no" value="${esc(u.license_no || '')}" /></div>` : ''}
              </div>
              <div class="row">
                <button class="btn btn-primary btn-sm" type="submit">حفظ</button>
                <button class="btn btn-ghost btn-sm" type="button" id="locMe">📍 تحديث موقعي</button>
              </div>
            </form>
          </div>
        </div>
        <div class="grid" style="align-content:start">
          <div class="card">
            <h3>شاراتي</h3>
            <div class="grid grid-2">
              ${bs.map((b) => `<div class="list-item" style="opacity:${b.on ? 1 : .38}"><span>${b.icon} ${b.label}</span><b style="font-size:12px;color:var(--muted)">${b.at}+</b></div>`).join('')}
            </div>
          </div>
          <div class="card">
            <h3>سجل التبرعات</h3>
            ${history.length ? `<div class="list">${history.map((h) => `<div class="list-item"><div><b>${esc(h.hospital_name)}</b><div class="meta"><span>${esc(h.blood_type)}</span><span>${esc(h.governorate)}</span><span>${timeAgo(h.created_at)}</span></div></div><span class="badge ${h.status === 'donated' ? 'normal' : ''}">${h.status === 'donated' ? 'تم ✅' : h.status === 'accepted' ? 'قبول' : 'اعتذار'}</span></div>`).join('')}</div>` : '<p style="font-size:13px">لسه مفيش تبرعات مسجلة. أول تبرع هيتسجل هنا بعد تأكيد الحضور.</p>'}
          </div>
        </div>
      </div>
    </section>`;

  $('#availBtn').addEventListener('click', async () => {
    try {
      await api('/me', { method: 'PATCH', body: { available: !u.available } });
      await refreshSession();
      render();
    } catch (e) { toast(e.message, 'bad'); }
  });
  $('#logoutBtn').addEventListener('click', async () => {
    try { await api('/auth/logout', { method: 'POST', body: {} }); } catch (e) { /* ignore */ }
    state.user = null; state.unread = 0;
    toast('تم الخروج');
    go('#/');
  });
  $('#locMe').addEventListener('click', () => {
    if (!navigator.geolocation) return toast('المتصفح مش بيدعم تحديد الموقع', 'bad');
    navigator.geolocation.getCurrentPosition(async (pos) => {
      try {
        await api('/me', { method: 'PATCH', body: { lat: pos.coords.latitude, lon: pos.coords.longitude } });
        toast('تم تحديث موقعك ✅');
      } catch (e) { toast(e.message, 'bad'); }
    }, () => toast('مش قادرين نجيب موقعك', 'bad'), { timeout: 8000 });
  });
  $('#profileForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = Object.fromEntries(new FormData(e.target).entries());
    Object.keys(payload).forEach((k) => { if (payload[k] === '') delete payload[k]; });
    try {
      await api('/me', { method: 'PATCH', body: payload });
      toast('تم الحفظ ✅');
      await refreshSession();
      render();
    } catch (err) { toast(err.message, 'bad'); }
  });
}

/* ================= AUTH ================= */
function pageLogin(app) {
  app.innerHTML = `
    <section class="section" style="max-width:480px;margin:0 auto">
      <div class="section-head"><div><h2>تسجيل الدخول</h2><p>برقم الموبايل وكلمة السر</p></div></div>
      <form class="form card" id="loginForm">
        <div class="field"><label>رقم الموبايل</label><input class="input" name="phone" dir="ltr" placeholder="01xxxxxxxxx" required /></div>
        <div class="field"><label>كلمة السر</label><input class="input" name="password" type="password" required /></div>
        <button class="btn btn-primary btn-block" type="submit">دخول</button>
      </form>
      <p style="margin-top:14px;font-size:13.5px">معندكش حساب؟ <a href="#/register" style="color:var(--gold);font-weight:700">سجّل دلوقتي</a></p>
    </section>`;
  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = Object.fromEntries(new FormData(e.target).entries());
    const btn = e.target.querySelector('button');
    btn.disabled = true;
    try {
      const res = await api('/auth/login', { method: 'POST', body: payload });
      state.user = res.user;
      paintHeader();
      toast('أهلًا بيك ' + res.user.name.split(' ')[0]);
      go('#/me');
    } catch (err) { toast(err.message, 'bad'); btn.disabled = false; }
  });
}

function pageRegister(app) {
  const preRole = (location.hash.split('role=')[1] || 'donor').replace(/[^a-z]/g, '') || 'donor';
  app.innerHTML = `
    <section class="section" style="max-width:640px;margin:0 auto">
      <div class="section-head"><div><h2>تسجيل جديد</h2><p>دقيقة واحدة، من غير أي أسئلة تحقق</p></div></div>
      <form class="form card" id="regForm">
        <div class="field"><label>أنت…</label>
          <div class="seg" id="roleSeg">
            <button type="button" data-role="donor" class="${preRole === 'donor' ? 'on' : ''}">متبرع</button>
            <button type="button" data-role="patient" class="${preRole === 'patient' ? 'on' : ''}">مريض / أهل مريض</button>
            <button type="button" data-role="hospital" class="${preRole === 'hospital' ? 'on' : ''}">مستشفى / مركز</button>
          </div>
          <input type="hidden" name="role" value="${preRole}" />
        </div>
        <div class="form-grid">
          <div class="field"><label>الاسم بالكامل</label><input class="input" name="name" required /></div>
          <div class="field"><label>رقم الموبايل</label><input class="input" name="phone" dir="ltr" placeholder="01xxxxxxxxx" required /></div>
          <div class="field"><label>كلمة السر</label><input class="input" name="password" type="password" minlength="6" required /></div>
          <div class="field"><label>فصيلة الدم</label>${bloodSelect('blood_type', '', false)}</div>
          <div class="field"><label>المحافظة</label>${govSelect('governorate')}</div>
          <div class="field"><label>المدينة / المركز</label><input class="input" name="city" /></div>
        </div>
        <div id="hospitalFields" style="display:none" class="form-grid">
          <div class="field"><label>اسم المستشفى</label><input class="input" name="hospital_name" /></div>
          <div class="field"><label>رقم الترخيص</label><input class="input" name="license_no" placeholder="اختياري — للتوثيق" /></div>
        </div>
        <div class="notice">بياناتك بتستخدم للمطابقة بس. رقمك مبيظهرش غير للمتبرع/صاحب الطلب اللي اترشح أو قبل.</div>
        <button class="btn btn-primary btn-block" type="submit">إنشاء الحساب</button>
      </form>
    </section>`;

  const seg = $('#roleSeg');
  const syncRole = (role) => {
    $('[name=role]').value = role;
    $$('#roleSeg button').forEach((b) => b.classList.toggle('on', b.dataset.role === role));
    $('#hospitalFields').style.display = role === 'hospital' ? 'grid' : 'none';
  };
  seg.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-role]');
    if (b) syncRole(b.dataset.role);
  });
  syncRole(preRole);

  $('#regForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = Object.fromEntries(new FormData(e.target).entries());
    const btn = e.target.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      const res = await api('/auth/register', { method: 'POST', body: payload });
      state.user = res.user;
      paintHeader();
      toast('تم إنشاء الحساب، أهلًا بيك ✅');
      go('#/me');
    } catch (err) { toast(err.message, 'bad'); btn.disabled = false; }
  });
}

/* ================= CENTERS ================= */
async function pageCenters(app) {
  app.innerHTML = `
    <section class="section">
      <div class="section-head"><div><h2>مراكز التبرع</h2><p>نقاط التبرع على الخريطة — المسافات محسوبة من موقعك</p></div></div>
      <div class="notice" style="margin-bottom:14px">المواقع دي استرشادية على مستوى المدينة، مش عناوين مبانٍ مؤكدة. اتصل بالمكان أو راجع مواعيده قبل ما تروح.</div>
      <div id="map"></div>
      <div class="grid grid-2" style="margin-top:16px" id="centersList"><div class="skeleton"></div><div class="skeleton"></div></div>
    </section>`;

  let centers = [];
  try {
    const data = await api('/centers');
    centers = data.centers || [];
  } catch (e) {
    $('#centersList').innerHTML = `<div class="notice red">${esc(e.message)}</div>`;
    return;
  }

  const list = $('#centersList');
  const renderList = (items) => {
    list.innerHTML = items.length ? items.map((c) => `
      <div class="card">
        <div class="card-top">
          <div><h3 style="margin:0">${esc(c.name)}</h3>
          <div class="meta"><span>${esc(c.governorate)}${c.city ? ' — ' + esc(c.city) : ''}</span></div></div>
          <span class="badge">${esc(c.kind === 'center' ? 'نقطة تبرع' : c.kind)}</span>
        </div>
        <p style="font-size:13px;margin:6px 0 0">${esc(c.address || '')}</p>
        <div class="meta"><span>🕒 ${esc(c.hours || 'راجع المواعيد')}</span></div>
        <div class="card-actions">
          <a class="btn btn-ghost btn-sm" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${c.lat},${c.lon}">📍 الاتجاهات</a>
        </div>
      </div>`).join('') : emptyBox('مفيش مراكز في المحافظة دي', 'جرّب محافظة تانية.');
  };
  renderList(centers);

  if (!window.L) return;
  const map = L.map('map', { scrollWheelZoom: false }).setView([26.82, 30.8], 6);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 18,
    attribution: '&copy; OpenStreetMap',
  }).addTo(map);
  centers.forEach((c) => {
    if (typeof c.lat !== 'number' || typeof c.lon !== 'number') return;
    L.circleMarker([c.lat, c.lon], { radius: 7, color: '#ff4d6d', fillColor: '#e11d48', fillOpacity: .85, weight: 2 })
      .addTo(map)
      .bindPopup(`<b>${esc(c.name)}</b><br>${esc(c.city || '')} — ${esc(c.governorate)}`);
  });
  if (navigator.geolocation) {
    navigator.geolocation.getCurrentPosition((pos) => {
      L.circleMarker([pos.coords.latitude, pos.coords.longitude], { radius: 6, color: '#e9c884', fillColor: '#e9c884', fillOpacity: .9 })
        .addTo(map).bindPopup('موقعك');
      map.setView([pos.coords.latitude, pos.coords.longitude], 9);
    }, () => {}, { timeout: 6000 });
  }
  setTimeout(() => map.invalidateSize(), 250);
}

/* ================= STORIES ================= */
async function pageStories(app) {
  app.innerHTML = `
    <section class="section">
      <div class="section-head"><div><h2>قصص وتجارب</h2><p>كلام من متبرعين ومن فريق نَبْض</p></div></div>
      <div class="grid grid-2" id="storiesList"><div class="skeleton"></div><div class="skeleton"></div></div>
      <div class="card" style="margin-top:16px">
        <h3>شارك تجربتك</h3>
        ${state.user ? `<form class="form" id="storyForm">
          <div class="field"><textarea class="input" name="body" placeholder="احكيلنا عن تجربة تبرعك أو عن موقف غيّر رأيك في التبرع…" required></textarea></div>
          <button class="btn btn-primary btn-sm" type="submit">انشر</button>
        </form>` : `<p style="font-size:13.5px">سجّل دخول عشان تنشر قصتك. <a href="#/login" style="color:var(--gold)">دخول</a></p>`}
      </div>
    </section>`;
  try {
    const data = await api('/stories');
    const items = data.stories || [];
    $('#storiesList').innerHTML = items.length ? items.map((s) => `
      <div class="card">
        <div class="card-top">
          <div class="row" style="gap:10px"><div class="avatar sm">${esc((s.name || 'ن').trim().charAt(0))}</div><div><h3 style="margin:0">${esc(s.name)}</h3>
            <div class="meta"><span>${s.governorate ? esc(s.governorate) : 'فريق نَبْض'}</span>${s.blood_type ? `<span>${esc(s.blood_type)}</span>` : ''}<span>${timeAgo(s.created_at)}</span></div>
          </div></div>
          ${s.source === 'platform' ? '<span class="badge gold">فريق نَبْض</span>' : '<span class="badge">متبرع</span>'}
        </div>
        <p style="font-size:14px">${esc(s.body)}</p>
      </div>`).join('') : emptyBox('لسه مفيش قصص', 'كن أول واحد يحكي تجربته.');
  } catch (e) {
    $('#storiesList').innerHTML = `<div class="notice red">${esc(e.message)}</div>`;
  }
  const form = $('#storyForm');
  if (form) form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target).entries());
    try {
      await api('/stories', { method: 'POST', body });
      toast('تم نشر قصتك ✅');
      render();
    } catch (err) { toast(err.message, 'bad'); }
  });
}

/* ================= ADMIN ================= */
const adminSess = {
  get token() { return sessionStorage.getItem('nabd_admin_token') || ''; },
  set token(v) { sessionStorage.setItem('nabd_admin_token', v || ''); },
  get expires() { return Number(sessionStorage.getItem('nabd_admin_exp') || 0); },
  set expires(v) { sessionStorage.setItem('nabd_admin_exp', String(v || 0)); },
  get password() { return sessionStorage.getItem('nabd_admin_pw') || ''; },
  set password(v) { sessionStorage.setItem('nabd_admin_pw', v || ''); },
  clear() { this.token = ''; this.expires = 0; this.password = ''; },
  live() { return !!this.token && this.expires > Date.now() + 3000; },
};

const ADMIN_TABS = [
  ['requests', 'الطلبات'],
  ['users', 'المستخدمين'],
  ['donors', 'المتبرعين'],
  ['centers', 'المراكز'],
  ['stories', 'القصص'],
  ['notifications', 'الإشعارات'],
  ['security', 'محاولات الدخول'],
];

const ADMIN_FIELDS = {
  requests: [
    ['hospital_name', 'المستشفى'], ['blood_type', 'الفصيلة'], ['units', 'الأكياس'],
    ['urgency', 'الاستعجال'], ['governorate', 'المحافظة'], ['city', 'المدينة'],
    ['status', 'الحالة'], ['notes', 'ملاحظات'],
  ],
  users: [
    ['name', 'الاسم'], ['phone', 'الموبايل'], ['role', 'الدور'], ['blood_type', 'الفصيلة'],
    ['governorate', 'المحافظة'], ['city', 'المدينة'], ['verified', 'موثّق'], ['available', 'متاح'],
  ],
  donors: [
    ['name', 'الاسم'], ['phone', 'الموبايل'], ['blood_type', 'الفصيلة'],
    ['governorate', 'المحافظة'], ['city', 'المدينة'], ['available', 'متاح'],
  ],
  centers: [['name', 'الاسم'], ['governorate', 'المحافظة'], ['city', 'المدينة'], ['address', 'العنوان'], ['hours', 'المواعيد']],
  stories: [['name', 'الاسم'], ['body', 'النص'], ['approved', 'منشورة']],
  notifications: [['title', 'العنوان'], ['body', 'النص']],
};

async function adminApi(path, opts = {}) {
  const res = await fetch('/api/admin' + path, {
    credentials: 'same-origin',
    headers: {
      'content-type': 'application/json',
      'x-nabd-client': '1',
      'x-admin-token': adminSess.token,
    },
    method: opts.method || 'GET',
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  let data = {};
  try { data = await res.json(); } catch (e) { data = {}; }
  if (res.status === 401 && opts.gate !== false) {
    adminSess.clear();
  }
  if (!res.ok) {
    const e = new Error(data.error || 'حصل خطأ');
    e.status = res.status;
    e.wait_seconds = data.wait_seconds || 0;
    throw e;
  }
  return data;
}

function adminCountdown(until) {
  const left = Math.max(0, Math.floor((until - Date.now()) / 1000));
  const m = String(Math.floor(left / 60)).padStart(2, '0');
  const s = String(left % 60).padStart(2, '0');
  return `${m}:${s}`;
}

async function pageAdmin(app) {
  app.innerHTML = '<div class="skeleton" style="height:160px"></div>';
  let stateData;
  try {
    stateData = await adminApi('/state', { gate: false });
  } catch (e) {
    app.innerHTML = `<div class="notice red">${esc(e.message)}</div>`;
    return;
  }

  if (!stateData.configured) return adminSetupScreen(app, stateData);
  if (stateData.token) {
    adminSess.token = stateData.token;
    adminSess.expires = Date.parse(stateData.expires_at);
    return adminDashboard(app, stateData);
  }
  if (!adminSess.live()) return adminGateScreen(app, stateData);
  return adminDashboard(app, stateData);
}

function adminSetupScreen(app, stateData) {
  app.innerHTML = `
    <section class="section" style="max-width:520px;margin:0 auto">
      <div class="section-head"><div><h2>إعداد لوحة الإدارة</h2><p>أول مرة — اختار باسورد الإدارة بنفسك</p></div></div>
      <div class="notice">الباسورد ده بيتخزن مشفّر (PBKDF2 + salt) على السيرفر، وبيتطلب قبل أي تعديل أو حذف. محدش يقدر يقراه، ولا هو مكتوب في الكود.</div>
      <div class="notice" style="margin-top:8px;font-size:13px">٤ أرقام سهلة التخمين — ٦ خانات (أرقام أو حروف) أأمن بكتير. اختيارك.</div>
      ${stateData.signed_in ? (stateData.is_admin ? '' : `<div class="notice red" style="margin-top:10px">الإعداد متاح لحساب مالك الموقع بس.</div>`) : `<div class="notice red" style="margin-top:10px">سجّل دخول بحسابك الأول عشان تظبط الباسورد. <a href="#/login" style="color:var(--gold)">تسجيل الدخول</a></div>`}
      <form class="form card" id="adminSetupForm" style="margin-top:14px">
        <div class="field"><label>باسورد الإدارة (٤ خانات على الأقل — أرقام أو حروف)</label><input class="input" type="password" name="password" minlength="4" required autocomplete="new-password" inputmode="numeric" /></div>
        <div class="field"><label>تأكيد الباسورد</label><input class="input" type="password" name="confirm" minlength="4" required autocomplete="new-password" inputmode="numeric" /></div>
        <button class="btn btn-primary btn-block" type="submit" ${stateData.signed_in && stateData.is_admin ? '' : 'disabled'}>حفظ وفتح اللوحة</button>
      </form>
    </section>`;
  const form = $('#adminSetupForm');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.target).entries());
    if (data.password !== data.confirm) return toast('الباسوردين مش متطابقين', 'bad');
    try {
      const res = await adminApi('/setup', { method: 'POST', body: { password: data.password }, gate: false });
      adminSess.token = res.token;
      adminSess.expires = Date.parse(res.expires_at);
      adminSess.password = data.password;
      toast('تم إعداد باسورد الإدارة ✅');
      render();
    } catch (err) { toast(err.message, 'bad'); }
  });
}

function adminGateScreen(app, stateData) {
  app.innerHTML = `
    <section class="section" style="max-width:460px;margin:0 auto">
      <div class="section-head"><div><h2>لوحة الإدارة</h2><p>محمية بباسورد — الجلسة ٥ دقايق</p></div></div>
      ${stateData.trusted_device ? '<div class="notice" style="margin-bottom:10px">الجهاز ده موثوق — الدخول بيتم على طول من غير باسورد.</div>' : ''}
      ${stateData.failures ? `<div class="notice" style="margin-bottom:10px">محاولات فاشلة مسجلة: ${stateData.failures}</div>` : ''}
      <form class="form card" id="adminGateForm">
        <div class="field"><label>باسورد الإدارة</label><input class="input" type="password" name="password" required autocomplete="current-password" autofocus /></div>
        <button class="btn btn-primary btn-block" type="submit">دخول</button>
      </form>
      <p style="font-size:12.5px;margin-top:10px" id="gateHint">غلط ٥ مرات = استنى ٣٠ ثانية بس، وبعدها تكمل عادي.</p>
      <p style="font-size:12.5px;margin-top:12px">نسيت الباسورد؟ مفيش استرجاع تلقائي — لازم يتصفّر من مالك الموقع.</p>
    </section>`;
  $('#adminGateForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const pass = new FormData(e.target).get('password');
    const btn = e.target.querySelector('button');
    btn.disabled = true;
    try {
      const res = await adminApi('/gate', { method: 'POST', body: { password: pass }, gate: false });
      adminSess.token = res.token;
      adminSess.expires = Date.parse(res.expires_at);
      adminSess.password = pass;
      toast('أهلًا — الجلسة مفتوحة ٥ دقايق');
      render();
    } catch (err) {
      toast(err.message, 'bad');
      btn.disabled = false;
      const wait = Number(err.wait_seconds || 0);
      if (wait > 0) {
        let left = wait;
        const hint = $('#gateHint');
        const timer = setInterval(() => {
          left -= 1;
          if (left <= 0) { clearInterval(timer); if (hint) hint.textContent = 'تقدر تجرب تاني دلوقتي.'; return; }
          if (hint) hint.textContent = `استنى ${left} ثانية…`;
        }, 1000);
      }
    }
  });
}

async function adminDashboard(app, stateData) {
  const tab = adminDashboard.tab || 'requests';
  app.innerHTML = `
    <section class="section">
      <div class="section-head">
        <div><h2>لوحة الإدارة</h2><p>تعديل وحذف كل حاجة — الباسورد مطلوب، والجلسة بتقفل بعد ٥ دقايق</p></div>
        <div class="row">
          <span class="badge gold" id="adminTimer">⏳ ٥:٠٠</span>
          <button class="btn btn-ghost btn-sm" id="adminPwBtn">تغيير الباسورد</button>
          <button class="btn btn-ghost btn-sm" id="adminLockBtn">قفل</button>
        </div>
      </div>
      <div class="tabs" id="adminTabs">
        ${ADMIN_TABS.map(([k, label]) => `<button data-tab="${k}" class="${k === tab ? 'on' : ''}">${label}</button>`).join('')}
      </div>
      <div id="adminBody"><div class="skeleton" style="height:120px"></div></div>
    </section>`;

  $('#adminTabs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-tab]');
    if (!b) return;
    adminDashboard.tab = b.dataset.tab;
    render();
  });
  $('#adminLockBtn').addEventListener('click', () => { adminSess.clear(); toast('اتقفلت اللوحة'); render(); });
  $('#adminPwBtn').addEventListener('click', () => adminPasswordModal());

  const tick = setInterval(() => {
    const el = $('#adminTimer');
    if (!el) return clearInterval(tick);
    if (!adminSess.live()) { clearInterval(tick); adminSess.clear(); render(); return; }
    el.textContent = '⏳ ' + adminCountdown(adminSess.expires);
  }, 1000);

  let data;
  try {
    data = await adminApi('/data');
  } catch (e) {
    $('#adminBody').innerHTML = `<div class="notice red">${esc(e.message)}</div>`;
    return;
  }
  renderAdminTab(tab, data);
}

function renderAdminTab(tab, data) {
  const body = $('#adminBody');
  const rows = data[tab] || [];
  if (!rows.length) {
    body.innerHTML = emptyBox('مفيش بيانات هنا', 'أول ما يبقى فيه عناصر هتظهر هنا للتعديل والحذف.');
    return;
  }
  if (tab === 'security') {
    const rowsSec = data.security || [];
    body.innerHTML = rowsSec.length
      ? `<div class="grid" style="gap:8px">${rowsSec.map((f) => `
        <div class="admin-row">
          <div style="min-width:0"><b dir="ltr">${esc(f.ip || '—')}</b><div class="meta"><span>${esc(fmtTime(f.at))}</span><span>${esc(f.kind === 'wrong_password' ? 'باسورد غلط' : f.kind === 'rate_limited' ? 'محاولة مقفولة' : f.kind === 'wrong_password_change' ? 'باسورد قديم غلط' : f.kind)}</span></div></div>
        </div>`).join('')}</div>`
      : emptyBox('مفيش محاولات فاشلة', 'كل محاولات الدخول للوحة كانت ناجحة.');
    return;
  }
  const preview = (row) => {
    if (tab === 'requests') return `<b>${esc(row.hospital_name)}</b><div class="meta"><span>${esc(row.blood_type)}</span><span>${esc(row.governorate || '')}</span><span>${esc(row.status)}</span><span>${esc(row.units)} كيس</span></div>`;
    if (tab === 'users' || tab === 'donors') return `<b>${esc(row.name)}</b><div class="meta"><span dir="ltr">${esc(row.phone)}</span><span>${esc(row.role || '')}</span><span>${esc(row.blood_type || '')}</span><span>${esc(row.governorate || '')}</span></div>`;
    if (tab === 'centers') return `<b>${esc(row.name)}</b><div class="meta"><span>${esc(row.governorate)}</span><span>${esc(row.city || '')}</span></div>`;
    if (tab === 'stories') return `<b>${esc(row.name)}</b><div class="meta"><span>${esc((row.body || '').slice(0, 60))}…</span></div>`;
    return `<b>${esc(row.title)}</b><div class="meta"><span>${esc(row.user_name || '')}</span><span>${esc((row.body || '').slice(0, 50))}</span></div>`;
  };
  body.innerHTML = `<div class="grid" style="gap:8px">${rows.map((row) => `
    <div class="admin-row">
      <div style="min-width:0">${preview(row)}</div>
      <div class="row" style="gap:6px">
        <button class="btn btn-ghost btn-sm" data-edit="${esc(row.id)}">تعديل</button>
        <button class="btn btn-danger btn-sm" data-del="${esc(row.id)}">حذف</button>
      </div>
    </div>`).join('')}</div>`;

  $$('[data-edit]').forEach((b) => b.addEventListener('click', () => adminEditModal(tab, rows.find((r) => r.id === b.dataset.edit))));
  $$('[data-del]').forEach((b) => b.addEventListener('click', () => adminDeleteFlow(tab, rows.find((r) => r.id === b.dataset.del))));
}

function adminEditModal(tab, row) {
  const fields = ADMIN_FIELDS[tab] || [];
  openModal(`
    <div class="spread"><h3 style="margin:0">تعديل</h3><button class="link-btn" onclick="closeModal()">إغلاق</button></div>
    <form class="form" id="adminEditForm" style="margin-top:12px">
      ${fields.map(([k, label]) => `
        <div class="field"><label>${label}</label>
          ${['verified', 'available', 'approved'].includes(k)
            ? `<select class="input" name="${k}"><option value="1" ${row[k] ? 'selected' : ''}>نعم</option><option value="0" ${!row[k] ? 'selected' : ''}>لأ</option></select>`
            : k === 'body' || k === 'notes'
              ? `<textarea class="input" name="${k}">${esc(row[k] || '')}</textarea>`
              : `<input class="input" name="${k}" value="${esc(row[k] ?? '')}" />`}
        </div>`).join('')}
      <div class="notice">الحفظ بيتطلب جلسة الإدارة المفتوحة (الباسورد).</div>
      <button class="btn btn-primary btn-block" type="submit">حفظ التعديل</button>
    </form>`);
  $('#adminEditForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const raw = Object.fromEntries(new FormData(e.target).entries());
    const fieldsOut = {};
    Object.entries(raw).forEach(([k, v]) => {
      if (['verified', 'available', 'approved'].includes(k)) fieldsOut[k] = Number(v);
      else if (k === 'units') fieldsOut[k] = Number(v);
      else fieldsOut[k] = v;
    });
    try {
      await adminApi('/item', { method: 'PATCH', body: { type: tab === 'donors' ? 'users' : tab, id: row.id, fields: fieldsOut } });
      closeModal();
      toast('تم التعديل ✅');
      render();
    } catch (err) { toast(err.message, 'bad'); }
  });
}

async function adminDeleteFlow(tab, row) {
  const label = row.hospital_name || row.name || row.title || row.id;
  openModal(`
    <h3>تأكيد الحذف</h3>
    <p style="font-size:14px">هتحذف <b>${esc(label)}</b> نهائيًا. الخطوة دي مالهاش رجوع.</p>
    <div class="row" style="margin-top:12px">
      <button class="btn btn-danger" id="confirmDel">أيوه احذف</button>
      <button class="btn btn-ghost" onclick="closeModal()">إلغاء</button>
    </div>`);
  $('#confirmDel').addEventListener('click', async () => {
    const btn = $('#confirmDel');
    btn.disabled = true;
    try {
      await adminApi('/item', { method: 'POST', body: { type: tab, id: row.id } });
      closeModal();
      toast('تم الحذف ✅');
      render();
    } catch (err) {
      btn.disabled = false;
      toast(err.message, 'bad');
    }
  });
}

function adminPasswordModal() {
  openModal(`
    <div class="spread"><h3 style="margin:0">تغيير باسورد الإدارة</h3><button class="link-btn" onclick="closeModal()">إغلاق</button></div>
    <form class="form" id="adminPwForm" style="margin-top:12px">
      <div class="field"><label>الباسورد الحالي</label><input class="input" type="password" name="old_password" required autocomplete="current-password" /></div>
      <div class="field"><label>الباسورد الجديد (٤ خانات على الأقل)</label><input class="input" type="password" name="new_password" minlength="4" required autocomplete="new-password" /></div>
      <button class="btn btn-primary btn-block" type="submit">تغيير</button>
    </form>`);
  $('#adminPwForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.target).entries());
    try {
      await adminApi('/password', { method: 'POST', body: data });
      adminSess.clear();
      closeModal();
      toast('اتغير ✅ — سجّل بالباسورد الجديد');
      render();
    } catch (err) { toast(err.message, 'bad'); }
  });
}

/* ================= ABOUT ================= */
function pageAbout(app) {
  app.innerHTML = `
    <section class="section">
      <div class="section-head"><div><h2>إزاي نَبْض بيشتغل</h2><p>الفكرة، والحدود، والخصوصية</p></div></div>
      <div class="grid grid-2">
        <div class="card">
          <h3>المشكلة</h3>
          <p style="font-size:14px">وقت الحاجة لدم، الأهل بيلجأوا لجروبات فيسبوك وواتساب، وبيضيعوا وقت في تدوير على متبرع متوافق قريب. مفيش مكان واحد يربط الطلب بالمتبرع الجاهز.</p>
        </div>
        <div class="card">
          <h3>الحل</h3>
          <p style="font-size:14px">طلب موثّق + مطابقة على الفصيلة والمحافظة والمسافة + إشعار للمتبرعين المتوافقين + قبول أو اعتذار + كود حضور يأكد التبرع ويتسجل في سجل المتبرع.</p>
        </div>
        <div class="card">
          <h3>الخصوصية</h3>
          <p style="font-size:14px">رقم المتبرع لا يظهر إلا لصاحب الطلب بعد القبول، ورقم الجهة لا يظهر إلا للمتبرع اللي قبل. باقي الزوار بيشوفوا اسم مختصر بس.</p>
        </div>
        <div class="card">
          <h3>حدود المنصة</h3>
          <p style="font-size:14px">نَبْض ينظّم التواصل فقط، ولا يحدد أهلية المتبرع ولا يستبدل الفحوصات الطبية أو قرار بنك الدم بشأن التوافق ونقل الدم.</p>
        </div>
        <div class="card">
          <h3>اللي بنيناه</h3>
          <p style="font-size:14px">واجهة عربية RTL موبايل-أولاً، قاعدة بيانات D1، تسجيل دخول بكلمة سر مشفرة، مطابقة ذكية، خريطة مراكز، سجل تبرعات وشارات، تأكيد حضور بكود وQR، ولوحة إدارة لتوثيق المستشفيات.</p>
        </div>
        <div class="card">
          <h3>التقنيات</h3>
          <p style="font-size:14px">Cloudflare Pages + Pages Functions + D1 · JavaScript · Leaflet · Web Crypto (PBKDF2) · PWA manifest</p>
          <a class="btn btn-ghost btn-sm" href="https://github.com/hamouda-10/nabd" target="_blank" rel="noopener">الكود المصدري</a>
        </div>
      </div>
    </section>`;
}

/* ================= ROUTER ================= */
async function render() {
  const app = $('#app');
  const raw = (location.hash || '#/').replace(/^#/, '');
  const parts = raw.split('/').filter(Boolean);
  const head = parts[0] || '';
  paintHeader();
  try {
    if (!head) await pageHome(app);
    else if (head === 'requests' && parts[1]) await pageRequestDetail(app, parts[1]);
    else if (head === 'requests') await pageRequests(app);
    else if (head === 'feed') await pageFeed(app);
    else if (head === 'new') await pageNewRequest(app);
    else if (head === 'me') await pageMe(app);
    else if (head === 'login') pageLogin(app);
    else if (head === 'register') pageRegister(app);
    else if (head === 'centers') await pageCenters(app);
    else if (head === 'stories') await pageStories(app);
    else if (head === 'admin') await pageAdmin(app);
    else if (head === 'about') pageAbout(app);
    else app.innerHTML = `<section class="section">${emptyBox('الصفحة مش موجودة', 'ارجع للرئيسية.', '<a class="btn btn-primary btn-sm" href="#/">الرئيسية</a>')}</section>`;
  } catch (e) {
    app.innerHTML = `<section class="section"><div class="notice red">${esc(e.message || 'حصل خطأ')}</div></section>`;
  }
  revealAll();
  window.scrollTo({ top: 0, behavior: 'auto' });
  $('#notifPanel').hidden = true;
}

window.addEventListener('hashchange', render);

(async function init() {
  wireHeader();
  await refreshSession();
  await render();
  setInterval(() => { if (state.user) loadNotifications(); }, 25000);
})();
