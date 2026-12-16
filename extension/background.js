const DEFAULTS = { enabled: true, blockedCount: 0, lastRule: '' };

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
}

chrome.runtime.onInstalled.addListener(() => {
  init().catch(() => {});
});

chrome.runtime.onStartup.addListener(() => {
  init().catch(() => {});
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.enabled) {
    apply(changes.enabled.newValue).catch(() => {});
  }
});

let queue = Promise.resolve();
chrome.runtime.onMessage.addListener((message) => {
  if (!message || message.type !== 'blocked') return;
  queue = queue.then(async () => {
    const state = await chrome.storage.local.get({ blockedCount: 0 });
    await chrome.storage.local.set({
      blockedCount: state.blockedCount + 1,
      lastRule: message.rule || '',
    });
  }).catch(() => {});
});

init().catch(() => {});
