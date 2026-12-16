/* Phase 3: admin in-page alerts, based on the existing authenticated /api/orders poll. */
(function() {
  'use strict';
  const Core = window.BurgerOrderAlertsCore;
  if (!Core) return;
  let tracker = new Core.Tracker();
  let started = false;
  let unread = 0;
  let history = [];
  let soundEnabled = false;
  let audioContext = null;
  let root = null;
  let button = null;
  let bubble = null;
  let panel = null;
  let list = null;
  let soundButton = null;
  let desktopButton = null;
  let desktopEnabled = false;
  const activeDesktopNotifications = new Set();
  const notificationAvailable = () =>
    typeof window.Notification === 'function' && window.isSecureContext === true;

  function desktopStatus() {
    if (!notificationAvailable()) return 'Огоҳиномаи компютер: HTTPS лозим аст';
    if (window.Notification.permission === 'denied') return 'Огоҳинома манъ шудааст';
    return desktopEnabled ? 'Огоҳиномаи компютер: фаъол' : 'Огоҳиномаи компютер: хомӯш';
  }

  function showDesktopAlerts(events) {
    if (!started || !desktopEnabled || !notificationAvailable() ||
        window.Notification.permission !== 'granted') return;
    for (const event of events.filter(item => item.type === 'new').slice(0, 4)) {
      try {
        const notification = new window.Notification('BURGER.TJ — фармоиши нав', {
          body: 'Фармоиши №' + event.orderNumber + ' ворид шуд. Панели админро кушоед.',
          tag: 'burger-order-' + event.id,
          silent: true
        });
        activeDesktopNotifications.add(notification);
        notification.onclose = () => activeDesktopNotifications.delete(notification);
        notification.onclick = () => {
          window.focus();
          const nav = document.querySelector('#admin-navigation [data-panel="orders-section"]');
          if (nav) nav.click();
          notification.close();
        };
      } catch (_) { desktopEnabled = false; render(); break; }
    }
  }

  function playSound() {
    if (!soundEnabled || document.hidden) return;
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      audioContext = audioContext || new Audio();
      if (audioContext.state !== 'running') return;
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      const time = audioContext.currentTime;
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(770, time);
      oscillator.frequency.exponentialRampToValueAtTime(920, time + 0.16);
      gain.gain.setValueAtTime(0.0001, time);
      gain.gain.exponentialRampToValueAtTime(0.08, time + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.25);
      oscillator.connect(gain);
      gain.connect(audioContext.destination);
      oscillator.start(time);
      oscillator.stop(time + 0.27);
    } catch (_) { /* Silent alerts still work without audio. */ }
  }

  function render() {
    if (!started || !button) return;
    const pending = Number(root.dataset.pending || 0);
    bubble.textContent = String(pending);
    bubble.hidden = pending === 0;
    button.setAttribute('aria-label', 'Огоҳиномаҳо: ' + pending + ' фармоиши нав, ' + unread + ' хабари хонданашуда');
    const number = root.querySelector('[data-alert-unread]');
    if (number) number.textContent = unread ? String(unread) + ' хабари нав' : 'Хабарҳои охирин';
    soundButton.textContent = soundEnabled ? 'Овоз: фаъол' : 'Овоз: хомӯш';
    if (desktopButton) {
      desktopButton.textContent = desktopStatus();
      desktopButton.disabled = !notificationAvailable() || window.Notification.permission === 'denied';
    }
    list.replaceChildren();
    if (!history.length) {
      const empty = document.createElement('p');
      empty.className = 'burger-alert-empty';
      empty.textContent = 'Ҳангоми пайдо шудани фармоиши нав ё бекоркунӣ дар ин ҷо хабар нишон дода мешавад.';
      list.append(empty);
    }
    for (const item of history) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'burger-alert-row';
      const title = document.createElement('strong');
      title.textContent = item.type === 'new' ? 'Фармоиши нав №' + item.orderNumber :
        'Фармоиши №' + item.orderNumber + ' бекор шуд';
      const subtitle = document.createElement('small');
      subtitle.textContent = item.type === 'new' ? 'Барои қабул кардан кушоед' : 'Дар рӯйхати фармоишҳо сабт шудааст';
      row.append(title, subtitle);
      row.addEventListener('click', () => {
        hide();
        const nav = document.querySelector('#admin-navigation [data-panel="orders-section"]');
        if (nav) nav.click();
      });
      list.append(row);
    }
  }
  function hide() {
    if (!panel) return;
    panel.hidden = true;
    button.setAttribute('aria-expanded', 'false');
  }
  function mount() {
    const area = document.querySelector('#admin-shell .admin-actions');
    if (!area || root) return;
    root = document.createElement('div');
    root.className = 'burger-alerts';
    root.innerHTML = '<button type="button" class="burger-alert-toggle" aria-haspopup="true" aria-expanded="false">' +
      '<span aria-hidden="true">🔔</span><span class="burger-alert-count" hidden></span></button>' +
      '<section class="burger-alert-panel" hidden aria-label="Огоҳиномаҳои фармоишҳо">' +
      '<header><strong>Огоҳиномаҳои фармоишҳо</strong><small data-alert-unread></small></header>' +
      '<div class="burger-alert-list"></div>' +
      '<footer><button type="button" class="burger-alert-sound"></button>' +
      '<button type="button" class="burger-alert-desktop"></button>' +
      '<button type="button" class="burger-alert-clear">Хонда шуд</button></footer></section>';
    area.insertBefore(root, area.firstChild);
    button = root.querySelector('.burger-alert-toggle');
    bubble = root.querySelector('.burger-alert-count');
    panel = root.querySelector('.burger-alert-panel');
    list = root.querySelector('.burger-alert-list');
    soundButton = root.querySelector('.burger-alert-sound');
    desktopButton = root.querySelector('.burger-alert-desktop');
    button.addEventListener('click', () => {
      panel.hidden = !panel.hidden;
      button.setAttribute('aria-expanded', String(!panel.hidden));
      if (!panel.hidden) { unread = 0; render(); }
    });
    root.querySelector('.burger-alert-clear').addEventListener('click', () => {
      unread = 0; history = []; render();
    });
    soundButton.addEventListener('click', async () => {
      if (soundEnabled) { soundEnabled = false; render(); return; }
      try {
        const Audio = window.AudioContext || window.webkitAudioContext;
        if (!Audio) { soundButton.textContent = 'Овоз дастрас нест'; return; }
        audioContext = audioContext || new Audio();
        await audioContext.resume(); // User click required by browser autoplay policy.
        soundEnabled = audioContext.state === 'running';
      } catch (_) { soundEnabled = false; }
      render();
    });
    desktopButton.addEventListener('click', async () => {
      if (desktopEnabled) { desktopEnabled = false; render(); return; }
      if (!notificationAvailable()) { render(); return; }
      try {
        // Must be initiated from a deliberate click; browser controls the permission.
        const permission = await window.Notification.requestPermission();
        desktopEnabled = started && permission === 'granted';
      } catch (_) { desktopEnabled = false; }
      render();
    });
    document.addEventListener('click', event => {
      if (root && !root.contains(event.target)) hide();
    });
  }
  function start() {
    mount();
    tracker = new Core.Tracker();
    history = [];
    unread = 0;
    soundEnabled = false;
    desktopEnabled = false;
    if (root) { root.dataset.pending = '0'; root.hidden = false; }
    started = true;
    hide();
    render();
  }
  function stop() {
    started = false;
    tracker.reset();
    unread = 0;
    history = [];
    soundEnabled = false;
    desktopEnabled = false;
    for (const notification of activeDesktopNotifications) {
      try { notification.close(); } catch (_) {}
    }
    activeDesktopNotifications.clear();
    if (root) root.dataset.pending = '0';
    hide();
    if (root) root.hidden = true;
    if (audioContext) { audioContext.close().catch(() => {}); audioContext = null; }
  }
  function consume(orders) {
    if (!started || !root) return;
    root.hidden = false;
    const {pending, events} = tracker.ingest(orders);
    root.dataset.pending = String(pending);
    if (events.length) {
      const now = Date.now();
      for (const [index, event] of events.entries()) {
        history.unshift({...event, at: now + index});
      }
      history = history.slice(0, 20);
      if (panel.hidden) unread += events.length;
      if (events.some(event => event.type === 'new')) {
        playSound();
        showDesktopAlerts(events);
      }
    }
    render();
  }
  window.BurgerAdminOrderAlerts = {start,stop,consume};
})();
