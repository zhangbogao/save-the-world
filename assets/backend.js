/* ============================================================
   SOS团 · 后端封装（Supabase REST，无第三方 SDK 依赖）

   两种模式：
     - 未配置：configured = false，页面退回 localStorage（离线可玩）
     - 已配置：走 Supabase PostgREST + Auth

   权限由 Supabase RLS 决定，前端只负责发请求：
     anon  : 可 insert(pending)；只能 select(status=approved)
     登录者: 仅 admins 表内的邮箱可读写全部
   ============================================================ */
(function () {
  'use strict';

  var cfg = window.SOS_CONFIG || {};
  var URL_BASE = String(cfg.supabaseUrl || '').replace(/\/+$/, '');
  var ANON_KEY = String(cfg.supabaseAnonKey || '');
  var TABLE = 'applications';
  var SESSION_KEY = 'sos-admin-session';

  function configured() {
    return /^https?:\/\/.+/.test(URL_BASE) && ANON_KEY.length > 20;
  }

  /* ---------------- 会话（sessionStorage，关标签页即失效） ---------------- */
  function readSession() {
    try {
      var raw = sessionStorage.getItem(SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  function writeSession(s) {
    try {
      if (s) sessionStorage.setItem(SESSION_KEY, JSON.stringify(s));
      else sessionStorage.removeItem(SESSION_KEY);
    } catch (e) { /* 忽略 */ }
  }

  /* ---------------- 基础请求 ---------------- */
  function headers(token, extra) {
    var h = {
      'apikey': ANON_KEY,
      'Authorization': 'Bearer ' + (token || ANON_KEY),
      'Content-Type': 'application/json'
    };
    if (extra) for (var k in extra) h[k] = extra[k];
    return h;
  }

  async function request(path, options) {
    options = options || {};
    var res = await fetch(URL_BASE + path, {
      method: options.method || 'GET',
      headers: headers(options.token, options.headers),
      body: options.body ? JSON.stringify(options.body) : undefined
    });

    var text = await res.text();
    var data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }

    if (!res.ok) {
      var msg = (data && (data.message || data.error_description || data.msg || data.hint)) || ('请求失败（HTTP ' + res.status + '）');
      var err = new Error(msg);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  /* ---------------- 公开接口 ---------------- */

  // 提交申请：只能写入 pending 状态（服务端 RLS 兜底）
  function submit(payload) {
    return request('/rest/v1/' + TABLE, {
      method: 'POST',
      headers: { 'Prefer': 'return=minimal' },
      body: {
        name: String(payload.name || '').trim(),
        identity: payload.identity || '普通人类',
        reason: String(payload.reason || '').trim().slice(0, 120),
        status: 'pending'
      }
    });
  }

  // 公开名簿：只拿已通过的
  function listApproved() {
    return request('/rest/v1/' + TABLE +
      '?select=id,name,identity,reason,created_at' +
      '&status=eq.approved' +
      '&order=created_at.desc&limit=60');
  }

  /* ---------------- 公告 ---------------- */

  // 公开：只取最新一条 active 公告
  function latestAnnouncement() {
    return request('/rest/v1/announcements' +
      '?select=id,body,created_at' +
      '&active=eq.true' +
      '&order=created_at.desc&limit=1'
    ).then(function (rows) {
      return Array.isArray(rows) && rows.length ? rows[0] : null;
    });
  }

  /* ---------------- 团员身份 ---------------- */

  // 仅凭入团码校验身份（由数据库 SECURITY DEFINER 函数完成，前端读不到码表）
  function memberLogin(code) {
    return request('/rest/v1/rpc/member_login', {
      method: 'POST',
      body: { p_code: String(code || '').trim() }
    }).then(function (rows) {
      if (!Array.isArray(rows) || !rows.length) throw new Error('入团码不正确，或审核已撤销。');
      return rows[0];
    });
  }

  /* ---------------- 社区广场（帖子 / 评论 / 点赞） ---------------- */

  // 客户端标识：一台浏览器一个，用于去重点赞
  function clientKey() {
    var KEY = 'sos-client-id';
    try {
      var v = localStorage.getItem(KEY);
      if (v && v.length >= 8) return v;
      var id = 'c' + Math.random().toString(36).slice(2) + Date.now().toString(36);
      localStorage.setItem(KEY, id);
      return id;
    } catch (e) {
      return 'c' + Math.random().toString(36).slice(2) + Date.now().toString(36);
    }
  }

  function getFeed(limit) {
    return request('/rest/v1/rpc/get_feed', {
      method: 'POST',
      body: { p_client: clientKey(), p_limit: limit || 30 }
    });
  }

  function getComments(postId) {
    return request('/rest/v1/rpc/get_comments', {
      method: 'POST',
      body: { p_post_id: postId }
    });
  }

  function createPost(nick, body, code) {
    return request('/rest/v1/rpc/create_post', {
      method: 'POST',
      body: {
        p_nick: String(nick || '').trim(),
        p_body: String(body || '').trim(),
        p_code: code ? String(code).trim() : null
      }
    });
  }

  // 团长发帖：带上登录令牌，服务端据此识别团长身份
  function createPostAsLeader(body) {
    return withAuth(function (token) {
      return request('/rest/v1/rpc/create_post', {
        method: 'POST',
        token: token,
        body: { p_nick: '', p_body: String(body || '').trim(), p_code: null }
      });
    });
  }

  function createComment(postId, nick, body, code) {
    return request('/rest/v1/rpc/create_comment', {
      method: 'POST',
      body: {
        p_post_id: postId,
        p_nick: String(nick || '').trim(),
        p_body: String(body || '').trim(),
        p_code: code ? String(code).trim() : null
      }
    });
  }

  // 团长评论：同上
  function createCommentAsLeader(postId, body) {
    return withAuth(function (token) {
      return request('/rest/v1/rpc/create_comment', {
        method: 'POST',
        token: token,
        body: { p_post_id: postId, p_nick: '', p_body: String(body || '').trim(), p_code: null }
      });
    });
  }

  function toggleLike(postId) {
    return request('/rest/v1/rpc/toggle_like', {
      method: 'POST',
      body: { p_post_id: postId, p_client: clientKey() }
    });
  }

  /* ---------------- 访客身份（自动匿名登录） ---------------- */

  var USER_SESSION_KEY = 'sos-user-session';
  var refreshPromise = null;

  function readUserSession() {
    try {
      var s = JSON.parse(localStorage.getItem(USER_SESSION_KEY) || 'null');
      return s && s.access_token ? s : null;
    } catch (e) { return null; }
  }

  function writeUserSession(s) {
    try {
      if (s) localStorage.setItem(USER_SESSION_KEY, JSON.stringify(s));
      else localStorage.removeItem(USER_SESSION_KEY);
    } catch (e) { /* 忽略 */ }
  }

  function toSession(data) {
    return {
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      user_id: data.user && data.user.id,
      expires_at: Date.now() + ((data.expires_in || 3600) * 1000) - 60000
    };
  }

  // 匿名注册（每个浏览器一个稳定身份，不涉及邮箱密码）
  async function signInAnonymously() {
    var data = await request('/auth/v1/signup', {
      method: 'POST',
      body: { data: {}, gotrue_meta_security: {} }
    });
    var s = toSession(data);
    writeUserSession(s);
    return s;
  }

  async function refreshUserSession(session) {
    var data = await request('/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      body: { refresh_token: session.refresh_token }
    });
    var s = toSession(data);
    writeUserSession(s);
    return s;
  }

  // 确保有一个可用身份；返回 session
  async function ensureUser() {
    var s = readUserSession();
    if (s && Date.now() < s.expires_at) return s;

    if (refreshPromise) return refreshPromise;
    refreshPromise = (async function () {
      try {
        if (s && s.refresh_token) {
          return await refreshUserSession(s);
        }
        return await signInAnonymously();
      } catch (e) {
        // refresh 失败就重新匿名注册
        writeUserSession(null);
        return await signInAnonymously();
      } finally {
        refreshPromise = null;
      }
    })();
    return refreshPromise;
  }

  // 查询"我"的申请（返回 null 表示还没提交过）
  async function myApplication() {
    var s = await ensureUser();
    var rows = await request(
      '/rest/v1/applications?select=id,name,identity,reason,status,created_at' +
      '&user_id=eq.' + encodeURIComponent(s.user_id) +
      '&order=created_at.desc&limit=1',
      { token: s.access_token }
    );
    return Array.isArray(rows) && rows.length ? rows[0] : null;
  }

  // 以当前身份提交申请
  async function submitApplication(payload) {
    var s = await ensureUser();
    return request('/rest/v1/applications', {
      method: 'POST',
      token: s.access_token,
      headers: { 'Prefer': 'return=representation' },
      body: {
        name: String(payload.name || '').trim(),
        identity: payload.identity || '普通人类',
        reason: String(payload.reason || '').trim().slice(0, 120),
        status: 'pending',
        user_id: s.user_id
      }
    });
  }

  function currentUserId() {
    var s = readUserSession();
    return s ? s.user_id : null;
  }

  /* ---------------- 管理员 ---------------- */

  async function login(email, password) {
    var data = await request('/auth/v1/token?grant_type=password', {
      method: 'POST',
      body: { email: email, password: password }
    });
    var session = {
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_at: Date.now() + ((data.expires_in || 3600) * 1000) - 60000,
      email: (data.user && data.user.email) || email
    };
    writeSession(session);
    return session;
  }

  async function refresh(session) {
    if (!session || !session.refresh_token) return null;
    try {
      var data = await request('/auth/v1/token?grant_type=refresh_token', {
        method: 'POST',
        body: { refresh_token: session.refresh_token }
      });
      var next = {
        access_token: data.access_token,
        refresh_token: data.refresh_token,
        expires_at: Date.now() + ((data.expires_in || 3600) * 1000) - 60000,
        email: (data.user && data.user.email) || session.email
      };
      writeSession(next);
      return next;
    } catch (e) {
      writeSession(null);
      return null;
    }
  }

  async function withAuth(fn) {
    var session = readSession();
    if (!session) throw new Error('请先登录。');
    if (Date.now() > session.expires_at) {
      session = await refresh(session);
      if (!session) throw new Error('登录已过期，请重新登录。');
    }
    try {
      return await fn(session.access_token);
    } catch (e) {
      if (e.status === 401 && session.refresh_token) {
        var renewed = await refresh(session);
        if (!renewed) throw new Error('登录已过期，请重新登录。');
        return await fn(renewed.access_token);
      }
      throw e;
    }
  }

  function listAll() {
    return withAuth(function (token) {
      return request('/rest/v1/' + TABLE +
        '?select=id,name,identity,reason,status,created_at' +
        '&order=created_at.desc&limit=200', { token: token });
    });
  }

  function setStatus(id, status) {
    return withAuth(function (token) {
      return request('/rest/v1/' + TABLE + '?id=eq.' + encodeURIComponent(id), {
        method: 'PATCH',
        token: token,
        headers: { 'Prefer': 'return=representation' },
        body: { status: status }
      });
    });
  }

  async function logout() {
    var session = readSession();
    writeSession(null);
    if (!session) return;
    try {
      await request('/auth/v1/logout', { method: 'POST', token: session.access_token });
    } catch (e) { /* 本地已清除即可 */ }
  }

  /* ---------------- 公告管理（仅管理员） ---------------- */

  function listAnnouncements() {
    return withAuth(function (token) {
      return request('/rest/v1/announcements' +
        '?select=id,body,active,created_at' +
        '&order=created_at.desc&limit=50', { token: token });
    });
  }

  function createAnnouncement(body) {
    var text = String(body || '').trim().slice(0, 200);
    if (!text) return Promise.reject(new Error('公告内容不能为空。'));
    return withAuth(function (token) {
      return request('/rest/v1/announcements', {
        method: 'POST',
        token: token,
        headers: { 'Prefer': 'return=representation' },
        body: { body: text, active: true }
      });
    });
  }

  function setAnnouncementActive(id, active) {
    return withAuth(function (token) {
      return request('/rest/v1/announcements?id=eq.' + encodeURIComponent(id), {
        method: 'PATCH',
        token: token,
        headers: { 'Prefer': 'return=representation' },
        body: { active: !!active }
      });
    });
  }

  function deleteAnnouncement(id) {
    return withAuth(function (token) {
      return request('/rest/v1/announcements?id=eq.' + encodeURIComponent(id), {
        method: 'DELETE',
        token: token
      });
    });
  }

  function currentUser() {
    var s = readSession();
    return s ? s.email : null;
  }

  /* ---------------- 闲聊室管理（仅管理员） ---------------- */

  // 管理员：查看所有入团码（用于发给团员）
  function listMemberCodes() {
    return withAuth(function (token) {
      return request('/rest/v1/member_codes?select=application_id,code,created_at&limit=500', { token: token });
    });
  }

  /* ---------------- 社区管理（仅管理员） ---------------- */

  function listAllPosts() {
    return withAuth(function (token) {
      return request('/rest/v1/posts' +
        '?select=id,nick,body,visible,created_at' +
        '&order=created_at.desc&limit=100', { token: token });
    });
  }

  function deletePost(id) {
    return withAuth(function (token) {
      return request('/rest/v1/posts?id=eq.' + encodeURIComponent(id), {
        method: 'DELETE',
        token: token
      });
    });
  }

  function listAllComments() {
    return withAuth(function (token) {
      return request('/rest/v1/comments' +
        '?select=id,post_id,nick,body,visible,created_at' +
        '&order=created_at.desc&limit=100', { token: token });
    });
  }

  function deleteComment(id) {
    return withAuth(function (token) {
      return request('/rest/v1/comments?id=eq.' + encodeURIComponent(id), {
        method: 'DELETE',
        token: token
      });
    });
  }

  window.SosBackend = {
    configured: configured(),
    submit: submit,
    listApproved: listApproved,
    ensureUser: ensureUser,
    myApplication: myApplication,
    submitApplication: submitApplication,
    currentUserId: currentUserId,
    login: login,
    logout: logout,
    listAll: listAll,
    setStatus: setStatus,
    currentUser: currentUser,
    latestAnnouncement: latestAnnouncement,
    listAnnouncements: listAnnouncements,
    createAnnouncement: createAnnouncement,
    setAnnouncementActive: setAnnouncementActive,
    deleteAnnouncement: deleteAnnouncement,
    memberLogin: memberLogin,
    listMemberCodes: listMemberCodes,
    clientKey: clientKey,
    getFeed: getFeed,
    getComments: getComments,
    createPost: createPost,
    createPostAsLeader: createPostAsLeader,
    createComment: createComment,
    createCommentAsLeader: createCommentAsLeader,
    toggleLike: toggleLike,
    listAllPosts: listAllPosts,
    deletePost: deletePost,
    listAllComments: listAllComments,
    deleteComment: deleteComment
  };
})();