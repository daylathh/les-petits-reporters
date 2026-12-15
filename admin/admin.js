/**
 * Teacher Admin Portal Controller (/admin).
 * Authenticates against /api/admin/login and manages backend settings, scenarios, and live logs.
 */

const TOKEN_KEY = 'lpr_admin_token';
let authToken = sessionStorage.getItem(TOKEN_KEY) || '';
let adminState = { settings: {}, scenarios: [] };

// DOM
const loginScreen = document.getElementById('login-screen');
const adminApp = document.getElementById('admin-app');
const loginForm = document.getElementById('login-form');
const loginPassword = document.getElementById('login-password');
const loginError = document.getElementById('login-error');
const btnLogout = document.getElementById('btn-logout');

const keyStatusBox = document.getElementById('key-status-box');
const storageStatusBox = document.getElementById('storage-status-box');
const cfgApiKey = document.getElementById('cfg-api-key');
const cfgEngine = document.getElementById('cfg-engine');
const cfgModel = document.getElementById('cfg-model');
const cfgMicMode = document.getElementById('cfg-mic-mode');
const cfgCaptions = document.getElementById('cfg-captions');
const btnSaveSettings = document.getElementById('btn-save-settings');
const settingsSaved = document.getElementById('settings-saved');

const scSelect = document.getElementById('sc-select');
const btnAddScenario = document.getElementById('btn-add-scenario');
const btnDeleteScenario = document.getElementById('btn-delete-scenario');
const scTeamLabel = document.getElementById('sc-team-label');
const scTitle = document.getElementById('sc-title');
const scCharName = document.getElementById('sc-char-name');
const scCharRole = document.getElementById('sc-char-role');
const scLocation = document.getElementById('sc-location');
const scAvatar = document.getElementById('sc-avatar');
const scVoice = document.getElementById('sc-voice');
const scColor = document.getElementById('sc-color');
const scGuide = document.getElementById('sc-guide');
const btnSaveScenario = document.getElementById('btn-save-scenario');
const btnResetScenarios = document.getElementById('btn-reset-scenarios');
const scenarioSaved = document.getElementById('scenario-saved');

const ipadLinksList = document.getElementById('ipad-links-list');
const logTeamSelect = document.getElementById('log-team-select');
const btnRefreshLog = document.getElementById('btn-refresh-log');
const btnClearLog = document.getElementById('btn-clear-log');
const transcriptBox = document.getElementById('transcript-box');

