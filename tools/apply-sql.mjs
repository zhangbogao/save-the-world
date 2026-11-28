/* 执行 SQL 文件到 Supabase（Management API）
   用法：node tools/apply-sql.mjs supabase/schema-announcements.sql
   凭据：supabase/pat.txt 或环境变量 SUPABASE_PAT */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ref = JSON.parse(fs.readFileSync(path.join(ROOT, 'supabase', 'provision.json'), 'utf8')).projectRef;
const patFile = path.join(ROOT, 'supabase', 'pat.txt');
const PAT = process.env.SUPABASE_PAT || (fs.existsSync(patFile) ? fs.readFileSync(patFile, 'utf8').trim() : '');
if (!PAT) { console.error('缺少 PAT：写到 supabase/pat.txt 或设置 SUPABASE_PAT'); process.exit(2); }

const file = process.argv[2];
if (!file) { console.error('用法: node tools/apply-sql.mjs <sql文件>'); process.exit(2); }
const sql = fs.readFileSync(path.resolve(ROOT, file), 'utf8');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let res, text = '';
for (let i = 1; i <= 5; i++) {
  try {
    res = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + PAT, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: sql })
    });
    text = await res.text();
    if (res.ok) break;
  } catch (e) {
    text = e.message;
    if (i === 5) break;
    await sleep(1500 * i);
  }
}

if (res && res.ok) {
  console.log('✓ SQL 执行成功');
  try {
    const rows = JSON.parse(text);
    if (Array.isArray(rows) && rows.length) {
      console.log('返回行数:', rows.length);
      console.log(JSON.stringify(rows.slice(0, 10), null, 2));
    }
  } catch { /* 无返回体 */ }
} else {
  console.error('✗ 失败 HTTP', res ? res.status : '(network)');
  console.error(text.slice(0, 800));
  process.exit(1);
}