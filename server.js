/**
 * Les Petits Reporters — Backend Server & Secure Gemini Live WebSocket Proxy
 *
 * Security design:
 * - Student frontend (/) has ZERO settings UI, ZERO API key, and ZERO access to guides/prompts.
 * - Backend holds GEMINI_API_KEY (.env or admin store) and injects systemInstruction server-side.
 * - Teacher admin portal is isolated at /admin and protected by ADMIN_PASSWORD + Bearer token.
 */

import 'dotenv/config';
import http from 'node:http';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import WebSocket, { WebSocketServer } from 'ws';

import { buildSystemInstruction } from './server/scenarios-default.js';
import {
  initStore,
  getStorageStatus,
  getEffectiveApiKey,
  getAdminPassword,
  getSettings,
  updateSettings,
  getScenarios,
  getScenarioById,
  getPublicScenarios,
  upsertScenario,
  deleteScenario,
  resetDefaultScenarios,
  getTeamMemory,
  appendTeamMemory,
  clearTeamMemory
} from './server/store.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);

const GEMINI_LIVE_WS_BASE =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';
const GEMINI_REST_FLASH =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent';

const app = express();
app.use(express.json({ limit: '1mb' }));

// ============================================================
// ADMIN AUTHENTICATION (In-memory session tokens)
// ============================================================

const adminSessions = new Set();

function requireAdmin(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token || !adminSessions.has(token)) {
    return res.status(401).json({ error: 'Non autorisé. Veuillez vous connecter.' });
  }
  next();
}

// ============================================================
// HEALTH CHECK (Keep-Alive endpoint for cron-job.org / UptimeRobot)
// ============================================================

app.get('/health', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.status(200).json({
    ok: true,
    uptimeSeconds: Math.floor(process.uptime()),
    storage: getStorageStatus(),
    apiReady: Boolean(getEffectiveApiKey()),
    ts: new Date().toISOString()
  });
});

// ============================================================
// PUBLIC STUDENT API (ZERO SECRETS, ZERO PROMPTS)
// ============================================================

app.get('/api/public/config', (_req, res) => {
  const settings = getSettings();
  res.json({
    apiReady: Boolean(getEffectiveApiKey()),
    engine: settings.engine,
    micMode: settings.micMode,
    showCaptions: settings.showCaptions,
    scenarios: getPublicScenarios()
  });
});

