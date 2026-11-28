/* ============================================================
   SOS团 · 真实 Supabase 后端冒烟测试（不经过浏览器）
   验证 RLS：anon 只能写 pending、只能读 approved；管理员可读写
   用法：node tools/smoke-supabase.mjs
   ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const prov = JSON.parse(fs.readFileSync(path.join(ROOT, 'supabase', 'provision.json'), 'utf8'));
const SB = prov.projectUrl;
const ANON = prov.anonKey;
const EMAIL = prov.adminEmail;
const PASS = prov.adminPassword;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, d) => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d !== undefined ? '  → ' + d : ''}`); };

const H = (tok, extra = {}) => ({
  apikey: ANON,
  Authorization: 'Bearer ' + (tok || ANON),
  'Content-Type': 'application/json',
  ...extra
});

async function rest(p, { method = 'GET', tok, body, prefer } = {}) {
  const res = await fetch(`${SB}/rest/v1/${p}`, {
    method,
    headers: H(tok, prefer ? { Prefer: prefer } : {}),
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { ok: res.ok, status: res.status, data };
}

const NAME = '冒烟测试' + Math.random().toString(36).slice(2, 5);

const anonInsert = await rest('applications', {
  method: 'POST',
  body: { name: NAME, identity: '超能力者', reason: 'RLS 冒烟测试', status: 'pending' }
});
check('anon 可提交申请', anonInsert.ok, 'HTTP ' + anonInsert.status + (anonInsert.ok ? '' : ' ' + JSON.stringify(anonInsert.data)));

const evil = await rest('applications', {
  method: 'POST',
  body: { name: '越权' + NAME, identity: '未来人', reason: 'try approve self', status: 'approved' }
});
check('anon 不能自封 approved（策略拦截）', !evil.ok, 'HTTP ' + evil.status);

const anonRead = await rest('applications?select=name,status&name=eq.' + encodeURIComponent(NAME));
check('anon 读不到未通过的申请', Array.isArray(anonRead.data) && anonRead.data.length === 0, JSON.stringify(anonRead.data));

const login = await fetch(`${SB}/auth/v1/token?grant_type=password`, {
  method: 'POST',
  headers: { apikey: ANON, 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: EMAIL, password: PASS })
});
const auth = await login.json();
check('管理员密码登录成功', login.ok && !!auth.access_token, login.ok ? EMAIL : JSON.stringify(auth).slice(0, 120));

const token = auth.access_token;
const adminRead = await rest('applications?select=id,name,status&name=eq.' + encodeURIComponent(NAME), { tok: token });
check('管理员能读到该申请', Array.isArray(adminRead.data) && adminRead.data.length === 1, JSON.stringify(adminRead.data));
const rowId = adminRead.data?.[0]?.id;

const patch = await rest('applications?id=eq.' + rowId, {
  method: 'PATCH', tok: token, body: { status: 'approved' }, prefer: 'return=representation'
});
check('管理员审批通过', patch.ok && Array.isArray(patch.data) && patch.data[0]?.status === 'approved', 'HTTP ' + patch.status);

const anonRead2 = await rest('applications?select=name,status&name=eq.' + encodeURIComponent(NAME));
check('通过后 anon 能读到', Array.isArray(anonRead2.data) && anonRead2.data.length === 1, JSON.stringify(anonRead2.data));

const anonPatch = await rest('applications?id=eq.' + rowId, { method: 'PATCH', body: { status: 'rejected' } });
check('anon 不能修改状态', !anonPatch.ok, 'HTTP ' + anonPatch.status);

const del = await rest('applications?id=eq.' + rowId, { method: 'DELETE', tok: token });
check('管理员可删除', del.ok, 'HTTP ' + del.status);
const gone = await rest('applications?select=id&id=eq.' + rowId, { tok: token });
check('测试数据已清理', Array.isArray(gone.data) && gone.data.length === 0);

console.log(`\n${pass}/${pass + fail} 通过`);
process.exit(fail ? 1 : 0);