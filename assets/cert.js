/* ============================================================
   SOS团 · 团员证生成
   用 Canvas 画一张 1000×640 的团员证，可预览并下载 PNG。
   用法：SosCert.open({ name, serial, identity, reason, date })
   ============================================================ */
(function () {
  'use strict';

  var W = 1000, H = 640;

  function today() {
    var d = new Date();
    var p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  function fmtDate(iso) {
    if (!iso) return today();
    var d = new Date(iso);
    if (isNaN(d.getTime())) return today();
    var p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  /* 简单的星形路径 */
  function star(ctx, cx, cy, r, color) {
    ctx.save();
    ctx.beginPath();
    for (var i = 0; i < 10; i++) {
      var rad = (i % 2 === 0) ? r : r * 0.45;
      var ang = -Math.PI / 2 + i * Math.PI / 5;
      var x = cx + Math.cos(ang) * rad;
      var y = cy + Math.sin(ang) * rad;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
  }

  function draw(data) {
    var cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    var ctx = cv.getContext('2d');

    /* 背景：夜空渐变 */
    var g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, '#0b0e23');
    g.addColorStop(0.55, '#160f33');
    g.addColorStop(1, '#1d1240');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    /* 随机星点（固定种子，保证同一张卡每次一样） */
    var seed = 20261128;
    function rnd() {
      seed = (seed * 9301 + 49297) % 233280;
      return seed / 233280;
    }
    for (var i = 0; i < 90; i++) {
      var sx = rnd() * W, sy = rnd() * H, sr = rnd() * 1.6 + 0.4;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,' + (0.18 + rnd() * 0.5).toFixed(2) + ')';
      ctx.fill();
    }

    /* 外框 */
    ctx.strokeStyle = 'rgba(255,212,0,.55)';
    ctx.lineWidth = 3;
    ctx.strokeRect(24, 24, W - 48, H - 48);
    ctx.strokeStyle = 'rgba(255,77,157,.28)';
    ctx.lineWidth = 1;
    ctx.strokeRect(36, 36, W - 72, H - 72);

    /* 顶部标题 */
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffd400';
    ctx.font = '900 34px "Segoe UI","Microsoft YaHei",sans-serif';
    ctx.fillText('SOS 团', 72, 108);

    ctx.fillStyle = 'rgba(238,241,255,.62)';
    ctx.font = '600 17px "Segoe UI","Microsoft YaHei",sans-serif';
    ctx.fillText('Save the World · 团员证', 72, 140);

    star(ctx, W - 108, 104, 26, '#ff4d9d');
    star(ctx, W - 160, 132, 13, '#35e0ff');

    /* 分隔线 */
    ctx.strokeStyle = 'rgba(255,255,255,.16)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(72, 172);
    ctx.lineTo(W - 72, 172);
    ctx.stroke();

    /* 头像圆 */
    var cx = 168, cy = 300, r = 70;
    var ag = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    ag.addColorStop(0, '#ffe45c');
    ag.addColorStop(1, '#ffb800');
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = ag;
    ctx.fill();

    var ch = String(data.name || '?').trim().charAt(0) || '?';
    ctx.fillStyle = '#20160a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 62px "Segoe UI","Microsoft YaHei",sans-serif';
    ctx.fillText(ch, cx, cy + 4);

    /* 姓名 */
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    var name = String(data.name || '无名者');
    ctx.fillStyle = '#eef1ff';
    ctx.font = '900 52px "Segoe UI","Microsoft YaHei",sans-serif';
    while (ctx.measureText(name).width > 560 && name.length > 1) {
      name = name.slice(0, -1);
    }
    ctx.fillText(name.length < String(data.name || '').length ? name + '…' : name, 292, 288);

    /* 身份标签 */
    var label = String(data.identity || '普通人类');
    ctx.font = '700 19px "Segoe UI","Microsoft YaHei",sans-serif';
    var tw = ctx.measureText(label).width;
    var bx = 292, by = 312;
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(bx, by, tw + 34, 38, 19) : ctx.rect(bx, by, tw + 34, 38);
    ctx.fillStyle = 'rgba(53,224,255,.14)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(53,224,255,.5)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#35e0ff';
    ctx.fillText(label, bx + 17, by + 26);

    /* 团号 */
    var serial = data.serial ? 'No.' + String(data.serial).padStart(2, '0') : 'No.—';
    ctx.fillStyle = 'rgba(255,212,0,.95)';
    ctx.font = '900 20px ui-monospace,Consolas,monospace';
    ctx.fillText(serial, 292, 386);

    /* 一句话 */
    if (data.reason) {
      var reason = String(data.reason);
      ctx.font = '400 17px "Segoe UI","Microsoft YaHei",sans-serif';
      ctx.fillStyle = 'rgba(238,241,255,.72)';
      var line = '';
      var y = 436;
      for (var k = 0; k < reason.length; k++) {
        var test = line + reason[k];
        if (ctx.measureText(test).width > 610) {
          ctx.fillText(line, 72, y);
          line = reason[k];
          y += 28;
          if (y > 500) { line += '…'; break; }
        } else {
          line = test;
        }
      }
      if (line) ctx.fillText(line, 72, y);
    }

    /* 底部：日期 + 落款 */
    ctx.strokeStyle = 'rgba(255,255,255,.13)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(72, 546);
    ctx.lineTo(W - 72, 546);
    ctx.stroke();

    ctx.fillStyle = 'rgba(238,241,255,.75)';
    ctx.font = '600 17px "Segoe UI","Microsoft YaHei",sans-serif';
    ctx.fillText('入团日期  ' + fmtDate(data.date), 72, 584);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#ff4d9d';
    ctx.font = '900 22px "Segoe UI","Microsoft YaHei",sans-serif';
    ctx.fillText('团长  ✦', W - 72, 586);

    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(238,241,255,.35)';
    ctx.font = '400 13px ui-monospace,Consolas,monospace';
    ctx.fillText('SAVE THE WORLD · OFFICIAL MEMBER CARD', 72, 614);

    return cv;
  }

  var overlay = null;

  function close() {
    if (overlay) { overlay.remove(); overlay = null; }
    document.removeEventListener('keydown', onKey);
  }

  function onKey(e) {
    if (e.key === 'Escape') close();
  }

  function open(data) {
    close();
    var cv = draw(data || {});

    overlay = document.createElement('div');
    overlay.className = 'certOverlay';

    var box = document.createElement('div');
    box.className = 'certBox';
    box.appendChild(cv);

    var actions = document.createElement('div');
    actions.className = 'formActions';

    var dl = document.createElement('button');
    dl.type = 'button';
    dl.className = 'btn';
    dl.textContent = '下载团员证';
    dl.addEventListener('click', function () {
      var a = document.createElement('a');
      a.download = 'SOS团员证-' + String(data.name || 'member') + '.png';
      a.href = cv.toDataURL('image/png');
      document.body.appendChild(a);
      a.click();
      a.remove();
    });

    var cl = document.createElement('button');
    cl.type = 'button';
    cl.className = 'btn ghost';
    cl.textContent = '关闭';
    cl.addEventListener('click', close);

    actions.append(dl, cl);
    box.appendChild(actions);
    overlay.appendChild(box);

    overlay.addEventListener('click', function (e) {
      if (e.target === overlay) close();
    });
    document.addEventListener('keydown', onKey);
    document.body.appendChild(overlay);

    if (window.SosAch) window.SosAch.unlock('cert');
  }

  window.SosCert = { open: open, close: close };
})();