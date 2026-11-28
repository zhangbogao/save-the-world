/* ============================================================
   SOS团 · Supabase 一键开通（Management API）
   前置：把 Personal Access Token 写到 supabase/pat.txt（单行 sbp_...）

   用法：
     node tools/provision-supabase.mjs --check
     node tools/provision-supabase.mjs --email zxu44539@gmail.com

   行为：
     1. 复用已有项目（可用 SOS_PROJECT_REF 指定），没有则新建 sos-site
     2. 执行 supabase/schema.sql + 写入管理员邮箱
     3. 读取 anon / service_role key
     4. 创建管理员账号（邮箱+密码，随机强密码）
     5. 结果写入 supabase/provision.json（gitignore）

   注意：token 权限等同账号所有权，用完请到
         https://supabase.com/dashboard/account/tokens 撤销
   ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAT_FILE = path.join(ROOT, 'supabase', 'pat.txt');
const OUT_FILE = path.join(ROOT, 'supabase', 'provision.json');
const API = 'https://api.supabase.com';
const PROJECT_NAME = process.env.SOS_PROJECT_NAME || 'sos-site';
const REGION = process.env.SOS_REGION || 'ap-southeast-1';
const REF_ENV = process.env.SOS_PROJECT_REF || '';

const args = process.argv.slice(2);
const CHECK_ONLY = args.includes('--check');
const emailArg = (() => {
  const i = args.indexOf('--email');
  return i >= 0 ? args[i + 1] : null;
})();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function die(msg) { console.error('✗ ' + msg); process.exit(1); }

function readPat() {
  if (process.env.SUPABASE_PAT) return process.env.SUPABASE_PAT.trim();
  if (!fs.existsSync(PAT_FILE)) die(`找不到 ${PAT_FILE}`);
  const t = fs.readFileSync(PAT_FILE, 'utf8').trim();
  if (!/^sbp_[A-Za-z0-9]+$/.test(t)) die('token 格式不对：应以 sbp_ 开头，且不含空格/换行/多余字符');
  return t;
}

const PAT = readPat();

async function apiOnce(p, options) {
  const res = await fetch(API + p, {
    method: options.method || 'GET',
    headers: {
      Authorization: 'Bearer ' + PAT,
      'Content-Type': 'application/json'
    },
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    const msg = (data && (data.message || data.error)) || String(text).slice(0, 200) || res.statusText;
    const err = new Error(`${options.method || 'GET'} ${p} → ${res.status} ${msg}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

/* 本机到 api.supabase.com 的链路会抖，网络类错误自动重试 */
async function api(p, options = {}) {
  const attempts = options.attempts || 5;
  let lastErr = null;
  for (let i = 1; i <= attempts; i++) {
    try {
      return await apiOnce(p, options);
    } catch (e) {
      lastErr = e;
      const networkish = !e.status || e.status >= 500;
      if (!networkish || i === attempts) throw e;
      process.stderr.write(`  ↻ 网络重试 ${i}/${attempts - 1}（${e.message.slice(0, 60)}）\n`);
      await sleep(1500 * i);
    }
  }
  throw lastErr;
}

function genPassword() {
  const raw = crypto.randomBytes(24).toString('base64').replace(/[^A-Za-z0-9]/g, '');
  return 'Sos' + raw.slice(0, 14) + '9a';
}

async function pickProject() {
  const projects = await api('/v1/projects');
  if (CHECK_ONLY) {
    console.log(`账户下现有项目 ${projects.length} 个：`);
    projects.forEach((p) => console.log(`  - ${p.name}  ref=${p.ref}  ${p.status}  ${p.region}`));
  }
  if (REF_ENV) {
    const hit = projects.find((p) => p.ref === REF_ENV || p.id === REF_ENV);
    if (!hit) die(`SOS_PROJECT_REF=${REF_ENV} 不在账户项目列表中`);
    return { project: hit, existed: true };
  }
  const named = projects.find((p) => p.name === PROJECT_NAME);
  if (named) return { project: named, existed: true };
  if (projects.length === 1) return { project: projects[0], existed: true };
  if (!projects.length) die('账户下没有项目，且无法获取组织 ID（/v1/organizations 返回 403）。请先在控制台手动创建一个项目，或用 SOS_PROJECT_REF 指定。');
  die('账户下有多个项目，请用 SOS_PROJECT_REF=<ref> 指定要使用哪一个');
}

