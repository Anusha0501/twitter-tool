(() => {
  'use strict';

  const X_HOST = /(^|\.)(x|twitter)\.com$/i;
  const LINKEDIN_HOST = /(^|\.)linkedin\.com$/i;
  const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

  function partsOf(name) {
    return String(name)
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .split(/[^A-Za-z0-9]+/)
      .filter(Boolean)
      .map((part) => part.toLowerCase());
  }

  function isReadReceiptOp(name) {
    if (!name) return false;
    const parts = partsOf(name);
    const has = (word) => parts.includes(word);
    const chat = has('dm') || has('dms') || has('chat') || has('conversation') || has('message') || has('messages') || has('inbox');
    const read = has('read') || has('seen');
    const sending = has('send') || has('create') || has('delete') || has('edit') || has('react') || has('typing') || has('draft') || has('search');
    if (sending && !read && !has('receipt')) return false;
    if (chat && read) return true;
    if (has('last') && has('seen')) return true;
    if ((has('seen') || has('read')) && (has('receipt') || has('receipts'))) return true;
    return false;
  }

  function opFromUrl(pathname) {
    const match = pathname.match(/\/graphql\/(.+)$/);
    if (!match) return '';
    const segments = match[1].split('/').filter(Boolean);
    const last = segments[segments.length - 1] || '';
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(last)) return '';
    const looksNamed = /[A-Z]/.test(last) && /[a-z]/.test(last);
    if (segments.length >= 2 || looksNamed) return last;
    return '';
  }

  function opFromBody(body) {
    const match = String(body || '').match(/"(?:operationName|operation_name)"\s*:\s*"([A-Za-z0-9_]+)"/);
    return match ? match[1] : '';
  }

  function linkedinBodyIsRead(body) {
    const sample = String(body || '').slice(0, 4000);
    if (!sample || !/"read"\s*:\s*true/.test(sample)) return false;
    if (/"text"\s*:/.test(sample) || /"body"\s*:/.test(sample) || /"attributedBody"\s*:/.test(sample)) return false;
    return true;
  }

  function precheck(rawUrl, method, href) {
    const verb = String(method || 'GET').toUpperCase();
    if (SAFE_METHODS.has(verb)) return { action: 'pass' };

    let url;
    try {
      url = new URL(rawUrl, href || 'https://x.com/');
    } catch {
      return { action: 'pass' };
    }

    const host = url.hostname;
    const path = url.pathname + url.search;

    if (X_HOST.test(host)) {
      if (/\/dm\/conversation\/[^/]+\/mark_read\.json/i.test(path)) {
        return { action: 'block', rule: 'x-mark-read' };
      }
      if (/\/dm\/conversation\/[^/]+\/update_last_seen_event_id\.json/i.test(path)) {
        return { action: 'block', rule: 'x-last-seen' };
      }
      // X Chat (encrypted) posts Seen to /2/chat/conversations/{id}/read.
      if (/\/chat\/conversations\/[^/?#]+\/read\/?(?:$|\?|#)/i.test(path)) {
        return { action: 'block', rule: 'x-chat-read' };
      }
      if (/\/graphql\//i.test(url.pathname)) {
        const op = opFromUrl(url.pathname);
        if (op && isReadReceiptOp(op)) return { action: 'block', rule: 'x-graphql-read' };
        // Read receipts ride on SendMessageEventMutation. The name looks like a send, so the body has to be checked.
        if (!op || /MessageEvent|ConversationRead|MarkRead/i.test(op)) return { action: 'inspect' };
        return { action: 'pass' };
      }
      return { action: 'pass' };
    }

    if (LINKEDIN_HOST.test(host)) {
      if (/seenreceipt|markseen|seenstatus/i.test(path)) {
        return { action: 'block', rule: 'li-seen-receipt' };
      }
      if (/messaging\/conversations|voyagermessaging/i.test(path)) {
        return { action: 'inspect' };
      }
      return { action: 'pass' };
    }

    return { action: 'pass' };
  }

  function classify(rawUrl, method, body, href) {
    const decision = precheck(rawUrl, method, href);
    if (decision.action === 'block') return decision.rule;
    if (decision.action === 'pass') return null;

    let url;
    try {
      url = new URL(rawUrl, href || 'https://x.com/');
    } catch {
      return null;
    }

    const sample = String(body || '').slice(0, 250000);
    if (X_HOST.test(url.hostname)) {
      if (bodyCarriesReadReceipt(sample)) return 'x-chat-read';
      return isReadReceiptOp(opFromBody(sample)) ? 'x-graphql-read' : null;
    }
    if (LINKEDIN_HOST.test(url.hostname)) {
      return linkedinBodyIsRead(sample) ? 'li-mark-read' : null;
    }
    return null;
  }

  function bytesFromBase64(value) {
    try {
      const cleaned = String(value).replace(/-/g, '+').replace(/_/g, '/').replace(/\s/g, '');
      const pad = cleaned.length % 4 === 0 ? '' : '='.repeat(4 - (cleaned.length % 4));
      const bin = atob(cleaned + pad);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
      return out;
    } catch {
      return null;
    }
  }

  function bodyCarriesReadReceipt(sample) {
    if (/seen_until_sequence_id|MarkConversationRead|markConversationRead|mark_conversation_read/i.test(sample)) {
      return true;
    }
    return encodedEvents(sample).some((value) => {
      const bytes = bytesFromBase64(value);
      return !!(bytes && frameIsReadReceipt(bytes));
    });
  }

  // Seen is Thrift field 12 on the event detail. The socket wraps that event; GraphQL sends the event itself.
  function parseFrame(bytes) {
    const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
    if (!data.length || data.length > 200000) return false;
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    let offset = 0;

    function skipFixed(type) {
      if (type === 2 || type === 3) { offset += 1; return offset <= data.length; }
      if (type === 6) { offset += 2; return offset <= data.length; }
      if (type === 8) { offset += 4; return offset <= data.length; }
      if (type === 4 || type === 10) { offset += 8; return offset <= data.length; }
      if (type === 11) {
        if (offset + 4 > data.length) return false;
        const size = view.getInt32(offset);
        offset += 4;
        if (size < 0 || offset + size > data.length) return false;
        offset += size;
        return true;
      }
      return false;
    }

    function skipValue(type) {
      if (type === 12) return !!readStruct();
      if (type === 15 || type === 14) {
        if (offset + 5 > data.length) return false;
        const element = data[offset++];
        const count = view.getInt32(offset);
        offset += 4;
        if (count < 0 || count > 10000) return false;
        for (let i = 0; i < count; i += 1) if (!skipValue(element)) return false;
        return true;
      }
      if (type === 13) {
        if (offset + 6 > data.length) return false;
        const keyType = data[offset++];
        const valueType = data[offset++];
        const count = view.getInt32(offset);
        offset += 4;
        if (count < 0 || count > 10000) return false;
        for (let i = 0; i < count; i += 1) {
          if (!skipValue(keyType) || !skipValue(valueType)) return false;
        }
        return true;
      }
      return skipFixed(type);
    }

    function readStruct() {
      const fields = [];
      while (offset < data.length) {
        const type = data[offset++];
        if (type === 0) return fields;
        if (offset + 2 > data.length) return null;
        const id = view.getUint16(offset);
        offset += 2;
        if (type === 12) {
          const child = readStruct();
          if (!child) return null;
          fields.push({ id, child });
        } else if (type === 11) {
          if (offset + 4 > data.length) return null;
          const size = view.getInt32(offset);
          offset += 4;
          if (size < 0 || offset + size > data.length) return null;
          let text = null;
          if (size <= 128) {
            text = '';
            for (let i = 0; i < size; i += 1) text += String.fromCharCode(data[offset + i]);
          }
          offset += size;
          fields.push({ id, text });
        } else if (type === 15) {
          if (offset + 5 > data.length) return null;
          const element = data[offset++];
          const count = view.getInt32(offset);
          offset += 4;
          if (count < 0 || count > 10000) return null;
          const items = [];
          for (let i = 0; i < count; i += 1) {
            if (element === 12) {
              const child = readStruct();
              if (!child) return null;
              items.push(child);
            } else if (!skipValue(element)) return null;
          }
          fields.push({ id, items });
        } else if (!skipValue(type)) return null;
      }
      return null;
    }

    function parse(start) {
      offset = start;
      return readStruct();
    }

    let top = parse(0);
    if (!top && data.length > 4) {
      const size = view.getInt32(0);
      if (size === data.length - 4) top = parse(4);
    }
    return top;
  }

  function detailIsRead(fields) {
    return !!(fields && fields.some((field) => field.id === 12 && field.child));
  }

  function eventIsRead(fields) {
    if (!fields) return false;
    if (detailIsRead(fields)) return true;
    const detail = fields.find((field) => field.id === 7 && field.child);
    return !!(detail && detailIsRead(detail.child));
  }

  function readEventOf(top) {
    if (!top) return null;
    if (eventIsRead(top)) return top;
    for (const field of top) {
      if (field.id === 1 && eventIsRead(field.child)) return field.child;
      if (field.id === 3 && field.items) {
        const found = field.items.find(eventIsRead);
        if (found) return found;
      }
    }
    return null;
  }

  function frameIsReadReceipt(bytes) {
    return !!readEventOf(parseFrame(bytes));
  }

  // Which chat a Seen is for and how far it reads, so a chat read while Seenless was on can stay held.
  function seenInfo(bytes) {
    const event = readEventOf(parseFrame(bytes));
    if (!event) return null;
    const conversation = event.find((field) => field.id === 4 && field.text);
    const detail = event.find((field) => field.id === 7 && field.child);
    const holder = detail ? detail.child : event;
    const read = holder.find((field) => field.id === 12 && field.child);
    const until = read && read.child.find((field) => field.id === 1 && field.text);
    if (!conversation) return null;
    return { conversation: conversation.text, until: until ? until.text : '' };
  }

  function encodedEvents(sample) {
    const values = [];
    const named = /"(?:encoded_message_event|encoded_message_event_detail)"\s*:\s*"([A-Za-z0-9+/=_-]{16,})"/g;
    let found = named.exec(sample);
    while (found && values.length < 8) {
      values.push(found[1]);
      found = named.exec(sample);
    }
    return values;
  }

  function seenInfoFromBody(body) {
    for (const value of encodedEvents(String(body || '').slice(0, 250000))) {
      const bytes = bytesFromBase64(value);
      const info = bytes && seenInfo(bytes);
      if (info) return info;
    }
    return null;
  }

  // What a SendMessageEventMutation body carries, described without its contents.
  function eventBodyStatus(body) {
    const sample = String(body || '').slice(0, 250000);
    const values = encodedEvents(sample);
    if (!values.length) {
      const keys = (sample.match(/"([A-Za-z_]{2,40})"\s*:/g) || []).slice(0, 8).map((key) => key.replace(/[":\s]/g, ''));
      return { kind: 'unknown', detail: `no encoded event, ${sample.length} chars, keys ${keys.join('/') || 'none'}` };
    }
    for (const value of values) {
      const bytes = bytesFromBase64(value);
      if (!bytes) continue;
      const info = seenInfo(bytes);
      if (info) return { kind: 'seen', info, detail: frameShape(bytes) };
      if (frameIsReadReceipt(bytes)) return { kind: 'seen', info: null, detail: frameShape(bytes) };
      const shape = frameShape(bytes);
      if (shape !== 'unparsed') return { kind: 'other', detail: shape };
      return { kind: 'unknown', detail: `unparsed ${bytes.length} bytes` };
    }
    return { kind: 'unknown', detail: 'base64 decode failed' };
  }

  function laterThan(a, b) {
    const left = String(a || '');
    const right = String(b || '');
    if (/^\d+$/.test(left) && /^\d+$/.test(right)) {
      if (left.length !== right.length) return left.length > right.length;
      return left > right;
    }
    return false;
  }

  function frameShape(bytes) {
    const top = parseFrame(bytes);
    if (!top) return 'unparsed';
    function brief(fields, depth) {
      if (!fields || depth > 3) return '';
      return fields.slice(0, 12).map((field) => {
        if (field.child) return `${field.id}>${brief(field.child, depth + 1)}`;
        if (field.items) return `${field.id}[${field.items.slice(0, 3).map((item) => brief(item, depth + 1)).join('|')}]`;
        return String(field.id);
      }).join(',');
    }
    return brief(top, 0).slice(0, 180);
  }

  const api = { precheck, classify, isReadReceiptOp, frameIsReadReceipt, frameShape, seenInfo, seenInfoFromBody, eventBodyStatus, laterThan };
  const root = typeof globalThis !== 'undefined' ? globalThis : this;
  root.SeenlessMatch = api;
})();
