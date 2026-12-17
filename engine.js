// Motor de som do Sintonia para o navegador. É o mesmo algoritmo dos apps
// (core/.../SoundEngine.kt e PlaybackSession.kt), rodando num AudioWorklet.
// Também carrega no Node, para os testes em tools/testar_web.js.
'use strict';

const TWO_PI = 2 * Math.PI;
const TONE_AMP = 0.28;
const NOISE_MAX = 1.6; // no máximo, o fundo fica um pouco acima do tom
const SWITCH_OUT_S = 0.35;
const SWITCH_IN_S = 1.2;
const CLIP_KNEE = 0.8;
const FADE_IN_S = 4.0;
const PAUSE_FADE_S = 0.6;
const RESUME_FADE_S = 0.4;
const TIMER_FADE_S = 60.0;
const TIMER_RESET_FADE_S = 2.0;

const smoothstep = (x) => x * x * (3 - 2 * x);

/** Batida no instante [seconds]: desliza de beatStart a beatEnd ao longo de rampSeconds. */
function beatAt(tone, seconds) {
  const isRamp = tone.rampSeconds > 0 && tone.beatStart !== tone.beatEnd;
  if (!isRamp || seconds >= tone.rampSeconds) return tone.beatEnd;
  const s = smoothstep(Math.min(Math.max(seconds / tone.rampSeconds, 0), 1));
  return tone.beatStart + (tone.beatEnd - tone.beatStart) * s;
}

/** Valor que vai de um ponto a outro em linha reta, um frame por vez. */
class Ramp {
  constructor(v) {
    this.value = v;
    this.target = v;
    this.step = 0;
  }

  set(v) {
    this.value = v;
    this.target = v;
    this.step = 0;
  }

  rampTo(to, frames) {
    this.target = to;
    if (frames < 1 || this.value === to) {
      this.value = to;
      this.step = 0;
    } else {
      this.step = (to - this.value) / frames;
    }
  }

  /** Avança um frame. Retorna true no frame em que chega ao alvo. */
  tick() {
    if (this.step === 0) return false;
    this.value += this.step;
    if ((this.step > 0 && this.value >= this.target) || (this.step < 0 && this.value <= this.target)) {
      this.value = this.target;
      this.step = 0;
      return true;
    }
    return false;
  }
}

/** Gerador pseudoaleatório com semente (mulberry32): rápido e reproduzível nos testes. */
function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Ruídos de um canal. Escalas calibradas para RMS ≈ 0,2. */
class NoiseSource {
  constructor(rnd) {
    this.rnd = rnd;
    this.reset();
  }

  reset() {
    this.b0 = this.b1 = this.b2 = this.b3 = this.b4 = this.b5 = this.b6 = 0;
    this.brownState = 0;
  }

  white() {
    return this.rnd() * 2 - 1;
  }

  /** Ruído rosa (filtro de Paul Kellet). */
  pink() {
    const w = this.white();
    this.b0 = 0.99886 * this.b0 + w * 0.0555179;
    this.b1 = 0.99332 * this.b1 + w * 0.0750759;
    this.b2 = 0.969 * this.b2 + w * 0.153852;
    this.b3 = 0.8665 * this.b3 + w * 0.3104856;
    this.b4 = 0.55 * this.b4 + w * 0.5329522;
    this.b5 = -0.7616 * this.b5 - w * 0.016898;
    const p = this.b0 + this.b1 + this.b2 + this.b3 + this.b4 + this.b5 + this.b6 + w * 0.5362;
    this.b6 = w * 0.115926;
    return p * 0.114;
  }

  /** Ruído marrom: ruído branco integrado com vazamento. */
  brown() {
    this.brownState = (this.brownState + 0.02 * this.white()) / 1.02;
    return this.brownState * 3.49;
  }

  /** Mar: fundo grave constante e uma espuma que sobe e desce com a onda. */
  waves(swell) {
    return this.brown() * (0.45 + 0.55 * swell) + this.pink() * 0.55 * swell * swell;
  }
}

/** Envelope das ondas: sobe rápido, recua devagar, período de 7 a 13 s. */
class Swell {
  constructor(rnd) {
    this.rnd = rnd;
    this.phase = 0;
    this.period = 9;
    this.left = 0;
    this.right = 0;
  }

