/* ============================================================
   SOS团 · 成就系统
   本地存档 localStorage['sos-achievements'] = { 成就id: 解锁时间 }
   其他脚本可用 window.SosAch.unlock('id') 解锁
   ============================================================ */
(function () {
  'use strict';

  var KEY = 'sos-achievements';
  var STATS_KEY = 'sos-stats';       // 计数类埋点

  var LIST = [
    { id: 'first',    e: '👋', name: '初次接触',     desc: '第一次访问本站' },
    { id: 'allpages', e: '🗺️', name: '全勤巡视',     desc: '访问过全部 4 个公开页面' },
    { id: 'spark50',  e: '✨', name: '星空猎人',     desc: '点击页面 50 次，炸出满天星星' },
    { id: 'draw10',   e: '🎲', name: '签运亨通',     desc: '累计抽签 10 次' },
    { id: 'theme5',   e: '🌗', name: '昼夜交替',     desc: '切换日间/夜间主题 5 次' },
    { id: 'logo10',   e: '⭐', name: 'SOS 狂热',     desc: '连点 SOS 大标题 10 次' },
    { id: 'night',    e: '🌙', name: '夜猫子',       desc: '在凌晨 2 点到 5 点之间访问' },
    { id: 'apply',    e: '📝', name: '投名状',       desc: '提交过一份入团申请' },
    { id: 'cert',     e: '🎖️', name: '名正言顺',     desc: '生成过一张团员证' },
    { id: 'friend',   e: '🔍', name: '考据党',       desc: '点开过团员档案' }
  ];

  var byId = {};
  LIST.forEach(function (a) { byId[a.id] = a; });

  /* ---------- 存档 ---------- */
  function read() {
    try {
      var v = JSON.parse(localStorage.getItem(KEY) || '{}');
      return v && typeof v === 'object' ? v : {};
    } catch (e) { return {}; }
  }

  function write(obj) {
    try { localStorage.setItem(KEY, JSON.stringify(obj)); } catch (e) { /* 忽略 */ }
  }

  function stats() {
    try {
      var v = JSON.parse(localStorage.getItem(STATS_KEY) || '{}');
      return v && typeof v === 'object' ? v : {};
    } catch (e) { return {}; }
  }

  function bump(name, by) {
    var s = stats();
    s[name] = (s[name] || 0) + (by || 1);
    try { localStorage.setItem(STATS_KEY, JSON.stringify(s)); } catch (e) { /* 忽略 */ }
    return s[name];
  }

  function get(name) {
    return stats()[name] || 0;
  }

  /* ---------- 提示条 ---------- */
  var wrap = null;
  function toast(a) {
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.className = 'toastWrap';
      document.body.appendChild(wrap);
    }
    var t = document.createElement('div');
    t.className = 'toast';

    var e = document.createElement('div');
    e.className = 'e';
    e.textContent = a.e;

    var box = document.createElement('div');
    var b = document.createElement('b');
    b.textContent = '成就解锁 · ' + a.name;
    var s = document.createElement('span');
    s.textContent = a.desc;
    box.append(b, s);

    t.append(e, box);
    wrap.appendChild(t);
    setTimeout(function () {
      t.classList.add('out');
      setTimeout(function () { t.remove(); }, 380);
    }, 3200);
  }

  /* ---------- 解锁 ---------- */
  function unlock(id) {
    var a = byId[id];
    if (!a) return false;
    var got = read();
    if (got[id]) return false;
    got[id] = new Date().toISOString();
    write(got);
    toast(a);
    renderBtn();
    return true;
  }

  /* ---------- 面板 ---------- */
  var btn = null, panel = null;

  function renderBtn() {
    if (!btn) return;
    var n = Object.keys(read()).length;
    btn.textContent = '';
    var icon = document.createElement('span');
    icon.textContent = '🏆';
    var txt = document.createElement('span');
    var num = document.createElement('span');
    num.className = 'n';
    num.textContent = n + '/' + LIST.length;
    txt.textContent = ' 成就 ';
    btn.append(icon, txt, num);
  }

  function renderPanel() {
    if (!panel) return;
    panel.textContent = '';
    var h = document.createElement('h4');
    h.textContent = '成就 · ' + Object.keys(read()).length + ' / ' + LIST.length;
    panel.appendChild(h);

    var got = read();
    LIST.forEach(function (a) {
      var row = document.createElement('div');
      row.className = 'achItem' + (got[a.id] ? ' on' : '');
      var e = document.createElement('div');
      e.className = 'e';
      e.textContent = a.e;
      var box = document.createElement('div');
      var b = document.createElement('b');
      b.textContent = a.name;
      var s = document.createElement('span');
      s.textContent = got[a.id] ? a.desc : '🔒 ' + a.desc;
      box.append(b, s);
      row.append(e, box);
      panel.appendChild(row);
    });
  }

  function togglePanel() {
    if (!panel) {
      panel = document.createElement('div');
      panel.className = 'achPanel';
      document.body.appendChild(panel);
    }
    if (panel.hidden) {
      renderPanel();
      panel.hidden = false;
    } else {
      panel.hidden = true;
    }
  }

  function mount() {
    btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'achBtn';
    btn.title = '查看成就';
    btn.addEventListener('click', togglePanel);
    document.body.appendChild(btn);
    renderBtn();

    panel = document.createElement('div');
    panel.className = 'achPanel';
    panel.hidden = true;
    document.body.appendChild(panel);

    document.addEventListener('click', function (e) {
      if (!panel || panel.hidden) return;
      if (panel.contains(e.target) || (btn && btn.contains(e.target))) return;
      panel.hidden = true;
    });
  }

  /* ---------- 自动埋点 ---------- */
  function autoTrack() {
    var page = (location.pathname.split('/').pop() || 'index.html');
    if (!/\.html$/.test(page)) page = 'index.html';

    // 页面访问：记录去过的页面
    var key = 'sos-visit-pages';
    var visited;
    try {
      visited = JSON.parse(sessionStorage.getItem(key) || '[]');
      if (!Array.isArray(visited)) visited = [];
    } catch (e) { visited = []; }
    if (visited.indexOf(page) === -1) visited.push(page);
    try { sessionStorage.setItem(key, JSON.stringify(visited)); } catch (e) { /* 忽略 */ }

    // 初次访问
    if (!get('visits')) unlock('first');
    bump('visits');

    // 全勤：4 个公开页面都到过
    var all = ['index.html', 'members.html', 'activities.html', 'join.html'];
    var seen = all.filter(function (p) { return visited.indexOf(p) !== -1; }).length;
    if (seen >= 4) unlock('allpages');

    // 夜猫子
    var h = new Date().getHours();
    if (h >= 2 && h < 5) unlock('night');

    // 点击计数（炸星星）
    document.addEventListener('click', function (e) {
      if (e.target.closest('input,textarea,select,button,a,label')) return;
      if (bump('clicks') >= 50) unlock('spark50');
    });

    // 主题切换
    document.addEventListener('click', function (e) {
      if (!e.target.closest('[data-theme-toggle]')) return;
      if (bump('theme') >= 5) unlock('theme5');
    });

    // 隐藏成就：连点 SOS 大标题 10 次
    var logo = document.querySelector('.logo');
    if (logo) {
      var hits = 0;
      logo.addEventListener('click', function () {
        if (++hits >= 10) unlock('logo10');
      });
    }
  }

  window.SosAch = {
    unlock: unlock,
    bump: bump,
    get: get,
    list: LIST
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { mount(); autoTrack(); });
  } else {
    mount();
    autoTrack();
  }
})();