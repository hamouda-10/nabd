// NABD API — Cloudflare Pages Functions, backed by Workers KV (env.DB)
import {
  json, err, uid, nowIso, hashPassword, randomToken, sessionCookie, clearCookie, parseCookies,
  publicUser, canDonate, recipientsFor, haversineKm, isEligible, eligibleIn, GOVERNORATES,
  isEgyptPhone, BLOOD_TYPES,
} from '../lib/util.js';
import {
  put, get, del, listKeys, keys, allUsers, allRequests, responsesOf,
  notificationsOf, allStories, allCenters, setRequest, getRequestById,
  getIndex, addToIndex, patchIndex, putIndex,
} from '../lib/store.js';
import { CENTERS, STORIES } from '../lib/schema.js';

const URGENCY_WEIGHT = { critical: 3, urgent: 2, normal: 1 };
const URGENCY_LABEL = { critical: 'حرج جدًا', urgent: 'مستعجل', normal: 'عادي' };

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/?/, '/').replace(/\/+$/, '') || '/';
  try {
    return await route({ request, env, path, method: request.method, url });
  } catch (e) {
    return json({ error: 'حصل خطأ غير متوقع، جرّب تاني', detail: String((e && e.message) || e) }, 500);
  }
}

async function route({ request, env, path, method, url }) {
  if (path === '/_bootstrap') {
    if (method !== 'POST') return err('method not allowed', 405);
    if (!env.BOOTSTRAP_SECRET || request.headers.get('x-bootstrap-secret') !== env.BOOTSTRAP_SECRET) return err('forbidden', 403);
    return await bootstrap(env, request);
  }

  if (path === '/stats' && method === 'GET') return await stats(env);
  if (path === '/centers' && method === 'GET') return await centers(env, url);
  if (path === '/stories' && method === 'GET') return await listStories(env);
  if (path === '/stories' && method === 'POST') return await createStory(env, request);
  if (path === '/leaderboard' && method === 'GET') return await leaderboard(env);

  if (path === '/auth/register' && method === 'POST') return await register(env, request);
  if (path === '/auth/login' && method === 'POST') return await login(env, request);
  if (path === '/auth/logout' && method === 'POST') return await logout(env, request);
  if (path === '/me' && method === 'GET') return await me(env, request);
  if (path === '/me' && method === 'PATCH') return await updateMe(env, request);

  if (path === '/requests' && method === 'GET') return await listRequests(env, url);
  if (path === '/requests' && method === 'POST') return await createRequest(env, request);
  if (path === '/feed' && method === 'GET') return await feed(env, request);

  let m = path.match(/^\/requests\/([A-Za-z0-9_]+)$/);
  if (m && method === 'GET') return await getRequest(env, request, m[1]);
  m = path.match(/^\/requests\/([A-Za-z0-9_]+)\/donors$/);
  if (m && method === 'GET') return await candidateDonors(env, request, m[1]);
  m = path.match(/^\/requests\/([A-Za-z0-9_]+)\/respond$/);
  if (m && method === 'POST') return await respond(env, request, m[1]);
  m = path.match(/^\/requests\/([A-Za-z0-9_]+)\/confirm$/);
  if (m && method === 'POST') return await confirm(env, request, m[1]);
  m = path.match(/^\/requests\/([A-Za-z0-9_]+)\/close$/);
  if (m && method === 'POST') return await closeRequest(env, request, m[1]);

  if (path === '/notifications' && method === 'GET') return await listNotifications(env, request);
  if (path === '/notifications/seen' && method === 'POST') return await seenNotifications(env, request);

  if (path === '/admin/state' && method === 'GET') return await adminState(env, request);
  if (path === '/admin/setup' && method === 'POST') return await adminSetup(env, request);
  if (path === '/admin/gate' && method === 'POST') return await adminGate(env, request);
  if (path === '/admin/password' && method === 'POST') return await adminPassword(env, request);
  if (path === '/admin/data' && method === 'GET') return await adminData(env, request);
  if (path === '/admin/item' && method === 'PATCH') return await adminUpdate(env, request);
  if (path === '/admin/item' && method === 'POST') return await adminDelete(env, request);

  if (path === '/admin/hospitals' && method === 'GET') return await adminHospitals(env, request);
  m = path.match(/^\/admin\/hospitals\/([A-Za-z0-9_]+)\/verify$/);
  if (m && method === 'POST') return await verifyHospital(env, request, m[1]);

  return err('المسار غير موجود', 404);
}

/* ------------------------------------------------------------ helpers */
async function currentUser(env, request) {
  const token = parseCookies(request)['nabd_session'];
  if (!token) return null;
  const s = await get(env, keys.session(token));
  if (!s) return null;
  if (Date.parse(s.expires_at) < Date.now()) return null;
  return await get(env, keys.user(s.user_id));
}

async function requireUser(env, request) {
  const user = await currentUser(env, request);
  if (!user) return { error: err('لازم تسجل دخول الأول', 401) };
  return { user };
}

function sameOriginOk(request) {
  return request.method === 'GET' || request.headers.get('x-nabd-client') === '1';
}

async function notify(env, userId, type, title, body, link) {
  const createdAt = nowIso();
  const id = uid('ntf');
  await put(env, keys.notification(userId, createdAt, id), { id, user_id: userId, type, title, body: body || null, link: link || null, seen: 0, created_at: createdAt });
}

function maskName(name) {
  const parts = String(name || '').trim().split(/\s+/);
  if (!parts[0]) return 'متبرع';
  return parts[0] + (parts[1] ? ' ' + parts[1][0] + '.' : '');
}

function clientIp(request) {
  return request.headers.get('cf-connecting-ip') || 'unknown';
}

async function rateLimit(env, key, limit, windowMinutes) {
  const k = keys.attempt(key);
  const row = await get(env, k);
  const now = Date.now();
  if (!row) { await put(env, k, { count: 1, first_at: now }); return true; }
  if (now - row.first_at > windowMinutes * 60000) { await put(env, k, { count: 1, first_at: now }); return true; }
  if (row.count >= limit) return false;
  await put(env, k, { count: row.count + 1, first_at: row.first_at });
  return true;
}

function numOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function requestView(q, owner) {
  return {
    id: q.id,
    blood_type: q.blood_type,
    units: q.units,
    urgency: q.urgency,
    governorate: q.governorate,
    city: q.city,
    hospital_name: q.hospital_name,
    needed_by: q.needed_by,
    status: q.status,
    demo: !!q.demo,
    created_at: q.created_at,
    accepted_count: q.accepted_count || 0,
    responses_count: q.responses_count || 0,
    owner_name: owner ? (owner.role === 'hospital' ? (owner.hospital_name || owner.name) : maskName(owner.name)) : '',
    owner_role: owner ? owner.role : null,
    owner_verified: !!(owner && owner.verified),
  };
}

function indexEntry(q, owner) {
  return {
    id: q.id, user_id: q.user_id, blood_type: q.blood_type, units: q.units, urgency: q.urgency,
    governorate: q.governorate, city: q.city, hospital_name: q.hospital_name, lat: q.lat, lon: q.lon,
    needed_by: q.needed_by, status: q.status, demo: !!q.demo, created_at: q.created_at,
    accepted_count: q.accepted_count || 0, responses_count: q.responses_count || 0,
    owner_name: owner ? (owner.role === 'hospital' ? (owner.hospital_name || owner.name) : maskName(owner.name)) : '',
    owner_role: owner ? owner.role : null,
    owner_verified: !!(owner && owner.verified),
  };
}