// Fallback Mode REST chat endpoint (API key stays 100% on server)
app.post('/api/public/chat', async (req, res) => {
  try {
    const apiKey = getEffectiveApiKey();
    if (!apiKey) {
      return res.status(503).json({ error: "Le studio n'est pas encore prêt. Préviens ton enseignant !" });
    }

    const { teamId, message, isGreeting } = req.body || {};
    const scenario = getScenarioById(teamId);
    if (!scenario) {
      return res.status(404).json({ error: 'Équipe introuvable.' });
    }

    const userText = isGreeting
      ? 'Bonjour ! Les petits reporters viennent d’arriver. Salue-les brièvement en français en te présentant et invite-les à poser leur première question.'
      : String(message || '').trim();

    if (!userText) {
      return res.status(400).json({ error: 'Message vide.' });
    }

    const prior = getTeamMemory(scenario.id);
    const contents = [
      ...prior.map((m) => ({
        role: m.role === 'user' ? 'user' : 'model',
        parts: [{ text: m.text }]
      })),
      { role: 'user', parts: [{ text: userText }] }
    ];

    const response = await fetch(`${GEMINI_REST_FLASH}?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: buildSystemInstruction(scenario) }] },
        contents,
        generationConfig: {
          temperature: 0.3,
          maxOutputTokens: 220
        }
      })
    });

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      return res.status(502).json({ error: errData.error?.message || `Erreur API (${response.status})` });
    }

    const data = await response.json();
    const reply = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (!reply) {
      return res.status(502).json({ error: 'Réponse vide.' });
    }

    if (!isGreeting) {
      appendTeamMemory(scenario.id, 'user', userText);
    }
    appendTeamMemory(scenario.id, 'model', reply);

    res.json({ reply });
  } catch (err) {
    console.error('Fallback chat error:', err);
    res.status(500).json({ error: 'Erreur interne du serveur.' });
  }
});

// ============================================================
// TEACHER ADMIN API (/api/admin/*)
// ============================================================

app.post('/api/admin/login', (req, res) => {
  const { password } = req.body || {};
  if (String(password || '') !== getAdminPassword()) {
    return res.status(401).json({ error: 'Mật khẩu không đúng.' });
  }
  const token = crypto.randomBytes(24).toString('hex');
  adminSessions.add(token);
  res.json({ token });
});

app.post('/api/admin/logout', requireAdmin, (req, res) => {
  const token = req.headers.authorization.slice(7).trim();
  adminSessions.delete(token);
  res.json({ ok: true });
});

app.get('/api/admin/state', requireAdmin, (_req, res) => {
  const settings = getSettings();
  const effectiveKey = getEffectiveApiKey();
  const keySource = settings.apiKey ? 'admin' : process.env.GEMINI_API_KEY ? 'env' : 'none';
  const maskedKey = effectiveKey
    ? `${effectiveKey.slice(0, 6)}••••••${effectiveKey.slice(-4)}`
    : '';

  res.json({
    settings: {
      engine: settings.engine,
      model: settings.model,
      micMode: settings.micMode,
      showCaptions: settings.showCaptions,
      hasApiKey: Boolean(effectiveKey),
      keySource,
      maskedKey,
      storageStatus: getStorageStatus()
    },
    scenarios: getScenarios()
  });
});

app.put('/api/admin/settings', requireAdmin, (req, res) => {
  const patch = { ...(req.body || {}) };
  // Only overwrite apiKey if teacher explicitly entered a new one (or requested clear)
  if (patch.apiKey === undefined || patch.apiKey === '') {
    delete patch.apiKey;
  }
  if (patch.clearStoredApiKey) {
    patch.apiKey = '';
  }
  updateSettings(patch);
  res.json({ ok: true, hasApiKey: Boolean(getEffectiveApiKey()) });
});

app.post('/api/admin/scenarios', requireAdmin, (req, res) => {
  const saved = upsertScenario(req.body || {});
  res.json({ scenario: saved, scenarios: getScenarios() });
});

app.delete('/api/admin/scenarios/:id', requireAdmin, (req, res) => {
  try {
    deleteScenario(req.params.id);
    res.json({ ok: true, scenarios: getScenarios() });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/admin/scenarios/reset', requireAdmin, (_req, res) => {
  const scenarios = resetDefaultScenarios();
  res.json({ ok: true, scenarios });
});

app.get('/api/admin/memory/:id', requireAdmin, (req, res) => {
  res.json({ entries: getTeamMemory(req.params.id) });
});

app.delete('/api/admin/memory/:id', requireAdmin, (req, res) => {
  clearTeamMemory(req.params.id);
  res.json({ ok: true });
});

// ============================================================
// STATIC FILES: STUDENT FRONTEND (/) vs TEACHER PORTAL (/admin)
// ============================================================

app.use('/admin', express.static(path.join(__dirname, 'admin')));
app.use('/', express.static(path.join(__dirname, 'public')));

// ============================================================
// HTTP + WEBSOCKET PROXY FOR GEMINI LIVE API (/ws/live)
// ============================================================

const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });

server.on('upgrade', (request, socket, head) => {
  const url = new URL(request.url, `http://${request.headers.host}`);
  if (url.pathname === '/ws/live') {
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request, url);
    });
  } else {
    socket.destroy();
  }
});

