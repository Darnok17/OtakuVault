// The pure parts of the world's audio bus (app/_components/world/engine/audio/bus.ts), so they're
// unit-tested: the viewer's saved sound setting, and the voice limiter that keeps a burst of SFX
// cues from piling up (docs/theme-worlds/PLAN.md §3.4).

export const AUDIO_KEY = "ov-world-audio";

// Off until the viewer turns it on; once on, it stays on for them (the user's decision, PLAN §9).
export type AudioPrefs = { on: boolean; volume: number };
export const AUDIO_DEFAULT: AudioPrefs = { on: false, volume: 0.8 };

// Whatever localStorage held (anything, or nothing) as valid prefs.
export function parseAudioPrefs(raw: string | null): AudioPrefs {
  if (!raw) return AUDIO_DEFAULT;
  try {
    const v = JSON.parse(raw) as Partial<AudioPrefs> | null;
    const volume = typeof v?.volume === "number" && Number.isFinite(v.volume) ? Math.min(1, Math.max(0, v.volume)) : AUDIO_DEFAULT.volume;
    return { on: v?.on === true, volume };
  } catch {
    return AUDIO_DEFAULT;
  }
}

// At most `max` voices at once. A new voice takes a free slot, or steals the oldest voice of the
// same or lower priority; if every playing voice outranks it, it's dropped.
export class VoicePool {
  private voices: { id: number; priority: number; at: number }[] = [];
  constructor(public readonly max: number) {}

  get size() { return this.voices.length; }

  // Returns whether the voice may play, and which playing voice to stop first, if any.
  acquire(id: number, priority: number, now: number): { ok: boolean; steal: number | null } {
    if (this.voices.length < this.max) {
      this.voices.push({ id, priority, at: now });
      return { ok: true, steal: null };
    }
    let victim = -1;
    for (let i = 0; i < this.voices.length; i++) {
      const v = this.voices[i];
      if (v.priority > priority) continue;
      if (victim < 0 || v.priority < this.voices[victim].priority
        || (v.priority === this.voices[victim].priority && v.at < this.voices[victim].at)) victim = i;
    }
    if (victim < 0) return { ok: false, steal: null };
    const [gone] = this.voices.splice(victim, 1);
    this.voices.push({ id, priority, at: now });
    return { ok: true, steal: gone.id };
  }

  release(id: number) {
    this.voices = this.voices.filter((v) => v.id !== id);
  }
}