async function usersById(env, ids) {
  const uniq = [...new Set(ids.filter(Boolean))];
  const rows = await Promise.all(uniq.map((id) => get(env, keys.user(id))));
  const map = {};
  rows.forEach((u) => { if (u) map[u.id] = u; });
  return map;
}

/* ------------------------------------------------------------ bootstrap */
async function bootstrap(env, request) {
  const body = await request.json().catch(() => ({}));
  const action = body.action || 'seed';

  if (action === 'seed') {
    let i = 0;
    for (const [gov, city, lat, lon, addr] of CENTERS) {
      i += 1;
      const id = `center_${String(i).padStart(2, '0')}`;
      await put(env, keys.center(id), { id, name: `نقطة تبرع ${city}`, governorate: gov, city, address: addr, lat, lon, hours: 'يوميًا ٩ص–٩م (اتأكد قبل التوجه)', kind: 'center', verified: 0 });
    }
    for (const s of STORIES) {
      const createdAt = '2026-12-01T09:00:00.000Z';
      await put(env, keys.story(createdAt, s.id), { ...s, user_id: null, source: 'platform', approved: 1, created_at: createdAt });
    }
    return json({ ok: true, centers: CENTERS.length, stories: STORIES.length });
  }

  if (action === 'promote') {
    const phone = String(body.phone || '');
    const id = await get(env, keys.phone(phone));
    if (!id) return err('user not found', 404);
    const u = await get(env, keys.user(id));
    u.role = String(body.role || 'admin');
    await put(env, keys.user(u.id), u);
    return json({ ok: true, user: { id: u.id, name: u.name, role: u.role } });
  }

  if (action === 'demo') {
    const now = Date.now();
    const mk = async (phone, name, blood, gov, city, lat, lon, donations, extra = {}) => {
      const id = uid('usr');
      const salt = randomToken(8);
      const user = {
        id, phone, name, password_hash: await hashPassword('Demo#2026', salt), salt,
        role: 'donor', blood_type: blood, governorate: gov, city, lat, lon,
        available: 1, last_donation: null, weight: 75, gender: 'male',
        hospital_name: null, license_no: null, verified: 0,
        donations_count: donations, responses_count: donations, demo: 1,
        created_at: new Date(now - 86400000 * 40).toISOString(), ...extra,
      };
      await put(env, keys.user(id), user);
      await put(env, keys.phone(phone), id);
      return user;
    };
    const donors = [];
    donors.push(await mk('01000000101', 'أحمد سيد', 'O-', 'القاهرة', 'مدينة نصر', 30.0511, 31.3656, 6));
    donors.push(await mk('01000000102', 'محمود عبد الله', 'O+', 'القاهرة', 'المعادي', 29.9603, 31.2569, 4));
    donors.push(await mk('01000000103', 'كريم فتحي', 'A+', 'الجيزة', 'الدقي', 30.0384, 31.2116, 3));
    donors.push(await mk('01000000104', 'مصطفى حسن', 'B+', 'القاهرة', 'شبرا', 30.1059, 31.2487, 2));
    donors.push(await mk('01000000105', 'يوسف إبراهيم', 'AB+', 'القاهرة', 'حلوان', 29.8499, 31.3342, 1));
    donors.push(await mk('01000000106', 'سارة محمد', 'A-', 'الجيزة', '6 أكتوبر', 29.9285, 30.9188, 5, { gender: 'female' }));
    donors.push(await mk('01000000107', 'نورا عادل', 'B-', 'القاهرة', 'مصر الجديدة', 30.1002, 31.3387, 2, { gender: 'female' }));
    donors.push(await mk('01000000108', 'هاني سمير', 'O+', 'القليوبية', 'بنها', 30.466, 31.1848, 1));

    const hospitalId = uid('usr');
    const salt = randomToken(8);
    const hospital = {
      id: hospitalId, phone: '01000000100', name: 'مستشفى النور التخصصي',
      password_hash: await hashPassword('Demo#2026', salt), salt, role: 'hospital',
      blood_type: null, governorate: 'القاهرة', city: 'وسط البلد', lat: 30.0459, lon: 31.2408,
      available: 1, last_donation: null, weight: null, gender: null,
      hospital_name: 'مستشفى النور التخصصي', license_no: 'DEMO-2026', verified: 1,
      donations_count: 0, responses_count: 0, demo: 1,
      created_at: new Date(now - 86400000 * 30).toISOString(),
    };
    await put(env, keys.user(hospitalId), hospital);
    await put(env, keys.phone(hospital.phone), hospitalId);

    const demos = [
      { blood_type: 'O-', units: 2, urgency: 'critical', hospital_name: 'مستشفى النور التخصصي', governorate: 'القاهرة', city: 'وسط البلد', lat: 30.0459, lon: 31.2408, notes: 'حالة في الرعاية المركزة، محتاجين التبرع النهاردة.' },
      { blood_type: 'A+', units: 1, urgency: 'urgent', hospital_name: 'مستشفى النور التخصصي', governorate: 'القاهرة', city: 'وسط البلد', lat: 30.0459, lon: 31.2408, notes: 'عملية جراحية بكرة الصبح، محتاجين كيس احتياطي.' },
      { blood_type: 'B+', units: 3, urgency: 'normal', hospital_name: 'مركز الجيزة الطبي', governorate: 'الجيزة', city: 'الدقي', lat: 30.0384, lon: 31.2116, notes: 'حملة تبرع أسبوعية، أي فصيلة متوافقة مرحب بيها.' },
    ];
    const made = [];
    for (let i = 0; i < demos.length; i += 1) {
      const createdAt = new Date(now - 3600000 * (i * 5 + 1)).toISOString();
      const q = {
        id: uid('req'), user_id: hospitalId, patient_name: null, units: demos[i].units,
        blood_type: demos[i].blood_type, urgency: demos[i].urgency, governorate: demos[i].governorate,
        city: demos[i].city, hospital_name: demos[i].hospital_name, lat: demos[i].lat, lon: demos[i].lon,
        needed_by: null, notes: demos[i].notes, contact_phone: '01000000100',
        status: 'open', demo: 1, created_at: createdAt, fulfilled_at: null,
        accepted_count: 0, responses_count: 0,
      };
      q.responder_ids = [];
      await setRequest(env, q);
      await addToIndex(env, indexEntry(q, hospital));
      made.push(q.id);
    }
    return json({ ok: true, donors: donors.length, hospital: hospitalId, requests: made });
  }

  if (action === 'purge_phone') {
    const phones = Array.isArray(body.phones) ? body.phones : [];
    const removed = [];
    for (const phone of phones) {
      const id = await get(env, keys.phone(phone));
      if (!id) continue;
      const u = await get(env, keys.user(id));
      await del(env, keys.user(id));
      await del(env, keys.phone(phone));
      const index = await getIndex(env);
      const mine = (index.items || []).filter((q) => q.user_id === id);
      for (const q of mine) {
        await del(env, keys.request(q.created_at, q.id));
        await del(env, keys.requestById(q.id));
      }
      index.items = (index.items || []).filter((q) => q.user_id !== id);
      await putIndex(env, index);
      removed.push({ phone, id, name: u ? u.name : null, requests: mine.length });
    }
    return json({ ok: true, removed });
  }

  if (action === 'set_request') {
    const q = await getRequestById(env, String(body.id || ''));
    if (!q) return err('request not found', 404);
    Object.assign(q, body.fields || {});
    await setRequest(env, q);
    await patchIndex(env, q.id, { units: q.units, status: q.status, notes: q.notes });
    return json({ ok: true, request: { id: q.id, units: q.units, notes: q.notes } });
  }

  if (action === 'reset_admin') {
    await del(env, 'admin:pass');
    const tokens = await listKeys(env, 'at:');
    for (const k of tokens) await del(env, k);
    const logs = await listKeys(env, 'adminlog:');
    for (const k of logs) await del(env, k);
    const fails = await listKeys(env, 'adminfail:');
    for (const k of fails) await del(env, k);
    return json({ ok: true, cleared: tokens.length + logs.length + fails.length });
  }

  if (action === 'cleanup') {
    // remove duplicate/orphan user docs and requests whose owner is gone
    const users = await allUsers(env);
    const byPhone = {};
    const dropped = [];
    for (const u of users) {
      const owner = await get(env, keys.phone(u.phone));
      if (owner !== u.id) { dropped.push({ id: u.id, name: u.name, why: 'orphan' }); continue; }
      if (byPhone[u.phone]) { dropped.push({ id: u.id, name: u.name, why: 'dupe' }); continue; }
      byPhone[u.phone] = u.id;
    }
    for (const d of dropped) {
      await del(env, keys.user(d.id));
    }
    const alive = new Set(Object.values(byPhone));
    const index = await getIndex(env);
    const kept = [];
    for (const q of index.items || []) {
      if (alive.has(q.user_id)) kept.push(q);
      else {
        await del(env, keys.request(q.created_at, q.id));
        await del(env, keys.requestById(q.id));
      }
    }
    const removedRequests = (index.items || []).length - kept.length;
    index.items = kept;
    await putIndex(env, index);
    return json({ ok: true, dropped, removedRequests, users: alive.size });
  }

  if (action === 'purge_test') {
    const users = await allUsers(env);
    const bad = users.filter((u) => !u.demo && (/تيست/.test(u.name || '') || /^(0109|0119|0129)/.test(u.phone || '')));
    const index = await getIndex(env);
    for (const u of bad) {
      await del(env, keys.user(u.id));
      await del(env, keys.phone(u.phone));
      for (const q of (index.items || []).filter((x) => x.user_id === u.id)) {
        await del(env, keys.request(q.created_at, q.id));
        await del(env, keys.requestById(q.id));
      }
      const respKeys = await listKeys(env, `d:${u.id}:`);
      for (const k of respKeys) await del(env, k);
    }
    index.items = (index.items || []).filter((q) => !bad.some((u) => u.id === q.user_id));
    await putIndex(env, index);
    return json({ ok: true, removed: bad.map((u) => ({ name: u.name, phone: u.phone })) });
  }

  if (action === 'wipe_demo') {
    const users = await allUsers(env);
    const demoUsers = users.filter((u) => u.demo);
    for (const u of demoUsers) {
      await del(env, keys.user(u.id));
      await del(env, keys.phone(u.phone));
    }
    const reqs = await allRequests(env);
    for (const q of reqs.filter((x) => x.demo)) {
      await del(env, keys.request(q.created_at, q.id));
      await del(env, keys.requestById(q.id));
      const rs = await responsesOf(env, q.id);
      for (const r of rs) {
        await del(env, keys.response(q.id, r.donor_id));
        await del(env, keys.donorIndex(r.donor_id, q.id));
      }
    }
    return json({ ok: true, removed_users: demoUsers.length });
  }

  return err('unknown action', 400);
}

