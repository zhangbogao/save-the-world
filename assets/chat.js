/* ============================================================
   SOS团 · 闲聊室（浮动聊天窗）
   - 右下角气泡，点开是聊天面板
   - 团员登录后无需输入昵称，消息带「✓团员」认证标记
   - 访客仍可发言，但不能占用团员昵称（服务端强制）
   - 5 秒轮询，发送冷却 20 秒
   ============================================================ */
(function () {
  'use strict';

  if (!window.SosBackend || !SosBackend.configured) return;

  var NICK_KEY  = 'sos-chat-nick';
  var LAST_KEY  = 'sos-chat-last';
  var MINE_KEY  = 'sos-chat-mine';
  var OPEN_KEY  = 'sos-chat-open';
  var MEMBER_KEY = 'sos-member';       // { name, identity, code }
  var POLL_OPEN = 5000;
  var POLL_CLOSED = 20000;
  var COOLDOWN = 20000;

  var open = false;
  var polling = null;
  var messages = [];
  var root, btn, panel, listEl, sendBtn, bodyInput, statusEl, badgeEl;
  var guestBox, nickInput, loginLink;
  var memberBox, memberNameEl, logoutBtn;
  var loginForm, loginCode, loginBtn, loginCancel, loginMsg;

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

  function fmtTime(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    var p = function (n) { return String(n).padStart(2, '0'); };
    var now = new Date();
    var sameDay = d.toDateString() === now.toDateString();
    return (sameDay ? '' : (d.getMonth() + 1) + '/' + d.getDate() + ' ') +
      p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function myIds() {
    try {
      var v = JSON.parse(localStorage.getItem(MINE_KEY) || '[]');
      return Array.isArray(v) ? v : [];
    } catch (e) { return []; }
  }

  function markMine(id) {
    try {
      var v = myIds();
      v.push(id);
      if (v.length > 60) v = v.slice(-60);
      localStorage.setItem(MINE_KEY, JSON.stringify(v));
    } catch (e) { /* 忽略 */ }
  }

  function getNick() {
    try { return localStorage.getItem(NICK_KEY) || ''; } catch (e) { return ''; }
  }

  function setNick(v) {
    try { localStorage.setItem(NICK_KEY, v); } catch (e) { /* 忽略 */ }
  }

  /* ---------- 渲染消息 ---------- */
  function render() {
    if (!listEl) return;
    var nearBottom = listEl.scrollHeight - listEl.scrollTop - listEl.clientHeight < 60;
    listEl.textContent = '';

    if (!messages.length) {
      listEl.appendChild(el('div', 'chatEmpty', '还没有人说话。发第一条吧。'));
      return;
    }

    var mine = myIds();
    var me = getMember();

    messages.forEach(function (m) {
      var isMine = mine.indexOf(m.id) !== -1 || (me && m.member_id && m.nick === me.name);
      var row = el('div', 'chatMsg' + (isMine ? ' mine' : ''));

      var head = el('div', 'chatHead');
      var who = el('b', null, m.nick);
      head.appendChild(who);
      if (m.member_id) {
        var badge = el('span', 'memberTag', '✓ 团员');
        head.appendChild(badge);
      }
      head.appendChild(el('span', null, fmtTime(m.created_at)));

      var body = el('div', 'chatBody', m.body);

      row.append(head, body);
      listEl.appendChild(row);
    });

    if (nearBottom) listEl.scrollTop = listEl.scrollHeight;
  }

  function setStatus(text, isError) {
    if (!statusEl) return;
    statusEl.textContent = text || '';
    statusEl.className = 'chatStatus chatFootStatus' + (isError ? ' err' : '');
  }

  /* ---------- 拉取 ---------- */
  function load() {
    return SosBackend.listMessages().then(function (rows) {
      var prevCount = messages.length;
      messages = rows;
      render();
      if (!open && prevCount > 0 && rows.length > prevCount) bumpBadge(rows.length - prevCount);
    }).catch(function () { /* 静默 */ });
  }

  var unread = 0;
  function bumpBadge(n) { unread += n; renderBadge(); }
  function clearBadge() { unread = 0; renderBadge(); }
  function renderBadge() {
    if (!badgeEl) return;
    badgeEl.textContent = unread > 0 ? (unread > 9 ? '9+' : String(unread)) : '';
    badgeEl.hidden = unread === 0;
  }

  /* ---------- 发送 ---------- */
  function cooldownLeft() {
    try {
      var last = parseInt(localStorage.getItem(LAST_KEY) || '0', 10) || 0;
      var left = COOLDOWN - (Date.now() - last);
      return left > 0 ? Math.ceil(left / 1000) : 0;
    } catch (e) { return 0; }
  }

  function afterSent(rows) {
    var created = Array.isArray(rows) && rows[0];
    if (created && created.id) markMine(created.id);
    try { localStorage.setItem(LAST_KEY, String(Date.now())); } catch (e) { /* 忽略 */ }
    bodyInput.value = '';
    setStatus('已发送。');
    return load();
  }

  function send() {
    if (!sendBtn || sendBtn.disabled) return;
    var body = bodyInput.value.trim();
    setStatus('');
    if (!body) { setStatus('消息不能为空。', true); bodyInput.focus(); return; }

    var left = cooldownLeft();
    if (left > 0) { setStatus('太频繁了，' + left + ' 秒后再发。', true); return; }

    var me = getMember();
    if (!me && !nickInput.value.trim()) {
      setStatus('请先填一个昵称，或登录团员身份。', true);
      nickInput.focus();
      return;
    }

    sendBtn.disabled = true;
    sendBtn.textContent = '发送中…';

    var task;
    if (me) {
      task = SosBackend.postMemberMessage(me.code, body);
    } else {
      setNick(nickInput.value.trim());
      task = SosBackend.sendMessage(nickInput.value.trim(), body);
    }

    task.then(afterSent).catch(function (err) {
      var msg = err.message || String(err);
      // 入团码失效（被撤销 / 改名）→ 退出登录
      if (me && (msg.indexOf('入团码') !== -1 || msg.indexOf('不正确') !== -1)) {
        saveMember(null);
        applyIdentity();
        setStatus('团员身份已失效，请重新登录。', true);
      } else {
        setStatus(msg, true);
      }
    }).then(function () {
      sendBtn.disabled = false;
      sendBtn.textContent = '发送';
    });
  }

  /* ---------- 身份 UI ---------- */
  function applyIdentity() {
    var me = getMember();
    if (me) {
      memberBox.hidden = false;
      guestBox.hidden = true;
      memberNameEl.textContent = '';
      memberNameEl.appendChild(el('span', 'memberTag', '✓ 团员'));
      memberNameEl.appendChild(document.createTextNode(' ' + me.name + '（' + (me.identity || '普通人类') + '）'));
      bodyInput.placeholder = '以 ' + me.name + ' 的身份发言…';
    } else {
      memberBox.hidden = true;
      guestBox.hidden = false;
      bodyInput.placeholder = '说点什么…（200 字以内）';
      if (!nickInput.value) nickInput.value = getNick();
    }
  }

  function showLogin(show) {
    loginForm.hidden = !show;
    if (show) {
      loginMsg.textContent = '';
      loginCode.value = '';
      setTimeout(function () { loginCode.focus(); }, 80);
    }
  }

  function doLogin() {
    var code = loginCode.value.trim();
    loginMsg.textContent = '';
    if (!code) { loginMsg.textContent = '请输入入团码。'; return; }
    loginBtn.disabled = true;
    loginBtn.textContent = '验证中…';

    SosBackend.memberLogin(code).then(function (row) {
      saveMember({ name: row.name, identity: row.identity, code: code.toUpperCase(), at: Date.now() });
      showLogin(false);
      applyIdentity();
      setStatus('已登录为 ' + row.name + '。');
      return load();
    }).catch(function (err) {
      loginMsg.textContent = err.message || String(err);
    }).then(function () {
      loginBtn.disabled = false;
      loginBtn.textContent = '登录';
    });
  }

  /* ---------- 组装 ---------- */
  function build() {
    root = el('div', 'chatRoot');

    btn = el('button', 'chatBtn');
    btn.type = 'button';
    btn.title = '闲聊室';
    badgeEl = el('span', 'chatBadge');
    badgeEl.hidden = true;
    btn.append(el('span', 'chatIcon', '💬'), badgeEl);

    panel = el('div', 'chatPanel');
    panel.hidden = true;

    /* 头部 */
    var head = el('div', 'chatTop');
    var title = el('div', 'chatTitle');
    title.appendChild(el('b', null, '闲聊室'));
    title.appendChild(el('span', null, 'SOS 团 · 分享日常'));
    var close = el('button', 'chatClose', '×');
    close.type = 'button';
    close.setAttribute('aria-label', '关闭聊天');
    head.append(title, close);

    /* 消息区 */
    listEl = el('div', 'chatList');

    /* 底部 */
    var foot = el('div', 'chatFoot');

    /* 团员状态条 */
    memberBox = el('div', 'chatMemberBar');
    memberBox.hidden = true;
    memberNameEl = el('span', 'chatMemberName');
    logoutBtn = el('button', 'chatMini chatLogout', '退出');
    logoutBtn.type = 'button';
    memberBox.append(memberNameEl, logoutBtn);

    /* 登录表单：只要入团码 */
    loginForm = el('div', 'chatLoginForm');
    loginForm.hidden = true;
    loginCode = el('input', 'chatNick');
    loginCode.type = 'text';
    loginCode.maxLength = 24;
    loginCode.placeholder = '入团码（团长发的 8 位码）';
    loginCode.autocomplete = 'off';
    var loginRow = el('div', 'chatActions');
    loginMsg = el('div', 'chatStatus');
    loginBtn = el('button', 'btn chatSend chatLoginBtn', '登录');
    loginBtn.type = 'button';
    loginCancel = el('button', 'chatMini', '取消');
    loginCancel.type = 'button';
    loginRow.append(loginMsg, loginCancel, loginBtn);
    loginForm.append(loginCode, loginRow);

    /* 访客区 */
    guestBox = el('div', 'chatGuestBox');
    nickInput = el('input', 'chatNick');
    nickInput.type = 'text';
    nickInput.maxLength = 16;
    nickInput.placeholder = '昵称';
    nickInput.value = getNick();
    loginLink = el('button', 'chatMini chatLoginLink', '团员登录');
    loginLink.type = 'button';
    var nickRow = el('div', 'chatNickRow');
    nickRow.append(nickInput, loginLink);
    guestBox.appendChild(nickRow);

    bodyInput = el('textarea', 'chatInput');
    bodyInput.maxLength = 200;
    bodyInput.rows = 2;
    bodyInput.placeholder = '说点什么…（200 字以内）';

    var actions = el('div', 'chatActions');
    statusEl = el('div', 'chatStatus chatFootStatus');
    sendBtn = el('button', 'btn chatSend chatSendBtn', '发送');
    sendBtn.type = 'button';
    actions.append(statusEl, sendBtn);

    foot.append(memberBox, loginForm, guestBox, bodyInput, actions);
    panel.append(head, listEl, foot);
    root.append(panel, btn);
    document.body.appendChild(root);

    /* 事件 */
    btn.addEventListener('click', function () { setOpen(!open); });
    close.addEventListener('click', function () { setOpen(false); });
    sendBtn.addEventListener('click', send);
    bodyInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); }
    });
    loginLink.addEventListener('click', function () { showLogin(true); });
    loginCancel.addEventListener('click', function () { showLogin(false); });
    loginBtn.addEventListener('click', doLogin);
    loginCode.addEventListener('keydown', function (e) { if (e.key === 'Enter') doLogin(); });
    logoutBtn.addEventListener('click', function () {
      saveMember(null);
      applyIdentity();
      setStatus('已退出团员身份。');
    });
  }

  function setOpen(v) {
    open = v;
    panel.hidden = !v;
    btn.classList.toggle('active', v);
    try { sessionStorage.setItem(OPEN_KEY, v ? '1' : '0'); } catch (e) { /* 忽略 */ }
    if (v) {
      clearBadge();
      load().then(function () {
        if (listEl) listEl.scrollTop = listEl.scrollHeight;
      });
      setTimeout(function () { bodyInput.focus(); }, 120);
    }
    restartPoll();
  }

  function restartPoll() {
    if (polling) clearInterval(polling);
    polling = setInterval(load, open ? POLL_OPEN : POLL_CLOSED);
  }

  function start() {
    build();
    applyIdentity();
    renderBadge();
    load();
    restartPoll();
    try {
      if (sessionStorage.getItem(OPEN_KEY) === '1') setOpen(true);
    } catch (e) { /* 忽略 */ }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();