async function apiFetch(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      ...(options.headers || {})
    }
  });
  if (res.status === 401) {
    logoutLocal();
    throw new Error('Phiên đăng nhập hết hạn.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

function logoutLocal() {
  authToken = '';
  sessionStorage.removeItem(TOKEN_KEY);
  adminApp.classList.add('hidden');
  loginScreen.classList.remove('hidden');
}

async function loadAdminState(preferredScenarioId = null) {
  adminState = await apiFetch('/api/admin/state');
  renderSettings();
  renderScenarioSelect(preferredScenarioId);
  renderIpadLinks();
  renderLogSelect(preferredScenarioId);
  await loadTranscript(logTeamSelect.value);
}

function renderSettings() {
  const s = adminState.settings;
  if (s.hasApiKey) {
    const srcText = s.keySource === 'env' ? 'biến môi trường (.env)' : 'cài đặt Admin Backend';
    keyStatusBox.className = 'key-status-box ok';
    keyStatusBox.textContent = `✓ Gemini API Key đã sẵn sàng (${s.maskedKey}) — nguồn: ${srcText}.`;
  } else {
    keyStatusBox.className = 'key-status-box missing';
    keyStatusBox.textContent = '⚠ Chưa có Gemini API Key. Hãy dán API Key miễn phí bên dưới hoặc đặt trong file .env!';
  }

  if (s.storageStatus === 'upstash-redis') {
    storageStatusBox.className = 'key-status-box ok';
    storageStatusBox.textContent = '✓ Lưu trữ bền vững Upstash Redis đang hoạt động — dữ liệu không bao giờ bị mất khi server khởi động lại.';
  } else if (s.storageStatus === 'upstash-error') {
    storageStatusBox.className = 'key-status-box missing';
    storageStatusBox.textContent = '⚠ Không kết nối được Upstash Redis — kiểm tra lại UPSTASH_REDIS_REST_URL và UPSTASH_REDIS_REST_TOKEN.';
  } else {
    storageStatusBox.className = 'key-status-box missing';
    storageStatusBox.textContent = 'ℹ Đang lưu tạm cục bộ (local disk). Thêm UPSTASH_REDIS_REST_URL & UPSTASH_REDIS_REST_TOKEN trên Render để không bị reset.';
  }

  cfgApiKey.value = '';
  cfgEngine.value = s.engine || 'live';
  cfgModel.value = s.model || 'gemini-4-live';
  cfgMicMode.value = s.micMode || 'ptt';
  cfgCaptions.value = String(Boolean(s.showCaptions));
}

function renderScenarioSelect(preferredId) {
  const current = preferredId || scSelect.value || adminState.scenarios[0]?.id;
  scSelect.innerHTML = '';
  adminState.scenarios.forEach((sc) => {
    const opt = document.createElement('option');
    opt.value = sc.id;
    opt.textContent = `${sc.teamLabel} — ${sc.title}`;
    scSelect.appendChild(opt);
  });
  if (current && adminState.scenarios.some((s) => s.id === current)) {
    scSelect.value = current;
  }
  populateScenarioForm(scSelect.value);
}

function populateScenarioForm(id) {
  const sc = adminState.scenarios.find((s) => s.id === id);
  if (!sc) return;
  scTeamLabel.value = sc.teamLabel || '';
  scTitle.value = sc.title || '';
  scCharName.value = sc.characterName || '';
  scCharRole.value = sc.characterRole || '';
  scLocation.value = sc.location || '';
  scAvatar.value = sc.avatarType || 'baker';
  scVoice.value = sc.voiceName || 'Aoede';
  scColor.value = sc.themeColor || '#E65142';
  scGuide.value = sc.guide || '';
}

function renderIpadLinks() {
  const origin = window.location.origin;
  ipadLinksList.innerHTML = '';
  adminState.scenarios.forEach((sc) => {
    const url = `${origin}/?team=${encodeURIComponent(sc.id)}&lock=1`;
    const row = document.createElement('div');
    row.className = 'link-row';
    row.innerHTML = `
      <div>
        <strong>${escapeHtml(sc.teamLabel)} — ${escapeHtml(sc.characterName)}</strong>
        <code>${escapeHtml(url)}</code>
      </div>
      <button type="button" class="btn-secondary">Copy link</button>
    `;
    const btn = row.querySelector('button');
    btn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(url);
        btn.textContent = 'Đã copy!';
        setTimeout(() => (btn.textContent = 'Copy link'), 1800);
      } catch {
        prompt('Copy link cho iPad:', url);
      }
    });
    ipadLinksList.appendChild(row);
  });
}

function renderLogSelect(preferredId) {
  const current = preferredId || logTeamSelect.value || adminState.scenarios[0]?.id;
  logTeamSelect.innerHTML = '';
  adminState.scenarios.forEach((sc) => {
    const opt = document.createElement('option');
    opt.value = sc.id;
    opt.textContent = `${sc.teamLabel} (${sc.characterName})`;
    logTeamSelect.appendChild(opt);
  });
  if (current && adminState.scenarios.some((s) => s.id === current)) {
    logTeamSelect.value = current;
  }
}

async function loadTranscript(teamId) {
  if (!teamId) return;
  const { entries } = await apiFetch(`/api/admin/memory/${encodeURIComponent(teamId)}`);
  if (!entries || entries.length === 0) {
    transcriptBox.innerHTML = '<div class="log-empty">Chưa có cuộc phỏng vấn nào cho nhóm này.</div>';
    return;
  }
  transcriptBox.innerHTML = entries
    .map((e) => {
      const label = e.role === 'user' ? 'Học sinh (Reporter)' : 'Nhân vật';
      return `<div class="log-item ${e.role}"><strong>${label}:</strong> ${escapeHtml(e.text)}</div>`;
    })
    .join('');
}

// ============================================================
// EVENTS
// ============================================================

loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  loginError.classList.add('hidden');
  try {
    const res = await fetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: loginPassword.value })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Sai mật khẩu');
    authToken = data.token;
    sessionStorage.setItem(TOKEN_KEY, authToken);
    loginPassword.value = '';
    loginScreen.classList.add('hidden');
    adminApp.classList.remove('hidden');
    await loadAdminState();
  } catch (err) {
    loginError.textContent = err.message;
    loginError.classList.remove('hidden');
  }
});