async function waitHealthy(ref) {
  for (let i = 0; i < 90; i++) {
    const list = await api('/v1/projects');
    const cur = list.find((p) => p.ref === ref || p.id === ref);
    const status = cur ? cur.status : 'UNKNOWN';
    if (status === 'ACTIVE_HEALTHY') return true;
    if (i % 5 === 0) process.stdout.write(`  ${status} …\n`);
    await sleep(4000);
  }
  return false;
}

async function main() {
  console.log('· 校验 token / 拉取项目…');
  const { project, existed } = await pickProject();
  const ref = project.ref || project.id;
  const projectUrl = `https://${ref}.supabase.co`;
  console.log(`  项目：${project.name}  ref=${ref}  region=${project.region}  ${existed ? '(复用)' : '(新建)'}`);

  if (CHECK_ONLY) {
    console.log('\n--check 完成，未做任何修改。');
    return;
  }

  console.log('· 等待数据库就绪…');
  if (!(await waitHealthy(ref))) die('项目 6 分钟内未就绪，请到控制台查看状态后重跑');

  /* ---------- SQL ---------- */
  const email = emailArg || 'zxu44539@gmail.com';
  let sql = fs.readFileSync(path.join(ROOT, 'supabase', 'schema.sql'), 'utf8');
  sql += `\ninsert into public.admins(email) values ('${email.replace(/'/g, "''")}')\n  on conflict (email) do nothing;\n`;

  console.log('· 执行建表 SQL…');
  await api(`/v1/projects/${ref}/database/query`, { method: 'POST', body: { query: sql } });
  const verify = await api(`/v1/projects/${ref}/database/query`, {
    method: 'POST',
    body: { query: "select (select count(*) from public.applications) as apps, (select count(*) from public.admins) as admins" }
  });
  console.log('  自检：', JSON.stringify(verify));

  /* ---------- keys ---------- */
  console.log('· 读取 API keys…');
  const keys = await api(`/v1/projects/${ref}/api-keys?reveal=true`);
  const byName = (n) => {
    const k = keys.find((x) => (x.name || '') === n || (x.id || '') === n);
    return k && k.api_key;
  };
  const anonKey = byName('anon');
  const serviceKey = byName('service_role') || keys.find((x) => (x.name || '').includes('service'))?.api_key;
  if (!anonKey) die('未取到 anon key：' + JSON.stringify(keys).slice(0, 300));

  /* ---------- admin user ---------- */
  console.log('· 创建管理员账号…');
  const adminPassword = genPassword();
  let created = false;
  try {
    const res = await fetch(`${projectUrl}/auth/v1/admin/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: serviceKey, Authorization: 'Bearer ' + serviceKey },
      body: JSON.stringify({ email, password: adminPassword, email_confirm: true })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.msg || data.message || data.error_description || ('HTTP ' + res.status));
    created = true;
    console.log(`  已创建：${data.email || email}`);
  } catch (e) {
    if (String(e.message).includes('already been registered') || String(e.message).includes('already exists')) {
      console.log(`  ⚠ 该邮箱已存在，跳过创建（密码沿用你原来的）`);
    } else {
      console.log(`  ⚠ 创建失败：${e.message}`);
    }
  }

  /* ---------- 落盘 ---------- */
  const out = {
    projectRef: ref,
    projectUrl,
    region: project.region,
    anonKey,
    adminEmail: email,
    adminPassword: created ? adminPassword : null,
    createdAt: new Date().toISOString()
  };
  fs.writeFileSync(OUT_FILE, JSON.stringify(out, null, 2), 'utf8');

  console.log(`\n✓ 完成，凭据写入 supabase/provision.json`);
  console.log(`  Project URL : ${projectUrl}`);
  console.log(`  anon key    : ${anonKey.slice(0, 20)}…`);
  console.log(`  管理员邮箱  : ${email}`);
  if (created) console.log(`  管理员密码  : ${adminPassword}`);
}

main().catch((e) => die(e.message || String(e)));