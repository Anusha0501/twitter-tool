const DEFAULTS = { enabled: true, blockedCount: 0, lastRule: '' };
const toggle = document.getElementById('toggle');
const statusEl = document.getElementById('status');
const countEl = document.getElementById('count');
const lastEl = document.getElementById('last');
const accessEl = document.getElementById('access');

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
}

function refresh() {
  return chrome.storage.local.get(DEFAULTS).then(render);
}

chrome.permissions.contains({
  origins: ['*://*.x.com/*', '*://*.twitter.com/*', '*://*.linkedin.com/*'],
}).then((granted) => {
  accessEl.hidden = granted;
}).catch(() => {});

toggle.disabled = true;
toggle.addEventListener('change', () => {
  chrome.storage.local.set({ enabled: toggle.checked });
});
chrome.storage.onChanged.addListener(() => {
  refresh();
});
refresh().finally(() => {
  toggle.disabled = false;
});
