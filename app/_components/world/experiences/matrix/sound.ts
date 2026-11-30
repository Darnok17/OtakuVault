"use client";

import type { Camera } from "three";
import { Vector3 } from "three";
import { HUM, PAD, RESOLVE, blipFreq, grainPlan, rainDensity, typingClicks } from "@/lib/construct-sound";
import type { AudioBus } from "../../engine/audio/bus";

// The Construct's sound (matrix.md "Sound design"), synthesized on the engine's bus: no files.
//   ambience  a server-room bed (filtered brown noise, a 55 Hz hum with a slow LFO) and a very
//             low pad (two detuned sines a fifth apart); the rain's granular clicks, spatialized
//             round the listener, with their density following the rain;
//   ui        hover and target blips, pitched by weight; the record's typing clicks, under which
//             the ambience ducks;
//   sfx       the dive's downward filter sweep and bass drop (the surface is the reverse), the
//             hologram's materialize (a rising digital sweep, a bit-crushed shimmer, a lock
//             thump), the cross-title whoosh;
//   music     the resolve chord on arriving from another world.
// Everything goes through the bus, so it is silent until the viewer turns sound on, starts only
// after a gesture, follows the volume and the mute, and suspends with the tab. The pure parts
// (pitches, schedules, grain placement) are in lib/construct-sound.ts.

type Buffers = { white: AudioBuffer; brown: AudioBuffer; clicks: AudioBuffer[]; crush: Float32Array<ArrayBuffer> };

const fwd = new Vector3(), up = new Vector3();

export class ConstructSound {
  private ctx: AudioContext | null = null;
  private buffers: Buffers | null = null;
  private ambience: { stop: () => void } | null = null;
  private grainsUntil = 0;
  private seed = 1;
  private lastPos = new Vector3();

  private phone = false;

  constructor(private readonly audio: AudioBus) {}

  // The running context, (re)building what hangs off it when it's new. Null while sound is off,
  // before a gesture, or while the tab is hidden.
  private live(): AudioContext | null {
    const ctx = this.audio.context;
    if (!ctx || ctx.state !== "running") return null;
    if (ctx !== this.ctx) {
      this.ambience?.stop();
      this.ambience = null;
      this.ctx = ctx;
      this.buffers = makeBuffers(ctx);
      this.grainsUntil = 0;
    }
    return ctx;
  }

  /* ---------- every frame ---------- */

  // Keeps the bed playing, the listener on the camera, and the rain's grains scheduled a little
  // ahead. speed: the rain's fall speed (1 normal); falling: false when it's frozen or still.
  frame(camera: Camera, speed: number, falling: boolean, phone: boolean) {
    this.phone = phone;
    const ctx = this.live();
    if (!ctx) return;
    if (!this.ambience) this.ambience = this.startAmbience(ctx);
    const l = ctx.listener;
    camera.getWorldPosition(this.lastPos);
    camera.getWorldDirection(fwd);
    up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    const p = this.lastPos;
    if (l.positionX) {
      const at = ctx.currentTime;
      l.positionX.setValueAtTime(p.x, at); l.positionY.setValueAtTime(p.y, at); l.positionZ.setValueAtTime(p.z, at);
      l.forwardX.setValueAtTime(fwd.x, at); l.forwardY.setValueAtTime(fwd.y, at); l.forwardZ.setValueAtTime(fwd.z, at);
      l.upX.setValueAtTime(up.x, at); l.upY.setValueAtTime(up.y, at); l.upZ.setValueAtTime(up.z, at);
    } else {
      l.setPosition(p.x, p.y, p.z);
      l.setOrientation(fwd.x, fwd.y, fwd.z, up.x, up.y, up.z);
    }
    this.rain(ctx, speed, falling);
  }

