/**
 * Server-side persistent store for settings, scenarios, and isolated per-team memory.
 * Supports:
 * - Upstash Redis REST API (recommended for Render Free Tier — survives restarts/sleeps!)
 * - Automatic local fallback to data/store.json for local development.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_SCENARIOS } from './scenarios-default.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', 'data');
const STORE_PATH = path.join(DATA_DIR, 'store.json');
const REDIS_KEY = 'les_petits_reporters:state_v1';

function defaultData() {
  return {
    settings: {
      apiKey: '',
      engine: 'live',          // 'live' | 'fallback'
      model: 'gemini-4-live',  // 'gemini-4-live' | 'gemini-3.8-live'
      micMode: 'ptt',          // 'ptt' | 'continuous'
      showCaptions: false
    },
    scenarios: structuredClone(DEFAULT_SCENARIOS),
    memories: {} // { [scenarioId]: [{ role, text, ts }] }
  };
}

function getUpstashConfig() {
  const url = (process.env.UPSTASH_REDIS_REST_URL || '').trim().replace(/\/+$/, '');
  const token = (process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
  return url && token ? { url, token } : null;
}

export function isUpstashEnabled() {
  return Boolean(getUpstashConfig());
}

let state = loadFromDisk();
let upstashConnected = false;
let pendingSaveChain = Promise.resolve();

function mergeWithDefaults(parsed) {
  const base = defaultData();
  return {
    settings: { ...base.settings, ...(parsed?.settings || {}) },
    scenarios:
      Array.isArray(parsed?.scenarios) && parsed.scenarios.length > 0
        ? parsed.scenarios
        : base.scenarios,
    memories:
      parsed?.memories && typeof parsed.memories === 'object'
        ? parsed.memories
        : {}
  };
}

function loadFromDisk() {
  try {
    if (!fs.existsSync(STORE_PATH)) return defaultData();
    const parsed = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8'));
    return mergeWithDefaults(parsed);
  } catch (err) {
    console.warn('Could not read data/store.json, starting with defaults:', err.message);
    return defaultData();
  }
}

function writeLocalDisk() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(STORE_PATH, JSON.stringify(state, null, 2), 'utf8');
  } catch (err) {
    console.warn('Local disk write warning:', err.message);
  }
}

async function fetchFromUpstash() {
  const cfg = getUpstashConfig();
  if (!cfg) return null;

  const res = await fetch(`${cfg.url}/get/${encodeURIComponent(REDIS_KEY)}`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${cfg.token}` },
    signal: AbortSignal.timeout(5000)
  });
  if (!res.ok) {
    throw new Error(`Upstash GET failed (HTTP ${res.status})`);
  }
  const data = await res.json();
  if (!data || data.result === null || data.result === undefined) {
    return null;
  }
  return typeof data.result === 'string' ? JSON.parse(data.result) : data.result;
}

async function pushToUpstash(snapshotJson) {
  const cfg = getUpstashConfig();
  if (!cfg) return;

  const res = await fetch(`${cfg.url}/`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(['SET', REDIS_KEY, snapshotJson]),
    signal: AbortSignal.timeout(5000)
  });
  if (!res.ok) {
    throw new Error(`Upstash SET failed (HTTP ${res.status})`);
  }
}

async function pingUpstash() {
  const cfg = getUpstashConfig();
  if (!cfg) return;
  try {
    const res = await fetch(`${cfg.url}/ping`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${cfg.token}` },
      signal: AbortSignal.timeout(5000)
    });
    if (res.ok) upstashConnected = true;
  } catch (err) {
    console.warn('Upstash heartbeat warning:', err.message);
  }
}

let heartbeatStarted = false;
function startUpstashHeartbeat() {
  if (heartbeatStarted || !isUpstashEnabled()) return;
  heartbeatStarted = true;
  // Ping once every 6 hours (~120 commands/month) so Upstash Free DB never archives for inactivity
  setInterval(pingUpstash, 6 * 60 * 60 * 1000).unref();
}

/**
 * Hydrates store from Upstash Redis on server boot if configured.
 */