/* ------------------------------------------------------------ content */
async function stats(env) {
  const [users, reqs, centersList] = await Promise.all([allUsers(env), allRequests(env), allCenters(env)]);
  const index = await getIndex(env);
  return json({
    open_requests: (index.items || []).filter((q) => q.status === 'open').length,
    donors_available: users.filter((u) => u.role === 'donor' && u.available).length,
    donations_done: users.reduce((s, u) => s + (u.donations_count || 0), 0),
    centers: centersList.length,
    fulfilled_requests: reqs.filter((q) => q.status === 'fulfilled').length,
    governorates: GOVERNORATES.length,
  });
}

async function centers(env, url) {
  const gov = url.searchParams.get('gov');
  let list = await allCenters(env);
  if (gov) list = list.filter((c) => c.governorate === gov);
  list.sort((a, b) => String(a.governorate).localeCompare(String(b.governorate), 'ar'));
  return json({ centers: list });
}

async function listStories(env) {
  const list = await allStories(env);
  return json({ stories: list.slice(0, 60) });
}

async function createStory(env, request) {
  const { user, error } = await requireUser(env, request);
  if (error) return error;
  if (!sameOriginOk(request)) return err('bad origin', 403);
  const body = await request.json().catch(() => ({}));
  const text = String(body.body || '').trim();
  if (text.length < 10) return err('اكتب تجربتك في سطرين على الأقل');
  if (text.length > 1200) return err('القصة طويلة أوي');
  const createdAt = nowIso();
  const id = uid('story');
  await put(env, keys.story(createdAt, id), {
    id, user_id: user.id, name: user.name, blood_type: user.blood_type || null,
    governorate: user.governorate || null, body: text, source: 'user', approved: 1, created_at: createdAt,
  });
  return json({ ok: true, id });
}

async function leaderboard(env) {
  const users = await allUsers(env);
  const top = users.filter((u) => (u.donations_count || 0) > 0)
    .sort((a, b) => b.donations_count - a.donations_count).slice(0, 10)
    .map((u) => ({ name: maskName(u.name), blood_type: u.blood_type, governorate: u.governorate, donations_count: u.donations_count }));
  return json({ leaders: top });
}

/* ------------------------------------------------------------ auth */
async function register(env, request) {
  if (!sameOriginOk(request)) return err('bad origin', 403);
  if (!(await rateLimit(env, 'reg:' + clientIp(request), 15, 15))) return err('محاولات كتير، استنى شوية وجرب تاني', 429);
  const body = await request.json().catch(() => ({}));
  const name = String(body.name || '').trim();
  const phone = String(body.phone || '').replace(/\s|-/g, '');
  const password = String(body.password || '');
  const role = ['donor', 'patient', 'hospital'].includes(body.role) ? body.role : 'donor';

  if (name.length < 3) return err('اكتب اسمك كامل');
  if (!isEgyptPhone(phone)) return err('رقم الموبايل لازم يكون مصري صحيح (مثال 01012345678)');
  if (password.length < 6) return err('كلمة السر لازم ٦ حروف أو أكتر');
  if (role === 'donor' && !BLOOD_TYPES.includes(body.blood_type)) return err('اختار فصيلة الدم');
  if (!GOVERNORATES.includes(body.governorate)) return err('اختار المحافظة');
  if (role === 'hospital' && String(body.hospital_name || '').trim().length < 3) return err('اكتب اسم المستشفى');
  if (await get(env, keys.phone(phone))) return err('الرقم ده متسجل بالفعل، جرب تسجل دخول');

  const salt = randomToken(16);
  const id = uid('usr');
  const user = {
    id, phone, name,
    password_hash: await hashPassword(password, salt), salt, role,
    blood_type: role === 'hospital' ? null : (body.blood_type || null),
    governorate: body.governorate,
    city: String(body.city || '').trim() || null,
    lat: numOrNull(body.lat), lon: numOrNull(body.lon),
    available: 1, last_donation: body.last_donation || null,
    weight: numOrNull(body.weight), gender: body.gender || null,
    hospital_name: role === 'hospital' ? String(body.hospital_name).trim() : null,
    license_no: role === 'hospital' ? (String(body.license_no || '').trim() || null) : null,
    verified: 0, donations_count: 0, responses_count: 0, demo: 0,
    created_at: nowIso(),
  };
  await put(env, keys.user(id), user);
  await put(env, keys.phone(phone), id);

  const token = randomToken(32);
  const expires = new Date(Date.now() + 30 * 86400000).toISOString();
  await put(env, keys.session(token), { user_id: id, created_at: nowIso(), expires_at: expires });
  return json({ user: publicUser(user, { own: true }) }, 200, { 'set-cookie': sessionCookie(token) });
}

