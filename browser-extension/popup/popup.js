const statusBadge = document.getElementById('statusBadge');
const currentDomainEl = document.getElementById('currentDomain');
const bridgeInfoEl = document.getElementById('bridgeInfo');
const statusNoteEl = document.getElementById('statusNote');
const pairSection = document.getElementById('pairSection');
const controlsSection = document.getElementById('controlsSection');
const pairForm = document.getElementById('pairForm');
const pairingCodeInput = document.getElementById('pairingCodeInput');
const pairErrorEl = document.getElementById('pairError');
const pauseBtn = document.getElementById('pauseBtn');
const unpairBtn = document.getElementById('unpairBtn');

let currentState = null;

function render(state) {
  currentState = state;
  if (!state) return;

  currentDomainEl.textContent = state.currentDomain || (state.unsupportedReason ? 'Browser internal page' : '—');
  bridgeInfoEl.textContent = state.paired && state.bridgePort ? `127.0.0.1:${state.bridgePort}` : 'Not paired';

  statusBadge.className = 'badge';
  if (!state.paired || state.authFailed) {
    statusBadge.classList.add('badge-neutral');
    statusBadge.textContent = state.authFailed ? 'Re-pair needed' : 'Not connected';
    pairSection.classList.remove('hidden');
    controlsSection.classList.add('hidden');
    statusNoteEl.textContent = state.authFailed
      ? 'This extension token is no longer active. Generate a new pairing code in Ponpon.'
      : 'Pair this extension once with Ponpon running on your computer.';
  } else if (state.paused) {
    statusBadge.classList.add('badge-warn');
    statusBadge.textContent = 'Paused';
    pairSection.classList.add('hidden');
    controlsSection.classList.remove('hidden');
    pauseBtn.textContent = 'Resume tracking';
    statusNoteEl.textContent = 'Domain reporting is paused from this popup.';
  } else if (state.permissionIssue) {
    statusBadge.classList.add('badge-err');
    statusBadge.textContent = 'Permission issue';
    pairSection.classList.add('hidden');
    controlsSection.classList.remove('hidden');
    pauseBtn.textContent = 'Pause tracking';
    statusNoteEl.textContent = 'Browser withheld active tab URL. Check extension site/tab permissions.';
  } else if (state.connected) {
    statusBadge.classList.add('badge-ok');
    statusBadge.textContent = 'Connected';
    pairSection.classList.add('hidden');
    controlsSection.classList.remove('hidden');
    pauseBtn.textContent = 'Pause tracking';
    statusNoteEl.textContent = 'Live active-domain status is syncing locally with Ponpon.';
  } else {
    statusBadge.classList.add('badge-warn');
    statusBadge.textContent = 'Waiting for Ponpon';
    pairSection.classList.add('hidden');
    controlsSection.classList.remove('hidden');
    pauseBtn.textContent = 'Pause tracking';
    statusNoteEl.textContent = state.lastError || 'Waiting to reach Ponpon on localhost.';
  }
}

async function refresh() {
  const res = await chrome.runtime.sendMessage({ type: 'ponpon:get-state' });
  if (res?.state) render(res.state);
}

pairForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  pairErrorEl.classList.add('hidden');
  const code = pairingCodeInput.value.trim();
  const res = await chrome.runtime.sendMessage({ type: 'ponpon:pair', pairingCode: code });
  if (!res?.ok) {
    pairErrorEl.textContent = res?.error || 'Could not pair with Ponpon.';
    pairErrorEl.classList.remove('hidden');
    if (res?.state) render(res.state);
    return;
  }
  pairingCodeInput.value = '';
  if (res.state) render(res.state);
});

pauseBtn.addEventListener('click', async () => {
  if (!currentState) return;
  const res = await chrome.runtime.sendMessage({
    type: 'ponpon:set-paused',
    paused: !currentState.paused,
  });
  if (res?.state) render(res.state);
});

unpairBtn.addEventListener('click', async () => {
  const res = await chrome.runtime.sendMessage({ type: 'ponpon:unpair' });
  if (res?.state) render(res.state);
});

void refresh();
