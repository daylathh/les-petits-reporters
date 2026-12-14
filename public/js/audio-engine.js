/**
 * iPad Safari & Desktop Web Audio Engine for Gemini Live API.
 * - Captures microphone at native hardware rate (44.1/48kHz on iPadOS) and downsamples to 16kHz Int16 PCM.
 * - Plays incoming 24kHz Int16 PCM chunks gaplessly with real-time AnalyserNode amplitude for avatar lip-sync.
 */

const INPUT_TARGET_RATE = 16000;
const OUTPUT_SAMPLE_RATE = 24000;

export function float32ToInt16PCM(float32Array) {
  const int16 = new Int16Array(float32Array.length);
  for (let i = 0; i < float32Array.length; i++) {
    const s = Math.max(-1, Math.min(1, float32Array[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return int16;
}

export function downsampleFloat32(buffer, inputRate, targetRate = INPUT_TARGET_RATE) {
  if (inputRate === targetRate) return buffer;
  const ratio = inputRate / targetRate;
  const newLength = Math.floor(buffer.length / ratio);
  const result = new Float32Array(newLength);
  for (let i = 0; i < newLength; i++) {
    const srcIdx = i * ratio;
    const low = Math.floor(srcIdx);
    const high = Math.min(low + 1, buffer.length - 1);
    const frac = srcIdx - low;
    result[i] = buffer[low] * (1 - frac) + buffer[high] * frac;
  }
  return result;
}

export function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64ToInt16Array(base64) {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer);
}

export class AudioEngine {
  constructor({ onPcmChunk, onMicLevel, onPlaybackLevel, onPlaybackStateChange }) {
    this.onPcmChunk = onPcmChunk;
    this.onMicLevel = onMicLevel;
    this.onPlaybackLevel = onPlaybackLevel;
    this.onPlaybackStateChange = onPlaybackStateChange;

    this.audioCtx = null;
    this.mediaStream = null;
    this.sourceNode = null;
    this.processorNode = null;
    this.analyserOut = null;
    this.silentGain = null;

    this.isMicSending = false;
    this.isPlaying = false;
    this.nextPlayTime = 0;
    this.activeSources = new Set();
    this.rafId = null;
  }

  /**
   * Must be called inside a user gesture (click/tap) for iPad Safari!
   */
  async init() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!this.audioCtx) {
      this.audioCtx = new AudioCtx();
    }
    if (this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume();
    }

    // Unlock iOS Safari audio playback with a tiny silent buffer
    const silent = this.audioCtx.createBuffer(1, 1, this.audioCtx.sampleRate);
    const src = this.audioCtx.createBufferSource();
    src.buffer = silent;
    src.connect(this.audioCtx.destination);
    src.start(0);

    // Output analyser for real-time lip-sync
    if (!this.analyserOut) {
      this.analyserOut = this.audioCtx.createAnalyser();
      this.analyserOut.fftSize = 256;
      this.analyserOut.smoothingTimeConstant = 0.55;
      this.analyserOut.connect(this.audioCtx.destination);
    }

    // Request microphone with echo cancellation (vital on iPad speakers)
    if (!this.mediaStream) {
      this.mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        },
        video: false
      });
    }

    await this._setupCaptureNode();
    this._startMeterLoop();
  }

  async _setupCaptureNode() {
    if (this.sourceNode) return;
    this.sourceNode = this.audioCtx.createMediaStreamSource(this.mediaStream);

    // Mute monitor path to prevent feedback on iPad speakers
    this.silentGain = this.audioCtx.createGain();
    this.silentGain.gain.value = 0;

    const handleSamples = (floatSamples) => {
      // Compute RMS level for visual mic meter
      let sum = 0;
      for (let i = 0; i < floatSamples.length; i++) {
        sum += floatSamples[i] * floatSamples[i];
      }
      const rms = Math.sqrt(sum / floatSamples.length);
      if (this.onMicLevel) {
        this.onMicLevel(this.isMicSending ? Math.min(1, rms * 6.5) : 0);
      }

      if (!this.isMicSending) return;

      const downsampled = downsampleFloat32(floatSamples, this.audioCtx.sampleRate, INPUT_TARGET_RATE);
      const pcm16 = float32ToInt16PCM(downsampled);
      const b64 = arrayBufferToBase64(pcm16.buffer);
      if (this.onPcmChunk) {
        this.onPcmChunk(b64);
      }
    };

    // Try AudioWorklet first; fall back cleanly to ScriptProcessorNode if blocked
    let workletOk = false;
    if (this.audioCtx.audioWorklet && typeof Blob !== 'undefined') {
      try {
        const workletCode = `
          class PcmCaptureProcessor extends AudioWorkletProcessor {
            constructor() {
              super();
              this._buf = [];
              this._target = 2048;
            }
            process(inputs) {
              const input = inputs[0];
              if (input && input[0]) {
                const ch = input[0];
                for (let i = 0; i < ch.length; i++) this._buf.push(ch[i]);
                if (this._buf.length >= this._target) {
                  this.port.postMessage(new Float32Array(this._buf));
                  this._buf = [];
                }
              }
              return true;
            }
          }
          registerProcessor('pcm-capture-processor', PcmCaptureProcessor);
        `;
        const blob = new Blob([workletCode], { type: 'application/javascript' });
        const url = URL.createObjectURL(blob);
        await this.audioCtx.audioWorklet.addModule(url);
        URL.revokeObjectURL(url);

        const workletNode = new AudioWorkletNode(this.audioCtx, 'pcm-capture-processor');
        workletNode.port.onmessage = (e) => handleSamples(e.data);
        this.sourceNode.connect(workletNode);
        workletNode.connect(this.silentGain);
        this.silentGain.connect(this.audioCtx.destination);
        this.processorNode = workletNode;
        workletOk = true;
      } catch (err) {
        console.warn('AudioWorklet unavailable, falling back to ScriptProcessorNode:', err);
      }
    }

    if (!workletOk) {
      const scriptNode = this.audioCtx.createScriptProcessor(4096, 1, 1);
      scriptNode.onaudioprocess = (event) => {
        const input = event.inputBuffer.getChannelData(0);
        handleSamples(new Float32Array(input));
      };
      this.sourceNode.connect(scriptNode);
      scriptNode.connect(this.silentGain);
      this.silentGain.connect(this.audioCtx.destination);
      this.processorNode = scriptNode;
    }
  }

  setMicSending(active) {
    this.isMicSending = Boolean(active);
    if (!this.isMicSending && this.onMicLevel) {
      this.onMicLevel(0);
    }
  }

  /**
   * Queue a base64 24kHz 16-bit PCM chunk for gapless playback.
   */
  enqueuePcm24k(base64Pcm) {
    if (!this.audioCtx || !this.analyserOut) return;
    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }

    const int16 = base64ToInt16Array(base64Pcm);
    if (int16.length === 0) return;

    const float32 = new Float32Array(int16.length);
    for (let i = 0; i < int16.length; i++) {
      float32[i] = int16[i] / 32768;
    }

    const audioBuffer = this.audioCtx.createBuffer(1, float32.length, OUTPUT_SAMPLE_RATE);
    audioBuffer.copyToChannel(float32, 0);

    const src = this.audioCtx.createBufferSource();
    src.buffer = audioBuffer;
    src.connect(this.analyserOut);

    const now = this.audioCtx.currentTime;
    const startAt = Math.max(now + 0.02, this.nextPlayTime);
    src.start(startAt);
    this.nextPlayTime = startAt + audioBuffer.duration;

    this.activeSources.add(src);
    if (!this.isPlaying) {
      this.isPlaying = true;
      if (this.onPlaybackStateChange) this.onPlaybackStateChange(true);
    }

    src.onended = () => {
      this.activeSources.delete(src);
      if (this.activeSources.size === 0 && this.isPlaying) {
        this.isPlaying = false;
        if (this.onPlaybackStateChange) this.onPlaybackStateChange(false);
        if (this.onPlaybackLevel) this.onPlaybackLevel(0);
      }
    };
  }

  /**
   * Immediately stop queued audio (used on user interruption / barge-in or hangup).
   */
  flushPlayback() {
    for (const src of this.activeSources) {
      try { src.stop(); } catch (_) {}
    }
    this.activeSources.clear();
    if (this.audioCtx) {
      this.nextPlayTime = this.audioCtx.currentTime;
    }
    if (this.isPlaying) {
      this.isPlaying = false;
      if (this.onPlaybackStateChange) this.onPlaybackStateChange(false);
    }
    if (this.onPlaybackLevel) this.onPlaybackLevel(0);
  }

  _startMeterLoop() {
    if (this.rafId) return;
    const data = new Uint8Array(this.analyserOut.frequencyBinCount);
    const tick = () => {
      if (this.isPlaying && this.analyserOut) {
        this.analyserOut.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) {
          const v = (data[i] - 128) / 128;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / data.length);
        if (this.onPlaybackLevel) {
          this.onPlaybackLevel(Math.min(1, rms * 5.2));
        }
      }
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  destroy() {
    this.setMicSending(false);
    this.flushPlayback();
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.processorNode) {
      try { this.processorNode.disconnect(); } catch (_) {}
      this.processorNode = null;
    }
    if (this.sourceNode) {
      try { this.sourceNode.disconnect(); } catch (_) {}
      this.sourceNode = null;
    }
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((t) => t.stop());
      this.mediaStream = null;
    }
  }
}