wss.on('connection', (clientWs, _request, url) => {
  const teamId = url.searchParams.get('team');
  const scenario = getScenarioById(teamId);
  const apiKey = getEffectiveApiKey();

  if (!scenario) {
    clientWs.close(4004, 'Équipe introuvable');
    return;
  }
  if (!apiKey) {
    clientWs.close(4001, "Clé API non configurée sur le serveur");
    return;
  }

  const settings = getSettings();
  const modelName = settings.model || 'gemini-4-live';
  const modelPath = modelName.startsWith('models/') ? modelName : `models/${modelName}`;
  const upstreamUrl = `${GEMINI_LIVE_WS_BASE}?key=${encodeURIComponent(apiKey)}`;

  let upstreamWs = null;
  let userTurnBuf = '';
  let botTurnBuf = '';

  try {
    upstreamWs = new WebSocket(upstreamUrl);
  } catch (err) {
    clientWs.close(1011, 'Erreur connexion Gemini');
    return;
  }

  upstreamWs.on('open', () => {
    // Inject strict scenario setup directly on the server — student never sees prompt or key!
    const setupMsg = {
      setup: {
        model: modelPath,
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: scenario.voiceName || 'Aoede'
              }
            }
          }
        },
        systemInstruction: {
          parts: [{ text: buildSystemInstruction(scenario) }]
        },
        inputAudioTranscription: {},
        outputAudioTranscription: {}
      }
    };
    upstreamWs.send(JSON.stringify(setupMsg));
  });

  upstreamWs.on('message', (rawData) => {
    const text = rawData.toString('utf8');

    // Record isolated per-team transcript server-side for the teacher
    try {
      const msg = JSON.parse(text);
      const sc = msg.serverContent;
      if (sc) {
        if (sc.inputTranscription?.text) userTurnBuf += sc.inputTranscription.text;
        if (sc.outputTranscription?.text) botTurnBuf += sc.outputTranscription.text;
        if (sc.turnComplete) {
          if (userTurnBuf.trim()) {
            appendTeamMemory(scenario.id, 'user', userTurnBuf);
            userTurnBuf = '';
          }
          if (botTurnBuf.trim()) {
            appendTeamMemory(scenario.id, 'model', botTurnBuf);
            botTurnBuf = '';
          }
        }
      }
    } catch (_) {}

    if (clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(text);
    }
  });

  upstreamWs.on('error', (err) => {
    console.error(`[${scenario.id}] Gemini upstream error:`, err.message);
    if (clientWs.readyState === WebSocket.OPEN) {
      clientWs.close(1011, 'Erreur de connexion au service vocal');
    }
  });

  upstreamWs.on('close', (code, reasonBuf) => {
    const reason = reasonBuf ? reasonBuf.toString('utf8') : '';
    if (clientWs.readyState === WebSocket.OPEN) {
      const safeCode = code >= 1000 && code < 5000 && code !== 1005 && code !== 1006 ? code : 1000;
      clientWs.close(safeCode, reason.slice(0, 120));
    }
  });

  clientWs.on('message', (rawData) => {
    if (!upstreamWs || upstreamWs.readyState !== WebSocket.OPEN) return;
    // Only allow audio realtimeInput or initial greeting trigger; block client-side setup overrides
    try {
      const parsed = JSON.parse(rawData.toString('utf8'));
      if (parsed.setup) return; // Ignore any attempt to override setup from client
      if (parsed.action === 'greet') {
        upstreamWs.send(
          JSON.stringify({
            clientContent: {
              turns: [
                {
                  role: 'user',
                  parts: [
                    {
                      text: 'Bonjour ! Les petits reporters viennent d’arriver. Salue-les brièvement en français en te présentant et invite-les à poser leur première question.'
                    }
                  ]
                }
              ],
              turnComplete: true
            }
          })
        );
        return;
      }
      if (parsed.realtimeInput) {
        upstreamWs.send(JSON.stringify({ realtimeInput: parsed.realtimeInput }));
      }
    } catch (_) {}
  });

  clientWs.on('close', () => {
    if (upstreamWs && upstreamWs.readyState === WebSocket.OPEN) {
      upstreamWs.close(1000, 'Client disconnected');
    }
  });
});

process.on('unhandledRejection', (err) => {
  console.error('Unhandled rejection (caught to prevent crash):', err);
});

process.on('uncaughtException', (err) => {
  console.error('Uncaught exception (caught to prevent crash):', err);
});

Promise.race([
  initStore(),
  new Promise((resolve) => setTimeout(resolve, 4000))
]).finally(() => {
  server.listen(PORT, () => {
    console.log(`\n🎙️  Les Petits Reporters server running on http://127.0.0.1:${PORT}`);
    console.log(`   • Student Frontend : http://127.0.0.1:${PORT}/`);
    console.log(`   • Teacher Admin    : http://127.0.0.1:${PORT}/admin`);
    console.log(`   • Health Endpoint  : http://127.0.0.1:${PORT}/health`);
    console.log(`   • Storage Mode     : ${getStorageStatus()}`);
    console.log(`   • Gemini API Key   : ${getEffectiveApiKey() ? 'CONFIGURED ✓' : 'NOT SET (add in .env or /admin)'}\n`);

    // Keep-alive self-ping through Render's public external URL every 8 minutes
    const publicBase = (process.env.RENDER_EXTERNAL_URL || (process.env.RENDER ? 'https://les-petits-reporters.onrender.com' : '')).replace(/\/+$/, '');
    if (publicBase) {
      const pingUrl = `${publicBase}/health`;
      console.log(`   • Self Keep-Alive  : ${pingUrl} (every 8 min)`);
      setInterval(() => {
        fetch(pingUrl, {
          method: 'GET',
          headers: { 'User-Agent': 'LesPetitsReporters-KeepAlive/1.0' },
          signal: AbortSignal.timeout(10000)
        }).catch((err) => {
          console.warn('Self keep-alive warning:', err.message);
        });
      }, 8 * 60 * 1000).unref();
    }
  });
});
