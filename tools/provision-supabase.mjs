/* ============================================================
   SOS团 · Supabase 项目自动开通（Management API）
   前置：把 Personal Access Token 写到 supabase/pat.txt（单行）
   用法：
     node tools/provision-supabase.mjs --check              只检查组织，不创建
     node tools/provision-supabase.mjs --email you@example.com
   产物：supabase/provision.json（已 gitignore，含 anon key 与管理员密码）
   注意：token 权限等同于账号所有权，用完请到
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

const args = process.argv.slice(2);
const CHECK_ONLY = args.includes('--check');
const emailArg = (() => {
  const i = args.indexOf('--email');
  return i >= 0 ? args[i + 1] : null;
})();

function die(msg) { console.error('✗ ' + msg); process.exit(1); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function readPat() {
  if (process.env.SUPABASE_PAT) return process.env.SUPABASE_PAT.trim();
  if (!fs.existsSync(PAT_FILE)) die(`找不到 ${PAT_FILE}，请先把 token 写进去`);
  const t = fs.readFileSync(PAT_FILE, 'utf8').trim();
  if (!/^sbp_[A-Za-z0-9]+$/.test(t)) die('token 格式不对，应以 sbp_ 开头且无空格换行');
  return t;
}

const PAT = readPat();

async function api(p, options = {}) {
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
    const msg = (data && (data.message || data.error)) || text || res.statusText;
    const err = new Error(`${options.method || 'GET'} ${p} → ${res.status} ${msg}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

function genPassword() {
  const raw = crypto.randomBytes(18).toString('base64').replace(/[^A-Za-z0-9]/g, '');
  return 'Sos-' + raw.slice(0, 14) + '-1a';
}

async function main() {
  console.log('· 校验 token…');
  const profile = await api('/v1/profile');
  console.log(`  token 属于：${profile.username || profile.email || profile.id}`);

  const orgs = await api('/v1/organizations');
  if (!orgs.length) die('账号下没有组织，请先在 Supabase 控制台创建一个组织');
  const org = orgs[0];
  console.log(`  organization：${org.name} (${org.id})`);

  const regions = await api('/v1/projects/available-regions').catch(() => null);
  if (regions && Array.isArray(regions.all)) {
    const ok = regions.all.some((r) => r.id === REGION || r.region === REGION);
    console.log(`  区域 ${REGION}：${ok ? '可用' : '⚠ 未在可用列表中'}`);
  }

  if (CHECK_ONLY) {
    const projects = await api('/v1/projects');
    console.log(`\n现有项目 ${projects.length} 个：`);
    projects.forEach((p) => console.log(`  - ${p.name}  ${p.id}  ${p.status}  ${p.region}`));
    console.log('\n--check 完成，未做任何修改。');
    return;
  }

  /* ---------- 1. 项目：存在则复用 ---------- */
  let projects = await api('/v1/projects');
  let project = projects.find((p) => p.name === PROJECT_NAME);
  if (project) {
    console.log(`\n· 项目已存在，复用：${project.name} (${project.id})`);
  } else {
    console.log(`\n· 创建项目 ${PROJECT_NAME}（${REGION}，免费版）…`);
    const dbPass = genPassword();
    project = await api('/v1/projects', {
      method: 'POST',
      body: {
        organization_id: org.id,
        name: PROJECT_NAME,
        db_pass: dbPass,
        region: REGION,
        plan: 'free'
      }
    });
    console.log(`  已提交：${project.id}`);
  }

  const ref = project.id;
  const projectUrl = `https://${ref}.supabase.co`;

  /* ---------- 2. 等待数据库就绪 ---------- */
  console.log('· 等待项目初始化（通常 1–3 分钟）…');
  let ready = false;
  for (let i = 0; i < 90; i++) {
    await sleep(4000);
    try {
      const list = await api('/v1/projects');
      const cur = list.find((p) => p.id === ref);
      const status = cur ? cur.status : 'UNKNOWN';
      if (i % 5 === 0) process.stdout.write(`  ${status}\n`);
      if (status === 'ACTIVE_HEALTHY') { ready = true; break; }
    } catch (e) {
      if (i % 5 === 0) process.stdout.write(`  等待中（${e.status || '—'}）\n`);
    }
  }
  if (!ready) die('项目在 6 分钟内未就绪，请到控制台查看状态后重跑本脚本');

  /* ---------- 3. 执行 schema.sql ---------- */
  const sqlFile = path.join(ROOT, 'supabase', 'schema.sql');
  let sql = fs.readFileSync(sqlFile, 'utf8');
  const email = emailArg || 'zxu44539@gmail.com';
  sql += `\ninsert into public.admins(email) values ('${email.replace(/'/g, "''")}')\n  on conflict (email) do nothing;\n`;

  console.log('· 执行建表 SQL…');
  await api(`/v1/projects/${ref}/database/query`, {
    method: 'POST',
    body: { query: sql }
  });
  console.log('  schema 已应用（applications / admins / 策略）');

  /* ---------- 4. 取 API keys ---------- */
  console.log('· 读取 API keys…');
  const keys = await api(`/v1/projects/${ref}/api-keys?reveal=true`);
  const pick = (name) => {
    const k = keys.find((x) => (x.name || x.type || '').replace(/[^a-z_]/gi, '').toLowerCase() === name);
    return k && (k.api_key || k.apiKey || k.key);
  };
  const anonKey = pick('anon');
  const serviceKey = pick('service_role');
  if (!anonKey) die('未取到 anon key：' + JSON.stringify(keys).slice(0, 300));

  /* ---------- 5. 创建管理员账号 ---------- */
  console.log('· 创建管理员账号…');
  const adminPassword = genPassword();
  let user = null;
  try {
    const res = await fetch(`${projectUrl}/auth/v1/admin/users`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: serviceKey,
        Authorization: 'Bearer ' + serviceKey
      },
      body: JSON.stringify({ email, password: adminPassword, email_confirm: true })
    });
    user = await res.json();
    if (!res.ok) throw new Error(user.msg || user.message || ('HTTP ' + res.status));
    console.log(`  已创建：${user.email || email}`);
  } catch (e) {
    console.log(`  ⚠ 创建用户失败（${e.message}）。可稍后在控制台手动 Add user，或改用魔法链接登录。`);
  }

  /* ---------- 6. 落盘 ---------- */
  const out = {
    projectRef: ref,
    projectUrl,
    region: REGION,
    anonKey,
    adminEmail: email,
    adminPassword: user ? adminPassword : null,
    createdAt: new Date().toISOString()
  };
  fs.writeFileSync(OUT_FILE, JSON.stringify(out, null, 2), 'utf8');
  console.log(`\n✓ 完成。凭据写入 ${OUT_FILE}`);
  console.log(`  Project URL : ${projectUrl}`);
  console.log(`  anon key    : ${anonKey.slice(0, 18)}…（完整值在 provision.json）`);
  console.log(`  管理员邮箱  : ${email}`);
  if (out.adminPassword) console.log(`  管理员密码  : ${out.adminPassword}`);
  console.log('\n下一步：把 URL 与 anon key 写入 assets/config.js（脚本可代劳），然后 git push。');
}

main().catch((e) => die(e.message || String(e)));