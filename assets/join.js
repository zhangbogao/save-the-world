/* ============================================================
   SOS团 · 入团申请
   两种模式：
     A. 本地模式（未配置 Supabase）：写 localStorage['sos-applicants']
     B. 云端模式（已配置）：提交到 Supabase，公开名簿只显示 status=approved
   ============================================================ */
(function () {
  'use strict';

  var KEY = 'sos-applicants';      // 本地模式存储键
  var MAX_LIST = 50;
  var MY_KEY = 'sos-my-apps';      // 云端模式：本机提交过的名字（防重名/自我提示）

  var form       = document.getElementById('joinForm');
  if (!form) return;

  var nameEl     = document.getElementById('fName');
  var idEl       = document.getElementById('fIdentity');
  var reasonEl   = document.getElementById('fReason');
  var nameErr    = document.getElementById('nameErr');
  var reasonHint = document.getElementById('reasonHint');
  var joinBtn    = document.getElementById('joinBtn');
  var exportBtn  = document.getElementById('exportBtn');
  var clearBtn   = document.getElementById('clearBtn');
  var listEl     = document.getElementById('list');
  var countEl    = document.getElementById('count');
  var statusEl   = document.getElementById('submitStatus');
  var modeNote   = document.getElementById('modeNote');
  var rosterNote = document.getElementById('rosterNote');
  var localTools = document.getElementById('localTools');
  var honeypot   = document.getElementById('fWebsite');

  var cloud = !!(window.SosBackend && window.SosBackend.configured);

  /* ---------------- 公共小工具 ---------------- */
  function fmtDate(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    var p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) +
           ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function setStatus(text, isError) {
    if (!statusEl) return;
    statusEl.textContent = text || '';
    statusEl.className = 'status' + (isError ? ' err' : '');
  }

  function readJSON(key, fallback) {
    try {
      var v = JSON.parse(localStorage.getItem(key) || 'null');
      return v === null ? fallback : v;
    } catch (e) { return fallback; }
  }

  function writeJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* 忽略 */ }
  }

  reasonEl.addEventListener('input', function () {
    reasonHint.textContent = reasonEl.value.length + ' / 120';
  });

  nameEl.addEventListener('input', function () {
    if (nameErr.textContent) nameErr.textContent = '';
  });

  /* ============================================================
     云端模式
     ============================================================ */
  if (cloud) {
    initCloud();
    return;
  }

  function initCloud() {
    modeNote.textContent = '填写后点击提交，申请会进入待审队列；团长通过后才会出现在公开名簿。';
    rosterNote.textContent = '※ 公开名簿只显示已通过审核的团员；你的申请在通过前不会公开。';
    localTools.hidden = true;
    if (exportBtn) exportBtn.hidden = true;
    countEl.textContent = '已通过 0 位团员';

    var approved = [];

    function myApps() { return readJSON(MY_KEY, []); }

    function renderApproved() {
      countEl.textContent = '已通过 ' + approved.length + ' 位团员';
      listEl.textContent = '';
      if (!approved.length) {
        var empty = document.createElement('div');
        empty.className = 'empty';
        empty.textContent = '还没有通过审核的团员。提交申请，成为第一个。';
        listEl.appendChild(empty);
        return;
      }
      approved.forEach(function (a, i) {
        var row = document.createElement('div');
        row.className = 'applicant';

        var no = document.createElement('span');
        no.className = 'no';
        no.textContent = 'No.' + String(approved.length - i).padStart(2, '0');

        var name = document.createElement('b');
        name.textContent = a.name;

        var meta = document.createElement('span');
        var when = fmtDate(a.created_at);
        meta.textContent = '（' + a.identity + '）' +
          (a.reason ? ' — ' + a.reason : '') +
          (when ? ' · ' + when : '');

        row.append(no, name, meta);
        listEl.appendChild(row);
      });
    }

    function loadApproved() {
      return SosBackend.listApproved().then(function (rows) {
        approved = Array.isArray(rows) ? rows : [];
        renderApproved();
      }).catch(function (e) {
        setStatus('名簿加载失败：' + (e.message || e), true);
      });
    }

    /* ---------- 我的申请状态 ---------- */
    var myState = document.getElementById('myState');
    var myStateBox = document.getElementById('myStateBox');

    function showMyState(app) {
      if (!myStateBox) return;
      myStateBox.hidden = !app;
      if (!app) return;
      myState.textContent = '';
      if (app.status === 'pending') {
        myState.className = 'myState pending';
        myState.appendChild(document.createTextNode('⏳ 你已提交申请（' + app.name + '），等待团长审阅。'));
        var tip = document.createElement('span');
        tip.className = 'myStateTip';
        tip.textContent = '为了防止刷屏，同一个浏览器只能提交一份申请。想改名请等审核结果，或联系团长。';
        myState.appendChild(tip);
        form.hidden = true;
      } else if (app.status === 'approved') {
        myState.className = 'myState approved';
        myState.appendChild(document.createTextNode('✅ 你的申请已通过！你现在是团员（' + app.name + '）。'));
        var tip2 = document.createElement('span');
        tip2.className = 'myStateTip';
        tip2.textContent = '到「团员名簿」可以领取团员证；用入团码可在社区广场以团员身份发言。';
        myState.appendChild(tip2);
        form.hidden = true;
      } else {
        myState.className = 'myState rejected';
        myState.appendChild(document.createTextNode('❌ 你的上一份申请（' + app.name + '）未通过，可以修改后重新提交。'));
        form.hidden = false;
      }
    }

    function refreshMyState() {
      return SosBackend.myApplication().then(function (app) {
        showMyState(app);
        return app;
      }).catch(function () { /* 忽略 */ return null; });
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (joinBtn.disabled) return;
      nameErr.textContent = '';
      setStatus('');

      var name = nameEl.value.trim();
      if (!name) {
        nameErr.textContent = '请先填写你的名字。';
        nameEl.focus();
        return;
      }
      if (honeypot && honeypot.value) {
        // 反垃圾：假装成功，实际不发请求
        joinBtn.textContent = '已受理 ✓';
        setTimeout(function () { joinBtn.textContent = '提交申请'; }, 1400);
        return;
      }

      var taken = approved.some(function (a) { return a.name === name; }) ||
                  myApps().some(function (a) { return a.name === name; });
      if (taken) {
        nameErr.textContent = '名簿里已经有一位「' + name + '」了，换个称呼吧。';
        nameEl.focus();
        return;
      }

      joinBtn.disabled = true;
      joinBtn.textContent = '提交中…';
      setStatus('正在提交…');

      SosBackend.submitApplication({
        name: name,
        identity: idEl.value,
        reason: reasonEl.value.trim()
      }).then(function () {
        var mine = myApps();
        mine.push({ name: name, at: new Date().toISOString() });
        writeJSON(MY_KEY, mine);
        setStatus('已提交，等待团长审阅。通过后会出现在上方名簿。');
        form.reset();
        reasonHint.textContent = '0 / 120';
        joinBtn.textContent = '已提交 ✓';
        if (window.SosAch) window.SosAch.unlock('apply');
        setTimeout(function () {
          joinBtn.disabled = false;
          joinBtn.textContent = '提交申请';
        }, 1600);
        return refreshMyState();
      }).catch(function (err) {
        var m = err.message || String(err);
        if (m.indexOf('duplicate key') !== -1 || m.indexOf('23505') !== -1 || m.indexOf('applications_one_active_per_user') !== -1) {
          setStatus('你已经提交过一份申请了，请等待团长审阅。', true);
          refreshMyState();
        } else if (m.indexOf('row-level security') !== -1) {
          setStatus('提交被拒绝：请刷新页面后重试（身份校验失效）。', true);
        } else {
          setStatus('提交失败：' + m, true);
        }
        joinBtn.disabled = false;
        joinBtn.textContent = '提交申请';
      });
    });

    loadApproved();
    refreshMyState();
    initLeaderReview(loadApproved);
    return;
  }

  /* ============================================================
     团长内嵌审核：登录团长后，在申请页直接通过/驳回
     ============================================================ */
  function initLeaderReview(refreshRoster) {
    var section = document.getElementById('reviewSection');
    var listEl = document.getElementById('reviewList');
    var countEl = document.getElementById('reviewCount');
    var msgEl = document.getElementById('reviewMsg');
    var refreshBtn = document.getElementById('reviewRefresh');
    if (!section || !listEl) return;

    function isLeader() {
      return !!(window.SosAuth && window.SosAuth.isLeader());
    }

    function msg(text, isError) {
      msgEl.textContent = text || '';
      msgEl.className = 'status' + (isError ? ' err' : '');
    }

    function renderRows(rows) {
      listEl.textContent = '';
      countEl.textContent = rows.length + ' 份待审';

      if (!rows.length) {
        var e = document.createElement('div');
        e.className = 'reviewEmpty';
        e.textContent = '没有待审申请。全部处理完了。';
        listEl.appendChild(e);
        return;
      }

      rows.forEach(function (a) {
        var card = document.createElement('div');
        card.className = 'reviewCard';

        var row1 = document.createElement('div');
        row1.className = 'row1';
        var name = document.createElement('b');
        name.textContent = a.name;
        var idt = document.createElement('span');
        idt.className = 'tag';
        idt.textContent = a.identity;
        var meta = document.createElement('span');
        meta.className = 'meta2';
        meta.textContent = fmtDate(a.created_at) || '';
        row1.append(name, idt, meta);

        var reason = document.createElement('div');
        reason.className = 'reason';
        reason.textContent = a.reason ? '理由：' + a.reason : '（未填写理由）';

        var acts = document.createElement('div');
        acts.className = 'acts';

        function mkBtn(label, status, cls) {
          var b = document.createElement('button');
          b.type = 'button';
          b.className = 'btn ' + (cls || '');
          b.textContent = label;
          b.addEventListener('click', function () {
            b.disabled = true;
            msg('正在处理「' + a.name + '」…');
            SosBackend.setStatus(a.id, status).then(function () {
              msg('已' + (status === 'approved' ? '通过' : '驳回') + '「' + a.name + '」。');
              return (refreshRoster ? refreshRoster() : Promise.resolve());
            }).then(function () {
              return load();
            }).catch(function (err) {
              msg(err.message || String(err), true);
              b.disabled = false;
            });
          });
          return b;
        }

        acts.append(mkBtn('通过', 'approved', ''), mkBtn('驳回', 'rejected', 'ghost'));
        card.append(row1, reason, acts);
        listEl.appendChild(card);
      });
    }

    function load() {
      return SosBackend.listAll().then(function (rows) {
        var pending = (rows || []).filter(function (r) { return r.status === 'pending'; });
        renderRows(pending);
      }).catch(function (err) {
        msg(err.message || String(err), true);
      });
    }

    function sync() {
      var leader = isLeader();
      section.hidden = !leader;
      if (leader) load();
    }

    refreshBtn.addEventListener('click', function () {
      refreshBtn.disabled = true;
      load().then(function () { refreshBtn.disabled = false; });
    });

    document.addEventListener('sos-auth-changed', sync);
    sync();
  }

  /* ============================================================
     本地模式（原有逻辑）
     ============================================================ */
  var clearArmed = false;
  var clearTimer = null;

  function load() {
    var list = readJSON(KEY, []);
    return Array.isArray(list) ? list : [];
  }

  function save(list) {
    try { localStorage.setItem(KEY, JSON.stringify(list)); }
    catch (e) { nameErr.textContent = '浏览器存储不可用（可能是隐私模式），本次申请无法保存。'; }
  }

  function render() {
    var list = load();
    countEl.textContent = '已收到 ' + list.length + ' 份入团申请';
    listEl.textContent = '';

    if (!list.length) {
      var empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = '名簿还是空的。团长正在等你。';
      listEl.appendChild(empty);
      return;
    }

    list.slice().reverse().forEach(function (a) {
      var row = document.createElement('div');
      row.className = 'applicant';

      var no = document.createElement('span');
      no.className = 'no';
      no.textContent = 'No.' + String(a.no).padStart(2, '0');

      var name = document.createElement('b');
      name.textContent = a.name;

      var meta = document.createElement('span');
      var when = fmtDate(a.at);
      meta.textContent = '（' + a.identity + '）' +
        (a.reason ? ' — ' + a.reason : '') +
        (when ? ' · ' + when : '');

      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'del';
      del.textContent = '删除';
      del.setAttribute('aria-label', '删除 ' + a.name + ' 的申请');
      del.addEventListener('click', function () {
        var next = load().filter(function (item) { return item.no !== a.no; });
        save(next);
        render();
      });

      row.append(no, name, meta, del);
      listEl.appendChild(row);
    });
  }

  function submitLocal(e) {
    e.preventDefault();
    var name = nameEl.value.trim();
    nameErr.textContent = '';
    setStatus('');

    if (!name) {
      nameErr.textContent = '请先填写你的名字。';
      nameEl.focus();
      return;
    }

    var list = load();
    if (list.some(function (a) { return a.name === name; })) {
      nameErr.textContent = '名簿里已经有一位「' + name + '」了，换个称呼吧。';
      nameEl.focus();
      return;
    }
    if (list.length >= MAX_LIST) {
      nameErr.textContent = '本机名簿已满（' + MAX_LIST + ' 份），请先清理旧记录。';
      return;
    }

    list.push({
      no: list.length + 1,
      name: name,
      identity: idEl.value,
      reason: reasonEl.value.trim().slice(0, 120),
      at: new Date().toISOString()
    });
    save(list);
    render();

    form.reset();
    reasonHint.textContent = '0 / 120';
    joinBtn.textContent = '已受理 ✓';
    if (window.SosAch) window.SosAch.unlock('apply');
    joinBtn.disabled = true;
    setTimeout(function () {
      joinBtn.textContent = '提交申请';
      joinBtn.disabled = false;
    }, 1400);
  }

  function exportJSON() {
    var list = load();
    if (!list.length) {
      nameErr.textContent = '还没有可导出的申请。';
      return;
    }
    var blob = new Blob([JSON.stringify(list, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    var d = new Date();
    var p = function (n) { return String(n).padStart(2, '0'); };
    a.href = url;
    a.download = 'sos-applicants-' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function clearAll() {
    if (!clearArmed) {
      clearArmed = true;
      clearBtn.textContent = '再点一次确认清空';
      clearTimer = setTimeout(function () {
        clearArmed = false;
        clearBtn.textContent = '清空本机申请记录';
      }, 3000);
      return;
    }
    clearTimeout(clearTimer);
    clearArmed = false;
    clearBtn.textContent = '清空本机申请记录';
    save([]);
    nameErr.textContent = '';
    render();
  }

  form.addEventListener('submit', submitLocal);
  if (exportBtn) exportBtn.addEventListener('click', exportJSON);
  clearBtn.addEventListener('click', clearAll);

  render();
})();