(() => {
  'use strict';

  if (window.__seenless) return;
  window.__seenless = true;

  const match = window.SeenlessMatch;

  function note(line) {
    const text = String(line).replace(/\?[^ \n]*/g, '').replace(/\s+/g, ' ').slice(0, 220);
    try { console.info('[seenless]', text); } catch { /* ignore */ }
    window.postMessage({ source: 'seenless-debug', line: text }, location.origin);
  }

  if (!match) {
    note('error matcher missing');
    return;
  }

  let enabled = true;
  let held = {};

  function report(rule, info) {
    window.postMessage({ source: 'seenless-page', rule, info: info || null }, location.origin);
  }

  function release(conversation) {
    window.postMessage({ source: 'seenless-release', conversation }, location.origin);
  }

  function chatFromUrl() {
    const found = location.pathname.match(/\/i\/chat\/(g?[0-9]+(?:-[0-9]+)?)/);
    return found ? found[1] : '';
  }

  function isChatEvent(url, method) {
    return /SendMessageEventMutation/.test(String(url)) && String(method).toUpperCase() === 'POST';
  }

  function isHeld(conversation) {
    return !!conversation && Object.prototype.hasOwnProperty.call(held, conversation);
  }

  // Every SendMessageEventMutation is answered here with a success reply. A blocked network
  // request counts as a failure, and X sends a failed Seen again later.
  function chatEventDecision(body) {
    const status = match.eventBodyStatus(body);
    const pageChat = chatFromUrl();
    const conversation = (status.info && status.info.conversation) || pageChat;
    if (enabled) {
      note(`chat event ${status.kind} ${status.detail}`);
      if (status.kind === 'other') return { block: true, rule: 'x-chat-event', info: null };
      return { block: true, rule: 'x-chat-read', info: { conversation, until: (status.info && status.info.until) || '' } };
    }
    if (status.kind === 'other' || !isHeld(conversation)) return { block: false };
    if (status.info && match.laterThan(status.info.until, held[conversation])) {
      note('released held chat: newer message read with Seenless off');
      release(conversation);
      return { block: false };
    }
    note('kept held chat unseen with Seenless off');
    return { block: true, rule: 'x-chat-held', info: { conversation, until: '' } };
  }

  function hasHeld() {
    for (const key in held) if (Object.prototype.hasOwnProperty.call(held, key)) return true;
    return false;
  }

  function worthLogging(method, raw) {
    if (/\.(?:js|css|png|jpe?g|svg|woff2?|map)(?:$|\?)/i.test(raw)) return false;
    if (!/graphql|\/dm\/|\/chat\/|message|seen|read/i.test(raw)) return false;
    return method !== 'GET' || /graphql|\/dm\/|\/chat\/conversations/i.test(raw);
  }

  function safePath(raw) {
    try {
      const url = new URL(raw, location.href);
      return `${url.host}${url.pathname}`;
    } catch {
      return 'url';
    }
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data || event.data.source !== 'seenless-bridge') return;
    enabled = !!event.data.enabled;
    if (event.data.held && typeof event.data.held === 'object') held = event.data.held;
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
      if (typeof direct.getReader === 'function' && typeof direct.tee === 'function') {
        const [mine, theirs] = direct.tee();
        init.body = theirs;
        return new Response(mine).text().catch(() => '');
      }
      return Promise.resolve(bodyText(direct));
    }
    if (isRequest) return input.clone().text().catch(() => '');
    return Promise.resolve('');
  }

  // X Chat retries a failed Seen later, so the reply has to look like the real success reply.
  const SEEN_OK = '{"data":{"xchat_send_message_event":{"__typename":"XChatSendMessageEventResponse","encoded_message_event":null,"error_code":null}}}';

  function fakeBody(url) {
    return /SendMessageEventMutation/.test(String(url)) ? SEEN_OK : '{"status":"ok"}';
  }

  function fakeResponse(url) {
    return new Response(fakeBody(url), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }

  const originalFetch = window.fetch;
  if (originalFetch) {
    window.fetch = function (input, init) {
      if (!enabled && !hasHeld()) return originalFetch.apply(this, arguments);

      const isRequest = typeof Request !== 'undefined' && input instanceof Request;
      let url;
      let method;
      try {
        url = isRequest ? input.url : String(input && input.url ? input.url : input);
        method = String((init && init.method) || (isRequest && input.method) || 'GET');
      } catch {
        return originalFetch.apply(this, arguments);
      }

      if (isChatEvent(url, method)) {
        const self = this;
        const args = arguments;
        return readInspectableBody(input, init, isRequest).then((body) => {
          const decision = chatEventDecision(body);
          if (!decision.block) return originalFetch.apply(self, args);
          report(decision.rule, decision.info);
          return fakeResponse(url);
        }, () => originalFetch.apply(self, args));
      }
      if (!enabled) return originalFetch.apply(this, arguments);

      const decision = match.precheck(url, method, location.href);
      if (decision.action === 'pass') {
        if (worthLogging(method, url)) note(`pass ${method} ${safePath(url)}`);
        return originalFetch.apply(this, arguments);
      }
      if (decision.action === 'block') {
        note(`blocked ${decision.rule} ${method} ${safePath(url)}`);
        report(decision.rule);
        return Promise.resolve(fakeResponse(url));
      }

      const self = this;
      const args = arguments;
      return readInspectableBody(input, init, isRequest).then((body) => {
        const rule = match.classify(url, method, body, location.href);
        if (!rule) {
          note(`pass ${method} ${safePath(url)}`);
          return originalFetch.apply(self, args);
        }
        note(`blocked ${rule} ${method} ${safePath(url)}`);
        report(rule, rule === 'x-chat-read' ? match.seenInfoFromBody(body) : null);
        return fakeResponse(url);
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
    if (info && (enabled || hasHeld()) && isChatEvent(info.url, info.method)) {
      const decision = chatEventDecision(bodyText(body));
      if (decision.block) {
        report(decision.rule, decision.info);
        fakeSuccess(this, info.url);
        return;
      }
      return originalSend.apply(this, arguments);
    }
    if (enabled && info) {
      const decision = match.precheck(info.url, info.method, location.href);
      if (decision.action === 'block') {
        note(`blocked ${decision.rule} ${info.method} ${safePath(info.url)}`);
        report(decision.rule);
        fakeSuccess(this, info.url);
        return;
      }
      if (decision.action === 'inspect') {
        const text = bodyText(body);
        const rule = match.classify(info.url, info.method, text, location.href);
        if (rule) {
          note(`blocked ${rule} ${info.method} ${safePath(info.url)}`);
          report(rule, rule === 'x-chat-read' ? match.seenInfoFromBody(text) : null);
          fakeSuccess(this, info.url);
          return;
        }
        note(`pass ${info.method} ${safePath(info.url)}`);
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

  function fakeSuccess(xhr, url) {
    const text = fakeBody(url);
    setTimeout(() => {
      let json = false;
      try { json = xhr.responseType === 'json'; } catch { json = false; }
      define(xhr, 'readyState', 4);
      define(xhr, 'status', 200);
      define(xhr, 'statusText', 'OK');
      define(xhr, 'response', json ? JSON.parse(text) : text);
      define(xhr, 'responseText', text);
      xhr.getResponseHeader = (name) => (/^content-type$/i.test(name) ? 'application/json' : null);
      xhr.getAllResponseHeaders = () => 'content-type: application/json\r\n';
      xhr.dispatchEvent(new Event('readystatechange'));
      xhr.dispatchEvent(new ProgressEvent('load'));
      xhr.dispatchEvent(new ProgressEvent('loadend'));
    }, 0);
  }

  const NativeWebSocket = window.WebSocket;
  if (NativeWebSocket && NativeWebSocket.prototype && !NativeWebSocket.prototype.__seenlessSend) {
    const receiptText = /MarkConversationRead|markConversationRead|mark_conversation_read|seen_until_sequence/i;
    const nativeSend = NativeWebSocket.prototype.send;
    function bytesOf(data) {
      if (data instanceof ArrayBuffer) return new Uint8Array(data);
      if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
      return null;
    }
    function frameText(data) {
      if (typeof data === 'string') return data;
      return bodyText(data);
    }
    function isReceipt(data) {
      try {
        const bytes = bytesOf(data);
        if (bytes && match.frameIsReadReceipt && match.frameIsReadReceipt(bytes)) return true;
        return receiptText.test(frameText(data) || '');
      } catch {
        return false;
      }
    }
    function watched(socket) {
      try { return /chat/i.test(String(socket.url)); } catch { return false; }
    }
    const seenSockets = new WeakSet();
    function socketLabel(socket) {
      try {
        const url = new URL(socket.url);
        return `${url.host}${url.pathname}`;
      } catch {
        return 'socket';
      }
    }
    function shapeOf(data) {
      const bytes = bytesOf(data);
      if (!bytes || !match.frameShape) return typeof data;
      const shape = match.frameShape(bytes);
      if (shape !== 'unparsed') return shape;
      const count = Math.min(12, bytes.length);
      let hex = '';
      for (let i = 0; i < count; i += 1) hex += bytes[i].toString(16).padStart(2, '0');
      return `unparsed ${bytes.length} ${hex}`;
    }
    function patchedSend(data) {
      if (!seenSockets.has(this)) {
        seenSockets.add(this);
        note(`socket ${socketLabel(this)}`);
      }
      if (!enabled || !watched(this)) return nativeSend.apply(this, arguments);
      if (typeof Blob !== 'undefined' && data instanceof Blob) {
        const socket = this;
        const where = socketLabel(socket);
        data.arrayBuffer().then((buffer) => {
          const bytes = new Uint8Array(buffer);
          const shape = match.frameShape ? match.frameShape(bytes) : 'blob';
          if (match.frameIsReadReceipt(bytes)) {
            note(`blocked ws ${where} ${shape}`);
            report('x-chat-read');
            return;
          }
          note(`ws sent ${where} ${shape}`);
          nativeSend.call(socket, data);
        }).catch(() => nativeSend.call(socket, data));
        return;
      }
      if (isReceipt(data)) {
        note(`blocked ws ${socketLabel(this)} ${shapeOf(data)}`);
        report('x-chat-read');
        return;
      }
      note(`ws sent ${socketLabel(this)} ${shapeOf(data)}`);
      return nativeSend.apply(this, arguments);
    }
    patchedSend.__seenlessSend = true;
    NativeWebSocket.prototype.send = patchedSend;

    function WrappedWebSocket(url, protocols) {
      const socket = protocols === undefined
        ? new NativeWebSocket(url)
        : new NativeWebSocket(url, protocols);
      try {
        const parsed = new URL(String(url), location.href);
        note(`socket ${parsed.host}${parsed.pathname}`);
      } catch {
        note('socket');
      }
      seenSockets.add(socket);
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
          note(`blocked ${rule} BEACON ${safePath(url)}`);
          report(rule);
          return true;
        }
      }
      return originalBeacon(url, data);
    };
  }

  // Run the matcher on a sample Seen event so the log shows whether this page can recognise one.
  let check = 'FAILED';
  try {
    const sample = '{"variables":{"encoded_message_event":"CwAEAAAACHNlZW5sZXNzDAAHDAAMAAAA"}}';
    const rule = match.classify('https://api.x.com/graphql/check/SendMessageEventMutation', 'POST', sample, location.href);
    if (rule === 'x-chat-read') check = 'ok';
  } catch {
    check = 'FAILED';
  }
  note(`injected ${location.host}${location.pathname} seen-check ${check}`);
})();
