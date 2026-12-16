const enabledButton = document.getElementById('enabled');
const blockedLabel = document.getElementById('blocked-label');
const openButton = document.getElementById('open');
const leaveButton = document.getElementById('leave');
const preview = document.getElementById('preview');
const bubble = document.getElementById('bubble');
const localStatus = document.getElementById('local-status');
const pill = document.getElementById('pill');
const receipt = document.getElementById('receipt');
const blockedEl = document.getElementById('blocked');
const logEl = document.getElementById('log');

const MESSAGE = 'Did you see the notes I sent over? No rush, just whenever you get a minute.';

const state = {
  enabled: true,
  open: false,
  seen: false,
  blocked: 0,
};

function addLog(text) {
  const item = document.createElement('li');
  item.textContent = text;
  logEl.prepend(item);
}

function render() {
  enabledButton.setAttribute('aria-pressed', state.enabled ? 'true' : 'false');
  openButton.disabled = state.open;
  leaveButton.disabled = !state.open;
  preview.hidden = state.open;
  bubble.hidden = !state.open;
  bubble.textContent = MESSAGE;
  blockedEl.textContent = String(state.blocked);
  blockedLabel.textContent = state.blocked === 1
    ? 'read receipt blocked in this demo'
    : 'read receipts blocked in this demo';

  if (!state.open && !state.seen) localStatus.textContent = 'Unread on your side.';
  else if (state.open && !state.seen) localStatus.textContent = 'You can read it. Your side still treats it as unread.';
  else if (state.seen) localStatus.textContent = 'This chat is marked read.';
  else localStatus.textContent = 'Chat closed.';

  const label = state.seen ? 'Seen' : 'Delivered';
  pill.textContent = label;
  receipt.textContent = label;
  pill.classList.toggle('seen', state.seen);
  receipt.classList.toggle('seen', state.seen);
}

function openChat() {
  if (state.open) return;
  state.open = true;
  if (!state.seen && state.enabled) {
    state.blocked += 1;
    addLog('Opened the chat with Seenless on. The mark-as-read request was blocked. Alex still sees Delivered.');
  } else if (!state.seen) {
    state.seen = true;
    addLog('Opened the chat with Seenless off. The receipt went out. Alex sees Seen.');
  } else {
    addLog('Opened a chat that was already seen. There was no new receipt to block.');
  }
  render();
}

function leaveChat() {
  if (!state.open) return;
  state.open = false;
  addLog(state.seen
    ? 'Left the chat. It stays seen, because the receipt already went out.'
    : 'Left the chat. Nothing is sent afterwards. It stays unseen until you open it with Seenless off.');
  render();
}

function setEnabled(next) {
  const was = state.enabled;
  state.enabled = next;
  if (was && !next && state.open && !state.seen) {
    state.seen = true;
    addLog('Seenless was turned off while the chat was still open. A retry sent the receipt. Leave the chat before you switch it off.');
  } else if (next) {
    addLog('Seenless is on. The next chat you open stays unseen.');
  } else {
    addLog('Seenless is off. Opening an unread chat will send Seen.');
  }
  render();
}

enabledButton.addEventListener('click', () => {
  setEnabled(enabledButton.getAttribute('aria-pressed') !== 'true');
});
openButton.addEventListener('click', openChat);
leaveButton.addEventListener('click', leaveChat);
render();
addLog('Alex’s message is waiting. Seenless starts on. Open the chat.');
