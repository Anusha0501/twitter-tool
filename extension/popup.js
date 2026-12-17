const DEFAULTS = { enabled: true, blockedCount: 0, lastRule: '', debugLog: [] };
const toggle = document.getElementById('toggle');
const statusEl = document.getElementById('status');
const countEl = document.getElementById('count');
const lastEl = document.getElementById('last');
const accessEl = document.getElementById('access');
const allowBtn = document.getElementById('allow');
const logEl = document.getElementById('log');
const copyBtn = document.getElementById('copy');
const ORIGINS = ['*://*.x.com/*', '*://*.twitter.com/*', '*://*.linkedin.com/*'];

const LABELS = {
  'x-mark-read': 'X mark-as-read',
  'x-last-seen': 'X last-seen update',
  'x-graphql-read': 'X chat read mutation',
  'x-chat-read': 'X Chat Seen receipt',
  'li-seen-receipt': 'LinkedIn seen receipt',
  'li-mark-read': 'LinkedIn mark-as-read',
};

function render(state) {
  toggle.checked = !!state.enabled;
  statusEl.textContent = state.enabled
    ? 'On. Chats you open stay unseen.'
    : 'Off. Read receipts send normally.';
  countEl.textContent = String(state.blockedCount || 0);
  if (state.lastRule) {
    lastEl.hidden = false;
    lastEl.textContent = `Last block: ${LABELS[state.lastRule] || state.lastRule}`;
  } else {
    lastEl.hidden = true;
  }
  const lines = state.debugLog || [];
  logEl.textContent = lines.length ? lines.join('\n') : 'No log yet. Reload Seenless, refresh the chat, then open this popup again.';
}

function refresh() {
  return chrome.storage.local.get(DEFAULTS).then(render);
}

function showAccess(granted) {
  accessEl.hidden = granted;
  allowBtn.hidden = granted;
}

chrome.permissions.contains({ origins: ORIGINS }).then(showAccess).catch(() => {});

allowBtn.addEventListener('click', async () => {
  const granted = await chrome.permissions.request({ origins: ORIGINS });
  showAccess(granted);
  if (!granted) return;
  const tabs = await chrome.tabs.query({ url: ORIGINS });
  await Promise.all(tabs.map((tab) => chrome.tabs.reload(tab.id)));
  statusEl.textContent = 'Access allowed. Reopen the chat.';
});

toggle.disabled = true;
toggle.addEventListener('change', () => {
  chrome.storage.local.set({ enabled: toggle.checked });
});
chrome.storage.onChanged.addListener(() => {
  refresh();
});
copyBtn.addEventListener('click', async () => {
  const state = await chrome.storage.local.get(DEFAULTS);
  const head = `Seenless ${chrome.runtime.getManifest().version} ${state.enabled ? 'on' : 'off'} blocked ${state.blockedCount || 0}`;
  const text = [head].concat(state.debugLog || []).join('\n');
  await navigator.clipboard.writeText(text);
  copyBtn.textContent = 'Copied';
});

refresh().finally(() => {
  toggle.disabled = false;
});
