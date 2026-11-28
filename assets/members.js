/* ============================================================
   SOS团 · 团员名簿页动态部分
   读取 Supabase 中 status=approved 的申请，渲染成团员卡片。
   未配置后端时退化为只有「招募中」席位。
   ============================================================ */
(function () {
  'use strict';

  var listEl  = document.getElementById('newMembersList');
  var badgeEl = document.getElementById('newMembersCount');
  var totalEl = document.getElementById('totalMembers');
  if (!listEl) return;

  var FOUNDERS = 5;   // 名簿里写死的创始团员数量

  function fmt(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    var p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  function avatarChar(name) {
    var s = String(name || '').trim();
    return s ? s.charAt(0) : '?';
  }

  function setTotal(n) {
    if (totalEl) totalEl.textContent = String(n);
  }

  /* 始终排在最后的「招募中」席位 */
  function recruitCard() {
    var card = document.createElement('article');
    card.className = 'mcard';
    card.style.borderStyle = 'dashed';
    card.style.alignItems = 'center';

    var ava = document.createElement('div');
    ava.className = 'ava';
    ava.style.cssText = 'background:linear-gradient(135deg,var(--card-hover),var(--card));color:var(--yellow);border:1px dashed var(--yellow)';
    ava.textContent = '?';

    var body = document.createElement('div');
    var h3 = document.createElement('h3');
    h3.textContent = '下一位团员 · 招募中';
    var role = document.createElement('div');
    role.className = 'role';
    role.textContent = '职务：待定';
    var p = document.createElement('p');
    p.textContent = '此席位一直空缺。唯一的要求是——你不能是个无聊的人。';

    var actions = document.createElement('div');
    actions.className = 'formActions';
    var a = document.createElement('a');
    a.className = 'btn';
    a.href = 'join.html';
    a.textContent = '提交入团申请';
    actions.appendChild(a);

    body.append(h3, role, p, actions);
    card.append(ava, body);
    return card;
  }

  function memberCard(row, serial) {
    var card = document.createElement('article');
    card.className = 'mcard m' + (((serial - FOUNDERS - 1) % 5) + 1);

    var ava = document.createElement('div');
    ava.className = 'ava';
    ava.textContent = avatarChar(row.name);

    var body = document.createElement('div');

    var h3 = document.createElement('h3');
    h3.textContent = row.name;

    var role = document.createElement('div');
    role.className = 'role';
    role.textContent = row.identity + ' · 新团员';

    var p = document.createElement('p');
    p.textContent = row.reason ? row.reason : '（未填写入团理由）';

    var tags = document.createElement('div');
    tags.className = 'tags';
    var t1 = document.createElement('span');
    t1.className = 'tag';
    t1.textContent = row.identity;
    var t2 = document.createElement('span');
    t2.className = 'tag';
    t2.textContent = 'No.' + String(serial).padStart(2, '0');
    tags.append(t1, t2);

    body.append(h3, role, p, tags);

    var when = fmt(row.created_at);
    if (when) {
      var q = document.createElement('div');
      q.className = 'quote';
      q.textContent = '入团日期：' + when;
      body.appendChild(q);
    }

    /* 团员证 */
    if (window.SosCert) {
      var actions = document.createElement('div');
      actions.className = 'formActions';
      actions.style.marginTop = '12px';
      var certBtn = document.createElement('button');
      certBtn.type = 'button';
      certBtn.className = 'btn ghost';
      certBtn.style.padding = '7px 18px';
      certBtn.style.fontSize = '13px';
      certBtn.textContent = '领取团员证';
      certBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        window.SosCert.open({
          name: row.name,
          serial: serial,
          identity: row.identity,
          reason: row.reason,
          date: row.created_at
        });
      });
      actions.appendChild(certBtn);
      body.appendChild(actions);
    }

    card.append(ava, body);
    return card;
  }

  function emptyHint(text) {
    var d = document.createElement('div');
    d.className = 'empty';
    d.textContent = text;
    return d;
  }

  function render(rows) {
    listEl.textContent = '';
    if (badgeEl) badgeEl.textContent = String(rows.length);
    setTotal(FOUNDERS + rows.length);

    if (!rows.length) {
      listEl.appendChild(emptyHint('还没有通过审核的新团员。提交申请，成为名簿上的第六位。'));
    } else {
      // rows 按时间倒序返回：最新的序号最大
      rows.forEach(function (row, i) {
        var serial = FOUNDERS + (rows.length - i);
        listEl.appendChild(memberCard(row, serial));
      });
    }
    listEl.appendChild(recruitCard());
  }

  /* ---------- 未配置后端 ---------- */
  if (!window.SosBackend || !SosBackend.configured) {
    listEl.textContent = '';
    listEl.appendChild(emptyHint('云端未连接，新团员名簿暂不可用。入团申请仍可在本机提交。'));
    listEl.appendChild(recruitCard());
    if (badgeEl) badgeEl.textContent = '0';
    setTotal(FOUNDERS);
    return;
  }

  /* ---------- 载入中 ---------- */
  listEl.textContent = '';
  listEl.appendChild(emptyHint('正在载入名簿…'));

  SosBackend.listApproved().then(function (rows) {
    render(Array.isArray(rows) ? rows : []);
    /* 考据党：点开任意团员档案 */
    listEl.addEventListener('click', function (e) {
      if (e.target.closest('a,button')) return;
      if (e.target.closest('.mcard') && window.SosAch) window.SosAch.unlock('friend');
    });
  }).catch(function (err) {
    listEl.textContent = '';
    listEl.appendChild(emptyHint('名簿载入失败：' + (err.message || err) + '。请稍后刷新。'));
    listEl.appendChild(recruitCard());
    if (badgeEl) badgeEl.textContent = '—';
    setTotal(FOUNDERS);
  });
})();