/**
 * Student-only Studio Controller for "Les Petits Reporters".
 * Fetches public team list & settings from backend /api/public/config.
 * Zero access to API key, scenario guides, or teacher settings.
 */

import { renderAvatarSVG, setAvatarMouthOpenness } from './avatars.js';
import { AudioEngine } from './audio-engine.js';
import { BackendLiveClient } from './live-client.js';
import { BackendFallbackClient } from './fallback-client.js';

let publicConfig = {
  apiReady: false,
  engine: 'live',
  micMode: 'ptt',
  showCaptions: false,
  scenarios: []
};

let currentScenario = null;
let isKioskLocked = false;
let showCaptionsLocal = false;

let audioEngine = null;
let liveClient = null;
let fallbackClient = null;
let isSessionActive = false;
let isMicActive = false;
let currentUserTranscript = '';
let currentBotTranscript = '';

// DOM
const viewTeams = document.getElementById('view-teams');
const viewStudio = document.getElementById('view-studio');
const teamsGrid = document.getElementById('teams-grid');
const serverNotReadyBanner = document.getElementById('server-not-ready');
const btnBackTeams = document.getElementById('btn-back-teams');
const brandHomeBtn = document.getElementById('brand-home-btn');
const topbarSubtitle = document.getElementById('topbar-subtitle');

const studioTeamChip = document.getElementById('studio-team-chip');
const studioLocationChip = document.getElementById('studio-location-chip');
const studioCharName = document.getElementById('studio-char-name');
const studioCharRole = document.getElementById('studio-char-role');
const avatarContainer = document.getElementById('avatar-container');
const characterStage = document.getElementById('character-stage');
const statusBar = document.getElementById('status-bar');
const statusText = document.getElementById('status-text');
const captionsBox = document.getElementById('captions-box');
const captionKid = document.getElementById('caption-kid');
const captionBot = document.getElementById('caption-bot');
const btnToggleCaptions = document.getElementById('btn-toggle-captions');
const captionsStateLabel = document.getElementById('captions-state-label');

const btnStartSession = document.getElementById('btn-start-session');
const activeControls = document.getElementById('active-controls');
const btnMicAction = document.getElementById('btn-mic-action');
const micBtnText = document.getElementById('mic-btn-text');
const micLevelFill = document.getElementById('mic-level-fill');
const btnEndSession = document.getElementById('btn-end-session');

async function init() {
  bindEvents();

  try {
    const res = await fetch('/api/public/config');
    if (!res.ok) throw new Error('HTTP ' + res.status);
    publicConfig = await res.json();
    showCaptionsLocal = Boolean(publicConfig.showCaptions);
  } catch (err) {
    console.error('Failed to load studio config:', err);
  }

  serverNotReadyBanner.classList.toggle('hidden', publicConfig.apiReady);
  applyCaptionsUI();
  renderTeamsGrid();

  const params = new URLSearchParams(window.location.search);
  const teamParam = params.get('team');
  isKioskLocked = params.get('lock') === '1';

  if (teamParam && publicConfig.scenarios.length > 0) {
    const found =
      publicConfig.scenarios.find((s) => s.id === teamParam) ||
      publicConfig.scenarios[Number(teamParam) - 1] ||
      publicConfig.scenarios[0];
    if (found) {
      openStudio(found);
      return;
    }
  }

  showTeamsView();
}

function showTeamsView() {
  stopCurrentSession();
  currentScenario = null;
  viewStudio.classList.add('hidden');
  viewTeams.classList.remove('hidden');
  btnBackTeams.classList.add('hidden');
  topbarSubtitle.textContent = "Studio d'Interview";
}

function renderTeamsGrid() {
  teamsGrid.innerHTML = '';
  publicConfig.scenarios.forEach((sc) => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'team-card';
    card.style.setProperty('--card-accent', sc.themeColor || '#E65142');
    card.innerHTML = `
      <span class="team-card-pill">${escapeHtml(sc.teamLabel)}</span>
      <div class="team-card-avatar">${renderAvatarSVG(sc.avatarType, `card-${sc.id}`)}</div>
      <h2>${escapeHtml(sc.title)}</h2>
      <p class="team-card-char">${escapeHtml(sc.characterName)}</p>
      <p class="team-card-loc">${escapeHtml(sc.location)}</p>
      <span class="team-card-cta">Ouvrir le studio</span>
    `;
    card.addEventListener('click', () => openStudio(sc));
    teamsGrid.appendChild(card);
  });
}