  advance(sr) {
    this.phase += 1 / (this.period * sr);
    if (this.phase >= 1) {
      this.phase -= 1;
      this.period = 7 + this.rnd() * 6;
    }
    this.left = Swell.shape(this.phase);
    this.right = Swell.shape((this.phase + 0.93) % 1); // a direita chega um pouco depois
  }

  static shape(x) {
    return x < 0.35 ? smoothstep(x / 0.35) : 1 - smoothstep((x - 0.35) / 0.65);
  }
}

function softClip(x) {
  const a = Math.abs(x);
  if (a <= CLIP_KNEE) return x;
  const y = CLIP_KNEE + (1 - CLIP_KNEE) * Math.tanh((a - CLIP_KNEE) / (1 - CLIP_KNEE));
  return x < 0 ? -y : y;
}

/** Gera o áudio estéreo. Tom: { carrier, beatStart, beatEnd, rampSeconds }. */
class SoundEngine {
  constructor(sampleRate, seed = 1) {
    this.sr = sampleRate;
    this.tone = null;
    this.pendingTone = null;
    this.phaseL = 0;
    this.phaseR = 0;
    this.incL = 0;
    this.incR = 0;
    this.toneFrames = 0;
    this.switchEnv = new Ramp(1); // mergulho curto ao trocar de faixa
    this.masterEnv = new Ramp(0); // entrada, pausa e fim do timer
    this.noise = 'NONE';
    this.pendingNoise = 'NONE';
    this.noiseTarget = 0;
    this.noiseGain = 0;
    this.noiseL = new NoiseSource(random(seed));
    this.noiseR = new NoiseSource(random(seed ^ 0x5deece66));
    this.swell = new Swell(random(seed + 1));
    this.muteTarget = 1;
    this.mute = 1;
    this.smoothFast = 1 - Math.exp(-1 / (0.08 * sampleRate));
    this.smoothSlow = 1 - Math.exp(-1 / (0.35 * sampleRate));
    this.fadeCause = null;
    this.finished = false;
    this.currentBeatHz = 0;
  }

  start(tone, fadeInSeconds) {
    this.tone = tone;
    this.pendingTone = null;
    this.resetTonePhase();
    this.switchEnv.set(1);
    this.masterEnv.set(0);
    this.masterEnv.rampTo(1, fadeInSeconds * this.sr);
    this.fadeCause = null;
    this.finished = false;
  }

  switchTone(next) {
    if (sameTone(next, this.tone) && this.pendingTone === null) return;
    this.pendingTone = next;
    if (this.switchEnv.value <= 0) this.applyPendingTone();
    else this.switchEnv.rampTo(0, SWITCH_OUT_S * this.sr);
  }

  setNoise(type) {
    this.pendingNoise = type;
  }

  /** Nível do fundo de 0 a 1, em curva quadrática (o ouvido percebe melhor assim). */
  setNoiseLevel(level) {
    const l = Math.min(Math.max(level, 0), 1);
    this.noiseTarget = l * l * NOISE_MAX;
  }

  setMuted(muted) {
    this.muteTarget = muted ? 0 : 1;
  }

  /** Some em [seconds] e depois marca finished. O timer não atropela uma pausa nem outro fade. */
  fadeOutAndFinish(seconds, cause) {
    if (this.finished) return;
    if (cause === 'TIMER' && this.fadeCause !== null) return;
    this.fadeCause = cause;
    this.masterEnv.rampTo(0, seconds * this.sr);
    if (this.masterEnv.value <= 0) this.finished = true;
  }

  /** Desfaz o fade de [cause], se for ele que está em curso. Retorna se o som segue vivo e sem pausa. */
  cancelFinish(seconds, cause) {
    if (this.finished) return false;
    if (this.fadeCause === cause) {
      this.fadeCause = null;
      this.masterEnv.rampTo(1, seconds * this.sr);
    }
    return this.fadeCause !== 'PAUSE';
  }