async function login(env, request) {
  if (!sameOriginOk(request)) return err('bad origin', 403);
  if (!(await rateLimit(env, 'login:' + clientIp(request), 25, 15))) return err('محاولات كتير، استنى شوية وجرب تاني', 429);
  const body = await request.json().catch(() => ({}));
  const phone = String(body.phone || '').replace(/\s|-/g, '');
  const password = String(body.password || '');
  const id = await get(env, keys.phone(phone));
  const user = id ? await get(env, keys.user(id)) : null;
  if (!user) return err('رقم الموبايل أو كلمة السر غلط', 401);
  const hash = await hashPassword(password, user.salt);
  if (hash !== user.password_hash) return err('رقم الموبايل أو كلمة السر غلط', 401);
  const token = randomToken(32);
  const expires = new Date(Date.now() + 30 * 86400000).toISOString();
  await put(env, keys.session(token), { user_id: user.id, created_at: nowIso(), expires_at: expires });
  return json({ user: publicUser(user, { own: true }) }, 200, { 'set-cookie': sessionCookie(token) });
}

async function logout(env, request) {
  const token = parseCookies(request)['nabd_session'];
  if (token) await del(env, keys.session(token));
  return json({ ok: true }, 200, { 'set-cookie': clearCookie() });
}

async function me(env, request) {
  const user = await currentUser(env, request);
  if (!user) return json({ user: null });
  const notes = await notificationsOf(env, user.id);
  const respKeys = await listKeys(env, `d:${user.id}:`);
  const allReqs = await allRequests(env);
  const history = [];
  for (const k of respKeys.slice(-30)) {
    const requestId = k.split(':')[2];
    const r = await get(env, keys.response(requestId, user.id));
    if (!r) continue;
    const q = allReqs.find((x) => x.id === requestId);
    if (q) history.push({ response_id: r.id, status: r.status, attended_at: r.attended_at, request_id: q.id, blood_type: q.blood_type, hospital_name: q.hospital_name, governorate: q.governorate, created_at: r.created_at });
  }
  history.sort((a, b) => (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0));
  return json({ user: publicUser(user, { own: true }), unread: notes.filter((n) => !n.seen).length, history });
}

async function updateMe(env, request) {
  const { user, error } = await requireUser(env, request);
  if (error) return error;
  if (!sameOriginOk(request)) return err('bad origin', 403);
  const body = await request.json().catch(() => ({}));
  const allow = ['name', 'blood_type', 'governorate', 'city', 'lat', 'lon', 'available', 'last_donation', 'weight', 'gender', 'hospital_name', 'license_no'];
  let touched = false;
  for (const key of allow) {
    if (!(key in body)) continue;
    let v = body[key];
    if (key === 'blood_type' && v !== null && !BLOOD_TYPES.includes(v)) return err('فصيلة غير معروفة');
    if (key === 'governorate' && v !== null && !GOVERNORATES.includes(v)) return err('محافظة غير معروفة');
    if (key === 'available') v = v ? 1 : 0;
    if (['lat', 'lon', 'weight'].includes(key)) v = numOrNull(v);
    if (typeof v === 'string') v = v.trim() || null;
    user[key] = v;
    touched = true;
  }
  if (!touched) return err('مفيش حاجة تتحدث');
  await put(env, keys.user(user.id), user);
  return json({ user: publicUser(user, { own: true }) });
}

/* ------------------------------------------------------------ requests */
async function listRequests(env, url) {
  const blood = url.searchParams.get('blood_type');
  const gov = url.searchParams.get('gov');
  const urgency = url.searchParams.get('urgency');
  const status = url.searchParams.get('status') || 'open';
  const limit = Math.min(Number(url.searchParams.get('limit') || 40), 100);

  const index = await getIndex(env);
  let list = (index.items || []).slice();
  if (status !== 'all') list = list.filter((q) => q.status === status);
  if (blood && BLOOD_TYPES.includes(blood)) list = list.filter((q) => q.blood_type === blood);
  if (gov && GOVERNORATES.includes(gov)) list = list.filter((q) => q.governorate === gov);
  if (urgency && URGENCY_WEIGHT[urgency]) list = list.filter((q) => q.urgency === urgency);
  list.sort((a, b) => (URGENCY_WEIGHT[b.urgency] || 0) - (URGENCY_WEIGHT[a.urgency] || 0) || (Date.parse(b.created_at) - Date.parse(a.created_at)));
  return json({ requests: list.slice(0, limit) });
}

async function createRequest(env, request) {
  const { user, error } = await requireUser(env, request);
  if (error) return error;
  if (!sameOriginOk(request)) return err('bad origin', 403);
  const body = await request.json().catch(() => ({}));
  if (!BLOOD_TYPES.includes(body.blood_type)) return err('اختار فصيلة الدم المطلوبة');
  if (!GOVERNORATES.includes(body.governorate)) return err('اختار المحافظة');
  const hospital = String(body.hospital_name || '').trim();
  if (hospital.length < 3) return err('اكتب اسم المستشفى أو المكان');
  const urgency = URGENCY_WEIGHT[body.urgency] ? body.urgency : 'urgent';
  const units = Math.min(Math.max(Number(body.units || 1), 1), 10);
  const createdAt = nowIso();
  const q = {
    id: uid('req'), user_id: user.id,
    patient_name: String(body.patient_name || '').trim() || null,
    blood_type: body.blood_type, units, urgency,
    governorate: body.governorate, city: String(body.city || '').trim() || null,
    hospital_name: hospital, lat: numOrNull(body.lat), lon: numOrNull(body.lon),
    needed_by: body.needed_by || null, notes: String(body.notes || '').trim() || null,
    contact_phone: String(body.contact_phone || user.phone || '').replace(/\s|-/g, '') || null,
    status: 'open', demo: 0, created_at: createdAt, fulfilled_at: null,
    accepted_count: 0, responses_count: 0,
  };
  q.responder_ids = [];
  await setRequest(env, q);
  await addToIndex(env, indexEntry(q, user));

  const users = await allUsers(env);
  const compatible = users.filter((u) => u.role === 'donor' && u.available && u.blood_type && canDonate(u.blood_type, q.blood_type));
  const sameGov = compatible.filter((u) => u.governorate === q.governorate);
  const targets = (sameGov.length ? sameGov : compatible).slice(0, 200);
  await Promise.all(targets.map((d) => notify(
    env, d.id, 'new_request',
    `طلب ${q.blood_type} ${URGENCY_LABEL[urgency]} في ${q.governorate}`,
    `${hospital} — محتاجين ${units} كيس`, '#/requests/' + q.id
  )));
  return json({ ok: true, id: q.id, notified: targets.length });
}

