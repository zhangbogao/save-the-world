/* ============================================================
   SOS团 · 统一登录
   - 顶栏一个登录入口，只输入「数字口令」
   - 先当作团员码校验；不是则当作团长口令校验
   - 登录后自动区分身份：团员 / 团长
   ============================================================ */
(function () {
  'use strict';

  if (!window.SosBackend || !SosBackend.configured) return;

  var MEMBER_KEY = 'sos-member';
  var root, btn, panel, input, msg, submit, loggedArea, loginArea;

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  /* ---------- 会话 ---------- */
  function getMember() {
    try {
      var m = JSON.parse(localStorage.getItem(MEMBER_KEY) || 'null');
      return m && m.name && m.code ? m : null;
    } catch (e) { return null; }
  }

  function saveMember(m) {
    try {
      if (m) localStorage.setItem(MEMBER_KEY, JSON.stringify(m));
      else localStorage.removeItem(MEMBER_KEY);
    } catch (e) { /* 忽略 */ }
  }

  function isLeader() {
    try { return !!SosBackend.currentUser(); } catch (e) { return false; }
  }

  function emit() {
    document.dispatchEvent(new CustomEvent('sos-auth-changed'));
  }

  /* ---------- 登录 / 退出 ---------- */
  async function login(code) {
    var c = String(code || '').trim();
    if (!c) throw new Error('请输入数字口令。');

    // 1) 先试团员码
    try {
      var row = await SosBackend.memberLogin(c);
      saveMember({ name: row.name, identity: row.identity, code: c, at: Date.now() });
      render();
      emit();
      return { kind: 'member', name: row.name };
    } catch (e) { /* 继续尝试团长口令 */ }

    // 2) 再试团长口令
    var email = (window.SOS_CONFIG && window.SOS_CONFIG.leaderEmail) || '';
    if (email) {
      try {
        await SosBackend.login(email, c);
        render();
        emit();
        return { kind: 'leader' };
      } catch (e) { /* 也不是团长口令 */ }
    }

    throw new Error('口令不正确。');
  }

  async function logout() {
    saveMember(null);
    try { await SosBackend.logout(); } catch (e) { /* 忽略 */ }
    render();
    emit();
  }

  /* ---------- 渲染 ---------- */
  function render() {
    var leader = isLeader();
    var me = getMember();

    btn.textContent = '';
    if (leader) {
      btn.appendChild(el('span', 'authIcon', '👑'));
      btn.appendChild(el('span', null, '团长'));
      btn.classList.add('on');
    } else if (me) {
      btn.appendChild(el('span', 'authIcon', '✓'));
      btn.appendChild(el('span', null, me.name));
      btn.classList.add('member');
    } else {
      btn.appendChild(el('span', 'authIcon', '🔑'));
      btn.appendChild(el('span', null, '登录'));
      btn.classList.remove('on', 'member');
    }
  }

  function buildPanel() {
    panel = el('div', 'authPanel');
    panel.hidden = true;

    var head = el('div', 'authHead');
    head.appendChild(el('b', null, '统一登录'));
    var close = el('button', 'authClose', '×');
    close.type = 'button';
    close.addEventListener('click', function () { panel.hidden = true; });
    head.appendChild(close);
    panel.appendChild(head);

    /* 未登录区 */
    loginArea = el('div', 'authLogin');
    input = el('input', 'authInput');
    input.type = 'text';
    input.inputMode = 'numeric';
    input.autocomplete = 'off';
    input.maxLength = 12;
    input.placeholder = '数字口令（8 位）';

    msg = el('div', 'authMsg');
    submit = el('button', 'btn authSubmit', '登录');
    submit.type = 'button';

    loginArea.append(input, submit, msg);
    var hint = el('div', 'authHint', '团员用入团码，团长用团长口令，都是 8 位数字。系统会自动识别。');
    loginArea.appendChild(hint);

    /* 已登录区 */
    loggedArea = el('div', 'authLogged');
    loggedArea.hidden = true;

    panel.append(loginArea, loggedArea);
    root.append(panel, btn);

    submit.addEventListener('click', doLogin);
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') doLogin(); });
  }

  function doLogin() {
    var code = input.value.trim();
    msg.textContent = '';
    msg.className = 'authMsg';
    if (!code) { msg.textContent = '请输入数字口令。'; return; }

    submit.disabled = true;
    submit.textContent = '验证中…';

    login(code).then(function (res) {
      input.value = '';
      msg.textContent = '';
      showLogged();
      if (res.kind === 'leader') location.reload();
      else { panel.hidden = true; }
    }).catch(function (err) {
      msg.textContent = err.message || '登录失败。';
      msg.className = 'authMsg err';
    }).then(function () {
      submit.disabled = false;
      submit.textContent = '登录';
    });
  }

  function showLogged() {
    var leader = isLeader();
    var me = getMember();

    loginArea.hidden = true;
    loggedArea.hidden = false;
    loggedArea.textContent = '';

    var who = el('div', 'authWho');
    if (leader) {
      who.appendChild(el('span', 'memberTag', '👑 团长'));
      who.appendChild(document.createTextNode(' 最高权限'));
    } else if (me) {
      who.appendChild(el('span', 'memberTag', '✓ 团员'));
      who.appendChild(document.createTextNode(' ' + me.name + '（' + (me.identity || '普通人类') + '）'));
    }
    loggedArea.appendChild(who);

    var actions = el('div', 'authActions');
    if (leader) {
      var a = el('a', 'btn authBtnSmall', '进入后台');
      a.href = 'admin.html';
      actions.appendChild(a);
    }
    var out = el('button', 'chatMini authLogout', '退出登录');
    out.type = 'button';
    out.addEventListener('click', function () {
      out.disabled = true;
      logout().then(function () {
        showLogin();
        if (isLeader()) location.reload();
      });
    });
    actions.appendChild(out);
    loggedArea.appendChild(actions);
  }

  function showLogin() {
    loginArea.hidden = false;
    loggedArea.hidden = true;
    input.value = '';
    msg.textContent = '';
    setTimeout(function () { input.focus(); }, 100);
  }

  function build() {
    root = el('div', 'authRoot');

    btn = el('button', 'authBtn');
    btn.type = 'button';
    btn.title = '登录';
    btn.addEventListener('click', function () {
      var willShow = panel.hidden;
      panel.hidden = !willShow;
      if (willShow) {
        if (isLeader() || getMember()) showLogged();
        else showLogin();
      }
    });

    var bar = document.querySelector('.topbar .inner');
    if (bar) bar.insertBefore(root, bar.querySelector('.themeBtn'));
    else document.body.insertBefore(root, document.body.firstChild);

    buildPanel();
    render();

    document.addEventListener('click', function (e) {
      if (!panel || panel.hidden) return;
      if (panel.contains(e.target) || btn.contains(e.target)) return;
      panel.hidden = true;
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && panel && !panel.hidden) panel.hidden = true;
    });
  }

  /* ---------- 对外接口 ---------- */
  window.SosAuth = {
    isLeader: isLeader,
    member: getMember,
    login: login,
    logout: logout,
    refresh: render
  };

  function start() {
    build();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();