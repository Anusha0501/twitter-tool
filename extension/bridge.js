const push = (state) => {
  window.postMessage({ source: 'seenless-bridge', enabled: !!state.enabled, held: state.held || {} }, location.origin);
};

const refresh = () => chrome.storage.local.get({ enabled: true, held: {} }).then(push).catch(() => {});

refresh();

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes.enabled || changes.held)) refresh();
});

window.addEventListener('message', (event) => {
  if (event.source !== window || !event.data) return;
  try {
    if (event.data.source === 'seenless-page') {
      const info = event.data.info;
      chrome.runtime.sendMessage({
        type: 'blocked',
        rule: event.data.rule,
        conversation: info && typeof info.conversation === 'string' ? info.conversation.slice(0, 128) : '',
        until: info && typeof info.until === 'string' ? info.until.slice(0, 40) : '',
      }).catch(() => {});
    } else if (event.data.source === 'seenless-release' && typeof event.data.conversation === 'string') {
      chrome.runtime.sendMessage({ type: 'release', conversation: event.data.conversation.slice(0, 128) }).catch(() => {});
    } else if (event.data.source === 'seenless-debug' && event.data.line) {
      chrome.runtime.sendMessage({ type: 'debug', line: String(event.data.line).slice(0, 220) }).catch(() => {});
    }
  } catch {
    // The extension was reloaded. Ignore the stale page.
  }
});