async function getRequest(env, request, id) {
  const user = await currentUser(env, request);
  const q = await getRequestById(env, id);
  if (!q) return err('الطلب مش موجود', 404);
  const owner = await get(env, keys.user(q.user_id));
  const isOwner = !!(user && user.id === q.user_id);
  const ids = q.responder_ids || [];
  const responses = (await Promise.all(ids.map((did) => get(env, keys.response(id, did))))).filter(Boolean);
  const donors = await usersById(env, responses.map((r) => r.donor_id));
  const mine = user ? responses.find((r) => r.donor_id === user.id) : null;

  const out = {
    ...requestView(q, owner),
    lat: q.lat, lon: q.lon, notes: q.notes || null, needed_by: q.needed_by || null,
    patient_name: isOwner ? q.patient_name : (q.patient_name ? maskName(q.patient_name) : null),
    is_owner: isOwner,
    fulfilled_at: q.fulfilled_at || null,
    my_response: mine ? { status: mine.status, confirm_code: mine.status === 'accepted' ? mine.confirm_code : null } : null,
    accepted: [],
    accepted_count: responses.filter((r) => r.status === 'accepted' || r.status === 'donated').length,
  };

  if (isOwner) {
    out.contact_phone = q.contact_phone || (owner && owner.phone);
    out.responses = responses.map((r) => {
      const d = donors[r.donor_id] || {};
      return {
        id: r.id, status: r.status, donor_id: r.donor_id,
        name: d.name || 'متبرع', phone: (r.status === 'accepted' || r.status === 'donated') ? d.phone : null,
        blood_type: d.blood_type, city: d.city, governorate: d.governorate,
        distance_km: haversineKm(q.lat, q.lon, d.lat, d.lon),
        donations_count: d.donations_count || 0, confirm_code: r.confirm_code,
        created_at: r.created_at, attended_at: r.attended_at, demo: !!d.demo,
      };
    }).sort((a, b) => (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0));
  } else {
    out.accepted = responses
      .filter((r) => r.status === 'accepted' || r.status === 'donated')
      .map((r) => ({ name: maskName((donors[r.donor_id] || {}).name || ''), blood_type: (donors[r.donor_id] || {}).blood_type, city: (donors[r.donor_id] || {}).city, status: r.status }));
    if (mine && mine.status === 'accepted') out.contact_phone = q.contact_phone || (owner && owner.phone);
  }
  return json({ request: out });
}

async function candidateDonors(env, request, id) {
  const { user, error } = await requireUser(env, request);
  if (error) return error;
  const q = await getRequestById(env, id);
  if (!q) return err('الطلب مش موجود', 404);
  if (q.user_id !== user.id && user.role !== 'admin') return err('البيانات دي لصاحب الطلب بس', 403);
  const users = await allUsers(env);
  const list = users
    .filter((d) => d.id !== q.user_id && d.blood_type && canDonate(d.blood_type, q.blood_type))
    .map((d) => {
      const km = haversineKm(q.lat, q.lon, d.lat, d.lon);
      const sameGov = d.governorate && d.governorate === q.governorate;
      const eligible = isEligible(d.last_donation);
      let score = 50;
      if (sameGov) score += 25;
      if (km !== null) score += Math.max(0, 25 - km / 6);
      score += Math.min(15, (d.donations_count || 0) * 5);
      if (!eligible) score -= 60;
      if (!d.available) score -= 40;
      return {
        id: d.id, name: maskName(d.name), blood_type: d.blood_type, city: d.city, governorate: d.governorate,
        distance_km: km, same_governorate: !!sameGov, donations_count: d.donations_count || 0,
        eligible, available: !!d.available, demo: !!d.demo, score: Math.round(score),
      };
    })
    .filter((d) => d.available && d.eligible && (d.same_governorate || (d.distance_km !== null && d.distance_km <= 200)))
    .sort((a, b) => b.score - a.score);
  return json({ donors: list.slice(0, 60) });
}

async function respond(env, request, id) {
  const { user, error } = await requireUser(env, request);
  if (error) return error;
  if (!sameOriginOk(request)) return err('bad origin', 403);
  const body = await request.json().catch(() => ({}));
  const action = body.action === 'decline' ? 'decline' : 'accept';
  const q = await getRequestById(env, id);
  if (!q) return err('الطلب مش موجود', 404);
  if (q.status !== 'open') return err('الطلب ده مقفول خلاص');
  if (q.user_id === user.id) return err('ده طلبك أنت، مينفعش تقبل نفسك');
  if (!user.blood_type) return err('حدّث فصيلة دمك في الملف الأول');
  if (!canDonate(user.blood_type, q.blood_type)) return err(`فصيلتك (${user.blood_type}) مش متوافقة مع ${q.blood_type}`);

  const existing = await get(env, keys.response(id, user.id));
  const now = nowIso();
  if (action === 'decline') {
    if (existing) {
      existing.status = 'declined';
      existing.responded_at = now;
      await put(env, keys.response(id, user.id), existing);
    }
    return json({ ok: true, status: 'declined' });
  }

  const code = String(Math.floor(100000 + Math.random() * 900000));
  const rec = existing || { id: uid('rsp'), request_id: id, donor_id: user.id, created_at: now };
  const wasAccepted = existing && existing.status === 'accepted';
  rec.status = 'accepted';
  rec.confirm_code = code;
  rec.responded_at = now;
  await put(env, keys.response(id, user.id), rec);
  await put(env, keys.donorIndex(user.id, id), { request_id: id, at: now });

  if (!wasAccepted) {
    q.accepted_count = (q.accepted_count || 0) + 1;
    q.responses_count = (q.responses_count || 0) + 1;
    q.responder_ids = [...new Set([...(q.responder_ids || []), user.id])];
    await setRequest(env, q);
    await patchIndex(env, id, { accepted_count: q.accepted_count, responses_count: q.responses_count });
    user.responses_count = (user.responses_count || 0) + 1;
    await put(env, keys.user(user.id), user);
    await notify(env, q.user_id, 'accepted', `متبرع قبل طلبك — ${q.blood_type}`,
      `${user.name} (${user.blood_type}) قبل التبرع لطلب ${q.hospital_name}. كود الحضور: ${code}`,
      '#/requests/' + id);
  }
  return json({ ok: true, status: 'accepted', confirm_code: code });
}

