const DEFAULTS = { enabled: true, blockedCount: 0, lastRule: '' };
const ORIGINS = ['*://*.x.com/*', '*://*.twitter.com/*', '*://*.linkedin.com/*'];

function dropDynamicScripts() {
  return chrome.scripting.unregisterContentScripts({ ids: ['seenless-main', 'seenless-bridge'] }).catch(() => {});
}

async function reloadChatTabs() {
  const tabs = await chrome.tabs.query({ url: ORIGINS });
  await Promise.all(tabs.map((tab) => (tab.id ? chrome.tabs.reload(tab.id) : undefined)));
}

async function apply(enabled) {
  await chrome.declarativeNetRequest.updateEnabledRulesets(
    enabled
      ? { enableRulesetIds: ['receipts'] }
      : { disableRulesetIds: ['receipts'] }
  );
  await chrome.action.setBadgeBackgroundColor({ color: enabled ? '#0f6e45' : '#6e675e' });
  await chrome.action.setBadgeText({ text: enabled ? 'ON' : '' });
}

async function init() {
  const state = await chrome.storage.local.get(DEFAULTS);
  await chrome.storage.local.set(state);
  await apply(state.enabled);
  await dropDynamicScripts();
}

chrome.permissions.onAdded.addListener(() => {
  reloadChatTabs().catch(() => {});
});

chrome.runtime.onInstalled.addListener((details) => {
  init()
    .then(() => chrome.storage.local.set({ debugLog: [] }))
    .then(() => {
      if (details.reason === 'install' || details.reason === 'update') return reloadChatTabs();
      return undefined;
    })
    .catch(() => {});
});

chrome.runtime.onStartup.addListener(() => {
  init().catch(() => {});
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.enabled) {
    apply(changes.enabled.newValue).catch(() => {});
  }
});

function trimLog(lines) {
  if (lines.length <= 50) return lines;
  const ranked = lines.map((line, index) => ({
    line,
    index,
    keep: /^(blocked|ws |socket |injected|error|chat event|kept|released)/.test(line) || /MessageEvent|mark_read|\/read|SendMessage/.test(line),
  }));
  const extras = ranked.filter((item) => !item.keep);
  const drop = new Set(extras.slice(0, extras.length - 20).map((item) => item.index));
  return ranked.filter((item) => !drop.has(item.index)).map((item) => item.line).slice(-50);
}

let queue = Promise.resolve();
chrome.runtime.onMessage.addListener((message) => {
  if (!message) return;
  if (message.type === 'debug' && typeof message.line === 'string') {
    const line = message.line.slice(0, 220);
    queue = queue.then(async () => {
      const state = await chrome.storage.local.get({ debugLog: [] });
      await chrome.storage.local.set({ debugLog: trimLog(state.debugLog.concat(line)) });
    }).catch(() => {});
    return;
  }
  if (message.type === 'release' && typeof message.conversation === 'string') {
    queue = queue.then(async () => {
      const state = await chrome.storage.local.get({ held: {} });
      delete state.held[message.conversation];
      await chrome.storage.local.set({ held: state.held });
    }).catch(() => {});
    return;
  }
  if (message.type !== 'blocked') return;
  queue = queue.then(async () => {
    const state = await chrome.storage.local.get({ blockedCount: 0, held: {} });
    const next = { lastRule: message.rule || '' };
    if (message.rule !== 'x-chat-held' && message.rule !== 'x-chat-event') next.blockedCount = state.blockedCount + 1;
    if (message.rule === 'x-chat-event') delete next.lastRule;
    if (message.rule === 'x-chat-read' && message.conversation) {
      const held = state.held;
      if (!(message.conversation in held) || laterThan(message.until, held[message.conversation])) {
        held[message.conversation] = message.until || held[message.conversation] || '';
      }
      const ids = Object.keys(held);
      if (ids.length > 500) delete held[ids[0]];
      next.held = held;
    }
    await chrome.storage.local.set(next);
  }).catch(() => {});
});

function laterThan(a, b) {
  const left = String(a || '');
  const right = String(b || '');
  if (!/^\d+$/.test(left) || !/^\d+$/.test(right)) return false;
  return left.length !== right.length ? left.length > right.length : left > right;
}

init().catch(() => {});
