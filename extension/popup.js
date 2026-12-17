const DEFAULTS = { enabled: true, blockedCount: 0, lastRule: '', debugLog: [], held: {} };
const heldEl = document.getElementById('held');
const forgetBtn = document.getElementById('forget');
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
  'x-chat-held': 'X Chat kept unseen while off',
  'li-seen-receipt': 'LinkedIn seen receipt',
  'li-mark-read': 'LinkedIn mark-as-read',
};

function render(state) {
  toggle.checked = !!state.enabled;
  const heldCount = Object.keys(state.held || {}).length;
  statusEl.textContent = state.enabled
    ? 'On. Chats you open stay unseen.'
    : heldCount
      ? 'Off. New chats send Seen. Chats read while on stay unseen until a newer message is read.'
      : 'Off. Read receipts send normally.';
  heldEl.hidden = heldCount === 0;
  forgetBtn.hidden = heldCount === 0;
  heldEl.textContent = `${heldCount} X ${heldCount === 1 ? 'chat is' : 'chats are'} held unseen, even with the switch off.`;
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
forgetBtn.addEventListener('click', () => {
  chrome.storage.local.set({ held: {} });
});

copyBtn.addEventListener('click', async () => {
  const state = await chrome.storage.local.get(DEFAULTS);
  const head = `Seenless ${chrome.runtime.getManifest().version} ${state.enabled ? 'on' : 'off'} blocked ${state.blockedCount || 0} held ${Object.keys(state.held || {}).length}`;
  const text = [head].concat(state.debugLog || []).join('\n');
  await navigator.clipboard.writeText(text);
  copyBtn.textContent = 'Copied';
});

refresh().finally(() => {
  toggle.disabled = false;
});
