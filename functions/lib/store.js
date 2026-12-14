// Tiny document store on Workers KV (env.DB binding).
// Keys are ordered by time inside the key name so list() returns them in order.

export async function put(env, key, value) {
  await env.DB.put(key, JSON.stringify(value));
}

export async function get(env, key) {
  const raw = await env.DB.get(key);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch (e) { return null; }
}

export async function del(env, key) {
  await env.DB.delete(key);
}

export async function listKeys(env, prefix, maxPages = 5) {
  const names = [];
  let cursor = null;
  for (let i = 0; i < maxPages; i += 1) {
    const res = await env.DB.list({ prefix, cursor, limit: 1000 });
    (res.keys || []).forEach((k) => names.push(k.name));
    if (res.list_complete) break;
    cursor = res.cursor;
    if (!cursor) break;
  }
  return names;
}

export async function getAll(env, keys) {
  const rows = await Promise.all(keys.map((k) => get(env, k)));
  return rows.filter(Boolean);
}

export const keys = {
  user: (id) => `u:${id}`,
  phone: (phone) => `p:${phone}`,
  session: (token) => `s:${token}`,
  request: (createdAt, id) => `q:${Date.parse(createdAt) || Date.now()}:${id}`,
  requestById: (id) => `qid:${id}`,
  response: (requestId, donorId) => `r:${requestId}:${donorId}`,
  donorIndex: (donorId, requestId) => `d:${donorId}:${requestId}`,
  notification: (userId, createdAt, id) => `n:${userId}:${Date.parse(createdAt) || Date.now()}:${id}`,
  story: (createdAt, id) => `y:${Date.parse(createdAt) || Date.now()}:${id}`,
  center: (id) => `c:${id}`,
  attempt: (k) => `a:${k}`,
};

// list helpers -------------------------------------------------------------
export async function allUsers(env) {
  const names = await listKeys(env, 'u:');
  return getAll(env, names);
}

export async function allRequests(env) {
  const names = await listKeys(env, 'q:');
  const rows = await getAll(env, names);
  return rows.sort((a, b) => (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0));
}

export async function responsesOf(env, requestId) {
  const names = await listKeys(env, `r:${requestId}:`);
  return getAll(env, names);
}

export async function notificationsOf(env, userId) {
  const names = await listKeys(env, `n:${userId}:`);
  const rows = await getAll(env, names);
  return rows.sort((a, b) => (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0));
}

export async function allStories(env) {
  const names = await listKeys(env, 'y:');
  const rows = await getAll(env, names);
  return rows.sort((a, b) => (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0));
}

export async function allCenters(env) {
  const names = await listKeys(env, 'c:');
  return getAll(env, names);
}

export async function setRequest(env, req) {
  // two keys: one time-ordered for listings, one direct for reads right after a write
  await Promise.all([
    put(env, keys.request(req.created_at, req.id), req),
    put(env, keys.requestById(req.id), req),
  ]);
}

export async function getRequestById(env, id) {
  return await get(env, keys.requestById(id));
}

// ---------------------------------------------------------------- request index
// One document listing the newest requests, so the list/feed reads a single key
// instead of depending on a KV list (which lags behind recent writes).
export async function getIndex(env) {
  return (await get(env, 'idx:requests')) || { items: [] };
}

export async function putIndex(env, index) {
  index.items = (index.items || []).slice(0, 300);
  await put(env, 'idx:requests', index);
}

export async function addToIndex(env, entry) {
  const index = await getIndex(env);
  index.items = [entry, ...(index.items || []).filter((x) => x.id !== entry.id)];
  await putIndex(env, index);
}

export async function patchIndex(env, id, patch) {
  const index = await getIndex(env);
  const item = (index.items || []).find((x) => x.id === id);
  if (!item) return;
  Object.assign(item, patch);
  await putIndex(env, index);
}