  /** Preenche [left] e [right] (Float32Array) com [frames] amostras. */
  render(left, right, frames) {
    this.updateIncrements();
    for (let i = 0; i < frames; i++) {
      if (this.finished) {
        left[i] = 0;
        right[i] = 0;
        continue;
      }
      if (this.switchEnv.tick() && this.switchEnv.value <= 0) this.applyPendingTone();
      if (this.masterEnv.tick() && this.masterEnv.value <= 0 && this.fadeCause !== null) this.finished = true;

      // Trocar o tipo de fundo passa pelo silêncio, sem estalo.
      const target = this.pendingNoise !== this.noise ? 0 : this.noiseTarget;
      this.noiseGain += (target - this.noiseGain) * this.smoothSlow;
      if (this.pendingNoise !== this.noise && this.noiseGain < 1e-4) {
        this.noise = this.pendingNoise;
        this.noiseGain = 0;
        this.noiseL.reset();
        this.noiseR.reset();
      }
      this.mute += (this.muteTarget - this.mute) * this.smoothFast;

      const m = this.masterEnv.value;
      const master = m * m * this.mute;
      const s = this.switchEnv.value;
      const toneGain = TONE_AMP * s * s;

      let l = 0;
      let r = 0;
      if (this.tone !== null) {
        l = Math.sin(this.phaseL) * toneGain;
        r = Math.sin(this.phaseR) * toneGain;
        this.phaseL += this.incL;
        if (this.phaseL >= TWO_PI) this.phaseL -= TWO_PI;
        this.phaseR += this.incR;
        if (this.phaseR >= TWO_PI) this.phaseR -= TWO_PI;
      }
      if (this.noise !== 'NONE' && this.noiseGain > 1e-6) {
        if (this.noise === 'PINK') {
          l += this.noiseL.pink() * this.noiseGain;
          r += this.noiseR.pink() * this.noiseGain;
        } else if (this.noise === 'BROWN') {
          l += this.noiseL.brown() * this.noiseGain;
          r += this.noiseR.brown() * this.noiseGain;
        } else if (this.noise === 'WAVES') {
          this.swell.advance(this.sr);
          l += this.noiseL.waves(this.swell.left) * this.noiseGain;
          r += this.noiseR.waves(this.swell.right) * this.noiseGain;
        }
      }
      left[i] = softClip(l * master);
      right[i] = softClip(r * master);
    }
    this.toneFrames += frames;
  }

  applyPendingTone() {
    if (this.pendingTone === null) return;
    this.tone = this.pendingTone;
    this.pendingTone = null;
    this.resetTonePhase();
    this.switchEnv.rampTo(1, SWITCH_IN_S * this.sr);
  }

  resetTonePhase() {
    this.phaseL = 0;
    this.phaseR = 0;
    this.toneFrames = 0;
    this.updateIncrements();
  }

  updateIncrements() {
    if (this.tone === null) return;
    const beat = beatAt(this.tone, this.toneFrames / this.sr);
    this.currentBeatHz = beat;
    this.incL = (TWO_PI * (this.tone.carrier - beat / 2)) / this.sr;
    this.incR = (TWO_PI * (this.tone.carrier + beat / 2)) / this.sr;
  }
}

function sameTone(a, b) {
  return (
    a !== null && b !== null && a.carrier === b.carrier && a.beatStart === b.beatStart &&
    a.beatEnd === b.beatEnd && a.rampSeconds === b.rampSeconds
  );
}

/**
 * Uma reprodução: o timer é contado pelos frames gerados (o relógio é o próprio áudio).
 * Avisa a tela por [post]: { type: 'remaining' | 'beat' | 'ended', id, ... }.
 * state: { tone, noise, noiseLevel, timerMinutes, remainingMs }.
 */
class Session {
  constructor(id, state, sampleRate, post, seed = Date.now() & 0x7fffffff) {
    this.id = id;
    this.sr = sampleRate;
    this.post = post;
    this.engine = new SoundEngine(sampleRate, seed);
    this.stopping = false;
    this.expired = false;
    this.done = false;
    this.lastSecond = -1;
    this.lastBeat = NaN;
    this.timerFadeFrames = TIMER_FADE_S * sampleRate;
    this.setTimer(state.timerMinutes, state.remainingMs);
    this.engine.setNoise(state.noise);
    this.engine.setNoiseLevel(state.noiseLevel);
    this.engine.start(state.tone, FADE_IN_S);
  }

