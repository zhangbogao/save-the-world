/* ============================================================
   SOS团 · 团长公告条
   读取 public.announcements 中最新的一条 active 公告，
   显示在跑马灯下方；关闭后本会话不再出现。
   轮询间隔 45 秒，公告更新后自动刷新（不用刷新页面）。
   ============================================================ */
(function () {
  'use strict';

  var DISMISS_KEY = 'sos-ann-dismissed';
  var POLL_MS = 45000;
  var bar = null;
  var current = null;

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  function dismissed(id) {
    try {
      var raw = sessionStorage.getItem(DISMISS_KEY);
      var list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) && list.indexOf(id) !== -1;
    } catch (e) { return false; }
  }

  function dismiss(id) {
    try {
      var raw = sessionStorage.getItem(DISMISS_KEY);
      var list = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(list)) list = [];
      list.push(id);
      sessionStorage.setItem(DISMISS_KEY, JSON.stringify(list));
    } catch (e) { /* 忽略 */ }
  }

  function mount(ann) {
    if (!bar) {
      bar = el('div', 'annbar');
      var anchor = document.querySelector('.ticker');
      if (anchor && anchor.parentNode) {
        anchor.parentNode.insertBefore(bar, anchor.nextSibling);
      } else {
        document.body.insertBefore(bar, document.body.firstChild);
      }
      bar.appendChild(el('span', 'ico', '📢'));
      bar.appendChild(el('span', 'txt'));
      var x = el('button', 'x', '×');
      x.type = 'button';
      x.setAttribute('aria-label', '关闭公告');
      x.addEventListener('click', function () {
        dismiss(current.id);
        bar.remove();
        bar = null;
      });
      bar.appendChild(x);
    }

    var txt = bar.querySelector('.txt');
    txt.textContent = '';
    txt.appendChild(el('b', null, '团长公告'));
    txt.appendChild(document.createTextNode(ann.body));
  }

  function apply(ann) {
    if (!ann) {
      if (bar) { bar.remove(); bar = null; }
      current = null;
      return;
    }
    if (dismissed(ann.id)) {
      if (bar) { bar.remove(); bar = null; }
      current = null;
      return;
    }
    if (current && current.id === ann.id && bar) return; // 无变化
    current = ann;
    var wasNew = !bar;
    mount(ann);
    if (wasNew && bar) bar.classList.add('new');
  }

  function load() {
    if (!window.SosBackend || !SosBackend.configured) return;
    SosBackend.latestAnnouncement().then(apply).catch(function () { /* 静默失败 */ });
  }

  function start() {
    load();
    setInterval(load, POLL_MS);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();