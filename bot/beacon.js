// Маяк визита: один POST на Cloudflare Worker после загрузки страницы.
// Если ENDPOINT пустой — скрипт ничего не делает. При смене адреса воркера
// обновите версию в index.html (bot/beacon.js?v=2 -> v=3).
(() => {
  'use strict';
  const ENDPOINT = 'https://flowmostbio-bot.maritydmanuck.workers.dev/hit';

  if (!ENDPOINT) return;

  const send = () => {
    try {
      const ref = document.referrer && !document.referrer.startsWith(location.origin) ? document.referrer : '';
      const payload = {
        path: location.pathname + location.search,
        ref,
        lang: navigator.language || '',
        screen: typeof screen !== 'undefined' ? screen.width + 'x' + screen.height : '',
      };
      fetch(ENDPOINT, {
        method: 'POST',
        mode: 'cors',
        credentials: 'omit',
        keepalive: true,
        referrerPolicy: 'no-referrer',
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: JSON.stringify(payload),
      }).catch(() => {});
    } catch (_) {}
  };

  if (document.prerendering) {
    document.addEventListener('prerenderingchange', send, { once: true });
  } else {
    setTimeout(send, 0);
  }
})();
