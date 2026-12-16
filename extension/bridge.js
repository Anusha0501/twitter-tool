const push = (enabled) => {
  window.postMessage({ source: 'seenless-bridge', enabled: !!enabled }, location.origin);
};

chrome.storage.local.get({ enabled: true }).then((state) => push(state.enabled));

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.enabled) push(changes.enabled.newValue);
});

window.addEventListener('message', (event) => {
  if (event.source !== window || !event.data || event.data.source !== 'seenless-page') return;
  try {
    chrome.runtime.sendMessage({ type: 'blocked', rule: event.data.rule }).catch(() => {});
  } catch {
    // The extension was reloaded. Ignore the stale page.
  }
});
