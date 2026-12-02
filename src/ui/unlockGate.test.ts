import { describe, expect, it } from 'vitest';
import { UNLOCK_PATIENCE_MS, UNLOCK_POLL_MS, createSoundEngine, createUnlockGate } from './sound.ts';
import type { SoundEngine } from './sound.ts';

/** Timers the test runs by hand. */
function fakeTimers() {
  let now = 0;
  let nextId = 1;
  const waiting = new Map<number, { at: number; callback: () => void }>();
  return {
    timers: {
      set(callback: () => void, ms: number): number {
        waiting.set(nextId, { at: now + ms, callback });
        return nextId++;
      },
      clear(id: number): void {
        waiting.delete(id);
      },
    },
    /** Lets `ms` milliseconds pass, running what falls due in order. */
    advance(ms: number): void {
      const end = now + ms;
      for (;;) {
        const due = [...waiting].filter(([, entry]) => entry.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (due === undefined) break;
        waiting.delete(due[0]);
        now = due[1].at;
        due[1].callback();
      }
      now = end;
    },
    get pending(): number {
      return waiting.size;
    },
  };
}

/** An engine that counts its unlocks; it is unlocked from the first one on. */
function fakeEngine(silent = false) {
  let unlocks = 0;
  const engine: Pick<SoundEngine, 'unlock' | 'status'> = {
    unlock() {
      unlocks++;
    },
    get status() {
      return { silent, unlocked: unlocks > 0, volume: 1, muted: false, era: 0, played: {} as SoundEngine['status']['played'] };
    },
  };
  return {
    engine,
    get unlocks(): number {
      return unlocks;
    },
  };
}

describe('createUnlockGate', () => {
  it('never makes the audio context inside the gesture, and makes it once the page is at rest', () => {
    const clock = fakeTimers();
    const sound = fakeEngine();
    const gate = createUnlockGate(sound.engine, () => false, clock.timers);
    gate.gesture();
    expect(sound.unlocks).toBe(0);
    clock.advance(UNLOCK_POLL_MS - 1);
    expect(sound.unlocks).toBe(0);
    clock.advance(1);
    expect(sound.unlocks).toBe(1);
    expect(clock.pending).toBe(0);
  });

  it('waits while something moves on the page, but not for ever', () => {
    const clock = fakeTimers();
    const sound = fakeEngine();
    let moving = true;
    const gate = createUnlockGate(sound.engine, () => moving, clock.timers);
    gate.gesture();
    clock.advance(UNLOCK_POLL_MS * 5);
    expect(sound.unlocks).toBe(0);
    moving = false;
    clock.advance(UNLOCK_POLL_MS);
    expect(sound.unlocks).toBe(1);

    // a page that never comes to rest gets its sound all the same
    const restless = fakeEngine();
    const other = createUnlockGate(restless.engine, () => true, clock.timers);
    other.gesture();
    clock.advance(UNLOCK_PATIENCE_MS - UNLOCK_POLL_MS);
    expect(restless.unlocks).toBe(0);
    clock.advance(UNLOCK_POLL_MS * 2);
    expect(restless.unlocks).toBe(1);
  });

  it('counts further gestures as one while it waits, and passes later ones on inside the gesture', () => {
    const clock = fakeTimers();
    const sound = fakeEngine();
    const gate = createUnlockGate(sound.engine, () => false, clock.timers);
    gate.gesture();
    gate.gesture();
    gate.gesture();
    expect(clock.pending).toBe(1);
    clock.advance(UNLOCK_POLL_MS);
    expect(sound.unlocks).toBe(1);
    // a context the browser left suspended is started by the next gesture, at once
    gate.gesture();
    expect(sound.unlocks).toBe(2);
    expect(clock.pending).toBe(0);
  });

  it('does nothing for a silent engine, and nothing after it was cancelled', () => {
    const clock = fakeTimers();
    const silent = fakeEngine(true);
    createUnlockGate(silent.engine, () => false, clock.timers).gesture();
    expect(clock.pending).toBe(0);
    clock.advance(UNLOCK_PATIENCE_MS * 2);
    expect(silent.unlocks).toBe(0);

    const sound = fakeEngine();
    const gate = createUnlockGate(sound.engine, () => false, clock.timers);
    gate.gesture();
    gate.cancel();
    clock.advance(UNLOCK_PATIENCE_MS * 2);
    expect(sound.unlocks).toBe(0);
  });

  it('starts a real engine: the context is made by the gate, and a later gesture resumes one left suspended', () => {
    const clock = fakeTimers();
    let made = 0;
    let resumed = 0;
    const node = { gain: { value: 0, setValueAtTime() {}, setTargetAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {} }, frequency: { value: 0, setValueAtTime() {}, setTargetAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {} }, Q: { value: 0 }, detune: { value: 0 }, type: '', buffer: null, loop: false, connect() {}, disconnect() {}, start() {}, stop() {} };
    const context = {
      currentTime: 0,
      sampleRate: 8000,
      destination: {},
      // a browser that wants the gesture: the context stays suspended however often it is asked outside one
      state: 'suspended',
      createGain: () => ({ ...node }),
      createOscillator: () => ({ ...node }),
      createBiquadFilter: () => ({ ...node }),
      createBufferSource: () => ({ ...node }),
      createBuffer: (_channels: number, length: number) => ({ getChannelData: () => new Float32Array(length) }),
      resume: () => {
        resumed++;
        return Promise.resolve();
      },
      close: () => Promise.resolve(),
    };
    const sound = createSoundEngine({
      createContext: () => {
        made++;
        return context as unknown as AudioContext;
      },
    });
    const gate = createUnlockGate(sound, () => false, clock.timers);
    gate.gesture();
    expect(made).toBe(0);
    expect(sound.status.unlocked).toBe(false);
    clock.advance(UNLOCK_POLL_MS);
    expect(made).toBe(1);
    expect(sound.status.unlocked).toBe(true);
    expect(resumed).toBe(1);
    gate.gesture();
    expect(made).toBe(1);
    expect(resumed).toBe(2);
    sound.dispose();
  });
});
