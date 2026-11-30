import { voiceReplacement, type AudibleVoice } from "./audio-priority";
import { loadRecordings, type Recording } from "./audio-recordings";
import {
  createBlastLimiter,
  createBlastNoise,
  playNukeBlast,
} from "./blast-audio";
import { setAudioPosition, setListenerOrientation } from "./spatial-audio";
import type {
  ContactSound,
  GravityBombState,
  Explosion,
  LaserStrike,
  Vec3,
  WeaponId,
} from "./types";

interface NoiseTone {
  startHz: number;
  endHz: number;
  level: number;
}

export class GameAudio {
  private gravityVoices = new Map<number, {
    update: (bomb: GravityBombState) => void; stop: () => void;
  }>();
  private laserVoices = new Map<
    number,
    { update: (l: LaserStrike) => void; stop: () => void }
  >();
  private recordings = new Map<Recording, AudioBuffer>();
  private loops = new Map<
    Recording,
    { source: AudioBufferSourceNode; gain: GainNode }
  >();
  private listenerPosition: Vec3 = [0, 0, 0];
  private ctx?: AudioContext;
  private master?: GainNode;
  private mix?: DynamicsCompressorNode;
  private blastNoise?: AudioBuffer;
  private nukeVoices: ReturnType<typeof playNukeBlast>[] = [];
  private engine?: OscillatorNode;
  private engineGain?: GainNode;
  private filter?: BiquadFilterNode;
  private voices: (AudibleVoice & { stop: () => void })[] = [];
  private volume = 0.35;
  private muted = false;
  private lastNuke = -Infinity;
  private lastNukePosition: Vec3 = [0, 0, 0];
  private pendingStatueRage = false;
  async start() {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.volume;
      this.master.connect(this.ctx.destination);
      this.mix = createBlastLimiter(this.ctx, this.master);
      this.blastNoise = createBlastNoise(this.ctx);
      this.engine = this.ctx.createOscillator();
      this.engine.type = "sawtooth";
      this.engine.frequency.value = 65;
      this.filter = this.ctx.createBiquadFilter();
      this.filter.type = "lowpass";
      this.filter.frequency.value = 220;
      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0.035;
      this.engine.connect(this.filter);
      this.filter.connect(this.engineGain);
      this.engineGain.connect(this.mix);
      this.engine.start();
      void loadRecordings(this.ctx).then((buffers) => {
        this.recordings = buffers;
        for (const name of ["wind"] as const) {
          const buffer = buffers.get(name);
          if (!buffer || !this.ctx || !this.mix) continue;
          const source = this.ctx.createBufferSource(),
            gain = this.ctx.createGain();
          source.buffer = buffer;
          source.loop = true;
          gain.gain.value = 0;
          source.connect(gain).connect(this.mix);
          source.start();
          this.loops.set(name, { source, gain });
          // Recordings can finish decoding during combat. Reserve their voices
          // immediately instead of exceeding the ordinary pool until another hit.
          while (this.voices.length + this.loops.size > 24) {
            const quietest = voiceReplacement(
              this.voices,
              { p: this.listenerPosition, gain: Infinity, priority: 1 },
              this.listenerPosition,
              this.voices.length,
            );
            this.voices[quietest].stop();
          }
        }
      });
    }
    await this.ctx.resume();
    if (this.pendingStatueRage) this.statueRage();
  }
  setVolume(v: number) {
    this.volume = v;
    if (this.master) this.master.gain.value = this.muted ? 0 : v;
  }
  setMute(v: boolean) {
    this.muted = v;
    this.setVolume(this.volume);
  }
  pause() {
    this.ctx?.suspend().catch(() => {});
  }
  update(
    speed: number,
    p: Vec3,
    forward: Vec3,
    boost = false,
    driving = false,
  ) {
    if (!this.ctx || !this.engine) return;
    // The hearse's big-block engine rumbles lower and revs harder per m/s.
    this.engine.frequency.setTargetAtTime(
      driving
        ? 30 + Math.min(speed, 60) * 1.1 + (boost ? 45 : 0)
        : 45 + speed * 0.6 + (boost ? 25 : 0),
      this.ctx.currentTime,
      0.2,
    );
    this.filter!.frequency.setTargetAtTime(
      driving ? 140 + speed * 4 + (boost ? 900 : 0) : 180 + speed * 2,
      this.ctx.currentTime,
      0.2,
    );
    const throttle = Math.max(
      0,
      Math.min(1, driving ? 0.4 + speed / 65 + (boost ? 0.6 : 0) : (speed - 35) / 85),
    );
    this.engineGain!.gain.setTargetAtTime(
      0.02 + throttle * 0.025,
      this.ctx.currentTime,
      0.25,
    );
    this.listenerPosition = p;
    for (const loop of this.loops.values())
      loop.gain.gain.setTargetAtTime(0.025, this.ctx.currentTime, 0.8);
    const l = this.ctx.listener;
    setAudioPosition(l, p);
    setListenerOrientation(l, forward);
  }
  private admit(p: Vec3, gain: number, priority: number) {
    const index = voiceReplacement(
      this.voices,
      { p, gain, priority },
      this.listenerPosition,
      24 - this.loops.size,
    );
    if (index < 0) return false;
    if (index < this.voices.length) this.voices[index].stop();
    return true;
  }
  private noise(
    p: Vec3,
    duration: number,
    gain: number,
    cutoff: number,
    priority = 1,
    tone?: NoiseTone,
  ) {
    if (!this.ctx || !this.master) return;
    const c = this.ctx;
    if (!this.admit(p, gain, priority)) return;
    const source = c.createBufferSource();
    source.buffer = this.blastNoise!;
    source.loop = true;
    const filter = c.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = cutoff;
    const volume = c.createGain();
    volume.gain.setValueAtTime(gain, c.currentTime);
    volume.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + duration);
    const tonalSource = tone ? c.createOscillator() : undefined;
    const tonalGain = tone ? c.createGain() : undefined;
    if (tone && tonalSource && tonalGain) {
      tonalSource.type = "sawtooth";
      tonalSource.frequency.setValueAtTime(tone.startHz, c.currentTime);
      tonalSource.frequency.exponentialRampToValueAtTime(
        tone.endHz,
        c.currentTime + duration,
      );
      tonalGain.gain.setValueAtTime(tone.level, c.currentTime);
      tonalGain.gain.exponentialRampToValueAtTime(
        0.0001,
        c.currentTime + duration,
      );
      tonalSource.connect(tonalGain).connect(filter);
    }
    const pan = c.createPanner();
    pan.distanceModel = "inverse";
    pan.refDistance = 100;
    pan.maxDistance = 2000;
    pan.rolloffFactor = 0.9;
    setAudioPosition(pan, p);
    source.connect(filter);
    filter.connect(volume);
    volume.connect(pan);
    pan.connect(this.mix!);
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      source.disconnect();
      tonalSource?.disconnect();
      tonalGain?.disconnect();
      filter.disconnect();
      volume.disconnect();
      pan.disconnect();
      this.voices = this.voices.filter((v) => v.stop !== stop);
    };
    const stop = () => {
      try {
        source.stop();
      } catch {}
      try {
        tonalSource?.stop();
      } catch {}
      finish();
    };
    this.voices.push({ stop, p: [...p], gain, priority });
    source.onended = finish;
    source.start();
    source.stop(c.currentTime + duration);
    if (tonalSource) {
      tonalSource.start();
      tonalSource.stop(c.currentTime + duration);
    }
  }
  private recording(
    name: Recording,
    p: Vec3,
    gain: number,
    duration = 2,
    rate = 1,
    cutoff = 6800,
  ) {
    const buffer = this.recordings.get(name);
    if (!buffer || !this.ctx || !this.mix) return false;
    const priority = name === "explosion" ? 3 : name === "cheer" ? 0.7 : 1;
    // A suppressed recording is handled; do not recreate it as a synth voice.
    if (!this.admit(p, gain, priority)) return true;
    const c = this.ctx,
      source = c.createBufferSource(),
      filter = c.createBiquadFilter(),
      volume = c.createGain(),
      pan = c.createPanner();
    const distance = Math.hypot(
      p[0] - this.listenerPosition[0],
      p[1] - this.listenerPosition[1],
      p[2] - this.listenerPosition[2],
    );
    source.buffer = buffer;
    source.playbackRate.value = rate;
    filter.type = "lowpass";
    filter.frequency.value = 800 + (cutoff - 800) * Math.exp(-distance / 450);
    volume.gain.value = gain;
    volume.gain.setTargetAtTime(
      0.0001,
      c.currentTime + duration * 0.6,
      duration * 0.15,
    );
    pan.distanceModel = "inverse";
    pan.refDistance = 80;
    pan.maxDistance = 2500;
    pan.rolloffFactor = 1.1;
    setAudioPosition(pan, p);
    source.connect(filter).connect(volume).connect(pan).connect(this.mix);
    let stopped = false;
    const finish = () => {
      if (stopped) return;
      stopped = true;
      source.disconnect();
      filter.disconnect();
      volume.disconnect();
      pan.disconnect();
      this.voices = this.voices.filter((v) => v.stop !== stop);
    };
    const stop = () => {
      try {
        source.stop();
      } catch {}
      finish();
    };
    this.voices.push({ stop, p: [...p], gain, priority });
    source.onended = finish;
    source.start();
    source.stop(c.currentTime + Math.min(duration, buffer.duration / rate));
    return true;
  }
  contact(e: ContactSound) {
    if (e.action === "settle") return;
    if (e.action === "roll") {
      this.noise(e.p, 0.36, 0.035 * e.energy, 240);
      return;
    }
    this.noise(e.p, 0.3, 0.06 * Math.min(2, Math.max(0, e.energy)), 1800);
  }
  monster(p: Vec3, kind: "hit" | "defeat" | "throw" | "swipe") {
    const profile = {
      hit: {
        duration: 0.38,
        gain: 0.13,
        cutoff: 1300,
        priority: 1.8,
        tone: { startHz: 92, endHz: 46, level: 0.2 },
      },
      defeat: {
        duration: 1.8,
        gain: 0.34,
        cutoff: 420,
        priority: 2.8,
        tone: { startHz: 96, endHz: 28, level: 0.42 },
      },
      throw: {
        duration: 0.6,
        gain: 0.18,
        cutoff: 760,
        priority: 2.1,
        tone: { startHz: 130, endHz: 42, level: 0.28 },
      },
      swipe: {
        duration: 0.35,
        gain: 0.12,
        cutoff: 2600,
        priority: 1.2,
      },
    }[kind];
    this.noise(
      p,
      profile.duration,
      profile.gain,
      profile.cutoff,
      profile.priority,
      "tone" in profile ? profile.tone : undefined,
    );
  }
  statueRage() {
    if (!this.ctx || this.ctx.state !== "running") {
      this.pendingStatueRage = true;
      return;
    }
    this.pendingStatueRage = false;
    this.monster(this.listenerPosition, "defeat");
  }
  /** A short two-note chime for pineapple-bucks payouts, brighter when big. */
  coin(amount: number) {
    if (!this.ctx || this.ctx.state !== "running" || !this.mix) return;
    const c = this.ctx,
      now = c.currentTime,
      big = amount >= 500;
    const gain = c.createGain();
    gain.connect(this.mix);
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(big ? 0.07 : 0.035, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + (big ? 0.6 : 0.3));
    const notes = big ? [988, 1319, 1976] : [1319, 1760];
    notes.forEach((frequency, i) => {
      const voice = c.createOscillator();
      voice.type = "square";
      voice.frequency.setValueAtTime(frequency, now + i * 0.07);
      voice.connect(gain);
      voice.start(now + i * 0.07);
      voice.stop(now + i * 0.07 + 0.12);
      if (i === notes.length - 1)
        voice.onended = () => {
          voice.disconnect();
          gain.disconnect();
        };
    });
  }
  private menuCtx?: AudioContext;
  private marketAt = new Map<string, number>();
  /** Stock market cues. Pausing suspends the flight mix, so menus use their own. */
  market(kind: "bell" | "trade" | "fill" | "alert" | "crash" | "delist") {
    if (this.muted || !this.volume || typeof AudioContext === "undefined") return;
    const wall = performance.now();
    if (wall - (this.marketAt.get(kind) ?? -Infinity) < 250) return;
    this.marketAt.set(kind, wall);
    const flying = this.ctx?.state === "running" && !!this.mix;
    if (!flying) {
      // Browsers keep a context silent until the first click or key press.
      this.menuCtx ??= new AudioContext();
      void this.menuCtx.resume().catch(() => {});
    }
    const c = flying ? this.ctx! : this.menuCtx!;
    const cue = {
      bell: { type: "sine", notes: [1568, 1568, 2093], gap: 0.16, length: 0.7, level: 0.1 },
      trade: { type: "triangle", notes: [784, 1175], gap: 0.06, length: 0.16, level: 0.08 },
      fill: { type: "triangle", notes: [1175, 988, 1568], gap: 0.08, length: 0.2, level: 0.08 },
      alert: { type: "sine", notes: [1319, 1319], gap: 0.14, length: 0.2, level: 0.08 },
      crash: { type: "sawtooth", notes: [440, 660, 440, 660, 440], gap: 0.3, length: 0.32, level: 0.06 },
      delist: { type: "sawtooth", notes: [196, 147, 98], gap: 0.22, length: 0.5, level: 0.08 },
    }[kind];
    const gain = c.createGain();
    gain.gain.value = flying ? 1 : this.volume;
    gain.connect(flying ? this.mix! : c.destination);
    cue.notes.forEach((frequency, i) => {
      const voice = c.createOscillator(),
        envelope = c.createGain(),
        at = c.currentTime + i * cue.gap;
      voice.type = cue.type as OscillatorType;
      voice.frequency.setValueAtTime(frequency, at);
      envelope.gain.setValueAtTime(0.0001, at);
      envelope.gain.linearRampToValueAtTime(cue.level, at + 0.01);
      envelope.gain.exponentialRampToValueAtTime(0.0001, at + cue.length);
      voice.connect(envelope).connect(gain);
      voice.start(at);
      voice.stop(at + cue.length + 0.02);
      voice.onended = () => {
        voice.disconnect();
        envelope.disconnect();
        if (i === cue.notes.length - 1) gain.disconnect();
      };
    });
  }
  settlement(p: Vec3, kind: "cheer" | "sad") {
    if (kind === "cheer" && this.recording("cheer", p, 0.2, 2.5)) return;
    if (!this.ctx || this.ctx.state !== "running") return;
    const c = this.ctx;
    if (!this.admit(p, 0.06, 0.7)) return;
    const pan = c.createPanner();
    pan.distanceModel = "inverse";
    pan.refDistance = 90;
    pan.maxDistance = 1800;
    pan.rolloffFactor = 1.1;
    setAudioPosition(pan, p);
    pan.connect(this.mix!);
    const gain = c.createGain();
    gain.connect(pan);
    const duration = kind === "cheer" ? 1.5 : 1.8;
    gain.gain.setValueAtTime(0, c.currentTime);
    gain.gain.linearRampToValueAtTime(0.06, c.currentTime + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + duration);
    const nodes: OscillatorNode[] = [];
    for (let i = 0; i < 3; i++) {
      const voice = c.createOscillator();
      voice.type = "triangle";
      const start = (kind === "cheer" ? 280 : 240) * (1 + i * 0.23);
      voice.frequency.setValueAtTime(start, c.currentTime);
      voice.frequency.linearRampToValueAtTime(
        start * (kind === "cheer" ? 1.55 : 0.65),
        c.currentTime + duration * 0.65,
      );
      voice.connect(gain);
      voice.start();
      voice.stop(c.currentTime + duration);
      nodes.push(voice);
    }
    let ended = false;
    const finish = () => {
      if (ended) return;
      ended = true;
      for (const v of nodes) v.disconnect();
      gain.disconnect();
      pan.disconnect();
      this.voices = this.voices.filter((v) => v.stop !== stop);
    };
    const stop = () => {
      for (const v of nodes)
        try {
          v.stop();
        } catch {}
      finish();
    };
    nodes[0].onended = finish;
    this.voices.push({ stop, p: [...p], gain: 0.06, priority: 0.7 });
  }
  reset() {
    this.pendingStatueRage = false;
    this.lastNuke = -Infinity;
    for (const voice of this.laserVoices.values()) voice.stop();
    this.laserVoices.clear();
    for (const voice of this.gravityVoices.values()) voice.stop();
    this.gravityVoices.clear();
    for (const voice of [...this.voices]) voice.stop();
    for (const voice of this.nukeVoices.splice(0)) voice.stop();
  }
  get stats() {
    return {
      ordinaryVoices: this.voices.length + this.loops.size,
      recordingsLoaded: this.recordings.size,
      nukeVoices: this.nukeVoices.length,
      laserVoices: this.laserVoices.size,
      gravityVoices: this.gravityVoices.size,
    };
  }

  explosion(e: Explosion) {
    if (e.kind === "impact" && !e.water) {
      this.noise(e.p, 0.5, 0.12 * Math.min(2, e.power), 320);
      return;
    }
    if (e.kind !== "nuke" && e.water) {
      // A river ambience excerpt sounds like a loop fragment when fired as an
      // impact. Use a compact low splash body plus a lighter spray layer; both
      // pass through the ordinary bounded, spatialized voice pool.
      const strength = Math.min(1.5, Math.max(0.35, e.power));
      this.noise(
        e.p,
        e.kind === "collapse" ? 1.25 : 0.62,
        (e.kind === "collapse" ? 0.34 : 0.22) * strength,
        e.kind === "collapse" ? 760 : 1050,
        1,
      );
      this.noise(
        [e.p[0], e.p[1] + 1.2, e.p[2]],
        0.28,
        0.055 * strength,
        4200,
        0.7,
      );
      return;
    }
    if (e.kind !== "nuke" && this.recording("explosion", e.p, 0.18, 1)) return;
    if (e.kind === "nuke") {
      if (!this.ctx || !this.mix || !this.blastNoise) return;
      const p = this.lastNukePosition;
      if (
        this.ctx.currentTime - this.lastNuke < 0.18 &&
        (e.p[0] - p[0]) ** 2 + (e.p[1] - p[1]) ** 2 + (e.p[2] - p[2]) ** 2 <
          150 ** 2
      )
        return;
      this.lastNuke = this.ctx.currentTime;
      p[0] = e.p[0];
      p[1] = e.p[1];
      p[2] = e.p[2];
      // Bounded overlap during rapid drops; older voices fade out instead of stacking forever.
      if (this.nukeVoices.length >= 4) this.nukeVoices.shift()!.stop();
      const voice = playNukeBlast(
        this.ctx,
        this.mix,
        this.blastNoise,
        e,
        () => {
          this.nukeVoices = this.nukeVoices.filter((v) => v !== voice);
        },
      );
      this.nukeVoices.push(voice);
      return;
    }
    this.noise(
      e.p,
      e.kind === "collapse" ? 2.5 : 1.7,
      e.kind === "collapse" ? 0.55 : 1,
      e.water ? 180 : 750,
    );
  }

  /** Puff of smoke into the truck, or the rocket roar out of it. */
  transform(p: Vec3, into: "air" | "ground") {
    if (into === "ground") this.noise(p, 0.35, 0.55, 700, 3);
    else this.noise(p, 0.5, 0.9, 260, 3);
  }
  launch(p: Vec3, weapon: WeaponId = "cannon") {
    if (weapon === "laser") return;
    this.noise(
      p,
      weapon === "nuke" ? 0.45 : 0.22,
      weapon === "nuke" ? 0.3 : 0.2,
      weapon === "nuke" ? 420 : 1700,
      3,
    );
  }
  syncGravityBombs(bombs: GravityBombState[]) {
    if (!this.ctx || !this.mix) return;
    const ctx = this.ctx;
    const active = bombs.filter((b) => b.phase !== "falling").slice(0, 8);
    const ids = new Set(active.map((b) => b.id));
    for (const [id, voice] of this.gravityVoices) {
      if (ids.has(id)) continue;
      voice.stop();
      this.gravityVoices.delete(id);
    }
    for (const bomb of active) {
      if (!this.gravityVoices.has(bomb.id)) {
        const tone = ctx.createOscillator(),
          bass = ctx.createOscillator();
        const gain = ctx.createGain(),
          pan = ctx.createPanner();
        tone.type = "triangle";
        bass.type = "sine";
        gain.gain.value = 0;
        pan.refDistance = 180;
        pan.rolloffFactor = 0.7;
        setAudioPosition(pan, bomb.p);
        tone.connect(gain);
        bass.connect(gain);
        gain.connect(pan).connect(this.mix);
        tone.start();
        bass.start();
        let released = false,
          stopped = false;
        this.gravityVoices.set(bomb.id, {
          update: (state) => {
            const burst = state.phase === "bursting";
            const progress = Math.min(1, state.age / 4);
            if (burst && !released) {
              released = true;
              this.noise(state.p, 0.7, 0.6, 2400, 3);
            }
            tone.frequency.setTargetAtTime(
              burst ? 65 : 75 + 420 * progress * progress,
              ctx.currentTime,
              0.04,
            );
            bass.frequency.setTargetAtTime(
              burst ? 35 : 35 + 45 * progress,
              ctx.currentTime,
              0.04,
            );
            gain.gain.setTargetAtTime(
              burst ? 0 : 0.025 + progress * 0.055,
              ctx.currentTime,
              0.04,
            );
          },
          stop: () => {
            if (stopped) return;
            stopped = true;
            gain.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
            tone.stop(ctx.currentTime + 0.1);
            bass.stop(ctx.currentTime + 0.1);
            bass.onended = () => {
              for (const node of [tone, bass, gain, pan]) node.disconnect();
            };
          },
        });
      }
      this.gravityVoices.get(bomb.id)!.update(bomb);
    }
  }
  syncLasers(lasers: LaserStrike[], listener: Vec3) {
    if (!this.ctx || !this.mix || !this.blastNoise) return;
    const c = this.ctx;
    const selected = lasers
      .filter((l) => l.phase !== "finishing")
      .sort(
        (a, b) =>
          Math.hypot(a.p[0] - listener[0], a.p[2] - listener[2]) -
          Math.hypot(b.p[0] - listener[0], b.p[2] - listener[2]),
      )
      .slice(0, 4);
    const ids = new Set(selected.map((l) => l.id));
    for (const [id, voice] of this.laserVoices)
      if (!ids.has(id)) {
        voice.stop();
        this.laserVoices.delete(id);
      }
    for (const l of selected) {
      if (!this.laserVoices.has(l.id)) {
        const tone = c.createOscillator(),
          bass = c.createOscillator(),
          noise = c.createBufferSource();
        tone.type = "sawtooth";
        bass.type = "sine";
        noise.buffer = this.blastNoise;
        noise.loop = true;
        const filter = c.createBiquadFilter();
        filter.type = "lowpass";
        const tonalGain = c.createGain(),
          bassGain = c.createGain(),
          roarGain = c.createGain(),
          pan = c.createPanner();
        tonalGain.gain.value = bassGain.gain.value = roarGain.gain.value = 0;
        pan.refDistance = 180;
        pan.rolloffFactor = 0.7;
        setAudioPosition(pan, l.p);
        tone.connect(tonalGain).connect(pan);
        bass.connect(bassGain).connect(pan);
        noise.connect(filter).connect(roarGain).connect(pan);
        pan.connect(this.mix);
        tone.start();
        bass.start();
        noise.start();
        let prior = l.phase,
          stopped = false;
        this.laserVoices.set(l.id, {
          update: (strike) => {
            const charge = strike.phase === "charging",
              progress = Math.min(1, strike.age / 4);
            if (prior === "charging" && !charge)
              this.noise(strike.p, 1.5, 0.8, 3000, 3);
            prior = strike.phase;
            tone.frequency.setTargetAtTime(
              charge
                ? 110 + progress * progress * 1250
                : 95 + Math.sin(strike.age * 22) * 12,
              c.currentTime,
              0.035,
            );
            bass.frequency.setTargetAtTime(
              charge ? 40 + progress * 50 : 42,
              c.currentTime,
              0.05,
            );
            filter.frequency.setTargetAtTime(
              charge ? 300 + progress * 2000 : 1500,
              c.currentTime,
              0.05,
            );
            tonalGain.gain.setTargetAtTime(
              charge ? 0.012 + progress * 0.065 : 0.035,
              c.currentTime,
              0.035,
            );
            bassGain.gain.setTargetAtTime(
              charge ? progress * 0.07 : 0.2,
              c.currentTime,
              0.05,
            );
            roarGain.gain.setTargetAtTime(
              charge ? progress * progress * 0.04 : 0.15,
              c.currentTime,
              0.04,
            );
          },
          stop: () => {
            if (stopped) return;
            stopped = true;
            tonalGain.gain.setTargetAtTime(0, c.currentTime, 0.03);
            bassGain.gain.setTargetAtTime(0, c.currentTime, 0.03);
            roarGain.gain.setTargetAtTime(0, c.currentTime, 0.03);
            for (const source of [tone, bass, noise])
              source.stop(c.currentTime + 0.15);
            noise.onended = () => {
              for (const node of [
                tone,
                bass,
                noise,
                filter,
                tonalGain,
                bassGain,
                roarGain,
                pan,
              ])
                node.disconnect();
            };
          },
        });
      }
      this.laserVoices.get(l.id)!.update(l);
    }
  }
}
