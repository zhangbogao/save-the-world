/* 把 supabase/provision.json 里的 URL 与 anon key 写入 assets/config.js */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const prov = JSON.parse(fs.readFileSync(path.join(root, 'supabase', 'provision.json'), 'utf8'));
const target = path.join(root, 'assets', 'config.js');

const content = `/* ============================================================
   SOS团 · 后端配置
   由 tools/apply-config.mjs 依据 supabase/provision.json 生成
   ============================================================ */
window.SOS_CONFIG = {
  supabaseUrl: '${prov.projectUrl}',
  supabaseAnonKey: '${prov.anonKey}',
  leaderEmail: '${prov.adminEmail}'
};
`;

fs.writeFileSync(target, content, 'utf8');
console.log('已写入', target);
console.log('  url :', prov.projectUrl);
console.log('  anon:', prov.anonKey.slice(0, 18) + '…');
console.log('\n下一步：git add assets/config.js && git commit && git push');