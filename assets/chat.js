/* ============================================================
   SOS团 · 闲聊室（浮动聊天窗）
   - 右下角气泡，点开是聊天面板
   - 消息存 Supabase public.messages，5 秒轮询刷新
   - 昵称记在本地，首次需要填
   - 发送冷却 20 秒，防刷屏
   ============================================================ */
(function () {
  'use strict';

  if (!window.SosBackend || !SosBackend.configured) return;

  var NICK_KEY = 'sos-chat-nick';
  var LAST_KEY = 'sos-chat-last';      // 上次发送时间
  var MINE_KEY = 'sos-chat-mine';      // 自己发过的消息 id
  var OPEN_KEY = 'sos-chat-open';      // 本次会话是否展开
  var POLL_OPEN = 5000;
  var POLL_CLOSED = 20000;
  var COOLDOWN = 20000;

  var open = false;
  var polling = null;
  var messages = [];
  var root, btn, panel, listEl, nickInput, bodyInput, sendBtn, statusEl, badgeEl;

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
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

  /* ---------- 渲染 ---------- */
  function render() {
    if (!listEl) return;
    var nearBottom = listEl.scrollHeight - listEl.scrollTop - listEl.clientHeight < 60;
    listEl.textContent = '';

    if (!messages.length) {
      listEl.appendChild(el('div', 'chatEmpty', '还没有人说话。发第一条吧。'));
      return;
    }

    var mine = myIds();
    messages.forEach(function (m) {
      var row = el('div', 'chatMsg' + (mine.indexOf(m.id) !== -1 ? ' mine' : ''));

      var head = el('div', 'chatHead');
      head.appendChild(el('b', null, m.nick));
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
    statusEl.className = 'chatStatus' + (isError ? ' err' : '');
  }

  /* ---------- 拉取 ---------- */
  function load() {
    return SosBackend.listMessages().then(function (rows) {
      var prevCount = messages.length;
      messages = rows;
      render();
      if (!open && rows.length > prevCount && prevCount > 0) bumpBadge(rows.length - prevCount);
    }).catch(function () { /* 静默 */ });
  }

  var unread = 0;
  function bumpBadge(n) {
    unread += n;
    renderBadge();
  }
  function clearBadge() {
    unread = 0;
    renderBadge();
  }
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

  function send() {
    if (!sendBtn || sendBtn.disabled) return;
    var nick = nickInput.value.trim();
    var body = bodyInput.value.trim();
    setStatus('');

    if (!nick) { setStatus('请先填一个昵称。', true); nickInput.focus(); return; }
    if (!body) { setStatus('消息不能为空。', true); bodyInput.focus(); return; }

    var left = cooldownLeft();
    if (left > 0) { setStatus('太频繁了，' + left + ' 秒后再发。', true); return; }

    setNick(nick);
    sendBtn.disabled = true;
    sendBtn.textContent = '发送中…';

    SosBackend.sendMessage(nick, body).then(function (rows) {
      var created = Array.isArray(rows) && rows[0];
      if (created && created.id) markMine(created.id);
      try { localStorage.setItem(LAST_KEY, String(Date.now())); } catch (e) { /* 忽略 */ }
      bodyInput.value = '';
      setStatus('已发送。');
      return load();
    }).catch(function (err) {
      setStatus(err.message || String(err), true);
    }).then(function () {
      sendBtn.disabled = false;
      sendBtn.textContent = '发送';
    });
  }

  /* ---------- 组装 ---------- */
  function build() {
    root = el('div', 'chatRoot');

    btn = el('button', 'chatBtn');
    btn.type = 'button';
    btn.title = '闲聊室';
    var icon = el('span', 'chatIcon', '💬');
    badgeEl = el('span', 'chatBadge');
    badgeEl.hidden = true;
    btn.append(icon, badgeEl);

    panel = el('div', 'chatPanel');
    panel.hidden = true;

    var head = el('div', 'chatTop');
    var title = el('div', 'chatTitle');
    title.appendChild(el('b', null, '闲聊室'));
    title.appendChild(el('span', null, 'SOS 团 · 分享日常'));
    var close = el('button', 'chatClose', '×');
    close.type = 'button';
    close.setAttribute('aria-label', '关闭聊天');
    head.append(title, close);

    listEl = el('div', 'chatList');

    var foot = el('div', 'chatFoot');
    nickInput = el('input', 'chatNick');
    nickInput.type = 'text';
    nickInput.maxLength = 16;
    nickInput.placeholder = '昵称';
    nickInput.value = getNick();

    bodyInput = el('textarea', 'chatInput');
    bodyInput.maxLength = 200;
    bodyInput.rows = 2;
    bodyInput.placeholder = '说点什么…（200 字以内）';

    var actions = el('div', 'chatActions');
    statusEl = el('div', 'chatStatus');
    sendBtn = el('button', 'btn chatSend', '发送');
    sendBtn.type = 'button';
    actions.append(statusEl, sendBtn);

    foot.append(nickInput, bodyInput, actions);
    panel.append(head, listEl, foot);
    root.append(panel, btn);
    document.body.appendChild(root);

    btn.addEventListener('click', function () {
      setOpen(!open);
    });
    close.addEventListener('click', function () { setOpen(false); });
    sendBtn.addEventListener('click', send);
    bodyInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        send();
      }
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
    renderBadge();
    load();
    restartPoll();

    // 恢复上次展开状态（本会话）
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