function openStudio(scenario) {
  stopCurrentSession();
  currentScenario = scenario;

  document.documentElement.style.setProperty('--team-color', scenario.themeColor || '#E65142');
  studioTeamChip.textContent = scenario.teamLabel;
  studioLocationChip.textContent = scenario.location;
  studioCharName.textContent = scenario.characterName;
  studioCharRole.textContent = scenario.characterRole;
  topbarSubtitle.textContent = `${scenario.teamLabel} • ${scenario.title}`;
  avatarContainer.innerHTML = renderAvatarSVG(scenario.avatarType, 'studio');

  viewTeams.classList.add('hidden');
  viewStudio.classList.remove('hidden');
  btnBackTeams.classList.toggle('hidden', isKioskLocked);

  captionKid.classList.add('hidden');
  captionKid.textContent = '';
  captionBot.textContent = '…';
  setStageState('idle');
  setStatus('disconnected', 'Appuie sur le gros bouton vert pour appeler le témoin !');
  applyCaptionsUI();
}

function applyCaptionsUI() {
  captionsStateLabel.textContent = showCaptionsLocal ? 'ON' : 'OFF';
  captionsBox.classList.toggle('hidden', !showCaptionsLocal);
}

function setStageState(state) {
  characterStage.dataset.state = state;
  if (state !== 'speaking') setAvatarMouthOpenness(0, 'studio');
}

function setStatus(status, message) {
  statusBar.dataset.status = status;
  statusText.textContent = message;
}

function updateMicButtonUI() {
  const isPtt = publicConfig.micMode === 'ptt';
  btnMicAction.classList.toggle('is-listening', isMicActive);
  btnMicAction.classList.toggle('is-muted', !isMicActive);

  if (isPtt) {
    micBtnText.textContent = isMicActive
      ? 'Je parle… (Appuie quand tu as fini)'
      : 'Appuie pour poser ta question';
  } else {
    micBtnText.textContent = isMicActive
      ? 'Micro ouvert — Parle librement !'
      : 'Micro en pause (Appuie pour ouvrir)';
  }
}

async function startCurrentSession() {
  if (!currentScenario) return;
  if (!publicConfig.apiReady) {
    setStatus('error', "Le studio n'est pas encore activé. Préviens ton enseignant !");
    return;
  }

  btnStartSession.disabled = true;
  setStageState('thinking');
  setStatus('connecting', 'Connexion au témoin en cours…');

  if (publicConfig.engine === 'fallback') {
    startFallbackSession();
    return;
  }

  try {
    audioEngine = new AudioEngine({
      onPcmChunk: (b64) => {
        if (liveClient && liveClient.isReady) liveClient.sendAudioChunk(b64);
      },
      onMicLevel: (level) => {
        micLevelFill.style.transform = `scaleX(${Math.min(1, level)})`;
      },
      onPlaybackLevel: (level) => {
        setAvatarMouthOpenness(level, 'studio');
      },
      onPlaybackStateChange: (playing) => {
        if (playing) {
          setStageState('speaking');
          setStatus('speaking', `${currentScenario.characterName} te répond…`);
        } else if (isSessionActive) {
          setStageState(isMicActive ? 'listening' : 'idle');
          setStatus(
            isMicActive ? 'listening' : 'ready',
            isMicActive
              ? 'Je t’écoute ! Pose ta question au micro.'
              : 'À toi ! Appuie sur le bouton bleu pour poser ta question.'
          );
        }
      }
    });

    await audioEngine.init();

    liveClient = new BackendLiveClient({
      teamId: currentScenario.id,
      onReady: () => {
        isSessionActive = true;
        btnStartSession.classList.add('hidden');
        btnStartSession.disabled = false;
        activeControls.classList.remove('hidden');

        const openMicNow = publicConfig.micMode === 'continuous';
        isMicActive = openMicNow;
        audioEngine.setMicSending(openMicNow);
        updateMicButtonUI();

        setStageState('thinking');
        setStatus('ready', 'Connecté ! Le témoin va te dire bonjour…');
        liveClient.sendGreeting();
      },
      onAudioChunk: (b64) => {
        if (audioEngine) audioEngine.enqueuePcm24k(b64);
      },
      onInputTranscript: (delta) => {
        currentUserTranscript += delta;
        captionKid.textContent = `Toi : ${currentUserTranscript}`;
        captionKid.classList.remove('hidden');
      },
      onOutputTranscript: (delta) => {
        currentBotTranscript += delta;
        captionBot.textContent = `${currentScenario.characterName} : ${currentBotTranscript}`;
      },
      onTurnComplete: () => {
        currentUserTranscript = '';
        currentBotTranscript = '';
      },
      onInterrupted: () => {
        if (audioEngine) audioEngine.flushPlayback();
        setStageState(isMicActive ? 'listening' : 'idle');
      },
      onError: (msg) => setStatus('error', msg),
      onClose: (code) => {
        const wasActive = isSessionActive;
        stopCurrentSession();
        if (code === 1000 && wasActive) {
          setStatus('disconnected', 'Interview terminée. Appuie sur le bouton vert pour recommencer !');
        } else if (code !== 1000) {
          setStatus('error', 'La connexion a été coupée. Appuie sur le bouton vert pour réessayer !');
        }
      }
    });

    liveClient.connect();
  } catch (err) {
    console.error(err);
    stopCurrentSession();
    setStatus(
      'error',
      err.name === 'NotAllowedError'
        ? "Le micro n'est pas autorisé sur cet iPad. Demande à ton enseignant !"
        : 'Impossible de démarrer le micro. Réessaie !'
    );
  }
}

