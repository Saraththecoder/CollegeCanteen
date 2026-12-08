// Web Audio API synthesized haptic & kitchen sound engine

type SoundListener = (enabled: boolean) => void;

class SoundService {
  private audioCtx: AudioContext | null = null;
  private soundEnabled: boolean = true;
  private listeners = new Set<SoundListener>();
  private stopActiveThermalSound: (() => void) | null = null;

  constructor() {
    try {
      const stored = localStorage.getItem('kitchen_sound_enabled');
      if (stored !== null) {
        this.soundEnabled = stored === 'true';
      }
    } catch {
      this.soundEnabled = true;
    }
  }

  public isEnabled(): boolean {
    return this.soundEnabled;
  }

  public setEnabled(enabled: boolean) {
    this.soundEnabled = enabled;
    try {
      localStorage.setItem('kitchen_sound_enabled', enabled ? 'true' : 'false');
    } catch {
      // Ignore localStorage errors
    }
    if (!enabled) {
      this.stopThermalPrintSound();
    }
    this.listeners.forEach((cb) => {
      try {
        cb(enabled);
      } catch {
        // Ignore listener errors
      }
    });
  }

  public subscribe(listener: SoundListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private vibrate(pattern: number | number[]) {
    if (!this.soundEnabled) return;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(pattern);
      }
    } catch {
      // Ignore vibration errors on unsupported browsers
    }
  }

  private getAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.audioCtx) {
      const AudioContextClass =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioContextClass) {
        this.audioCtx = new AudioContextClass();
      }
    }
    return this.audioCtx;
  }

  private withReadyContext(fn: (ctx: AudioContext) => void) {
    if (!this.soundEnabled) return;
    try {
      const ctx = this.getAudioContext();
      if (!ctx) return;

      if (ctx.state === 'running') {
        fn(ctx);
      } else if (ctx.state === 'suspended') {
        void ctx
          .resume()
          .then(() => {
            if (ctx.state === 'running' && this.soundEnabled) {
              fn(ctx);
            }
          })
          .catch(() => {});
      }
    } catch {
      // Ignore Web Audio errors on restricted devices
    }
  }

  /**
   * Plays a crisp, pleasant 2-tone kitchen notification chime (e.g. for new incoming orders)
   */
  public playNewOrderChime() {
    this.vibrate([25, 45, 25]);
    this.withReadyContext((ctx) => {
      const now = ctx.currentTime;

      // Note 1: E5 (659.25 Hz)
      const osc1 = ctx.createOscillator();
      const gain1 = ctx.createGain();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(659.25, now);
      gain1.gain.setValueAtTime(0.25, now);
      gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
      osc1.connect(gain1);
      gain1.connect(ctx.destination);
      osc1.start(now);
      osc1.stop(now + 0.4);

      // Note 2: A5 (880.00 Hz)
      const osc2 = ctx.createOscillator();
      const gain2 = ctx.createGain();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(880, now + 0.18);
      gain2.gain.setValueAtTime(0.3, now + 0.18);
      gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
      osc2.connect(gain2);
      gain2.connect(ctx.destination);
      osc2.start(now + 0.18);
      osc2.stop(now + 0.65);
    });
  }

  /**
   * Plays a gentle rising success chime (e.g. for verified pickup handover or ready alerts)
   */
  public playSuccessTone() {
    this.vibrate([14, 30, 22]);
    this.withReadyContext((ctx) => {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(523.25, now); // C5
      osc.frequency.exponentialRampToValueAtTime(1046.5, now + 0.25); // C6
      gain.gain.setValueAtTime(0.2, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.4);
    });
  }

  /**
   * Plays a crisp tactile tap pop + micro haptic pulse for primary taps & adding items
   */
  public playTapPop() {
    this.vibrate(8);
    this.withReadyContext((ctx) => {
      const now = ctx.currentTime;

      // Crisp upper pop
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(560, now);
      osc.frequency.exponentialRampToValueAtTime(210, now + 0.032);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.038);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.042);

      // Subtle tactile sub-thump
      const subOsc = ctx.createOscillator();
      const subGain = ctx.createGain();
      subOsc.type = 'sine';
      subOsc.frequency.setValueAtTime(115, now);
      subOsc.frequency.exponentialRampToValueAtTime(55, now + 0.028);
      subGain.gain.setValueAtTime(0.045, now);
      subGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.032);
      subOsc.connect(subGain);
      subGain.connect(ctx.destination);
      subOsc.start(now);
      subOsc.stop(now + 0.036);
    });
  }

  /**
   * Plays an ultra-subtle mechanical detent tick for decrementing, toggles, and closing sheets
   */
  public playSoftTick() {
    this.vibrate(5);
    this.withReadyContext((ctx) => {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(320, now);
      osc.frequency.exponentialRampToValueAtTime(140, now + 0.022);
      gain.gain.setValueAtTime(0.04, now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.026);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.03);
    });
  }

  /**
   * Plays an airy upward snap when opening bottom sheets, quick-view modals, or the thermal slip stage
   */
  public playSwipeSnap() {
    this.vibrate(10);
    this.withReadyContext((ctx) => {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.exponentialRampToValueAtTime(480, now + 0.038);
      gain.gain.setValueAtTime(0.042, now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.045);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.05);
    });
  }

  /**
   * Plays a physical ink-stamp thud + vibration for PAID • VERIFIED verification stamp
   */
  public playStampThud() {
    this.vibrate(28);
    this.withReadyContext((ctx) => {
      const now = ctx.currentTime;

      // Low rubber stamp body punch
      const thud = ctx.createOscillator();
      const thudGain = ctx.createGain();
      thud.type = 'sine';
      thud.frequency.setValueAtTime(155, now);
      thud.frequency.exponentialRampToValueAtTime(48, now + 0.085);
      thudGain.gain.setValueAtTime(0.16, now);
      thudGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.095);
      thud.connect(thudGain);
      thudGain.connect(ctx.destination);
      thud.start(now);
      thud.stop(now + 0.1);

      // Brief crisp paper-slap transient
      const len = Math.max(1, Math.floor(ctx.sampleRate * 0.03));
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        ch[i] = (Math.random() * 2 - 1) * (1 - i / len);
      }
      const slap = ctx.createBufferSource();
      slap.buffer = buf;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1400, now);
      filter.Q.setValueAtTime(1.2, now);
      const slapGain = ctx.createGain();
      slapGain.gain.setValueAtTime(0.075, now);
      slapGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.03);
      slap.connect(filter);
      filter.connect(slapGain);
      slapGain.connect(ctx.destination);
      slap.start(now);
      slap.stop(now + 0.032);
    });
  }

  /**
   * Plays a subtle double haptic buzz for validation warnings or max-stock bumps
   */
  public playErrorBuzz() {
    this.vibrate([18, 32, 18]);
    this.withReadyContext((ctx) => {
      const now = ctx.currentTime;
      [0, 0.065].forEach((offset) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(195, now + offset);
        osc.frequency.exponentialRampToValueAtTime(115, now + offset + 0.045);
        gain.gain.setValueAtTime(0.075, now + offset);
        gain.gain.exponentialRampToValueAtTime(0.0008, now + offset + 0.05);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + offset);
        osc.stop(now + offset + 0.055);
      });
    });
  }

  /**
   * Immediately stops any currently playing thermal printer sound (e.g. on modal close or replay)
   */
  public stopThermalPrintSound() {
    if (this.stopActiveThermalSound) {
      try {
        this.stopActiveThermalSound();
      } catch {
        // Ignore cleanup errors
      }
      this.stopActiveThermalSound = null;
    }
  }

  /**
   * Plays a subtle, realistic high-frequency mechanical thermal printer buzz
   * synchronized with the pre-roll, stepped paper feed, and cutter snap.
   */
  public async playThermalPrintSound(
    preRollMs = 320,
    feedDurationMs = 2600,
    steps = 20
  ): Promise<void> {
    this.stopThermalPrintSound();
    if (!this.soundEnabled) return;

    try {
      const ctx = this.getAudioContext();
      if (!ctx) return;

      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }
      if (ctx.state !== 'running') return;

      let cancelled = false;
      const cleanupCallbacks: Array<() => void> = [];

      const masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(1, ctx.currentTime);
      masterGain.connect(ctx.destination);

      const cutHapticTimer = window.setTimeout(() => {
        if (!cancelled) this.vibrate(16);
      }, preRollMs + feedDurationMs + 75);
      cleanupCallbacks.push(() => window.clearTimeout(cutHapticTimer));

      this.stopActiveThermalSound = () => {
        cancelled = true;
        try {
          masterGain.gain.setValueAtTime(0.0001, ctx.currentTime);
          masterGain.disconnect();
        } catch {
          // Ignore
        }
        cleanupCallbacks.forEach((fn) => {
          try {
            fn();
          } catch {
            // Ignore
          }
        });
      };

      if (cancelled) return;

      const baseTime = ctx.currentTime;
      const preRollSec = preRollMs / 1000;
      const feedSec = feedDurationMs / 1000;
      const feedStart = baseTime + preRollSec;
      const feedEnd = feedStart + feedSec;
      const stepSec = feedSec / steps;

      // 1. Subtle power-on relay click during pre-roll
      const wakeOsc = ctx.createOscillator();
      const wakeGain = ctx.createGain();
      wakeOsc.type = 'triangle';
      wakeOsc.frequency.setValueAtTime(920, baseTime + 0.02);
      wakeOsc.frequency.exponentialRampToValueAtTime(310, baseTime + 0.045);
      wakeGain.gain.setValueAtTime(0.04, baseTime + 0.02);
      wakeGain.gain.exponentialRampToValueAtTime(0.0008, baseTime + 0.05);
      wakeOsc.connect(wakeGain);
      wakeGain.connect(masterGain);
      wakeOsc.start(baseTime + 0.02);
      wakeOsc.stop(baseTime + 0.055);
      cleanupCallbacks.push(() => wakeOsc.stop());

      // 2. High-frequency mechanical stepper buzz + warm motor body across the feed
      const buzzOsc = ctx.createOscillator();
      const buzzFilter = ctx.createBiquadFilter();
      const buzzGain = ctx.createGain();

      buzzOsc.type = 'sawtooth';
      buzzOsc.frequency.setValueAtTime(2250, feedStart);
      buzzFilter.type = 'bandpass';
      buzzFilter.frequency.setValueAtTime(2550, feedStart);
      buzzFilter.Q.setValueAtTime(2.6, feedStart);

      const motorOsc = ctx.createOscillator();
      const motorGain = ctx.createGain();
      motorOsc.type = 'triangle';
      motorOsc.frequency.setValueAtTime(195, feedStart);

      buzzGain.gain.setValueAtTime(0.0001, feedStart);
      motorGain.gain.setValueAtTime(0.0001, feedStart);

      for (let i = 0; i < steps; i++) {
        const t = feedStart + i * stepSec;
        const activeDur = stepSec * 0.56;
        const pitchJitter = ((i * 7) % 5) * 45;

        buzzOsc.frequency.setValueAtTime(2200 + pitchJitter, t);
        buzzGain.gain.setValueAtTime(0.042, t);
        buzzGain.gain.exponentialRampToValueAtTime(0.012, t + activeDur);
        buzzGain.gain.setValueAtTime(0.003, t + activeDur + 0.005);

        motorOsc.frequency.setValueAtTime(190 + (i % 3) * 14, t);
        motorGain.gain.setValueAtTime(0.048, t);
        motorGain.gain.exponentialRampToValueAtTime(0.008, t + activeDur);
      }

      buzzGain.gain.setValueAtTime(0.0001, feedEnd + 0.02);
      motorGain.gain.setValueAtTime(0.0001, feedEnd + 0.02);

      buzzOsc.connect(buzzFilter);
      buzzFilter.connect(buzzGain);
      buzzGain.connect(masterGain);

      motorOsc.connect(motorGain);
      motorGain.connect(masterGain);

      buzzOsc.start(feedStart);
      buzzOsc.stop(feedEnd + 0.03);
      motorOsc.start(feedStart);
      motorOsc.stop(feedEnd + 0.03);
      cleanupCallbacks.push(() => {
        buzzOsc.stop();
        motorOsc.stop();
      });

      // 3. Soft filtered paper-friction hiss texture (white noise -> bandpass)
      const noiseLength = Math.max(1, Math.floor(ctx.sampleRate * (feedSec + 0.2)));
      const noiseBuffer = ctx.createBuffer(1, noiseLength, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < noiseLength; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      const paperNoise = ctx.createBufferSource();
      paperNoise.buffer = noiseBuffer;
      const paperFilter = ctx.createBiquadFilter();
      paperFilter.type = 'bandpass';
      paperFilter.frequency.setValueAtTime(4200, feedStart);
      paperFilter.Q.setValueAtTime(1.4, feedStart);

      const paperGain = ctx.createGain();
      paperGain.gain.setValueAtTime(0.0001, feedStart);
      for (let i = 0; i < steps; i++) {
        const t = feedStart + i * stepSec;
        const activeDur = stepSec * 0.54;
        paperGain.gain.setValueAtTime(0.028, t);
        paperGain.gain.exponentialRampToValueAtTime(0.004, t + activeDur);
      }
      paperGain.gain.setValueAtTime(0.0001, feedEnd + 0.02);

      paperNoise.connect(paperFilter);
      paperFilter.connect(paperGain);
      paperGain.connect(masterGain);
      paperNoise.start(feedStart);
      paperNoise.stop(feedEnd + 0.03);
      cleanupCallbacks.push(() => paperNoise.stop());

      // 4. Crisp mechanical cutter snap ("chhk!") synced with the slip drop
      const cutTime = feedEnd + 0.075;
      const cutNoise = ctx.createBufferSource();
      cutNoise.buffer = noiseBuffer;
      const cutFilter = ctx.createBiquadFilter();
      cutFilter.type = 'highpass';
      cutFilter.frequency.setValueAtTime(1800, cutTime);

      const cutNoiseGain = ctx.createGain();
      cutNoiseGain.gain.setValueAtTime(0.075, cutTime);
      cutNoiseGain.gain.exponentialRampToValueAtTime(0.0008, cutTime + 0.055);

      cutNoise.connect(cutFilter);
      cutFilter.connect(cutNoiseGain);
      cutNoiseGain.connect(masterGain);
      cutNoise.start(cutTime);
      cutNoise.stop(cutTime + 0.065);

      const cutClick = ctx.createOscillator();
      const cutClickGain = ctx.createGain();
      cutClick.type = 'triangle';
      cutClick.frequency.setValueAtTime(640, cutTime);
      cutClick.frequency.exponentialRampToValueAtTime(140, cutTime + 0.05);
      cutClickGain.gain.setValueAtTime(0.07, cutTime);
      cutClickGain.gain.exponentialRampToValueAtTime(0.0008, cutTime + 0.055);
      cutClick.connect(cutClickGain);
      cutClickGain.connect(masterGain);
      cutClick.start(cutTime);
      cutClick.stop(cutTime + 0.06);

      cleanupCallbacks.push(() => {
        cutNoise.stop();
        cutClick.stop();
      });
    } catch {
      // Ignore audio errors on restricted browsers
    }
  }
}

export const soundService = new SoundService();
