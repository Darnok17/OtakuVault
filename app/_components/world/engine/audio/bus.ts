"use client";

import { AUDIO_DEFAULT, AUDIO_KEY, VoicePool, parseAudioPrefs, type AudioPrefs } from "@/lib/world-audio";

// The world's sound, on plain WebAudio (docs/theme-worlds/PLAN.md §3.4):
//
//   ambience ─┐
//   music ────┤
//   sfx ──────┼─→ master gain ─→ compressor (a gentle limiter) ─→ speakers
//   ui ───────┘
//
// - Off until the viewer turns it on; then it stays on for them: { on, volume } is kept in
//   localStorage under "ov-world-audio" (never a cookie, so it never reaches the server or its
//   caches).
// - No AudioContext exists until sound is on and the page has had a gesture (autoplay rules);
//   the HUD toggle is itself one. It suspends while the tab is hidden.
// - SFX voices go through a limiter (VoicePool): at most MAX_SFX at once, oldest and least
//   important stolen first.
// - Loops that talk over the ambience (typing, writing) call duck(); the ambience dips under
//   them until the last one ends.
// The cues themselves are each experience's (the Construct: experiences/matrix/sound.ts).

export type BusName = "ambience" | "music" | "sfx" | "ui";

const MAX_SFX = 12;
const DUCKED = 0.35; // the ambience's level under a loop
const RAMP = 0.08; // seconds; muting is "instant", but without a click

export type AudioSnapshot = AudioPrefs & { running: boolean };

export class AudioBus {
  private prefs: AudioPrefs = AUDIO_DEFAULT;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private buses: Partial<Record<BusName, GainNode>> = {};
  private pool = new VoicePool(MAX_SFX);
  private voiceId = 1;
  private ducks = 0;
  private gestured = false;
  private listeners = new Set<() => void>();
  private snap: AudioSnapshot = { ...AUDIO_DEFAULT, running: false };
  private detach: (() => void) | null = null;

  // Reads the saved setting and starts listening for the first gesture and tab visibility.
  attach() {
    if (this.detach) return this.detach;
    try { this.prefs = parseAudioPrefs(localStorage.getItem(AUDIO_KEY)); } catch { this.prefs = AUDIO_DEFAULT; }
    // A gesture earlier in this document counts (sticky user activation): arriving at another
    // title's world from inside one keeps its sound, as browsers allow.
    if ((navigator as Navigator & { userActivation?: { hasBeenActive?: boolean } }).userActivation?.hasBeenActive) this.gestured = true;
    if (this.prefs.on && this.gestured) this.start();
    this.update();
    const onGesture = () => {
      this.gestured = true;
      window.removeEventListener("pointerdown", onGesture, true);
      window.removeEventListener("keydown", onGesture, true);
      if (this.prefs.on) this.start();
    };
    window.addEventListener("pointerdown", onGesture, true);
    window.addEventListener("keydown", onGesture, true);
    const onVisibility = () => {
      if (!this.ctx) return;
      if (document.hidden) void this.ctx.suspend().then(() => this.update(), () => {});
      else if (this.prefs.on) void this.ctx.resume().then(() => this.update(), () => {});
    };
    document.addEventListener("visibilitychange", onVisibility);
    this.detach = () => {
      window.removeEventListener("pointerdown", onGesture, true);
      window.removeEventListener("keydown", onGesture, true);
      document.removeEventListener("visibilitychange", onVisibility);
      void this.ctx?.close().catch(() => {});
      this.ctx = null;
      this.master = null;
      this.buses = {};
      this.detach = null;
    };
    return this.detach;
  }

  get on() { return this.prefs.on; }
  get volume() { return this.prefs.volume; }

  // From a click or a key press (the HUD toggle, M): both count as the unlocking gesture.
  setOn(on: boolean) {
    this.gestured = true;
    this.prefs = { ...this.prefs, on };
    this.save();
    if (on) this.start();
    else this.fadeMaster(0, () => void this.ctx?.suspend().then(() => this.update(), () => {}));
    this.update();
  }

