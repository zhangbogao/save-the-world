/* ============================================================
   SOS团 · 入团申请（纯前端，localStorage 持久化）
   数据键：sos-applicants  →  [{ no, name, identity, reason, at }]
   ============================================================ */
(function () {
  'use strict';

  var KEY = 'sos-applicants';
  var MAX_LIST = 50;               // 最多保存条数，防止本地存储无限增长
  var form      = document.getElementById('joinForm');
  var nameEl    = document.getElementById('fName');
  var idEl      = document.getElementById('fIdentity');
  var reasonEl  = document.getElementById('fReason');
  var nameErr   = document.getElementById('nameErr');
  var reasonHint= document.getElementById('reasonHint');
  var joinBtn   = document.getElementById('joinBtn');
  var exportBtn = document.getElementById('exportBtn');
  var clearBtn  = document.getElementById('clearBtn');
  var listEl    = document.getElementById('list');
  var countEl   = document.getElementById('count');
  if (!form) return;

  var clearArmed = false;
  var clearTimer = null;

  function load() {
    try {
      var raw = JSON.parse(localStorage.getItem(KEY) || '[]');
      return Array.isArray(raw) ? raw : [];
    } catch (e) { return []; }
  }

  function save(list) {
    try { localStorage.setItem(KEY, JSON.stringify(list)); }
    catch (e) { nameErr.textContent = '浏览器存储不可用（可能是隐私模式），本次申请无法保存。'; }
  }

  function fmtDate(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    var p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) +
           ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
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

  function submit(e) {
    e.preventDefault();
    var name = nameEl.value.trim();
    nameErr.textContent = '';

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
    joinBtn.disabled = true;
    window.setTimeout(function () {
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
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function clearAll() {
    if (!clearArmed) {
      clearArmed = true;
      clearBtn.textContent = '再点一次确认清空';
      clearTimer = window.setTimeout(function () {
        clearArmed = false;
        clearBtn.textContent = '清空本机申请记录';
      }, 3000);
      return;
    }
    window.clearTimeout(clearTimer);
    clearArmed = false;
    clearBtn.textContent = '清空本机申请记录';
    save([]);
    nameErr.textContent = '';
    render();
  }

  form.addEventListener('submit', submit);
  exportBtn.addEventListener('click', exportJSON);
  clearBtn.addEventListener('click', clearAll);

  reasonEl.addEventListener('input', function () {
    reasonHint.textContent = reasonEl.value.length + ' / 120';
  });

  nameEl.addEventListener('input', function () {
    if (nameErr.textContent) nameErr.textContent = '';
  });

  render();
})();