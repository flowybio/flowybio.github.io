// Маяк визита: один POST на Cloudflare Worker после загрузки страницы.
// Пока ENDPOINT пустой — скрипт ничего не делает. После деплоя воркера
// впишите сюда его адрес с /hit, например 'https://flowmostbio-bot.<account>.workers.dev/hit',
// и обновите версию в index.html (bot/beacon.js?v=1 -> v=2).
(() => {
  'use strict';
  const ENDPOINT = '';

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
