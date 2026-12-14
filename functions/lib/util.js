// NABD shared helpers for Cloudflare Pages Functions
export function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...extra,
    },
  });
}

export function err(message, status = 400) {
  return json({ error: message }, status);
}

export function uid(prefix) {
  const rnd = crypto.randomUUID().replace(/-/g, '');
  return prefix + '_' + rnd.slice(0, 22);
}

export function nowIso() {
  return new Date().toISOString();
}

const enc = new TextEncoder();

export async function hashPassword(password, salt) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: enc.encode(salt), iterations: 100000, hash: 'SHA-256' },
    key,
    256
  );
  return btoa(String.fromCharCode(...new Uint8Array(bits)));
}

export function randomToken(bytes = 32) {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return [...a].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function parseCookies(request) {
  const header = request.headers.get('cookie') || '';
  const out = {};
  header.split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  });
  return out;
}

export function sessionCookie(token, maxAge = 60 * 60 * 24 * 30) {
  return `nabd_session=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

export function clearCookie() {
  return 'nabd_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0';
}

export async function getSessionUser(env, request) {
  const token = parseCookies(request)['nabd_session'];
  if (!token) return null;
  const row = await env.DB.prepare(
    'SELECT u.*, s.expires_at AS session_expires FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?'
  )
    .bind(token)
    .first();
  if (!row) return null;
  if (new Date(row.session_expires).getTime() < Date.now()) return null;
  return row;
}

export function publicUser(u, opts = {}) {
  if (!u) return null;
  const out = {
    id: u.id,
    name: u.name,
    role: u.role,
    blood_type: u.blood_type,
    governorate: u.governorate,
    city: u.city,
    lat: u.lat,
    lon: u.lon,
    available: !!u.available,
    last_donation: u.last_donation,
    donations_count: u.donations_count,
    responses_count: u.responses_count,
    hospital_name: u.hospital_name,
    verified: !!u.verified,
    created_at: u.created_at,
  };
  if (opts.own) {
    out.phone = u.phone;
    out.weight = u.weight;
    out.gender = u.gender;
    out.license_no = u.license_no;
  }
  return out;
}

export const BLOOD_TYPES = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

// recipient type -> donor types that can give to that recipient
export const DONORS_FOR = {
  'O-': ['O-'],
  'O+': ['O-', 'O+'],
  'A-': ['A-', 'O-'],
  'A+': ['A-', 'A+', 'O-', 'O+'],
  'B-': ['B-', 'O-'],
  'B+': ['B-', 'B+', 'O-', 'O+'],
  'AB-': ['AB-', 'A-', 'B-', 'O-'],
  'AB+': ['AB+', 'AB-', 'A+', 'A-', 'B+', 'B-', 'O+', 'O-'],
};

export function canDonate(donorType, recipientType) {
  return (DONORS_FOR[recipientType] || []).includes(donorType);
}

// recipient types a given donor can help
export function recipientsFor(donorType) {
  return BLOOD_TYPES.filter((t) => canDonate(donorType, t));
}

export function haversineKm(lat1, lon1, lat2, lon2) {
  if ([lat1, lon1, lat2, lon2].some((v) => v === null || v === undefined || Number.isNaN(Number(v)))) return null;
  const R = 6371;
  const toRad = (d) => (Number(d) * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(a)) * 10) / 10;
}

export function daysSince(dateStr) {
  if (!dateStr) return null;
  const t = new Date(dateStr).getTime();
  if (Number.isNaN(t)) return null;
  return Math.floor((Date.now() - t) / 86400000);
}

export function isEligible(lastDonation) {
  const d = daysSince(lastDonation);
  if (d === null) return true;
  return d >= 90;
}

export function eligibleIn(lastDonation) {
  const d = daysSince(lastDonation);
  if (d === null || d >= 90) return 0;
  return 90 - d;
}

export const GOVERNORATES = [
  'القاهرة', 'الجيزة', 'الإسكندرية', 'الدقهلية', 'البحر الأحمر', 'البحيرة', 'الفيوم',
  'الغربية', 'الإسماعيلية', 'المنوفية', 'المنيا', 'القليوبية', 'الوادي الجديد',
  'السويس', 'أسوان', 'أسيوط', 'بني سويف', 'بورسعيد', 'دمياط', 'الشرقية',
  'جنوب سيناء', 'كفر الشيخ', 'مطروح', 'الأقصر', 'قنا', 'شمال سيناء', 'سوهاج',
];

export function isEgyptPhone(phone) {
  return /^01[0125][0-9]{8}$/.test(String(phone || '').replace(/\s|-/g, ''));
}

export async function rateLimit(env, key, limit, windowMinutes) {
  const now = Date.now();
  const row = await env.DB.prepare('SELECT key, count, first_at FROM attempts WHERE key = ?').bind(key).first();
  if (!row) {
    await env.DB.prepare('INSERT INTO attempts (key, count, first_at) VALUES (?, 1, ?)').bind(key, new Date(now).toISOString()).run();
    return true;
  }
  const ageMin = (now - new Date(row.first_at).getTime()) / 60000;
  if (ageMin > windowMinutes) {
    await env.DB.prepare('UPDATE attempts SET count = 1, first_at = ? WHERE key = ?').bind(new Date(now).toISOString(), key).run();
    return true;
  }
  if (row.count >= limit) return false;
  await env.DB.prepare('UPDATE attempts SET count = count + 1 WHERE key = ?').bind(key).run();
  return true;
}

export function clientIp(request) {
  return request.headers.get('cf-connecting-ip') || 'unknown';
}

export function timeAgo(dateStr) {
  return dateStr;
}
