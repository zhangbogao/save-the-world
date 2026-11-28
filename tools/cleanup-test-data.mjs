/* 清理误留的测试团员数据（只删除名字含「测试团员」的行） */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const prov = JSON.parse(fs.readFileSync(path.join(ROOT, 'supabase', 'provision.json'), 'utf8'));
const SB = prov.projectUrl, ANON = prov.anonKey;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function withRetry(fn, label, attempts = 6) {
  for (let i = 1; i <= attempts; i++) {
    try { return await fn(); } catch (e) {
      if (i === attempts) throw e;
      console.log(`  ↻ ${label} 重试 ${i}/${attempts - 1}: ${e.message.slice(0, 60)}`);
      await sleep(1500 * i);
    }
  }
}

const H = (tok) => ({ apikey: ANON, Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' });

const auth = await withRetry(async () => {
  const r = await fetch(`${SB}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: prov.adminEmail, password: prov.adminPassword })
  });
  const d = await r.json();
  if (!r.ok) throw new Error(d.error_description || d.msg || r.status);
  return d;
}, '管理员登录');
const token = auth.access_token;
console.log('已登录');

const list = await withRetry(async () => {
  const r = await fetch(`${SB}/rest/v1/applications?select=id,name,status&name=like.*测试团员*`, { headers: H(token) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}, '查询测试数据');
console.log(`找到 ${list.length} 条测试数据：`, list.map((x) => `${x.name}(${x.status})`).join(', ') || '无');

for (const row of list) {
  await withRetry(async () => {
    const r = await fetch(`${SB}/rest/v1/applications?id=eq.${row.id}`, { method: 'DELETE', headers: H(token) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
  }, `删除 ${row.name}`);
  console.log(`  已删除 ${row.name}`);
}

const after = await withRetry(async () => {
  const r = await fetch(`${SB}/rest/v1/applications?select=id,name,status`, { headers: H(token) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}, '复核');
console.log(`\n剩余记录 ${after.length} 条：`);
for (const x of after) console.log(`  ${x.name}  ${x.status}`);