btnLogout.addEventListener('click', async () => {
  try { await apiFetch('/api/admin/logout', { method: 'POST' }); } catch (_) {}
  logoutLocal();
});

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.panel').forEach((p) => p.classList.add('hidden'));
    btn.classList.add('active');
    document.getElementById(btn.dataset.tab).classList.remove('hidden');
  });
});

btnSaveSettings.addEventListener('click', async () => {
  try {
    const payload = {
      engine: cfgEngine.value,
      model: cfgModel.value,
      micMode: cfgMicMode.value,
      showCaptions: cfgCaptions.value === 'true'
    };
    if (cfgApiKey.value.trim()) {
      payload.apiKey = cfgApiKey.value.trim();
    }
    await apiFetch('/api/admin/settings', { method: 'PUT', body: JSON.stringify(payload) });
    await loadAdminState();
    settingsSaved.classList.remove('hidden');
    setTimeout(() => settingsSaved.classList.add('hidden'), 2400);
  } catch (err) {
    alert(err.message);
  }
});

scSelect.addEventListener('change', () => populateScenarioForm(scSelect.value));

btnSaveScenario.addEventListener('click', async () => {
  try {
    const payload = {
      id: scSelect.value,
      teamLabel: scTeamLabel.value,
      title: scTitle.value,
      characterName: scCharName.value,
      characterRole: scCharRole.value,
      location: scLocation.value,
      avatarType: scAvatar.value,
      voiceName: scVoice.value,
      themeColor: scColor.value,
      guide: scGuide.value
    };
    const { scenario } = await apiFetch('/api/admin/scenarios', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    await loadAdminState(scenario.id);
    scenarioSaved.classList.remove('hidden');
    setTimeout(() => scenarioSaved.classList.add('hidden'), 2400);
  } catch (err) {
    alert(err.message);
  }
});

btnAddScenario.addEventListener('click', async () => {
  const num = adminState.scenarios.length + 1;
  try {
    const { scenario } = await apiFetch('/api/admin/scenarios', {
      method: 'POST',
      body: JSON.stringify({
        id: `equipe-${Date.now()}`,
        teamLabel: `Équipe ${num}`,
        title: `Mission Reportage ${num}`,
        characterName: 'Nouveau Témoin',
        characterRole: 'Témoin sur place',
        location: 'Centre-ville',
        avatarType: 'police',
        voiceName: 'Charon',
        themeColor: '#D97706',
        guide: 'PERSONNAGE :\n- ...\n\nFAITS EXACTS :\n- QUAND : ...\n- OÙ : ...\n- QUI : ...\n- QUOI : ...\n\nCE QUE TU NE SAIS PAS :\n- Ne jamais inventer les informations absentes.'
      })
    });
    await loadAdminState(scenario.id);
  } catch (err) {
    alert(err.message);
  }
});

btnDeleteScenario.addEventListener('click', async () => {
  if (!confirm('Xóa nhóm và kịch bản này khỏi Backend?')) return;
  try {
    await apiFetch(`/api/admin/scenarios/${encodeURIComponent(scSelect.value)}`, { method: 'DELETE' });
    await loadAdminState();
  } catch (err) {
    alert(err.message);
  }
});

btnResetScenarios.addEventListener('click', async () => {
  if (!confirm('Khôi phục lại 3 kịch bản tiếng Pháp mẫu ban đầu?')) return;
  try {
    await apiFetch('/api/admin/scenarios/reset', { method: 'POST' });
    await loadAdminState();
  } catch (err) {
    alert(err.message);
  }
});

logTeamSelect.addEventListener('change', () => loadTranscript(logTeamSelect.value));
btnRefreshLog.addEventListener('click', () => loadTranscript(logTeamSelect.value));
btnClearLog.addEventListener('click', async () => {
  if (!confirm('Xóa sạch nhật ký / bộ nhớ của nhóm này?')) return;
  await apiFetch(`/api/admin/memory/${encodeURIComponent(logTeamSelect.value)}`, { method: 'DELETE' });
  await loadTranscript(logTeamSelect.value);
});

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Auto-resume session if token still valid
if (authToken) {
  loadAdminState()
    .then(() => {
      loginScreen.classList.add('hidden');
      adminApp.classList.remove('hidden');
    })
    .catch(() => logoutLocal());
}
