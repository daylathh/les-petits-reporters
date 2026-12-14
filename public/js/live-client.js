/**
 * Student WebSocket client connecting to OUR secure backend proxy (/ws/live?team=...).
 * No API key and no system instructions exist in the browser.
 */

export class BackendLiveClient {
  constructor({
    teamId,
    onReady,
    onAudioChunk,
    onInputTranscript,
    onOutputTranscript,
    onTurnComplete,
    onInterrupted,
    onError,
    onClose
  }) {
    this.teamId = teamId;
    this.onReady = onReady;
    this.onAudioChunk = onAudioChunk;
    this.onInputTranscript = onInputTranscript;
    this.onOutputTranscript = onOutputTranscript;
    this.onTurnComplete = onTurnComplete;
    this.onInterrupted = onInterrupted;
    this.onError = onError;
    this.onClose = onClose;

    this.ws = null;
    this.isReady = false;
  }

  connect() {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws/live?team=${encodeURIComponent(this.teamId)}`;
    this.ws = new WebSocket(url);

    this.ws.onmessage = async (event) => {
      try {
        const text = event.data instanceof Blob ? await event.data.text() : event.data;
        const msg = JSON.parse(text);

        if (msg.setupComplete) {
          this.isReady = true;
          if (this.onReady) this.onReady();
          return;
        }

        const sc = msg.serverContent;
        if (!sc) return;

        if (sc.interrupted && this.onInterrupted) {
          this.onInterrupted();
        }
        if (sc.inputTranscription?.text && this.onInputTranscript) {
          this.onInputTranscript(sc.inputTranscription.text);
        }
        if (sc.outputTranscription?.text && this.onOutputTranscript) {
          this.onOutputTranscript(sc.outputTranscription.text);
        }
        if (sc.modelTurn && Array.isArray(sc.modelTurn.parts)) {
          for (const part of sc.modelTurn.parts) {
            if (part.inlineData?.data && this.onAudioChunk) {
              this.onAudioChunk(part.inlineData.data);
            }
          }
        }
        if (sc.turnComplete && this.onTurnComplete) {
          this.onTurnComplete();
        }
      } catch (err) {
        console.error('Error parsing server message:', err);
      }
    };

    this.ws.onerror = () => {
      if (this.onError) {
        this.onError('Impossible de joindre le studio. Vérifie le Wi-Fi !');
      }
    };

    this.ws.onclose = (ev) => {
      this.isReady = false;
      if (this.onClose) this.onClose(ev.code, ev.reason);
    };
  }

  sendGreeting() {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.isReady) return;
    this.ws.send(JSON.stringify({ action: 'greet' }));
  }

  sendAudioChunk(base64Pcm16k) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.isReady) return;
    this.ws.send(
      JSON.stringify({
        realtimeInput: {
          audio: {
            mimeType: 'audio/pcm;rate=16000',
            data: base64Pcm16k
          }
        }
      })
    );
  }

  sendAudioStreamEnd() {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.isReady) return;
    this.ws.send(
      JSON.stringify({
        realtimeInput: { audioStreamEnd: true }
      })
    );
  }

  disconnect() {
    this.isReady = false;
    if (this.ws) {
      try { this.ws.close(1000, 'Ended'); } catch (_) {}
      this.ws = null;
    }
  }
}