async function confirm(env, request, id) {
  const { user, error } = await requireUser(env, request);
  if (error) return error;
  if (!sameOriginOk(request)) return err('bad origin', 403);
  const body = await request.json().catch(() => ({}));
  const q = await getRequestById(env, id);
  if (!q) return err('الطلب مش موجود', 404);
  if (q.user_id !== user.id && user.role !== 'admin') return err('تأكيد الحضور لصاحب الطلب بس', 403);

  const responses = (await Promise.all((q.responder_ids || []).map((did) => get(env, keys.response(id, did))))).filter(Boolean);
  let resp = null;
  if (body.code) resp = responses.find((r) => String(r.confirm_code) === String(body.code).trim());
  else if (body.donor_id) resp = responses.find((r) => r.donor_id === body.donor_id);
  if (!resp) return err('الكود مش مطابق لأي متبرع في الطلب ده');
  if (resp.status === 'donated') return err('التبرع ده متسجل خلاص');

  const now = nowIso();
  resp.status = 'donated';
  resp.attended_at = now;
  await put(env, keys.response(id, resp.donor_id), resp);

  const donor = await get(env, keys.user(resp.donor_id));
  if (donor) {
    donor.donations_count = (donor.donations_count || 0) + 1;
    donor.last_donation = now.slice(0, 10);
    await put(env, keys.user(donor.id), donor);
  }
  const donated = responses.filter((r) => r.status === 'donated').length;
  const fulfilled = donated >= (q.units || 1);
  if (fulfilled) { q.status = 'fulfilled'; q.fulfilled_at = now; }
  await setRequest(env, q);
  await patchIndex(env, id, { status: q.status });
  await notify(env, resp.donor_id, 'donated', 'شكرًا! تبرعك اتسجل ❤️', `تبرعك في ${q.hospital_name} اتأكد. ربنا يبارك فيك.`, '#/me');
  return json({ ok: true, fulfilled, donations_done: donated, units: q.units });
}

async function closeRequest(env, request, id) {
  const { user, error } = await requireUser(env, request);
  if (error) return error;
  if (!sameOriginOk(request)) return err('bad origin', 403);
  const q = await getRequestById(env, id);
  if (!q) return err('الطلب مش موجود', 404);
  if (q.user_id !== user.id && user.role !== 'admin') return err('مش مسموح', 403);
  const body = await request.json().catch(() => ({}));
  q.status = body.status === 'fulfilled' ? 'fulfilled' : 'cancelled';
  q.fulfilled_at = q.status === 'fulfilled' ? nowIso() : null;
  await setRequest(env, q);
  await patchIndex(env, id, { status: q.status });
  return json({ ok: true, status: q.status });
}

async function feed(env, request) {
  const { user, error } = await requireUser(env, request);
  if (error) return error;
  if (!user.blood_type) return json({ requests: [], reason: 'no_blood_type' });
  const ok = recipientsFor(user.blood_type);
  const index = await getIndex(env);
  const list = (index.items || []).filter((q) => q.status === 'open' && ok.includes(q.blood_type));
  const items = list.map((q) => {
    const km = haversineKm(user.lat, user.lon, q.lat, q.lon);
    const sameGov = user.governorate && q.governorate === user.governorate;
    let score = (URGENCY_WEIGHT[q.urgency] || 1) * 20;
    if (sameGov) score += 30;
    if (km !== null) score += Math.max(0, 20 - km / 10);
    return { ...q, distance_km: km, same_governorate: !!sameGov, score: Math.round(score) };
  }).sort((a, b) => b.score - a.score);
  return json({ requests: items.slice(0, 50), eligible: isEligible(user.last_donation), days_left: eligibleIn(user.last_donation) });
}

/* ------------------------------------------------------------ notifications */
async function listNotifications(env, request) {
  const { user, error } = await requireUser(env, request);
  if (error) return error;
  const notes = await notificationsOf(env, user.id);
  return json({ notifications: notes.slice(0, 40) });
}

async function seenNotifications(env, request) {
  const { user, error } = await requireUser(env, request);
  if (error) return error;
  if (!sameOriginOk(request)) return err('bad origin', 403);
  const notes = await notificationsOf(env, user.id);
  await Promise.all(notes.filter((n) => !n.seen).map((n) => {
    n.seen = 1;
    return put(env, keys.notification(user.id, n.created_at, n.id), n);
  }));
  return json({ ok: true });
}

/* ------------------------------------------------------------ admin */
async function adminHospitals(env, request) {
  const { user, error } = await requireUser(env, request);
  if (error) return error;
  if (user.role !== 'admin') return err('الصفحة دي للإدارة بس', 403);
  const users = await allUsers(env);
  const list = users.filter((u) => u.role === 'hospital')
    .sort((a, b) => (a.verified ? 1 : 0) - (b.verified ? 1 : 0))
    .map((u) => ({ id: u.id, name: u.name, phone: u.phone, hospital_name: u.hospital_name, license_no: u.license_no, governorate: u.governorate, city: u.city, verified: u.verified, created_at: u.created_at }));
  return json({ hospitals: list });
}

async function verifyHospital(env, request, id) {
  const { user, error } = await requireUser(env, request);
  if (error) return error;
  if (user.role !== 'admin') return err('الصفحة دي للإدارة بس', 403);
  if (!sameOriginOk(request)) return err('bad origin', 403);
  const body = await request.json().catch(() => ({}));
  const target = await get(env, keys.user(id));
  if (!target) return err('الحساب مش موجود', 404);
  target.verified = body.verified === false ? 0 : 1;
  await put(env, keys.user(id), target);
  await notify(env, id, 'verified', target.verified ? 'حساب المستشفى اتوثّق ✅' : 'توثيق حساب المستشفى اتشال',
    target.verified ? 'طلبك بقى عليه علامة موثّق.' : 'راجع بياناتك مع الإدارة.', '#/me');
  return json({ ok: true, verified: !!target.verified });
}


/* ------------------------------------------------------------ admin gate + CRUD */
const ADMIN_SESSION_MS = 5 * 60 * 1000;
const ADMIN_DEVICE_MAX_AGE = 60 * 60 * 24 * 30; // 30 days
const ADMIN_GATE_DELAY_MS = 700;               // fixed slowdown on every password check
const ADMIN_FAIL_WINDOW_MS = 10 * 60 * 1000;   // window in which 5 wrong tries are counted
const ADMIN_LOCK_MS = 30 * 1000;               // short pause after 5 wrong tries

async function adminRecord(env) {
  return await get(env, 'admin:pass');
}

async function adminTokenOk(env, request) {
  const token = request.headers.get('x-admin-token') || '';
  if (!token) return false;
  const rec = await get(env, 'at:' + token);
  if (!rec) return false;
  return Date.parse(rec.expires_at) > Date.now();
}

async function requireAdmin(env, request) {
  if (!(await adminTokenOk(env, request))) return { error: err('الجلسة خلصت، اكتب الباسورد تاني', 401) };
  return { ok: true };
}

function adminDeviceCookie(token) {
  return `nabd_admin_device=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${ADMIN_DEVICE_MAX_AGE}`;
}

async function issueAdminDevice(env, request, userId) {
  const token = randomToken(32);
  await put(env, 'adev:' + token, {
    user_id: userId || null,
    created_at: nowIso(),
    ip: clientIp(request),
    ua: String(request.headers.get('user-agent') || '').slice(0, 160),
  });
  return token;
}

async function adminDeviceToken(env, request) {
  const token = parseCookies(request)['nabd_admin_device'] || '';
  if (!token) return '';
  const rec = await get(env, 'adev:' + token);
  return rec ? token : '';
}

async function logFailure(env, request, kind) {
  const at = nowIso();
  const ip = clientIp(request);
  await put(env, `adminlog:${Date.parse(at)}:${uid('log')}`, {
    at, ip, kind, ua: String(request.headers.get('user-agent') || '').slice(0, 120),
  });
}