function startFallbackSession() {
  isSessionActive = true;
  btnStartSession.classList.add('hidden');
  btnStartSession.disabled = false;
  activeControls.classList.remove('hidden');

  fallbackClient = new BackendFallbackClient({
    teamId: currentScenario.id,
    onUserText: (text) => {
      captionKid.textContent = `Toi : ${text}`;
      captionKid.classList.remove('hidden');
      setStageState('thinking');
      setStatus('connecting', `${currentScenario.characterName} réfléchit…`);
    },
    onBotText: (text) => {
      captionBot.textContent = `${currentScenario.characterName} : ${text}`;
    },
    onSpeakingState: (speaking) => {
      if (speaking) {
        setStageState('speaking');
        setStatus('speaking', `${currentScenario.characterName} te répond…`);
      } else if (isSessionActive) {
        setStageState('idle');
        setStatus('ready', 'À toi ! Appuie sur le bouton bleu pour poser ta question.');
      }
    },
    onMouthLevel: (lvl) => setAvatarMouthOpenness(lvl, 'studio'),
    onListeningState: (listening) => {
      isMicActive = listening;
      updateMicButtonUI();
      if (listening) {
        setStageState('listening');
        setStatus('listening', 'Je t’écoute ! Pose ta question…');
      }
    },
    onError: (msg) => {
      setStatus('error', msg);
      setStageState('idle');
    }
  });

  isMicActive = false;
  updateMicButtonUI();
  setStatus('connecting', 'Le témoin arrive…');
  fallbackClient.greet();
}

function handleMicActionClick() {
  if (!isSessionActive) return;

  if (publicConfig.engine === 'fallback' && fallbackClient) {
    if (isMicActive) fallbackClient.stopListening();
    else fallbackClient.startListening();
    return;
  }

  if (!audioEngine || !liveClient) return;

  if (!isMicActive) {
    audioEngine.flushPlayback();
    isMicActive = true;
    audioEngine.setMicSending(true);
    setStageState('listening');
    setStatus('listening', 'Je t’écoute ! Pose ta question au micro.');
  } else {
    isMicActive = false;
    audioEngine.setMicSending(false);
    liveClient.sendAudioStreamEnd();
    setStageState('thinking');
    setStatus('connecting', `${currentScenario.characterName} prépare sa réponse…`);
  }
  updateMicButtonUI();
}

function stopCurrentSession() {
  isSessionActive = false;
  isMicActive = false;
  if (liveClient) { liveClient.disconnect(); liveClient = null; }
  if (audioEngine) { audioEngine.destroy(); audioEngine = null; }
  if (fallbackClient) { fallbackClient.destroy(); fallbackClient = null; }

  currentUserTranscript = '';
  currentBotTranscript = '';
  micLevelFill.style.transform = 'scaleX(0)';
  btnStartSession.classList.remove('hidden');
  btnStartSession.disabled = false;
  activeControls.classList.add('hidden');
  setStageState('idle');
  setStatus('disconnected', 'Appuie sur le gros bouton vert pour appeler le témoin !');
}

function bindEvents() {
  btnBackTeams.addEventListener('click', () => {
    if (!isKioskLocked) showTeamsView();
  });
  brandHomeBtn.addEventListener('click', () => {
    if (!isKioskLocked && currentScenario) showTeamsView();
  });
  btnStartSession.addEventListener('click', startCurrentSession);
  btnMicAction.addEventListener('click', handleMicActionClick);
  btnEndSession.addEventListener('click', stopCurrentSession);
  btnToggleCaptions.addEventListener('click', () => {
    showCaptionsLocal = !showCaptionsLocal;
    applyCaptionsUI();
  });
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

init();