  setTimer(minutes, remainingMs = null) {
    this.hasTimer = minutes > 0;
    this.expired = false;
    const ms = this.hasTimer ? (remainingMs > 0 ? remainingMs : minutes * 60000) : null;
    this.remainingFrames = ms === null ? 0 : Math.round((ms * this.sr) / 1000);
    this.snapshotMs = ms;
    this.lastSecond = -1;
  }

  /** Trocar o timer: conta de novo e, se o antigo já estava apagando o som, volta ao normal. */
  resetTimer(minutes) {
    this.setTimer(minutes);
    this.engine.cancelFinish(TIMER_RESET_FADE_S, 'TIMER');
    this.post({ type: 'remaining', id: this.id, ms: this.snapshotMs });
  }

  requestPause() {
    this.stopping = true;
    this.engine.fadeOutAndFinish(PAUSE_FADE_S, 'PAUSE');
  }

  /** Desfaz uma pausa que ainda está sumindo. Falso se a sessão já acabou. */
  tryResume() {
    if (this.done) return false;
    const alive = this.engine.cancelFinish(RESUME_FADE_S, 'PAUSE');
    if (alive) this.stopping = false;
    return alive;
  }

  process(left, right, frames) {
    if (this.done) {
      left.fill(0);
      right.fill(0);
      return;
    }
    if (this.hasTimer && this.remainingFrames <= this.timerFadeFrames) {
      this.engine.fadeOutAndFinish(Math.max(this.remainingFrames, frames) / this.sr, 'TIMER');
    }
    this.engine.render(left, right, frames);
    if (this.hasTimer && !this.stopping) {
      this.remainingFrames = Math.max(0, this.remainingFrames - frames);
      if (this.remainingFrames === 0) this.expired = true;
      const ms = Math.floor((this.remainingFrames * 1000) / this.sr);
      this.snapshotMs = ms;
      const second = Math.floor(ms / 1000);
      if (second !== this.lastSecond) {
        this.lastSecond = second;
        this.post({ type: 'remaining', id: this.id, ms });
      }
    }
    const beat = Math.round(this.engine.currentBeatHz * 10) / 10;
    if (beat !== this.lastBeat && !this.stopping) {
      this.lastBeat = beat;
      this.post({ type: 'beat', id: this.id, hz: beat });
    }
    if (this.engine.finished) {
      this.done = true;
      this.post({ type: 'ended', id: this.id, remainingMs: this.expired ? null : this.snapshotMs });
    }
  }
}

if (typeof AudioWorkletProcessor !== 'undefined') {
  class SintoniaProcessor extends AudioWorkletProcessor {
    constructor() {
      super();
      this.session = null;
      this.nextId = 1;
      this.port.onmessage = (e) => this.onMessage(e.data);
    }

    onMessage(m) {
      const s = this.session;
      switch (m.type) {
        case 'play': {
          // Retoma a sessão que ainda está sumindo; se já acabou, começa outra.
          if (!(s && s.tryResume())) {
            this.session = new Session(this.nextId++, m.state, sampleRate, (msg) => this.port.postMessage(msg));
          }
          this.port.postMessage({ type: 'playing', id: this.session.id });
          break;
        }
        case 'pause':
          if (s) s.requestPause();
          break;
        case 'switch':
          if (s) s.engine.switchTone(m.tone);
          break;
        case 'noise':
          if (s) s.engine.setNoise(m.noise);
          break;
        case 'level':
          if (s) s.engine.setNoiseLevel(m.level);
          break;
        case 'timer':
          if (s && !s.done) s.resetTimer(m.minutes);
          break;
        case 'stop':
          // O sistema cortou o som (iPhone com a tela apagada): o próximo 'play' começa outra sessão.
          this.session = null;
          break;
      }
    }

    process(inputs, outputs) {
      const out = outputs[0];
      const left = out[0];
      const right = out[1] || out[0];
      if (this.session) this.session.process(left, right, left.length);
      else {
        left.fill(0);
        right.fill(0);
      }
      return true;
    }
  }
  registerProcessor('sintonia', SintoniaProcessor);
}

if (typeof module !== 'undefined') module.exports = { SoundEngine, Session, beatAt };