async function recentFailures(env, limit = 25) {
  const names = await listKeys(env, 'adminlog:');
  const latest = names.sort().slice(-limit).reverse();
  const rows = await Promise.all(latest.map((n) => get(env, n)));
  return rows.filter(Boolean);
}

async function adminFailRate(env, request) {
  const key = 'adminfail:' + clientIp(request);
  const rec = await get(env, key);
  const now = Date.now();
  if (!rec) return { allowed: true, count: 0, wait: 0 };
  if (rec.lock_until && now < rec.lock_until) {
    return { allowed: false, count: rec.count || 0, wait: Math.max(1, Math.ceil((rec.lock_until - now) / 1000)) };
  }
  if (rec.lock_until && now >= rec.lock_until) {
    await put(env, key, { count: 0, first_at: now, lock_until: 0 });
    return { allowed: true, count: 0, wait: 0 };
  }
  if (now - (rec.first_at || 0) > ADMIN_FAIL_WINDOW_MS) {
    await put(env, key, { count: 0, first_at: now, lock_until: 0 });
    return { allowed: true, count: 0, wait: 0 };
  }
  return { allowed: true, count: rec.count || 0, wait: 0 };
}

async function bumpFailures(env, request) {
  const key = 'adminfail:' + clientIp(request);
  const rec = await get(env, key);
  const now = Date.now();
  const stale = !rec || (now - (rec.first_at || 0) > ADMIN_FAIL_WINDOW_MS) || (rec.lock_until && now >= rec.lock_until);
  const count = stale ? 1 : (rec.count || 0) + 1;
  const lock_until = count >= 5 ? now + ADMIN_LOCK_MS : 0;
  await put(env, key, { count, first_at: stale ? now : rec.first_at, lock_until });
  return count;
}

async function adminState(env, request) {
  const rec = await adminRecord(env);
  const failures = await listKeys(env, 'adminlog:');
  const me = await currentUser(env, request);
  const device = await adminDeviceToken(env, request);
  let token = '';
  let expires_at = '';
  if (rec && device) {
    // a device that signed in correctly before gets a fresh session without retyping
    token = randomToken(24);
    expires_at = new Date(Date.now() + ADMIN_SESSION_MS).toISOString();
    await put(env, 'at:' + token, { user_id: me ? me.id : null, expires_at });
  }
  return json({
    configured: !!rec,
    authed: !!(token || (await adminTokenOk(env, request))),
    token,
    expires_at,
    trusted_device: !!device,
    failures: failures.length,
    signed_in: !!me,
    is_admin: !!(me && me.role === 'admin'),
  });
}

async function adminSetup(env, request) {
  if (!sameOriginOk(request)) return err('bad origin', 403);
  const existing = await adminRecord(env);
  if (existing) return err('الباسورد متظبط بالفعل', 409);
  const user = await currentUser(env, request);
  if (!user) return err('سجّل دخول بحسابك الأول عشان تظبط باسورد الإدارة', 401);
  if (user.role !== 'admin') return err('إعداد اللوحة متاح لحساب الإدارة (المالك) بس', 403);
  const body = await request.json().catch(() => ({}));
  const pass = String(body.password || '');
  if (pass.length < 4) return err('الباسورد لازم ٤ خانات أو أكتر');
  if (pass.length > 200) return err('الباسورد طويل أوي');
  const salt = randomToken(16);
  const hash = await hashPassword(pass, salt);
  await put(env, 'admin:pass', { salt, hash, set_by: user.id, updated_at: nowIso() });
  const token = randomToken(24);
  const expires = new Date(Date.now() + ADMIN_SESSION_MS).toISOString();
  await put(env, 'at:' + token, { user_id: user.id, expires_at: expires });
  const device = await issueAdminDevice(env, request, user.id);
  return json({ ok: true, token, expires_at: expires }, 200, { 'set-cookie': adminDeviceCookie(device) });
}

async function adminGate(env, request) {
  if (!sameOriginOk(request)) return err('bad origin', 403);
  const rec = await adminRecord(env);
  if (!rec) return err('لسه مفيش باسورد إدارة متظبط', 409);
  const trusted = await adminDeviceToken(env, request);
  if (!trusted) {
    const limit = await adminFailRate(env, request);
    if (!limit.allowed) {
      await logFailure(env, request, 'rate_limited');
      return json({ error: `محاولات كتير — استنى ${limit.wait} ثانية وجرب تاني`, wait_seconds: limit.wait }, 429);
    }
  }
  await new Promise((resolve) => setTimeout(resolve, ADMIN_GATE_DELAY_MS));
  const body = await request.json().catch(() => ({}));
  const pass = String(body.password || '');
  const hash = await hashPassword(pass, rec.salt);
  if (hash !== rec.hash) {
    const count = await bumpFailures(env, request);
    await logFailure(env, request, 'wrong_password');
    const after = await adminFailRate(env, request);
    if (!after.allowed) {
      return json({ error: `الباسورد غلط ${count} مرات — استنى ${after.wait} ثانية`, wait_seconds: after.wait }, 429);
    }
    return err(`الباسورد غلط (محاولة ${count} من ٥)`, 401);
  }
  const user = await currentUser(env, request);
  const token = randomToken(24);
  const expires = new Date(Date.now() + ADMIN_SESSION_MS).toISOString();
  await put(env, 'at:' + token, { user_id: user ? user.id : null, expires_at: expires });
  await put(env, 'adminfail:' + clientIp(request), { count: 0, first_at: Date.now(), lock_until: 0 });
  const device = trusted || (await issueAdminDevice(env, request, user ? user.id : null));
  return json({ ok: true, token, expires_at: expires, ttl_seconds: ADMIN_SESSION_MS / 1000 }, 200, { 'set-cookie': adminDeviceCookie(device) });
}

async function adminPassword(env, request) {
  const gate = await requireAdmin(env, request);
  if (gate.error) return gate.error;
  if (!sameOriginOk(request)) return err('bad origin', 403);
  const rec = await adminRecord(env);
  if (!rec) return err('لسه مفيش باسورد', 409);
  const body = await request.json().catch(() => ({}));
  const oldPass = String(body.old_password || '');
  const newPass = String(body.new_password || '');
  if (newPass.length < 4) return err('الباسورد الجديد لازم ٤ خانات أو أكتر');
  await new Promise((resolve) => setTimeout(resolve, ADMIN_GATE_DELAY_MS));
  const hashOld = await hashPassword(oldPass, rec.salt);
  if (hashOld !== rec.hash) {
    await bumpFailures(env, request);
    await logFailure(env, request, 'wrong_password_change');
    return err('الباسورد القديم غلط', 401);
  }
  const salt = randomToken(16);
  await put(env, 'admin:pass', { salt, hash: await hashPassword(newPass, salt), updated_at: nowIso(), set_by: rec.set_by || null });
  return json({ ok: true });
}

function publicAdminUser(u) {
  return {
    id: u.id, name: u.name, phone: u.phone, role: u.role, blood_type: u.blood_type,
    governorate: u.governorate, city: u.city, verified: u.verified ? 1 : 0,
    available: u.available ? 1 : 0, donations_count: u.donations_count || 0,
    demo: u.demo ? 1 : 0, created_at: u.created_at,
  };
}