  toggle() { this.setOn(!this.prefs.on); }

  setVolume(volume: number) {
    this.prefs = { ...this.prefs, volume: Math.min(1, Math.max(0, volume)) };
    this.save();
    if (this.prefs.on) this.fadeMaster(this.prefs.volume);
    this.update();
  }

  // A bus to connect a source to, or null while sound is off (play nothing then).
  bus(name: BusName): AudioNode | null {
    return this.prefs.on && this.ctx?.state === "running" ? this.buses[name] ?? null : null;
  }

  get context(): AudioContext | null { return this.prefs.on ? this.ctx : null; }

  // Claims an SFX voice: connect the source to `node`, and call release() when it ends. Returns
  // null when sound is off or every voice is busy with something more important.
  voice(priority = 1): { node: AudioNode; release: () => void } | null {
    const ctx = this.ctx, sfx = this.buses.sfx;
    if (!this.prefs.on || !ctx || !sfx || ctx.state !== "running") return null;
    const id = this.voiceId++;
    const r = this.pool.acquire(id, priority, ctx.currentTime);
    if (!r.ok) return null;
    if (r.steal != null) this.voices.get(r.steal)?.();
    const gain = ctx.createGain();
    gain.connect(sfx);
    const release = () => {
      if (!this.voices.has(id)) return;
      this.voices.delete(id);
      this.pool.release(id);
      gain.gain.setTargetAtTime(0, ctx.currentTime, 0.01);
      setTimeout(() => gain.disconnect(), 80);
    };
    this.voices.set(id, release);
    return { node: gain, release };
  }
  private voices = new Map<number, () => void>();

  // Ducks the ambience while a loop plays; call the returned function when the loop stops.
  duck(): () => void {
    this.ducks++;
    this.applyDuck();
    let done = false;
    return () => {
      if (done) return;
      done = true;
      this.ducks = Math.max(0, this.ducks - 1);
      this.applyDuck();
    };
  }

  // For useSyncExternalStore.
  subscribe = (cb: () => void) => {
    this.listeners.add(cb);
    return () => { this.listeners.delete(cb); };
  };
  snapshot = () => this.snap;

  private start() {
    if (!this.gestured) return; // the first gesture will start it
    if (!this.ctx) {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -10;
      limiter.knee.value = 6;
      limiter.ratio.value = 12;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.25;
      limiter.connect(ctx.destination);
      const master = ctx.createGain();
      master.gain.value = 0;
      master.connect(limiter);
      for (const name of ["ambience", "music", "sfx", "ui"] as BusName[]) {
        const g = ctx.createGain();
        g.connect(master);
        this.buses[name] = g;
      }
      this.ctx = ctx;
      this.master = master;
      this.applyDuck();
    }
    void this.ctx.resume().then(() => this.update(), () => {});
    this.fadeMaster(this.prefs.volume);
  }

  private fadeMaster(to: number, then?: () => void) {
    const ctx = this.ctx, master = this.master;
    if (!ctx || !master) { then?.(); return; }
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.setTargetAtTime(to, ctx.currentTime, RAMP / 3);
    if (then) setTimeout(then, RAMP * 1000 * 2);
  }

  private applyDuck() {
    const ctx = this.ctx, amb = this.buses.ambience;
    if (!ctx || !amb) return;
    amb.gain.setTargetAtTime(this.ducks > 0 ? DUCKED : 1, ctx.currentTime, 0.12);
  }

  private save() {
    try { localStorage.setItem(AUDIO_KEY, JSON.stringify(this.prefs)); } catch { /* storage blocked: it lasts this page only */ }
  }

  private update() {
    const running = this.ctx?.state === "running";
    const s = this.snap;
    if (s.on !== this.prefs.on || s.volume !== this.prefs.volume || s.running !== running) {
      this.snap = { ...this.prefs, running };
      for (const cb of [...this.listeners]) cb();
    }
  }
}
