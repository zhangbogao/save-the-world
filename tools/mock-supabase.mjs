/* ============================================================
   SOS团 · 本地模拟 Supabase（仅用于自检，勿部署）
   模拟 PostgREST + Auth 的最小行为与 RLS 语义：
     anon        → 只能 insert(pending)、只能读 approved
     登录管理员 → 可读全部、可改 status
   端口：9999，管理员：admin@sos.test / sos-test-pass
   ============================================================ */
import http from 'node:http';
import crypto from 'node:crypto';

const PORT = Number(process.env.MOCK_PORT || 9999);
const ANON_KEY = 'mock-anon-key-0123456789abcdef0123456789abcdef';
const ADMIN = { email: 'admin@sos.test', password: 'sos-test-pass' };
const IDENTITIES = ['普通人类', '外星人', '未来人', '超能力者', '异世界人'];

let applications = [];
let tokens = new Map(); // token -> email

const uuid = () => crypto.randomUUID();
const now = () => new Date().toISOString();

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
}

function send(res, status, body, headers = {}) {
  cors(res);
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  res.end(body === undefined ? '' : JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch { resolve({}); }
    });
  });
}

function bearer(req) {
  const h = req.headers.authorization || '';
  return h.startsWith('Bearer ') ? h.slice(7) : '';
}

function isAdmin(req) {
  const t = bearer(req);
  return tokens.has(t);
}

function parseFilters(url) {
  const f = {};
  for (const [k, v] of url.searchParams) f[k] = v;
  return f;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const path = url.pathname;

  if (req.method === 'OPTIONS') { cors(res); res.writeHead(204); return res.end(); }

  /* ---------- Auth ---------- */
  if (path === '/auth/v1/token') {
    const body = await readBody(req);
    const grant = url.searchParams.get('grant_type');

    if (grant === 'password') {
      if (body.email !== ADMIN.email || body.password !== ADMIN.password) {
        return send(res, 400, { error: 'invalid_grant', error_description: '邮箱或密码不正确' });
      }
      const access = 'admin-access-' + uuid();
      tokens.set(access, ADMIN.email);
      return send(res, 200, {
        access_token: access,
        refresh_token: 'refresh-' + uuid(),
        expires_in: 3600,
        token_type: 'bearer',
        user: { id: uuid(), email: ADMIN.email }
      });
    }

    if (grant === 'refresh_token') {
      if (!String(body.refresh_token || '').startsWith('refresh-')) {
        return send(res, 400, { error: 'invalid_grant', error_description: 'refresh token 无效' });
      }
      const access = 'admin-access-' + uuid();
      tokens.set(access, ADMIN.email);
      return send(res, 200, {
        access_token: access,
        refresh_token: 'refresh-' + uuid(),
        expires_in: 3600,
        token_type: 'bearer',
        user: { id: uuid(), email: ADMIN.email }
      });
    }

    return send(res, 400, { error: 'unsupported_grant_type' });
  }

  if (path === '/auth/v1/logout') {
    const t = bearer(req);
    tokens.delete(t);
    return send(res, 204);
  }

  /* ---------- PostgREST ---------- */
  if (path === '/rest/v1/applications') {
    const admin = isAdmin(req);
    const anon = bearer(req) === ANON_KEY;

    if (!admin && !anon) {
      return send(res, 401, { message: 'JWT 无效或缺失' });
    }

    if (req.method === 'GET') {
      const f = parseFilters(url);
      let rows = applications.slice();
      if (!admin) rows = rows.filter((r) => r.status === 'approved');

      if (f.status && f.status.startsWith('eq.')) {
        const want = f.status.slice(3);
        rows = rows.filter((r) => r.status === want);
      }

      const limit = f.limit ? Number(f.limit) : 100;
      rows = rows
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
        .slice(0, limit)
        .map((r) => {
          const out = { ...r };
          if (!admin) delete out.status;
          return out;
        });
      return send(res, 200, rows);
    }

    if (req.method === 'POST') {
      if (admin) return send(res, 403, { message: '管理员请勿重复提交' });
      const body = await readBody(req);
      const name = String(body.name || '').trim();
      if (name.length < 1 || name.length > 20) {
        return send(res, 400, { message: '名字长度必须为 1-20 字' });
      }
      if (body.status && body.status !== 'pending') {
        return send(res, 403, { message: 'new row violates row-level security policy' });
      }
      if (!IDENTITIES.includes(body.identity)) {
        return send(res, 400, { message: '身份取值非法' });
      }
      const row = {
        id: uuid(),
        name,
        identity: body.identity,
        reason: body.reason ? String(body.reason).slice(0, 120) : null,
        status: 'pending',
        created_at: now(),
        reviewed_at: null
      };
      applications.push(row);
      const wantsBody = String(req.headers.prefer || '').includes('return=representation');
      return send(res, 201, wantsBody ? [row] : undefined);
    }
  }

  /* ---------- PATCH /rest/v1/applications?id=eq.x ---------- */
  if (req.method === 'PATCH' && path === '/rest/v1/applications') {
    if (!isAdmin(req)) return send(res, 403, { message: '没有权限修改申请' });
    const f = parseFilters(url);
    const id = (f.id || '').replace(/^eq\./, '');
    const body = await readBody(req);
    if (!['approved', 'rejected', 'pending'].includes(body.status)) {
      return send(res, 400, { message: 'status 取值非法' });
    }
    const row = applications.find((r) => r.id === id);
    if (!row) return send(res, 404, { message: '申请不存在' });
    row.status = body.status;
    row.reviewed_at = now();
    return send(res, 200, [row]);
  }

  return send(res, 404, { message: 'mock: 未实现的路径 ' + req.method + ' ' + path });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`mock-supabase listening on http://127.0.0.1:${PORT}`);
  console.log(`anon key: ${ANON_KEY}`);
  console.log(`admin: ${ADMIN.email} / ${ADMIN.password}`);
});