async function adminData(env, request) {
  const gate = await requireAdmin(env, request);
  if (gate.error) return gate.error;
  const [users, requests, centers, stories] = await Promise.all([allUsers(env), allRequests(env), allCenters(env), allStories(env)]);
  const notifications = [];
  for (const u of users.slice(0, 60)) {
    const notes = await notificationsOf(env, u.id);
    notes.slice(0, 6).forEach((n) => notifications.push({ ...n, user_name: u.name }));
  }
  notifications.sort((a, b) => (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0));
  const failures = await listKeys(env, 'adminlog:');
  return json({
    users: users.map(publicAdminUser),
    donors: users.filter((u) => u.role === 'donor').map(publicAdminUser),
    requests: requests.map((q) => ({
      id: q.id, user_id: q.user_id, hospital_name: q.hospital_name, blood_type: q.blood_type,
      units: q.units, urgency: q.urgency, governorate: q.governorate, city: q.city,
      status: q.status, notes: q.notes, demo: q.demo ? 1 : 0, created_at: q.created_at,
    })),
    centers: centers.map((c) => ({ id: c.id, name: c.name, governorate: c.governorate, city: c.city, address: c.address, hours: c.hours })),
    stories: stories.map((x) => ({ id: x.id, name: x.name, body: x.body, approved: x.approved, created_at: x.created_at })),
    notifications: notifications.slice(0, 80),
    failure_count: failures.length,
    security: (await recentFailures(env, 25)).map((f) => ({ at: f.at, ip: f.ip, kind: f.kind, ua: f.ua || '' })),
  });
}

const ADMIN_FIELDS = {
  requests: ['hospital_name', 'blood_type', 'units', 'urgency', 'governorate', 'city', 'status', 'notes', 'patient_name'],
  users: ['name', 'phone', 'role', 'blood_type', 'governorate', 'city', 'verified', 'available', 'hospital_name', 'license_no'],
  centers: ['name', 'governorate', 'city', 'address', 'hours'],
  stories: ['name', 'body', 'approved'],
  notifications: ['title', 'body'],
};

async function adminUpdate(env, request) {
  const gate = await requireAdmin(env, request);
  if (gate.error) return gate.error;
  if (!sameOriginOk(request)) return err('bad origin', 403);
  const body = await request.json().catch(() => ({}));
  const type = String(body.type || '');
  const id = String(body.id || '');
  const fields = body.fields || {};
  const allow = ADMIN_FIELDS[type];
  if (!allow) return err('نوع غير معروف', 400);
  if (!id) return err('مفيش معرّف', 400);

  if (type === 'requests') {
    const q = await getRequestById(env, id);
    if (!q) return err('الطلب مش موجود', 404);
    for (const k of allow) if (k in fields) q[k] = k === 'units' ? Math.min(Math.max(Number(fields[k]) || 1, 1), 20) : fields[k];
    await setRequest(env, q);
    await patchIndex(env, id, { hospital_name: q.hospital_name, blood_type: q.blood_type, units: q.units, urgency: q.urgency, governorate: q.governorate, city: q.city, status: q.status });
    return json({ ok: true, item: q });
  }

  if (type === 'users') {
    const u = await get(env, keys.user(id));
    if (!u) return err('المستخدم مش موجود', 404);
    const oldPhone = u.phone;
    for (const k of allow) if (k in fields) u[k] = fields[k];
    if (u.phone !== oldPhone) {
      await del(env, keys.phone(oldPhone));
      await put(env, keys.phone(u.phone), u.id);
    }
    await put(env, keys.user(id), u);
    return json({ ok: true, item: publicAdminUser(u) });
  }

  if (type === 'centers') {
    const c = await get(env, keys.center(id));
    if (!c) return err('المركز مش موجود', 404);
    for (const k of allow) if (k in fields) c[k] = fields[k];
    await put(env, keys.center(id), c);
    return json({ ok: true, item: c });
  }

  if (type === 'stories') {
    const names = await listKeys(env, 'y:');
    let found = null;
    for (const n of names) {
      const st = await get(env, n);
      if (st && st.id === id) { found = { key: n, story: st }; break; }
    }
    if (!found) return err('القصة مش موجودة', 404);
    for (const k of allow) if (k in fields) found.story[k] = fields[k];
    await put(env, found.key, found.story);
    return json({ ok: true, item: found.story });
  }

  if (type === 'notifications') {
    const users = await allUsers(env);
    for (const u of users) {
      const notes = await notificationsOf(env, u.id);
      const n = notes.find((x) => x.id === id);
      if (n) {
        for (const k of allow) if (k in fields) n[k] = fields[k];
        await put(env, keys.notification(u.id, n.created_at, n.id), n);
        return json({ ok: true, item: n });
      }
    }
    return err('الإشعار مش موجود', 404);
  }

  return err('نوع غير معروف', 400);
}

async function adminDelete(env, request) {
  const gate = await requireAdmin(env, request);
  if (gate.error) return gate.error;
  if (!sameOriginOk(request)) return err('bad origin', 403);
  const body = await request.json().catch(() => ({}));
  const type = String(body.type || '');
  const id = String(body.id || '');
  if (!type || !id) return err('ناقص بيانات', 400);

  if (type === 'requests') {
    const q = await getRequestById(env, id);
    if (!q) return err('الطلب مش موجود', 404);
    for (const did of q.responder_ids || []) {
      await del(env, keys.response(id, did));
      await del(env, keys.donorIndex(did, id));
    }
    await del(env, keys.request(q.created_at, id));
    await del(env, keys.requestById(id));
    const index = await getIndex(env);
    index.items = (index.items || []).filter((x) => x.id !== id);
    await putIndex(env, index);
    return json({ ok: true, deleted: id });
  }

  if (type === 'users' || type === 'donors') {
    const u = await get(env, keys.user(id));
    if (!u) return err('المستخدم مش موجود', 404);
    const index = await getIndex(env);
    const mine = (index.items || []).filter((q) => q.user_id === id);
    for (const q of mine) {
      for (const did of (await getRequestById(env, q.id) || {}).responder_ids || []) {
        await del(env, keys.response(q.id, did));
        await del(env, keys.donorIndex(did, q.id));
      }
      await del(env, keys.request(q.created_at, q.id));
      await del(env, keys.requestById(q.id));
    }
    index.items = (index.items || []).filter((q) => q.user_id !== id);
    await putIndex(env, index);
    const notes = await listKeys(env, `n:${id}:`);
    for (const k of notes) await del(env, k);
    const resp = await listKeys(env, `d:${id}:`);
    for (const k of resp) await del(env, k);
    await del(env, keys.phone(u.phone));
    await del(env, keys.user(id));
    return json({ ok: true, deleted: id, requests: mine.length });
  }

  if (type === 'centers') {
    await del(env, keys.center(id));
    return json({ ok: true, deleted: id });
  }

  if (type === 'stories') {
    const names = await listKeys(env, 'y:');
    for (const n of names) {
      const st = await get(env, n);
      if (st && st.id === id) { await del(env, n); return json({ ok: true, deleted: id }); }
    }
    return err('القصة مش موجودة', 404);
  }

  if (type === 'notifications') {
    const users = await allUsers(env);
    for (const u of users) {
      const notes = await notificationsOf(env, u.id);
      const n = notes.find((x) => x.id === id);
      if (n) {
        await del(env, keys.notification(u.id, n.created_at, n.id));
        return json({ ok: true, deleted: id });
      }
    }
    return err('الإشعار مش موجود', 404);
  }

  return err('نوع غير معروف', 400);
}
