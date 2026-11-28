/* ============================================================
   SOS团 · 团长登录（站点级最高权限入口）
   - 右下角常驻按钮
   - 未登录：邮箱 + 密码登录
   - 已登录：显示「团长」，可进入后台或退出
   登录态与 admin.html 共用 sessionStorage['sos-admin-session']
   ============================================================ */
(function () {
  'use strict';

  if (!window.SosBackend || !SosBackend.configured) return;

  var root, btn, panel, loggedIn = false, userEmail = '';

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  function currentUser() {
    try { return SosBackend.currentUser(); } catch (e) { return null; }
  }

  function renderBtn() {
    btn.textContent = '';
    var icon = el('span', 'leaderIcon', loggedIn ? '👑' : '🔑');
    var txt = el('span', 'leaderTxt', loggedIn ? '团长' : '团长登录');
    btn.append(icon, txt);
    btn.classList.toggle('on', loggedIn);
    btn.title = loggedIn ? '团长已登录，点击打开管理菜单' : '团长登录';
  }

  function showLogin() {
    panel.textContent = '';

    var head = el('div', 'leaderHead');
    head.appendChild(el('b', null, '团长登录'));
    var close = el('button', 'leaderClose', '×');
    close.type = 'button';
    head.appendChild(close);
    panel.appendChild(head);

    var form = el('div', 'leaderForm');
    var email = el('input', 'leaderInput');
    email.type = 'email';
    email.placeholder = '管理员邮箱';
    email.autocomplete = 'username';

    var pass = el('input', 'leaderInput');
    pass.type = 'password';
    pass.placeholder = '密码';
    pass.autocomplete = 'current-password';

    var msg = el('div', 'leaderMsg');
    var submit = el('button', 'btn leaderSubmit', '登录');
    submit.type = 'button';

    form.append(email, pass, submit, msg);
    panel.appendChild(form);

    var hint = el('div', 'leaderHint', '登录后可删除任意动态与评论、发布公告、审批入团申请。');
    panel.appendChild(hint);

    close.addEventListener('click', function () { panel.hidden = true; });

    function doLogin() {
      var e = email.value.trim();
      var p = pass.value;
      msg.textContent = '';
      msg.className = 'leaderMsg';
      if (!e || !p) { msg.textContent = '请填写邮箱和密码。'; return; }
      submit.disabled = true;
      submit.textContent = '登录中…';
      SosBackend.login(e, p).then(function () {
        location.reload();
      }).catch(function (err) {
        msg.textContent = err.message || '登录失败。';
        msg.className = 'leaderMsg err';
        submit.disabled = false;
        submit.textContent = '登录';
      });
    }

    submit.addEventListener('click', doLogin);
    pass.addEventListener('keydown', function (e) { if (e.key === 'Enter') doLogin(); });
    email.addEventListener('keydown', function (e) { if (e.key === 'Enter') pass.focus(); });

    setTimeout(function () { email.focus(); }, 100);
  }

  function showMenu() {
    panel.textContent = '';

    var head = el('div', 'leaderHead');
    head.appendChild(el('b', null, '团长 · 最高权限'));
    var close = el('button', 'leaderClose', '×');
    close.type = 'button';
    head.appendChild(close);
    panel.appendChild(head);

    var who = el('div', 'leaderWho', userEmail || '已登录');
    panel.appendChild(who);

    var actions = el('div', 'leaderActions');

    var admin = el('a', 'btn leaderBtn', '进入后台');
    admin.href = 'admin.html';

    var logout = el('button', 'chatMini leaderLogout', '退出登录');
    logout.type = 'button';
    logout.addEventListener('click', function () {
      logout.disabled = true;
      SosBackend.logout().then(function () { location.reload(); });
    });

    actions.append(admin, logout);
    panel.appendChild(actions);

    var hint = el('div', 'leaderHint', '已获得全站最高权限：可直接删除任意动态与评论。');
    panel.appendChild(hint);

    close.addEventListener('click', function () { panel.hidden = true; });
  }

  function build() {
    root = el('div', 'leaderRoot');

    btn = el('button', 'leaderBtn');
    btn.type = 'button';
    btn.addEventListener('click', function () {
      var willShow = panel.hidden;
      panel.hidden = !willShow;
      if (willShow) {
        if (loggedIn) showMenu(); else showLogin();
      }
    });

    panel = el('div', 'leaderPanel');
    panel.hidden = true;

    root.append(panel, btn);
    document.body.appendChild(root);

    document.addEventListener('click', function (e) {
      if (!panel || panel.hidden) return;
      if (panel.contains(e.target) || btn.contains(e.target)) return;
      panel.hidden = true;
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && panel && !panel.hidden) panel.hidden = true;
    });
  }

  function start() {
    userEmail = currentUser() || '';
    loggedIn = !!userEmail;
    build();
    renderBtn();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();