export async function initStore() {
  const cfg = getUpstashConfig();
  if (!cfg) {
    upstashConnected = false;
    return { storage: 'local-disk' };
  }

  startUpstashHeartbeat();

  try {
    const remote = await fetchFromUpstash();
    if (remote) {
      state = mergeWithDefaults(remote);
      writeLocalDisk();
      console.log('✓ Loaded persisted state from Upstash Redis.');
    } else {
      await pushToUpstash(JSON.stringify(state));
      console.log('✓ Initialized new state in Upstash Redis.');
    }
    upstashConnected = true;
    return { storage: 'upstash-redis' };
  } catch (err) {
    upstashConnected = false;
    console.error('⚠ Upstash Redis init failed, falling back to local disk:', err.message);
    return { storage: 'local-disk-fallback', error: err.message };
  }
}

export function getStorageStatus() {
  if (isUpstashEnabled() && upstashConnected) return 'upstash-redis';
  if (isUpstashEnabled() && !upstashConnected) return 'upstash-error';
  return 'local-disk';
}

function persist() {
  writeLocalDisk();
  if (!isUpstashEnabled()) return;

  const snapshot = JSON.stringify(state);
  pendingSaveChain = pendingSaveChain
    .then(() => pushToUpstash(snapshot))
    .then(() => {
      upstashConnected = true;
    })
    .catch((err) => {
      console.error('Upstash save error:', err.message);
    });
}

export function getEffectiveApiKey() {
  const fromStore = (state.settings.apiKey || '').trim();
  if (fromStore) return fromStore;
  return (process.env.GEMINI_API_KEY || '').trim();
}

export function getAdminPassword() {
  return (process.env.ADMIN_PASSWORD || 'admin1234').trim();
}

export function getSettings() {
  return { ...state.settings };
}

export function updateSettings(patch) {
  const allowed = ['apiKey', 'engine', 'model', 'micMode', 'showCaptions'];
  for (const key of allowed) {
    if (patch[key] !== undefined) {
      state.settings[key] = patch[key];
    }
  }
  persist();
  return getSettings();
}

export function getScenarios() {
  return state.scenarios;
}

export function getScenarioById(id) {
  return state.scenarios.find((s) => s.id === id) || null;
}

export function getPublicScenarios() {
  return state.scenarios.map((s) => ({
    id: s.id,
    teamLabel: s.teamLabel,
    title: s.title,
    characterName: s.characterName,
    characterRole: s.characterRole,
    location: s.location,
    avatarType: s.avatarType,
    themeColor: s.themeColor
  }));
}

export function upsertScenario(scenario) {
  const idx = state.scenarios.findIndex((s) => s.id === scenario.id);
  const clean = {
    id: String(scenario.id || `equipe-${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, ''),
    teamLabel: String(scenario.teamLabel || 'Équipe').trim(),
    title: String(scenario.title || 'Reportage').trim(),
    characterName: String(scenario.characterName || 'Témoin').trim(),
    characterRole: String(scenario.characterRole || 'Témoin').trim(),
    location: String(scenario.location || 'En ville').trim(),
    avatarType: String(scenario.avatarType || 'baker').trim(),
    voiceName: String(scenario.voiceName || 'Aoede').trim(),
    themeColor: String(scenario.themeColor || '#E65142').trim(),
    guide: String(scenario.guide || '').trim()
  };

  if (idx >= 0) {
    state.scenarios[idx] = clean;
  } else {
    state.scenarios.push(clean);
  }
  persist();
  return clean;
}

export function deleteScenario(id) {
  if (state.scenarios.length <= 1) {
    throw new Error('Phải giữ lại ít nhất 1 nhóm!');
  }
  state.scenarios = state.scenarios.filter((s) => s.id !== id);
  delete state.memories[id];
  persist();
}

export function resetDefaultScenarios() {
  state.scenarios = structuredClone(DEFAULT_SCENARIOS);
  persist();
  return state.scenarios;
}

export function getTeamMemory(scenarioId) {
  return Array.isArray(state.memories[scenarioId]) ? state.memories[scenarioId] : [];
}

export function appendTeamMemory(scenarioId, role, text) {
  if (!text || !text.trim()) return;
  if (!Array.isArray(state.memories[scenarioId])) {
    state.memories[scenarioId] = [];
  }
  state.memories[scenarioId].push({
    role,
    text: text.trim(),
    ts: new Date().toISOString()
  });
  if (state.memories[scenarioId].length > 100) {
    state.memories[scenarioId].splice(0, state.memories[scenarioId].length - 100);
  }
  persist();
}

export function clearTeamMemory(scenarioId) {
  state.memories[scenarioId] = [];
  persist();
}
