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
        if (!op) return { action: 'inspect' };
        return isReadReceiptOp(op)
          ? { action: 'block', rule: 'x-graphql-read' }
          : { action: 'pass' };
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

    const sample = String(body || '').slice(0, 8000);
    if (X_HOST.test(url.hostname)) {
      if (/seen_until_sequence_id|MarkConversationRead|markConversationRead|mark_conversation_read/i.test(sample)) {
        return 'x-chat-read';
      }
      return isReadReceiptOp(opFromBody(sample)) ? 'x-graphql-read' : null;
    }
    if (LINKEDIN_HOST.test(url.hostname)) {
      return linkedinBodyIsRead(sample) ? 'li-mark-read' : null;
    }
    return null;
  }

  const api = { precheck, classify, isReadReceiptOp };
  const root = typeof globalThis !== 'undefined' ? globalThis : this;
  root.SeenlessMatch = api;
})();
