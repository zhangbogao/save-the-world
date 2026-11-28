/* ============================================================
   SOS团 · 社区广场
   发帖 / 评论 / 点赞。团员用入团码登录后免昵称、带认证标记。
   ============================================================ */
(function () {
  'use strict';

  if (!window.SosBackend || !SosBackend.configured) return;

  var MEMBER_KEY = 'sos-member';
  var NICK_KEY = 'sos-community-nick';

  var bodyEl = document.getElementById('composerBody');
  var nickEl = document.getElementById('composerNick');
  var countEl = document.getElementById('composerCount');
  var sendBtn = document.getElementById('composerSend');
  var statusEl = document.getElementById('composerStatus');
  var whoEl = document.getElementById('composerWho');
  var loginBtn = document.getElementById('composerLoginBtn');
  var loginBox = document.getElementById('composerLogin');
  var loginCode = document.getElementById('composerCode');
  var loginSubmit = document.getElementById('composerLoginSubmit');
  var loginCancel = document.getElementById('composerLoginCancel');
  var feedEl = document.getElementById('feed');
  var refreshBtn = document.getElementById('feedRefresh');
  if (!feedEl) return;

  var expanded = {};   // postId -> true 展开评论

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  /* ---------- 身份 ---------- */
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

  function getNick() {
    try { return localStorage.getItem(NICK_KEY) || ''; } catch (e) { return ''; }
  }
  function setNick(v) {
    try { localStorage.setItem(NICK_KEY, v); } catch (e) { /* 忽略 */ }
  }

  function applyIdentity() {
    var me = getMember();
    whoEl.textContent = '';
    if (me) {
      whoEl.appendChild(el('span', 'memberTag', '✓ 团员'));
      whoEl.appendChild(document.createTextNode(' ' + me.name + '（' + (me.identity || '普通人类') + '）'));
      nickEl.hidden = true;
      loginBtn.textContent = '退出';
      loginBtn.hidden = false;
      bodyEl.placeholder = '以 ' + me.name + ' 的身份发言…（500 字以内）';
    } else {
      whoEl.appendChild(document.createTextNode('以访客身份发言，需要填一个昵称'));
      nickEl.hidden = false;
      if (!nickEl.value) nickEl.value = getNick();
      loginBtn.textContent = '团员登录';
      loginBtn.hidden = false;
      bodyEl.placeholder = '说点什么…（500 字以内）';
    }
  }

  function setStatus(text, isError) {
    statusEl.textContent = text || '';
    statusEl.className = 'status' + (isError ? ' err' : '');
  }

  /* ---------- 发帖 ---------- */
  function publish() {
    var body = bodyEl.value.trim();
    var me = getMember();
    var nick = nickEl.value.trim();

    setStatus('');
    if (!body) { setStatus('内容不能为空。', true); bodyEl.focus(); return; }
    if (!me && !nick) { setStatus('请先填一个昵称，或登录团员身份。', true); nickEl.focus(); return; }

    sendBtn.disabled = true;
    sendBtn.textContent = '发布中…';

    SosBackend.createPost(me ? '' : nick, body, me ? me.code : null).then(function () {
      if (!me) setNick(nick);
      bodyEl.value = '';
      countEl.textContent = '0 / 500';
      setStatus('已发布。');
      return loadFeed();
    }).catch(function (err) {
      setStatus(err.message || String(err), true);
    }).then(function () {
      sendBtn.disabled = false;
      sendBtn.textContent = '发布';
    });
  }

  /* ---------- 时间 ---------- */
  function fmt(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    var p = function (n) { return String(n).padStart(2, '0'); };
    var now = new Date();
    var diff = (now - d) / 1000;
    if (diff < 60) return '刚刚';
    if (diff < 3600) return Math.floor(diff / 60) + ' 分钟前';
    if (d.toDateString() === now.toDateString()) return p(d.getHours()) + ':' + p(d.getMinutes());
    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function isLeader() {
    try { return !!SosBackend.currentUser(); } catch (e) { return false; }
  }

  function leaderDeleteBtn(onClick, label) {
    var b = el('button', 'leaderDel', label || '删除');
    b.type = 'button';
    b.addEventListener('click', function (e) {
      e.stopPropagation();
      b.disabled = true;
      b.textContent = '删除中…';
      onClick().catch(function (err) {
        setStatus(err.message || String(err), true);
        b.disabled = false;
        b.textContent = label || '删除';
      });
    });
    return b;
  }

  /* ---------- 渲染信息流 ---------- */
  function renderFeed(rows) {
    feedEl.textContent = '';
    if (!rows || !rows.length) {
      var e = el('div', 'empty', '还没有动态。发布第一条吧。');
      feedEl.appendChild(e);
      return;
    }
    rows.forEach(function (p) {
      feedEl.appendChild(postCard(p));
    });
  }

  function postCard(p) {
    var card = el('article', 'postCard');

    var head = el('div', 'postHead');
    var ava = el('span', 'postAva', String(p.nick || '?').trim().charAt(0) || '?');
    var who = el('div', 'postWho');
    var nameRow = el('div', 'postNameRow');
    nameRow.appendChild(el('b', null, p.nick));
    if (p.member_id) nameRow.appendChild(el('span', 'memberTag', '✓ 团员'));
    who.appendChild(nameRow);
    who.appendChild(el('span', 'postTime', fmt(p.created_at)));
    head.append(ava, who);

    var body = el('div', 'postBody', p.body);

    var actions = el('div', 'postActions');

    var likeBtn = el('button', 'postAct' + (p.i_liked ? ' on' : ''));
    likeBtn.type = 'button';
    likeBtn.appendChild(el('span', 'actIcon', '👍'));
    var likeNum = el('span', null, String(p.like_count || 0));
    likeBtn.appendChild(likeNum);
    likeBtn.addEventListener('click', function () {
      likeBtn.disabled = true;
      SosBackend.toggleLike(p.id).then(function (res) {
        var r = Array.isArray(res) ? res[0] : res;
        if (r) {
          p.i_liked = r.liked;
          p.like_count = r.like_count;
          likeBtn.classList.toggle('on', !!r.liked);
          likeNum.textContent = String(r.like_count);
        }
      }).catch(function (err) {
        setStatus(err.message || String(err), true);
      }).then(function () { likeBtn.disabled = false; });
    });

    var cmtBtn = el('button', 'postAct');
    cmtBtn.type = 'button';
    cmtBtn.appendChild(el('span', 'actIcon', '💬'));
    cmtBtn.appendChild(el('span', null, String(p.comment_count || 0)));
    cmtBtn.addEventListener('click', function () {
      expanded[p.id] = !expanded[p.id];
      var box = card.querySelector('.cmtBox');
      box.hidden = !expanded[p.id];
      if (expanded[p.id]) loadComments(p.id, box);
    });

    actions.append(likeBtn, cmtBtn);

    /* 团长：直接删除任意动态 */
    if (isLeader()) {
      actions.appendChild(leaderDeleteBtn(function () {
        return SosBackend.deletePost(p.id).then(function () {
          setStatus('已删除该动态。');
          return loadFeed();
        });
      }, '删除动态'));
    }

    card.append(head, body, actions);

    var cmtBox = el('div', 'cmtBox');
    cmtBox.hidden = true;
    card.appendChild(cmtBox);

    card._post = p;
    return card;
  }

  /* ---------- 评论 ---------- */
  function loadComments(postId, box) {
    box.textContent = '';
    box.appendChild(el('div', 'cmtLoading', '加载评论…'));

    SosBackend.getComments(postId).then(function (rows) {
      box.textContent = '';

      var list = el('div', 'cmtList');
      if (!rows || !rows.length) {
        list.appendChild(el('div', 'cmtEmpty', '还没有评论，来说两句。'));
      } else {
        rows.forEach(function (c) {
          var item = el('div', 'cmtItem');
          var head = el('div', 'cmtHead');
          head.appendChild(el('b', null, c.nick));
          if (c.member_id) head.appendChild(el('span', 'memberTag', '✓ 团员'));
          head.appendChild(el('span', 'cmtTime', fmt(c.created_at)));
          if (isLeader()) {
            head.appendChild(leaderDeleteBtn(function () {
              return SosBackend.deleteComment(c.id).then(function () {
                return loadComments(postId, box);
              });
            }));
          }
          item.append(head, el('div', 'cmtBody', c.body));
          list.appendChild(item);
        });
      }
      box.appendChild(list);

      /* 评论输入 */
      var form = el('div', 'cmtForm');
      var input = el('textarea', 'cmtInput');
      input.rows = 2;
      input.maxLength = 300;
      input.placeholder = '写评论…（300 字以内，Ctrl+Enter 发送）';

      var row = el('div', 'cmtFormRow');
      var nickInput = el('input', 'cmtNick');
      nickInput.type = 'text';
      nickInput.maxLength = 16;
      nickInput.placeholder = '昵称';

      var me = getMember();
      if (me) {
        nickInput.hidden = true;
        nickInput.value = me.name;
      } else {
        nickInput.value = getNick();
      }

      var btn = el('button', 'btn cmtSend', '评论');
      btn.type = 'button';
      var msg = el('span', 'chatStatus');

      function submit() {
        var body = input.value.trim();
        var me2 = getMember();
        var nick = me2 ? '' : nickInput.value.trim();
        msg.textContent = '';
        if (!body) { msg.textContent = '评论不能为空。'; return; }
        if (!me2 && !nick) { msg.textContent = '请填昵称。'; return; }

        btn.disabled = true;
        btn.textContent = '发送中…';
        SosBackend.createComment(postId, nick, body, me2 ? me2.code : null).then(function () {
          if (!me2) setNick(nick);
          input.value = '';
          loadComments(postId, box);
          var p = null;
          // 更新卡片上的评论计数
          SosBackend.getFeed(50).then(function (rows2) {
            var hit = (rows2 || []).filter(function (x) { return x.id === postId; })[0];
            if (hit) {
              var card = box.closest('.postCard');
              if (card) {
                var acts = card.querySelectorAll('.postAct');
                var cBtn = acts[1];
                if (cBtn) {
                  var num = cBtn.querySelectorAll('span')[1];
                  if (num) num.textContent = String(hit.comment_count);
                }
              }
            }
          }).catch(function () { /* 忽略 */ });
        }).catch(function (err) {
          msg.textContent = err.message || String(err);
        }).then(function () {
          btn.disabled = false;
          btn.textContent = '评论';
        });
      }

      btn.addEventListener('click', submit);
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); }
      });

      row.append(nickInput, btn);
      form.append(input, row, msg);
      box.appendChild(form);
    }).catch(function (err) {
      box.textContent = '';
      box.appendChild(el('div', 'cmtEmpty', '评论加载失败：' + (err.message || err)));
    });
  }

  /* ---------- 载入动态 ---------- */
  function loadFeed() {
    return SosBackend.getFeed(30).then(function (rows) {
      renderFeed(rows || []);
    }).catch(function (err) {
      feedEl.textContent = '';
      feedEl.appendChild(el('div', 'empty', '动态加载失败：' + (err.message || err)));
    });
  }

  /* ---------- 事件 ---------- */
  bodyEl.addEventListener('input', function () {
    countEl.textContent = bodyEl.value.length + ' / 500';
  });

  sendBtn.addEventListener('click', publish);

  refreshBtn.addEventListener('click', function () {
    refreshBtn.disabled = true;
    loadFeed().then(function () { refreshBtn.disabled = false; });
  });

  loginBtn.addEventListener('click', function () {
    var me = getMember();
    if (me) {
      saveMember(null);
      applyIdentity();
      setStatus('已退出团员身份。');
      return;
    }
    loginBox.hidden = !loginBox.hidden;
    if (!loginBox.hidden) loginCode.focus();
  });

  loginCancel.addEventListener('click', function () { loginBox.hidden = true; });

  loginSubmit.addEventListener('click', function () {
    var code = loginCode.value.trim();
    if (!code) return;
    loginSubmit.disabled = true;
    loginSubmit.textContent = '验证中…';
    SosBackend.memberLogin(code).then(function (row) {
      saveMember({ name: row.name, identity: row.identity, code: code.toUpperCase(), at: Date.now() });
      loginBox.hidden = true;
      loginCode.value = '';
      applyIdentity();
      setStatus('已登录为 ' + row.name + '。');
    }).catch(function (err) {
      setStatus(err.message || String(err), true);
    }).then(function () {
      loginSubmit.disabled = false;
      loginSubmit.textContent = '登录';
    });
  });

  loginCode.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') loginSubmit.click();
  });

  /* ---------- 启动 ---------- */
  applyIdentity();
  loadFeed();
})();