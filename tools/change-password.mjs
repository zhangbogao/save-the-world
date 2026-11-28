/* ============================================================
   修改管理员登录密码
   用法：node tools/change-password.mjs <旧密码> <新密码>
   原理：用 anon key + 邮箱密码登录拿到本人会话，
         再 PUT /auth/v1/user 改密码（不需要 PAT / service_role）
   ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const prov = JSON.parse(fs.readFileSync(path.join(ROOT, 'supabase', 'provision.json'), 'utf8'));
const SB = prov.projectUrl, ANON = prov.anonKey, EMAIL = prov.adminEmail;

const [, , oldPass, newPass] = process.argv;
if (!oldPass || !newPass) {
  console.error('用法: node tools/change-password.mjs <旧密码> <新密码>');
  process.exit(2);
}
if (newPass.length < 6) {
  console.error('✗ 新密码至少 6 位');
  process.exit(2);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function withRetry(fn, label, attempts = 6) {
  for (let i = 1; i <= attempts; i++) {
    try { return await fn(); } catch (e) {
      if (i === attempts) throw e;
      console.log(`  ↻ ${label} 重试 ${i}/${attempts - 1}: ${String(e.message).slice(0, 70)}`);
      await sleep(1500 * i);
    }
  }
}

/* 1. 用旧密码登录 */
console.log(`· 以 ${EMAIL} 登录…`);
const auth = await withRetry(async () => {
  const r = await fetch(`${SB}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: ANON, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: EMAIL, password: oldPass })
  });
  const d = await r.json();
  if (!r.ok) throw new Error(d.error_description || d.msg || ('HTTP ' + r.status));
  return d;
}, '登录');
console.log('  登录成功');

/* 2. 改密码 */
console.log('· 更新密码…');
await withRetry(async () => {
  const r = await fetch(`${SB}/auth/v1/user`, {
    method: 'PUT',
    headers: {
      apikey: ANON,
      Authorization: 'Bearer ' + auth.access_token,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ password: newPass })
  });
  const t = await r.text();
  if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + t.slice(0, 160));
}, '改密码');
console.log('  已提交');

/* 3. 用新密码验证 */
console.log('· 用新密码验证…');
await sleep(1200);
const verify = await withRetry(async () => {
  const r = await fetch(`${SB}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: ANON, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: EMAIL, password: newPass })
  });
  const d = await r.json();
  if (!r.ok) throw new Error(d.error_description || d.msg || ('HTTP ' + r.status));
  return d;
}, '验证');
console.log('  ✓ 新密码可以登录');

if (!verify.access_token) {
  console.error('✗ 验证失败');
  process.exit(1);
}

/* 4. 同步本地记录 */
prov.adminPassword = newPass;
prov.passwordChangedAt = new Date().toISOString();
fs.writeFileSync(path.join(ROOT, 'supabase', 'provision.json'), JSON.stringify(prov, null, 2), 'utf8');
console.log('\n✓ 完成');
console.log(`  邮箱: ${EMAIL}`);
console.log(`  新密码: ${newPass}`);
console.log('  本地 provision.json 已同步');