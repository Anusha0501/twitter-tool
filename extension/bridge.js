const push = (enabled) => {
  window.postMessage({ source: 'seenless-bridge', enabled: !!enabled }, location.origin);
};

chrome.storage.local.get({ enabled: true }).then((state) => push(state.enabled));

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.enabled) push(changes.enabled.newValue);
});

window.addEventListener('message', (event) => {
  if (event.source !== window || !event.data) return;
  try {
    if (event.data.source === 'seenless-page') {
      chrome.runtime.sendMessage({ type: 'blocked', rule: event.data.rule }).catch(() => {});
    } else if (event.data.source === 'seenless-debug' && event.data.line) {
      chrome.runtime.sendMessage({ type: 'debug', line: String(event.data.line).slice(0, 220) }).catch(() => {});
    }
  } catch {
    // The extension was reloaded. Ignore the stale page.
  }
});
