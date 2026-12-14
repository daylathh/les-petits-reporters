/**
 * Server-side persistent JSON store for settings, scenarios, and isolated per-team memory.
 * Stored in data/store.json so teachers configure once and all 3 iPads update immediately.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_SCENARIOS } from './scenarios-default.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', 'data');
const STORE_PATH = path.join(DATA_DIR, 'store.json');

function defaultData() {
  return {
    settings: {
      apiKey: '', // Fallback if GEMINI_API_KEY env var is not set
      engine: 'live',          // 'live' | 'fallback'
      model: 'gemini-4-live',  // 'gemini-4-live' | 'gemini-3.8-live'
      micMode: 'ptt',          // 'ptt' | 'continuous'
      showCaptions: false
    },
    scenarios: structuredClone(DEFAULT_SCENARIOS),
    memories: {} // { [scenarioId]: [{ role, text, ts }] }
  };
}

let state = loadFromDisk();

function loadFromDisk() {
  try {
    if (!fs.existsSync(STORE_PATH)) {
      return defaultData();
    }
    const parsed = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8'));
    const base = defaultData();
    return {
      settings: { ...base.settings, ...(parsed.settings || {}) },
      scenarios: Array.isArray(parsed.scenarios) && parsed.scenarios.length > 0 ? parsed.scenarios : base.scenarios,
      memories: parsed.memories && typeof parsed.memories === 'object' ? parsed.memories : {}
    };
  } catch (err) {
    console.warn('Could not read data/store.json, starting with defaults:', err.message);
    return defaultData();
  }
}

function saveToDisk() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(STORE_PATH, JSON.stringify(state, null, 2), 'utf8');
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
  saveToDisk();
  return getSettings();
}

export function getScenarios() {
  return state.scenarios;
}

export function getScenarioById(id) {
  return state.scenarios.find((s) => s.id === id) || null;
}

export function getPublicScenarios() {
  // Never expose guide/system prompt to student frontend!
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
  saveToDisk();
  return clean;
}

export function deleteScenario(id) {
  if (state.scenarios.length <= 1) {
    throw new Error('Phải giữ lại ít nhất 1 nhóm!');
  }
  state.scenarios = state.scenarios.filter((s) => s.id !== id);
  delete state.memories[id];
  saveToDisk();
}

export function resetDefaultScenarios() {
  state.scenarios = structuredClone(DEFAULT_SCENARIOS);
  saveToDisk();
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
  saveToDisk();
}

export function clearTeamMemory(scenarioId) {
  state.memories[scenarioId] = [];
  saveToDisk();
}
