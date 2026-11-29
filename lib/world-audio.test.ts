import { test } from "node:test";
import assert from "node:assert/strict";
import { AUDIO_DEFAULT, VoicePool, parseAudioPrefs } from "./world-audio";

test("sound is off until saved on; bad saved values fall back", () => {
  assert.deepEqual(parseAudioPrefs(null), AUDIO_DEFAULT);
  assert.equal(AUDIO_DEFAULT.on, false);
  assert.deepEqual(parseAudioPrefs(JSON.stringify({ on: true, volume: 0.5 })), { on: true, volume: 0.5 });
  assert.deepEqual(parseAudioPrefs(JSON.stringify({ on: "yes", volume: 7 })), { on: false, volume: 1 });
  assert.deepEqual(parseAudioPrefs("{not json"), AUDIO_DEFAULT);
  assert.deepEqual(parseAudioPrefs("null"), AUDIO_DEFAULT);
  assert.deepEqual(parseAudioPrefs(JSON.stringify({ on: true })), { on: true, volume: AUDIO_DEFAULT.volume });
});

test("the voice limiter caps simultaneous voices, stealing the oldest", () => {
  const pool = new VoicePool(3);
  assert.deepEqual([1, 2, 3].map((id) => pool.acquire(id, 1, id).ok), [true, true, true]);
  assert.deepEqual(pool.acquire(4, 1, 4), { ok: true, steal: 1 });
  assert.equal(pool.size, 3);
  assert.deepEqual(pool.acquire(5, 1, 5), { ok: true, steal: 2 });
});

test("lower priorities go first, and a voice can't steal from a higher one", () => {
  const pool = new VoicePool(2);
  pool.acquire(1, 2, 0);
  pool.acquire(2, 1, 1);
  assert.deepEqual(pool.acquire(3, 2, 2), { ok: true, steal: 2 }, "the low-priority voice goes, even though it's newer");
  assert.deepEqual(pool.acquire(4, 0, 3), { ok: false, steal: null });
  assert.equal(pool.size, 2);
});

test("released voices free their slot", () => {
  const pool = new VoicePool(1);
  pool.acquire(1, 1, 0);
  pool.release(1);
  assert.deepEqual(pool.acquire(2, 0, 1), { ok: true, steal: null });
});
