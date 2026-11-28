/* ============================================================
   SOS团 · 后端配置
   留空 = 本机 localStorage 模式（现状，仅自己浏览器可见）
   填入 Supabase 项目地址与 anon public key = 云端收集 + 站内审批
   注意：service_role key 绝对不能写在这里
   ============================================================ */
window.SOS_CONFIG = {
  supabaseUrl: '',      // 例：https://abcdefghijk.supabase.co
  supabaseAnonKey: ''   // Supabase → Project Settings → API → anon public
};