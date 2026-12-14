/**
 * Student Fallback Voice Client (uses backend POST /api/public/chat — no API key in browser).
 */

export class BackendFallbackClient {
  constructor({
    teamId,
    onUserText,
    onBotText,
    onSpeakingState,
    onMouthLevel,
    onListeningState,
    onError
  }) {
    this.teamId = teamId;
    this.onUserText = onUserText;
    this.onBotText = onBotText;
    this.onSpeakingState = onSpeakingState;
    this.onMouthLevel = onMouthLevel;
    this.onListeningState = onListeningState;
    this.onError = onError;

    this.recognition = null;
    this.isListening = false;
    this.mouthTimer = null;
  }

  async greet() {
    await this._askBackend({ isGreeting: true });
  }

  startListening() {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      if (this.onError) this.onError('La reconnaissance vocale n’est pas disponible sur cet appareil.');
      return;
    }
    if (window.speechSynthesis) {
      window.speechSynthesis.cancel();
      this._stopMouthSim();
    }

    this.recognition = new SpeechRec();
    this.recognition.lang = 'fr-FR';
    this.recognition.interimResults = false;
    this.recognition.maxAlternatives = 1;

    this.recognition.onstart = () => {
      this.isListening = true;
      if (this.onListeningState) this.onListeningState(true);
    };

    this.recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript?.trim();
      if (transcript) {
        if (this.onUserText) this.onUserText(transcript);
        this._askBackend({ message: transcript, isGreeting: false });
      }
    };

    this.recognition.onerror = (event) => {
      this.isListening = false;
      if (this.onListeningState) this.onListeningState(false);
      if (event.error !== 'no-speech' && event.error !== 'aborted' && this.onError) {
        this.onError('Je n’ai pas bien entendu. Réessaie de parler !');
      }
    };

    this.recognition.onend = () => {
      this.isListening = false;
      if (this.onListeningState) this.onListeningState(false);
    };

    try { this.recognition.start(); } catch (_) {}
  }

  stopListening() {
    if (this.recognition && this.isListening) {
      try { this.recognition.stop(); } catch (_) {}
    }
    this.isListening = false;
    if (this.onListeningState) this.onListeningState(false);
  }

  async _askBackend({ message = '', isGreeting = false }) {
    try {
      const res = await fetch('/api/public/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ teamId: this.teamId, message, isGreeting })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erreur du studio');
      if (this.onBotText) this.onBotText(data.reply);
      this._speakFrench(data.reply);
    } catch (err) {
      if (this.onError) this.onError(err.message);
    }
  }

  _speakFrench(text) {
    if (!window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'fr-FR';
    utter.rate = 0.96;
    const frVoice = window.speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith('fr'));
    if (frVoice) utter.voice = frVoice;

    utter.onstart = () => {
      if (this.onSpeakingState) this.onSpeakingState(true);
      this._startMouthSim();
    };
    utter.onend = () => {
      this._stopMouthSim();
      if (this.onSpeakingState) this.onSpeakingState(false);
    };
    utter.onerror = () => {
      this._stopMouthSim();
      if (this.onSpeakingState) this.onSpeakingState(false);
    };
    window.speechSynthesis.speak(utter);
  }

  _startMouthSim() {
    this._stopMouthSim();
    this.mouthTimer = setInterval(() => {
      if (this.onMouthLevel) this.onMouthLevel(0.2 + Math.random() * 0.65);
    }, 110);
  }

  _stopMouthSim() {
    if (this.mouthTimer) {
      clearInterval(this.mouthTimer);
      this.mouthTimer = null;
    }
    if (this.onMouthLevel) this.onMouthLevel(0);
  }

  destroy() {
    this.stopListening();
    this._stopMouthSim();
    if (window.speechSynthesis) window.speechSynthesis.cancel();
  }
}
