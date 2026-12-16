(() => {
  'use strict';

  if (window.__seenless) return;
  window.__seenless = true;

  const match = window.SeenlessMatch;
  if (!match) return;

  let enabled = true;

  function report(rule) {
    window.postMessage({ source: 'seenless-page', rule }, location.origin);
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data || event.data.source !== 'seenless-bridge') return;
    enabled = !!event.data.enabled;
  });

  function bodyText(body) {
    try {
      if (body == null) return '';
      if (typeof body === 'string') return body;
      if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) return body.toString();
      if (typeof ArrayBuffer !== 'undefined' && (body instanceof ArrayBuffer || ArrayBuffer.isView(body))) {
        return new TextDecoder().decode(body);
      }
      if (typeof FormData !== 'undefined' && body instanceof FormData) {
        return [...body.entries()].map(([key, value]) => `${key}=${typeof value === 'string' ? value : ''}`).join('&');
      }
    } catch {
      return '';
    }
    return '';
  }

  function readInspectableBody(input, init, isRequest) {
    const direct = init && init.body;
    if (direct != null) {
      if (typeof Blob !== 'undefined' && direct instanceof Blob) return direct.text();
      if (typeof direct.getReader === 'function') return Promise.resolve('');
      return Promise.resolve(bodyText(direct));
    }
    if (isRequest) return input.clone().text().catch(() => '');
    return Promise.resolve('');
  }

  function fakeResponse() {
    return new Response('{"status":"ok"}', {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }

  const originalFetch = window.fetch;
  if (originalFetch) {
    window.fetch = function (input, init) {
      if (!enabled) return originalFetch.apply(this, arguments);

      const isRequest = typeof Request !== 'undefined' && input instanceof Request;
      let url;
      let method;
      try {
        url = isRequest ? input.url : String(input && input.url ? input.url : input);
        method = String((init && init.method) || (isRequest && input.method) || 'GET');
      } catch {
        return originalFetch.apply(this, arguments);
      }

      const decision = match.precheck(url, method, location.href);
      if (decision.action === 'pass') return originalFetch.apply(this, arguments);
      if (decision.action === 'block') {
        report(decision.rule);
        return Promise.resolve(fakeResponse());
      }

      const self = this;
      const args = arguments;
      return readInspectableBody(input, init, isRequest).then((body) => {
        const rule = match.classify(url, method, body, location.href);
        if (!rule) return originalFetch.apply(self, args);
        report(rule);
        return fakeResponse();
      }, () => originalFetch.apply(self, args));
    };
  }

  const proto = XMLHttpRequest.prototype;
  const originalOpen = proto.open;
  const originalSend = proto.send;
  const meta = new WeakMap();

  proto.open = function (method, url) {
    meta.set(this, { method: String(method), url: String(url) });
    return originalOpen.apply(this, arguments);
  };

  proto.send = function (body) {
    const info = meta.get(this);
    if (enabled && info) {
      const decision = match.precheck(info.url, info.method, location.href);
      if (decision.action === 'block') {
        report(decision.rule);
        fakeSuccess(this);
        return;
      }
      if (decision.action === 'inspect') {
        const rule = match.classify(info.url, info.method, bodyText(body), location.href);
        if (rule) {
          report(rule);
          fakeSuccess(this);
          return;
        }
      }
    }
    return originalSend.apply(this, arguments);
  };

  function define(xhr, key, value) {
    try {
      Object.defineProperty(xhr, key, { configurable: true, get: () => value });
    } catch {
      // Native XHR fields are not always redefinable. The events below still run.
    }
  }

  function fakeSuccess(xhr) {
    setTimeout(() => {
      let json = false;
      try { json = xhr.responseType === 'json'; } catch { json = false; }
      define(xhr, 'readyState', 4);
      define(xhr, 'status', 200);
      define(xhr, 'statusText', 'OK');
      define(xhr, 'response', json ? { status: 'ok' } : '{"status":"ok"}');
      define(xhr, 'responseText', '{"status":"ok"}');
      xhr.getResponseHeader = (name) => (/^content-type$/i.test(name) ? 'application/json' : null);
      xhr.getAllResponseHeaders = () => 'content-type: application/json\r\n';
      xhr.dispatchEvent(new Event('readystatechange'));
      xhr.dispatchEvent(new ProgressEvent('load'));
      xhr.dispatchEvent(new ProgressEvent('loadend'));
    }, 0);
  }

  const NativeWebSocket = window.WebSocket;
  if (NativeWebSocket) {
    const receiptText = /MarkConversationRead|markConversationRead|mark_conversation_read|seen_until_sequence/i;
    function frameText(data) {
      if (typeof data === 'string') return data;
      return bodyText(data);
    }
    function WrappedWebSocket(url, protocols) {
      const socket = protocols === undefined
        ? new NativeWebSocket(url)
        : new NativeWebSocket(url, protocols);
      const send = socket.send;
      const watch = /chat-ws\.x\.com|chat\.x\.com/i.test(String(url));
      socket.send = function (data) {
        if (enabled && watch && receiptText.test(frameText(data) || '')) {
          report('x-chat-read');
          return;
        }
        return send.apply(this, arguments);
      };
      return socket;
    }
    WrappedWebSocket.prototype = NativeWebSocket.prototype;
    WrappedWebSocket.CONNECTING = NativeWebSocket.CONNECTING;
    WrappedWebSocket.OPEN = NativeWebSocket.OPEN;
    WrappedWebSocket.CLOSING = NativeWebSocket.CLOSING;
    WrappedWebSocket.CLOSED = NativeWebSocket.CLOSED;
    window.WebSocket = WrappedWebSocket;
  }

  if (navigator.sendBeacon) {
    const originalBeacon = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = function (url, data) {
      if (enabled) {
        const href = location.href;
        const decision = match.precheck(String(url), 'POST', href);
        const rule = decision.action === 'block'
          ? decision.rule
          : decision.action === 'inspect'
            ? match.classify(String(url), 'POST', bodyText(data), href)
            : null;
        if (rule) {
          report(rule);
          return true;
        }
      }
      return originalBeacon(url, data);
    };
  }
})();
