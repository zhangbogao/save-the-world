/* ============================================================
   SOS团 · 全站公共脚本
   1) 主题切换（localStorage: sos-theme）
   2) 点击炸星星
   3) 本机访问计数（localStorage: sos-visits，按会话计一次）
   4) 顶栏当前页高亮
   ============================================================ */
(function () {
  'use strict';

  /* ---------- 1. 主题 ---------- */
  var root = document.documentElement;
  var THEME_KEY = 'sos-theme';

  function applyTheme(theme) {
    root.dataset.theme = theme;
    var btns = document.querySelectorAll('[data-theme-toggle]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].textContent = theme === 'dark' ? '🌙' : '☀️';
      btns[i].setAttribute('title', theme === 'dark' ? '切换到日间' : '切换到夜间');
    }
  }

  var savedTheme = null;
  try { savedTheme = localStorage.getItem(THEME_KEY); } catch (e) { /* 隐私模式下读不到 */ }
  applyTheme(savedTheme === 'light' ? 'light' : 'dark');

  document.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-theme-toggle]');
    if (!btn) return;
    var next = root.dataset.theme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    try { localStorage.setItem(THEME_KEY, next); } catch (e) { /* 忽略 */ }
  });

  /* ---------- 2. 点击炸星星 ---------- */
  var glyphs = ['★', '✦', '✧', '☆', '✩', '✪'];
  var colors = ['#ffd400', '#ff4d9d', '#35e0ff', '#ffffff'];
  document.addEventListener('click', function (e) {
    if (e.target.closest('input,textarea,select,button,a,label')) return;
    for (var i = 0; i < 6; i++) {
      var s = document.createElement('span');
      s.className = 'spark';
      s.textContent = glyphs[Math.floor(Math.random() * glyphs.length)];
      s.style.color = colors[Math.floor(Math.random() * colors.length)];
      s.style.left = e.clientX + 'px';
      s.style.top = e.clientY + 'px';
      var ang = Math.random() * Math.PI * 2;
      var dist = 40 + Math.random() * 70;
      s.style.setProperty('--dx', Math.cos(ang) * dist + 'px');
      s.style.setProperty('--dy', Math.sin(ang) * dist + 'px');
      s.style.setProperty('--rot', (Math.random() * 720 - 360) + 'deg');
      document.body.appendChild(s);
      window.setTimeout(function (node) { return function () { node.remove(); }; }(s), 950);
    }
  });

  /* ---------- 3. 本机访问计数（一次会话算一次） ---------- */
  var VISIT_KEY = 'sos-visits';
  var SESSION_KEY = 'sos-counted';
  var visits = 0;
  try {
    visits = parseInt(localStorage.getItem(VISIT_KEY) || '0', 10) || 0;
    if (!sessionStorage.getItem(SESSION_KEY)) {
      visits += 1;
      localStorage.setItem(VISIT_KEY, String(visits));
      sessionStorage.setItem(SESSION_KEY, '1');
    }
  } catch (e) { /* 忽略 */ }
  var out = document.querySelector('[data-visits]');
  if (out) out.textContent = String(visits).padStart(8, '0');

  /* ---------- 4. 顶栏高亮（根据当前文件名） ---------- */
  var page = location.pathname.split('/').pop() || 'index.html';
  var links = document.querySelectorAll('.nav a');
  for (var j = 0; j < links.length; j++) {
    if (links[j].getAttribute('href') === page) links[j].setAttribute('aria-current', 'page');
  }
})();