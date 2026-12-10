(function () {
  if (['localhost', '127.0.0.1', '[::1]'].includes(location.hostname) || new URLSearchParams(location.search).get('preview') === '1') return;
  var EP = 'https://api.jayzzhang.online/t';
  var lastPv = '';

  function send(payload) {
    var body = JSON.stringify(payload);
    try {
      if (navigator.sendBeacon && navigator.sendBeacon(EP, body)) return;
    } catch (e) {}
    try {
      var q = 'e=' + encodeURIComponent(payload.e)
        + '&p=' + encodeURIComponent(payload.p)
        + '&r=' + encodeURIComponent(payload.r || '')
      + (payload.v ? '&v=' + encodeURIComponent(payload.v) : '')
      + (payload.d ? '&t=' + encodeURIComponent(payload.d.t) + '&o=' + encodeURIComponent(payload.d.o) + '&l=' + encodeURIComponent(payload.d.l) : '');
      var img = new Image();
      img.referrerPolicy = 'no-referrer';
      img.src = EP + '?' + q;
    } catch (e2) {}
  }

  function track(name, val) {
    if (!name) return;
    var payload = {
      e: String(name).slice(0, 40),
      p: (location.pathname || '/').slice(0, 120),
      r: '',
    };
    try {
      if (document.referrer) payload.r = new URL(document.referrer).hostname;
    } catch (err) {}
    if (val != null && val !== '') payload.v = String(val).slice(0, 32);
    if (name === 'page_view') payload.d = deviceInfo();
    send(payload);
  }

  function deviceInfo() {
    var ua = navigator.userAgent || '';
    var iPad = /iPad/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
    var os = /iPhone|iPad|iPod/i.test(ua) || iPad ? 'ios'
      : /Android/i.test(ua) ? 'android'
      : /Windows/i.test(ua) ? 'windows'
      : /Mac OS X|Macintosh/i.test(ua) ? 'macos'
      : /CrOS/i.test(ua) ? 'chromeos'
      : /Linux/i.test(ua) ? 'linux'
      : 'other';
    var phone = /iPhone|iPod|Android.+Mobile|Windows Phone|Mobile/i.test(ua);
    var narrow = Math.min(screen.width || 0, screen.height || 0) > 0 && Math.min(screen.width, screen.height) < 768;
    var lang = (navigator.language || 'unknown').toLowerCase().replace(/[^a-z-]/g, '').slice(0, 12) || 'unknown';
    return { t: phone || iPad || narrow ? 'h5' : 'pc', o: os, l: lang };
  }

  function pageview() {
    var p = location.pathname || '/';
    if (p === lastPv) return;
    lastPv = p;
    track('page_view');
  }

  window.jzTrack = track;
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', pageview);
  } else {
    pageview();
  }
  document.addEventListener('astro:after-swap', function () {
    lastPv = '';
    pageview();
  });
})();