  private startAmbience(ctx: AudioContext) {
    const bus = this.audio.bus("ambience");
    const b = this.buffers;
    if (!bus || !b) return null;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0, ctx.currentTime);
    out.gain.linearRampToValueAtTime(1, ctx.currentTime + 2.5);
    out.connect(bus);
    const nodes: AudioScheduledSourceNode[] = [];
    // The server-room bed: brown noise, low-passed.
    const noise = ctx.createBufferSource();
    noise.buffer = b.brown; noise.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass"; lp.frequency.value = 420;
    const ng = ctx.createGain(); ng.gain.value = 0.16;
    noise.connect(lp).connect(ng).connect(out);
    nodes.push(noise);
    // The hum, breathing on a slow LFO, with its octave.
    const hum = ctx.createOscillator(); hum.frequency.value = HUM;
    const hum2 = ctx.createOscillator(); hum2.frequency.value = HUM * 2;
    const hg = ctx.createGain(); hg.gain.value = 0.05;
    const hg2 = ctx.createGain(); hg2.gain.value = 0.014;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.13;
    const lfoAmt = ctx.createGain(); lfoAmt.gain.value = 0.02;
    lfo.connect(lfoAmt).connect(hg.gain);
    hum.connect(hg).connect(out);
    hum2.connect(hg2).connect(out);
    nodes.push(hum, hum2, lfo);
    // The pad: two sines a fifth apart, detuned against each other, very low.
    const pad = ctx.createGain(); pad.gain.value = 0.022;
    const padLp = ctx.createBiquadFilter(); padLp.type = "lowpass"; padLp.frequency.value = 800;
    pad.connect(padLp).connect(out);
    PAD.forEach((f, i) => {
      const o = ctx.createOscillator(); o.frequency.value = f; o.detune.value = i ? 5 : -5;
      o.connect(pad); nodes.push(o);
    });
    const padLfo = ctx.createOscillator(); padLfo.frequency.value = 0.05;
    const padAmt = ctx.createGain(); padAmt.gain.value = 0.01;
    padLfo.connect(padAmt).connect(pad.gain);
    nodes.push(padLfo);
    for (const n of nodes) n.start();
    return {
      stop: () => {
        for (const n of nodes) { try { n.stop(); } catch { /* already stopped */ } }
        out.disconnect();
      },
    };
  }

  // The rain's grains for the next stretch of time, each a tiny click through a panner.
  private rain(ctx: AudioContext, speed: number, falling: boolean) {
    const now = ctx.currentTime;
    if (this.grainsUntil > now + 0.08) return;
    const from = Math.max(now + 0.02, this.grainsUntil);
    const window = 0.2;
    this.grainsUntil = from + window;
    const bus = this.audio.bus("ambience");
    const b = this.buffers;
    if (!bus || !b) return;
    const p = this.lastPos;
    for (const g of grainPlan(rainDensity(speed, falling, this.phone), from, window, this.seed++)) {
      const src = ctx.createBufferSource();
      src.buffer = b.clicks[this.seed % b.clicks.length];
      src.playbackRate.value = g.rate;
      const gain = ctx.createGain(); gain.gain.value = g.gain * 0.09;
      const pan = ctx.createPanner();
      pan.panningModel = "equalpower"; pan.distanceModel = "inverse"; pan.refDistance = 2; pan.rolloffFactor = 0.6;
      pan.positionX.value = p.x + g.x; pan.positionY.value = p.y + g.y; pan.positionZ.value = p.z + g.z;
      src.connect(gain).connect(pan).connect(bus);
      src.start(g.t);
      src.onended = () => pan.disconnect();
    }
  }

  /* ---------- cues ---------- */

  // A short sine blip for a hover or a target, pitched by the node's weight.
  blip(weight: number) {
    const ctx = this.live(), bus = this.audio.bus("ui");
    if (!ctx || !bus) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = "sine"; o.frequency.value = blipFreq(weight);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.07, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.14);
    o.connect(g).connect(bus);
    o.start(t); o.stop(t + 0.16);
  }

  // The dive: noise through a low-pass sweeping down, and a bass drop as the iris opens (at
  // `drop` seconds). The surface is the same in reverse.
  sweep(dir: "down" | "up", duration: number, drop: number) {
    const ctx = this.live(), b = this.buffers;
    const v = this.audio.voice(2);
    if (!ctx || !b || !v) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = b.white; src.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.Q.value = 6;
    const [f0, f1] = dir === "down" ? [4200, 160] : [160, 4200];
    lp.frequency.setValueAtTime(f0, t); lp.frequency.exponentialRampToValueAtTime(f1, t + duration);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.11, t + duration * 0.3); g.gain.linearRampToValueAtTime(0, t + duration);
    src.connect(lp).connect(g).connect(v.node);
    src.start(t); src.stop(t + duration + 0.05);
    const bass = ctx.createOscillator(); bass.type = "sine";
    const bg = ctx.createGain();
    const [b0, b1] = dir === "down" ? [110, 36] : [36, 96];
    bass.frequency.setValueAtTime(b0, t + drop); bass.frequency.exponentialRampToValueAtTime(b1, t + drop + 0.5);
    bg.gain.setValueAtTime(0, t + drop); bg.gain.linearRampToValueAtTime(0.32, t + drop + 0.02); bg.gain.exponentialRampToValueAtTime(0.0005, t + drop + 0.7);
    bass.connect(bg).connect(v.node);
    bass.start(t + drop); bass.stop(t + drop + 0.75);
    bass.onended = () => v.release();
  }

  // The hologram materializing over `build` seconds: a rising digital sweep, a bit-crushed
  // shimmer tail, and a soft lock thump when the last point lands.
  materialize(build: number) {
    const ctx = this.live(), b = this.buffers;
    const v = this.audio.voice(3);
    if (!ctx || !b || !v) return;
    const t = ctx.currentTime;
    const end = t + build;
    const saw = ctx.createOscillator(); saw.type = "sawtooth";
    saw.frequency.setValueAtTime(140, t); saw.frequency.exponentialRampToValueAtTime(1500, t + build * 0.85);
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.setValueAtTime(600, t); lp.frequency.exponentialRampToValueAtTime(3200, end);
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0, t); sg.gain.linearRampToValueAtTime(0.045, t + 0.3); sg.gain.linearRampToValueAtTime(0.02, end); sg.gain.linearRampToValueAtTime(0, end + 0.15);
    saw.connect(lp).connect(sg).connect(v.node);
    saw.start(t); saw.stop(end + 0.2);
    // The shimmer: a square stepping through random high pitches, crushed to a few levels.
    const sq = ctx.createOscillator(); sq.type = "square";
    for (let i = 0, at = t + build * 0.5; at < end + 0.9; i++, at += 0.035) sq.frequency.setValueAtTime(1100 + ((i * 7919) % 1900), at);
    const crush = ctx.createWaveShaper(); crush.curve = b.crush;
    const shg = ctx.createGain();
    shg.gain.setValueAtTime(0, t + build * 0.5); shg.gain.linearRampToValueAtTime(0.018, t + build * 0.7); shg.gain.exponentialRampToValueAtTime(0.0004, end + 0.9);
    sq.connect(crush).connect(shg).connect(v.node);
    sq.start(t + build * 0.5); sq.stop(end + 0.95);
    // The lock.
    const th = ctx.createOscillator(); th.type = "sine";
    th.frequency.setValueAtTime(120, end); th.frequency.exponentialRampToValueAtTime(44, end + 0.2);
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(0, end); tg.gain.linearRampToValueAtTime(0.3, end + 0.008); tg.gain.exponentialRampToValueAtTime(0.0005, end + 0.32);
    th.connect(tg).connect(v.node);
    th.start(end); th.stop(end + 0.35);
    sq.onended = () => v.release();
  }

  // The record typing out: soft key clicks at the decode's rate while the ambience ducks.
  // Returns a stop for a decode cut short.
  typing(chars: number, duration: number): () => void {
    const ctx = this.live(), b = this.buffers, bus = this.audio.bus("ui");
    if (!ctx || !b || !bus || duration <= 0) return () => {};
    const unduck = this.audio.duck();
    const t = ctx.currentTime + 0.02;
    const srcs: AudioBufferSourceNode[] = [];
    const hp = ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 1800;
    const out = ctx.createGain(); out.gain.value = 0.11;
    hp.connect(out).connect(bus);
    for (const c of typingClicks(chars, duration, this.seed++)) {
      const s = ctx.createBufferSource();
      s.buffer = b.clicks[(srcs.length * 7) % b.clicks.length];
      s.playbackRate.value = 1.6 * c.pitch;
      const g = ctx.createGain(); g.gain.value = c.gain;
      s.connect(g).connect(hp);
      s.start(t + c.t);
      srcs.push(s);
    }
    let done = false;
    const stop = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      for (const s of srcs) { try { s.stop(); } catch { /* not started */ } }
      setTimeout(() => out.disconnect(), 100);
      unduck();
    };
    const timer = setTimeout(stop, (duration + 0.25) * 1000);
    return stop;
  }

  // Cross-title: the falling-glyph whoosh sweeping out.
  whoosh(duration: number) {
    const ctx = this.live(), b = this.buffers;
    const v = this.audio.voice(2);
    if (!ctx || !b || !v) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = b.white; src.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.Q.value = 1.4;
    bp.frequency.setValueAtTime(2600, t); bp.frequency.exponentialRampToValueAtTime(220, t + duration);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.2, t + duration * 0.6); g.gain.linearRampToValueAtTime(0, t + duration);
    src.connect(bp).connect(g).connect(v.node);
    src.start(t); src.stop(t + duration + 0.05);
    src.onended = () => v.release();
  }

  // ...and the chord that resolves on arrival.
  resolve() {
    const ctx = this.live(), bus = this.audio.bus("music");
    if (!ctx || !bus) return;
    const t = ctx.currentTime + 0.05;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + 0.5); g.gain.setTargetAtTime(0, t + 1.2, 0.8);
    g.connect(bus);
    RESOLVE.forEach((f, i) => {
      const o = ctx.createOscillator(); o.type = "sine"; o.frequency.value = f; o.detune.value = (i % 2 ? 3 : -3);
      const og = ctx.createGain(); og.gain.value = 0.035 / (1 + i * 0.25);
      o.connect(og).connect(g);
      o.start(t + i * 0.06); o.stop(t + 5);
    });
  }

  dispose() {
    this.ambience?.stop();
    this.ambience = null;
    this.ctx = null;
    this.buffers = null;
  }
}

function makeBuffers(ctx: AudioContext): Buffers {
  const rate = ctx.sampleRate;
  const white = ctx.createBuffer(1, rate, rate);
  const w = white.getChannelData(0);
  for (let i = 0; i < w.length; i++) w[i] = Math.random() * 2 - 1;
  // Brown noise: integrated white, leaky so it doesn't wander off.
  const brown = ctx.createBuffer(1, rate * 3, rate);
  const br = brown.getChannelData(0);
  let last = 0;
  for (let i = 0; i < br.length; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; br[i] = last * 3.5; }
  // Tiny clicks: a few milliseconds of noise with a sharp decay, three variants.
  const clicks = [0.004, 0.006, 0.009].map((len) => {
    const c = ctx.createBuffer(1, Math.ceil(rate * len), rate);
    const d = c.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (d.length * 0.25));
    return c;
  });
  // The shimmer's bit-crush: a staircase transfer curve (8 levels).
  const crush = new Float32Array(new ArrayBuffer(1024 * 4));
  for (let i = 0; i < 1024; i++) crush[i] = Math.round(((i / 1023) * 2 - 1) * 4) / 4;
  return { white, brown, clicks, crush };
}
