import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SCALE_STEPS,
  FIRST_HOLD,
  GPU_CALM_WINDOWS,
  GPU_OVER,
  PROBE_FRAMES,
  QUALITY_SETTINGS,
  SCALE_WINDOW,
  SETTLE_FRAMES,
  STUCK_WINDOWS,
  createScaleController,
  renderPixelRatio,
} from './renderScale.ts';
import type { FrameLoad, ScaleController } from './renderScale.ts';
import { WEBGL_TRACES, WEBGPU_TRACES } from './renderScale.traces.ts';
import type { TraceFrame, TraceScenario } from './renderScale.traces.ts';

const TARGET = 1000 / 60;
const LONG = TARGET * 1.25;

function feed(controller: ScaleController, frameMs: number, frames: number, load?: FrameLoad): number {
  let scale = controller.scale;
  for (let i = 0; i < frames; i++) scale = controller.sample(frameMs, load);
  return scale;
}

describe('createScaleController, from the time between frames alone', () => {
  it('starts at full resolution and stays there while frames are on time', () => {
    const controller = createScaleController({ targetMs: TARGET });
    expect(controller.scale).toBe(1);
    expect(feed(controller, 16.7, 2000)).toBe(1);
  });

  it('lowers the scale step by step while frames run long, down to the lowest step', () => {
    const controller = createScaleController({ targetMs: TARGET });
    const seen = new Set<number>();
    for (let i = 0; i < 400; i++) seen.add(controller.sample(33.3));
    expect([...seen]).toEqual([...DEFAULT_SCALE_STEPS]);
    expect(feed(controller, 33.3, 500)).toBe(0.5);
  });

  it('steps down fast: every bad window costs a step, a third of a second each', () => {
    const controller = createScaleController({ targetMs: TARGET });
    expect(feed(controller, 33.3, SCALE_WINDOW)).toBe(0.85);
    expect(feed(controller, 33.3, SETTLE_FRAMES + SCALE_WINDOW)).toBe(0.7);
    // from full resolution to the floor in under two seconds of 30 fps frames
    const fresh = createScaleController({ targetMs: TARGET });
    let frames = 0;
    while (fresh.scale > 0.5) {
      fresh.sample(33.3);
      frames++;
    }
    expect(frames * 33.3).toBeLessThan(4000);
    expect(frames).toBeLessThanOrEqual(4 * (SCALE_WINDOW + SETTLE_FRAMES));
  });

  it('needs a window of frames before it reacts, so one long frame changes nothing', () => {
    const controller = createScaleController({ targetMs: TARGET });
    feed(controller, 16.7, 10);
    controller.sample(80);
    expect(feed(controller, 16.7, 200)).toBe(1);
    const fresh = createScaleController({ targetMs: TARGET });
    expect(feed(fresh, 33.3, SCALE_WINDOW - 1)).toBe(1);
  });

  it('restores the scale after a calm stretch, and not before', () => {
    const controller = createScaleController({ targetMs: TARGET });
    feed(controller, 33.3, SCALE_WINDOW + (SCALE_WINDOW + SETTLE_FRAMES));
    const lowered = controller.scale;
    expect(lowered).toBe(0.7);
    expect(feed(controller, 16.7, SETTLE_FRAMES + SCALE_WINDOW * (FIRST_HOLD - 1))).toBe(lowered);
    feed(controller, 16.7, SCALE_WINDOW * FIRST_HOLD * 3);
    expect(controller.scale).toBe(1);
  });

  it('probes rarely: seven seconds of calm before the first try, and twice the wait after each failure', () => {
    expect(FIRST_HOLD * SCALE_WINDOW * TARGET).toBeGreaterThanOrEqual(6900);
    const controller = createScaleController({ targetMs: TARGET, steps: [1, 0.5] });
    feed(controller, 33.3, 60);
    expect(controller.scale).toBe(0.5);
    /** Frames at 0.5 until the controller probes 1, which then runs long and fails. */
    const calmFramesUntilProbe = (): number => {
      let frames = 0;
      while (controller.scale === 0.5) {
        controller.sample(16.7);
        frames++;
        if (frames > 1_000_000) throw new Error('never probed');
      }
      while (controller.scale === 1) controller.sample(33.3);
      return frames;
    };
    const first = calmFramesUntilProbe();
    const second = calmFramesUntilProbe();
    const third = calmFramesUntilProbe();
    expect(second).toBeGreaterThan(first * 1.6);
    expect(third).toBeGreaterThan(second * 1.6);
  });

  it('probes cheaply: a step up that does not hold is given up after a handful of frames', () => {
    const controller = createScaleController({ targetMs: TARGET });
    feed(controller, 33.3, SCALE_WINDOW);
    expect(controller.scale).toBe(0.85);
    while (controller.scale === 0.85) controller.sample(16.7);
    expect(controller.scale).toBe(1);
    let frames = 0;
    while (controller.scale === 1) {
      controller.sample(33.3);
      frames++;
    }
    // the frames ignored while the buffers settle, and a few to see that it does not hold
    expect(frames).toBeLessThanOrEqual(SETTLE_FRAMES + PROBE_FRAMES);
    expect(frames).toBeLessThan(SCALE_WINDOW);
  });

  it('lowers the scale when every frame runs a little long, as without a display refresh to wait for', () => {
    const controller = createScaleController({ targetMs: TARGET });
    expect(feed(controller, 18.5, 3 * SCALE_WINDOW)).toBeLessThan(1);
    // jitter around the target is not slow
    const steady = createScaleController({ targetMs: TARGET });
    for (let i = 0; i < 600; i++) steady.sample(i % 2 === 0 ? 16.2 : 17.2);
    expect(steady.scale).toBe(1);
  });

  it('samples while terrain and trees come in: frames held up by the page itself lower nothing', () => {
    const controller = createScaleController({ targetMs: TARGET });
    // every third frame is late because its predecessor built terrain for 14 ms
    for (let i = 0; i < 900; i++) {
      if (i % 3 === 0) controller.sample(33.3, { cpuMs: 14 });
      else controller.sample(16.7, { cpuMs: 2 });
    }
    expect(controller.scale).toBe(1);
    // the same frames without the page's work to explain them do lower it
    const unexplained = createScaleController({ targetMs: TARGET });
    for (let i = 0; i < 900; i++) unexplained.sample(i % 3 === 0 ? 33.3 : 16.7, { cpuMs: 2 });
    expect(unexplained.scale).toBeLessThan(1);
    // and a scale that is too high is still found while streaming: the other frames are long as well
    const loaded = createScaleController({ targetMs: TARGET });
    for (let i = 0; i < 300; i++) loaded.sample(33.3, { cpuMs: i % 3 === 0 ? 14 : 2 });
    expect(loaded.scale).toBeLessThan(1);
  });

  it('ignores pauses and nonsense', () => {
    const controller = createScaleController({ targetMs: TARGET });
    for (let i = 0; i < 300; i++) controller.sample(i % 2 === 0 ? 900 : 16.7);
    feed(controller, 0, 100);
    feed(controller, Number.NaN, 100);
    expect(controller.scale).toBe(1);
  });

  it('resets to the highest scale', () => {
    const controller = createScaleController({ targetMs: TARGET });
    feed(controller, 33.3, 200);
    expect(controller.scale).toBeLessThan(1);
    controller.reset();
    expect(controller.scale).toBe(1);
  });

  it('rejects an empty list of steps', () => {
    expect(() => createScaleController({ targetMs: TARGET, steps: [] })).toThrow(RangeError);
  });
});

describe('createScaleController, with the GPU time known', () => {
  /** A display at 60 Hz: the frame comes at the next refresh after the GPU is done. */
  const interval = (gpuMs: number): number => Math.max(1, Math.ceil((gpuMs + 1.5) / TARGET)) * TARGET;
  /** A GPU whose time follows the pixels: `full` at scale 1. */
  const run = (controller: ScaleController, full: number, frames: number, cpuMs = 2): number[] => {
    const scales: number[] = [];
    for (let i = 0; i < frames; i++) {
      const gpuMs = full * controller.scale ** 2;
      scales.push(controller.sample(interval(gpuMs), { gpuMs, cpuMs }));
    }
    return scales;
  };

  it('goes straight to the highest step that fits the budget, in one window', () => {
    const controller = createScaleController({ targetMs: TARGET });
    // 30 ms at full resolution: 0.85 takes 21.7 ms, 0.7 takes 14.7 ms, which is within the budget
    const scales = run(controller, 30, SCALE_WINDOW);
    expect(scales.at(-1)).toBe(0.7);
    expect(new Set(scales)).toEqual(new Set([1, 0.7]));
    // and stays: a step up would not fit
    expect(new Set(run(controller, 30, 6000))).toEqual(new Set([0.7]));
  });

  it('holds 60 frames per second: frames over budget are a passing try, a few in a thousand', () => {
    for (const full of [12, 17, 20, 24, 28, 34, 45, 60]) {
      const controller = createScaleController({ targetMs: TARGET });
      run(controller, full, 10 * SCALE_WINDOW);
      // ten minutes
      const later = run(controller, full, 36_000);
      const over = later.filter((scale) => full * scale ** 2 > TARGET * GPU_OVER).length;
      expect(over / later.length, `${full} ms at full resolution`).toBeLessThan(0.01);
      // few changes of scale: a try that fails is repeated ever more rarely
      expect(changes(later), `${full} ms at full resolution`).toBeLessThanOrEqual(12);
      // and it rests on a scale that is within budget
      const rest = later.at(-1) as number;
      if (rest > 0.5) expect(full * rest ** 2).toBeLessThanOrEqual(TARGET * GPU_OVER);
    }
  });

  it('learns the part of a frame that does not follow the pixels, and finds the scale that fits', () => {
    // 9 ms whatever the scale, and 9 ms more at full resolution: 18 ms at 1, 15.5 at 0.85, 13.4 at 0.7
    const controller = createScaleController({ targetMs: TARGET });
    const scales: number[] = [];
    const feedLoad = (fixed: number, perPixel: number, frames: number): void => {
      for (let i = 0; i < frames; i++) {
        const gpuMs = fixed + perPixel * controller.scale ** 2;
        scales.push(controller.sample(interval(gpuMs), { gpuMs, cpuMs: 2 }));
      }
    };
    feedLoad(9, 9, 6 * SCALE_WINDOW);
    expect(controller.scale).toBe(0.7);
    // the view gets lighter: 9 ms and 3 ms more at full resolution. Taking the whole frame to follow the pixels
    // would keep it at 0.7 for good (10.5 ms there, "15 ms" at 0.85); it is back at full resolution within the minute
    feedLoad(9, 3, 3600);
    expect(controller.scale).toBe(1);
    // without a step that went over budget on the way
    const tail = scales.slice(-3600);
    for (let i = 1; i < tail.length; i++) expect(tail[i]).toBeGreaterThanOrEqual(tail[i - 1] as number);
  });

  it('does not sit at its floor when the budget is met at a higher scale', () => {
    const controller = createScaleController({ targetMs: TARGET });
    // a heavy stretch pushes it to the floor
    run(controller, 90, 5 * SCALE_WINDOW);
    expect(controller.scale).toBe(0.5);
    // the load goes: back to full resolution within two seconds, without a failed try
    const scales = run(controller, 9, 120);
    expect(scales.at(-1)).toBe(1);
    for (let i = 1; i < scales.length; i++) expect(scales[i]).toBeGreaterThanOrEqual(scales[i - 1] as number);
  });

  it('steps up only after the GPU time has fitted for a few windows', () => {
    const controller = createScaleController({ targetMs: TARGET });
    run(controller, 30, 2 * SCALE_WINDOW);
    expect(controller.scale).toBe(0.7);
    const scales = run(controller, 12, SETTLE_FRAMES + GPU_CALM_WINDOWS * SCALE_WINDOW - 1);
    expect(new Set(scales)).toEqual(new Set([0.7]));
    expect(run(controller, 12, 1).at(-1)).toBe(1);
  });

  it('does not lower the scale for frames the main thread held up', () => {
    const controller = createScaleController({ targetMs: TARGET });
    // the GPU needs 6 ms; every other frame comes late because a turn was drawn or terrain built
    for (let i = 0; i < 3000; i++) {
      const stalled = i % 2 === 0;
      controller.sample(stalled ? 50 : 16.7, { gpuMs: 6, cpuMs: stalled ? 30 : 2 });
    }
    expect(controller.scale).toBe(1);
    // nor for long frames nothing explains, as long as they are passing
    for (let i = 0; i < (STUCK_WINDOWS - 1) * SCALE_WINDOW; i++) controller.sample(33.3, { gpuMs: 6, cpuMs: 2 });
    expect(controller.scale).toBe(1);
    feed(controller, 16.7, 100, { gpuMs: 6, cpuMs: 2 });
    expect(controller.scale).toBe(1);
  });

  it('gives a step when frames stay long though the GPU reports room, and comes back after a long calm', () => {
    const controller = createScaleController({ targetMs: TARGET });
    feed(controller, 33.3, STUCK_WINDOWS * SCALE_WINDOW, { gpuMs: 6, cpuMs: 2 });
    expect(controller.scale).toBe(0.85);
    // calm frames: not at once, though the GPU's time would fit
    feed(controller, 16.7, SETTLE_FRAMES + 10 * SCALE_WINDOW, { gpuMs: 5, cpuMs: 2 });
    expect(controller.scale).toBe(0.85);
    feed(controller, 16.7, 4 * FIRST_HOLD * SCALE_WINDOW, { gpuMs: 5, cpuMs: 2 });
    expect(controller.scale).toBe(1);
  });

  it('asks for longer before the next step up when one did not hold', () => {
    // a GPU that is dearer at the higher scale than its pixels say
    const controller = createScaleController({ targetMs: TARGET, steps: [1, 0.7] });
    const gpuAt = (scale: number): number => (scale === 1 ? 20 : 5);
    const stays: number[] = [];
    let at07 = 0;
    for (let i = 0; i < 40_000; i++) {
      const before = controller.scale;
      const gpuMs = gpuAt(before);
      const after = controller.sample(interval(gpuMs), { gpuMs, cpuMs: 2 });
      if (before === 0.7) at07++;
      if (before === 0.7 && after === 1) {
        stays.push(at07);
        at07 = 0;
      }
    }
    expect(stays.length).toBeGreaterThan(3);
    // every stay at the lower scale is about twice as long as the one before, up to a limit
    expect(stays[2]).toBeGreaterThan((stays[1] as number) * 1.5);
    expect(stays[3]).toBeGreaterThan((stays[2] as number) * 1.5);
    // up to a limit of most of a minute: the time spent in failed tries shrinks to almost nothing
    expect(stays.at(-1)).toBeGreaterThan(100 * SCALE_WINDOW);
    expect(stays.length).toBeLessThan(24);
  });

  it('falls back to the time between frames when the GPU time stops coming', () => {
    const controller = createScaleController({ targetMs: TARGET });
    feed(controller, 33.3, SCALE_WINDOW, { gpuMs: null });
    expect(controller.scale).toBe(0.85);
  });
});

describe('createScaleController on a display above 60 Hz', () => {
  /**
   * A display that shows a frame whenever it is done (or, with `refreshMs`, at its next refresh): the time
   * between frames is what a frame costs, a part on the GPU that follows the pixels and a part that does not.
   */
  const play = (
    controller: ScaleController,
    cost: { readonly gpuFull: number; readonly rest: number },
    frames: number,
    options: { readonly timed?: boolean; readonly refreshMs?: number } = {},
  ): { scales: number[]; intervals: number[] } => {
    const scales: number[] = [];
    const intervals: number[] = [];
    let debt = 0;
    for (let i = 0; i < frames; i++) {
      const gpuMs = cost.gpuFull * controller.scale ** 2;
      let frameMs = gpuMs + cost.rest;
      if (options.refreshMs !== undefined) {
        // the frame is shown at the first refresh after it is done
        const due = frameMs + debt;
        const shown = Math.ceil(due / options.refreshMs - 1e-9) * options.refreshMs;
        debt = due - shown;
        frameMs = shown;
      }
      intervals.push(frameMs);
      scales.push(controller.sample(frameMs, options.timed === false ? { cpuMs: 2 } : { gpuMs, cpuMs: 2 }));
    }
    return { scales, intervals };
  };
  const mean = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0) / values.length;
  const TEN_MINUTES = 36_000;

  for (const timed of [true, false]) {
    const how = timed ? 'with the GPU time known' : 'from the time between frames alone';

    it(`a steady 17.7 ms at full resolution is under 60 fps and costs a step, ${how}`, () => {
      // as measured in Chrome at the near zoom: 57 fps, no frame a whole refresh late, the GPU within its budget
      const cost = { gpuFull: 14, rest: 3.7 };
      const controller = createScaleController({ targetMs: TARGET });
      const start = play(controller, cost, 240, { timed });
      expect(start.intervals[0]).toBeCloseTo(17.7, 5);
      // down within four seconds
      expect(controller.scale).toBe(0.85);
      // and there it holds 60 fps and stays: 13.8 ms
      const later = play(controller, cost, TEN_MINUTES, { timed });
      expect(mean(later.intervals)).toBeLessThanOrEqual(16.0);
      expect(new Set(later.scales)).toEqual(new Set([0.85]));
    });

    it(`a steady 12 ms stays at full resolution, ${how}`, () => {
      const controller = createScaleController({ targetMs: TARGET });
      const { scales } = play(controller, { gpuFull: 9, rest: 3 }, TEN_MINUTES, { timed });
      expect(new Set(scales)).toEqual(new Set([1]));
    });

    it(`a steady 15.8 ms at the lower scale does not flap up and down, ${how}`, () => {
      // 17.7 ms at full resolution, 15.8 ms at 0.85: most of a frame does not follow the pixels, and the GPU
      // alone would have room for full resolution
      const cost = { gpuFull: 6.85, rest: 10.85 };
      const controller = createScaleController({ targetMs: TARGET });
      const { scales, intervals } = play(controller, cost, TEN_MINUTES, { timed });
      expect(controller.scale).toBe(0.85);
      expect(intervals.at(-1)).toBeCloseTo(15.8, 1);
      // one change in ten minutes: the step down, and no try back into 57 fps
      expect(changes(scales)).toBe(1);
      expect(scales.indexOf(0.85)).toBeLessThan(240);
    });

    it(`16.4 ms, just inside the budget, is left alone, ${how}`, () => {
      const controller = createScaleController({ targetMs: TARGET });
      const { scales } = play(controller, { gpuFull: 12, rest: 4.4 }, TEN_MINUTES, { timed });
      expect(new Set(scales)).toEqual(new Set([1]));
    });

    it(`a display of 120 Hz that shows frames at its refresh: 17.7 ms of work costs a step, ${how}`, () => {
      // frames come after two refreshes or three, 16.7 or 25 ms, 17.7 ms in the mean; none is 33 ms
      const cost = { gpuFull: 14, rest: 3.7 };
      const controller = createScaleController({ targetMs: TARGET });
      const start = play(controller, cost, 300, { timed, refreshMs: 1000 / 120 });
      expect(Math.max(...start.intervals)).toBeLessThan(26);
      expect(controller.scale).toBe(0.85);
      // 13.8 ms of work at 0.85 is shown every second refresh: 16.7 ms, and it stays
      const later = play(controller, cost, TEN_MINUTES, { timed, refreshMs: 1000 / 120 });
      expect(mean(later.intervals)).toBeLessThanOrEqual(TARGET + 0.01);
      expect(changes(later.scales)).toBeLessThanOrEqual(8);
      expect(later.scales.filter((scale) => scale === 1).length / later.scales.length).toBeLessThan(0.01);
    });
  }

  it('a display of 60 Hz at its refresh is not taken for a slow one', () => {
    // 16.67 ms is all a 60 Hz display gives: the mean is the target and nothing is lowered
    const controller = createScaleController({ targetMs: TARGET });
    const { scales } = play(controller, { gpuFull: 9, rest: 3 }, TEN_MINUTES, { refreshMs: TARGET });
    expect(new Set(scales)).toEqual(new Set([1]));
    // nor with a frame dropped now and then
    const hitchy = createScaleController({ targetMs: TARGET });
    for (let i = 0; i < TEN_MINUTES; i++) hitchy.sample(i % 40 === 0 ? 2 * TARGET : TARGET, { gpuMs: 9, cpuMs: 2 });
    expect(hitchy.scale).toBe(1);
  });

  it('does not believe a GPU time that is many times the time between frames', () => {
    // a browser that draws without waiting for the display queues frames on the GPU: its clock then shows how
    // long they wait, a third of a second, while a frame comes every 7 ms. Nothing is lowered for that
    const controller = createScaleController({ targetMs: TARGET });
    for (let i = 0; i < 6000; i++) controller.sample(7, { gpuMs: 350, cpuMs: 2 });
    expect(controller.scale).toBe(1);
    // and the time between frames still rules: 18 ms a frame costs a step
    for (let i = 0; i < 300; i++) controller.sample(18, { gpuMs: 350, cpuMs: 2 });
    expect(controller.scale).toBeLessThan(1);
  });

  it('counts frames whose callback always runs long: there drawing itself takes the time', () => {
    // a browser that waits for the GPU inside the draw call: 18 ms in the callback, every frame, 18.5 ms a frame
    for (const gpuMs of [null, 900]) {
      const controller = createScaleController({ targetMs: TARGET });
      for (let i = 0; i < 400; i++) controller.sample(18.5, { gpuMs, cpuMs: 18 });
      expect(controller.scale).toBeLessThan(1);
    }
    // while a callback that runs long now and then, over a short usual one, is the page's own work
    const streaming = createScaleController({ targetMs: TARGET });
    for (let i = 0; i < 2000; i++) streaming.sample(i % 4 === 0 ? 30 : 16.7, { cpuMs: i % 4 === 0 ? 18 : 2 });
    expect(streaming.scale).toBe(1);
  });

  it('steps back up when the frames get cheap, on the evidence of the time between frames', () => {
    const controller = createScaleController({ targetMs: TARGET });
    play(controller, { gpuFull: 14, rest: 3.7 }, 400);
    expect(controller.scale).toBe(0.85);
    // the view changes: 6 ms at 0.85, which would be 8 ms at full resolution
    const { scales, intervals } = play(controller, { gpuFull: 6, rest: 1.7 }, 1200);
    expect(controller.scale).toBe(1);
    expect(Math.max(...intervals)).toBeLessThanOrEqual(16.0);
    for (let i = 1; i < scales.length; i++) expect(scales[i]).toBeGreaterThanOrEqual(scales[i - 1] as number);
  });
});

/** Replays recorded traces: every frame is the recorded one for the scale the controller is at. */
function replay(
  controller: ScaleController,
  traces: ReadonlyMap<number, Readonly<Record<TraceScenario, readonly TraceFrame[]>>>,
  scenario: TraceScenario,
  frames: number,
): { readonly scales: number[]; readonly intervals: number[] } {
  const scales: number[] = [];
  const intervals: number[] = [];
  for (let i = 0; i < frames; i++) {
    const trace = traces.get(controller.scale)?.[scenario];
    if (trace === undefined) throw new Error(`no trace for scale ${controller.scale}`);
    const frame = trace[i % trace.length] as TraceFrame;
    intervals.push(frame.frameMs);
    scales.push(controller.sample(frame.frameMs, { gpuMs: frame.gpuMs, cpuMs: frame.cpuMs }));
  }
  return { scales, intervals };
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] as number;
}

function changes(scales: readonly number[]): number {
  let count = 0;
  for (let i = 1; i < scales.length; i++) if (scales[i] !== scales[i - 1]) count++;
  return count;
}

const longShare = (frames: readonly TraceFrame[]): number => frames.filter((f) => f.frameMs > LONG).length / frames.length;
const gpuMedian = (frames: readonly TraceFrame[]): number => median(frames.flatMap((f) => (f.gpuMs === null ? [] : [f.gpuMs])));

describe('createScaleController on recorded traces, WebGPU under a 60 Hz cap', () => {
  const MINUTE = 3600;

  it('the traces are what they are taken for', () => {
    expect([...WEBGPU_TRACES.keys()]).toEqual([...DEFAULT_SCALE_STEPS]);
    const half = WEBGPU_TRACES.get(0.5);
    // at the lowest scale frames come at the display's rate and the GPU reports its time
    expect(median(half?.restNear.map((f) => f.frameMs) ?? [])).toBeCloseTo(TARGET, 0);
    expect(half?.restNear.every((f) => f.gpuMs !== null)).toBe(true);
    // the pan streams terrain and trees in: some frames spend long in their callback
    expect(Math.max(...(half?.streamingPan.map((f) => f.cpuMs) ?? []))).toBeGreaterThan(8);
  });

  for (const scenario of ['restNear', 'restMiddle', 'streamingPan'] as const) {
    it(`${scenario}: settles within two seconds on a scale that holds the budget, and tries a higher one rarely`, () => {
      const controller = createScaleController({ targetMs: TARGET });
      const start = replay(controller, WEBGPU_TRACES, scenario, 120);
      const rest = controller.scale;
      expect(changes(start.scales)).toBeLessThanOrEqual(2);
      const trace = WEBGPU_TRACES.get(rest)?.[scenario] ?? [];
      // the GPU's recorded time at that scale is within the budget
      expect(gpuMedian(trace)).toBeLessThanOrEqual(TARGET * GPU_OVER);
      // five minutes: the scale is the one it settled on but for a few short tries of the step above
      const later = replay(controller, WEBGPU_TRACES, scenario, 5 * MINUTE);
      const above = DEFAULT_SCALE_STEPS[DEFAULT_SCALE_STEPS.indexOf(rest) - 1] ?? rest;
      expect(later.scales.filter((scale) => scale !== rest && scale !== above), `scales ${[...new Set(later.scales)].join(', ')}`).toEqual([]);
      const tries = later.scales.filter((scale, i) => scale !== (later.scales[i - 1] ?? rest) && scale === above).length;
      expect(tries).toBeLessThanOrEqual(4);
      // a try that does not hold is over in a window or two: all of them together are a few seconds in five minutes
      const held = gpuMedian(WEBGPU_TRACES.get(above)?.[scenario] ?? []) <= TARGET * GPU_OVER;
      if (!held) expect(later.scales.filter((scale) => scale === above).length).toBeLessThanOrEqual(tries * (SETTLE_FRAMES + 2 * SCALE_WINDOW));
      // so the long frames of those minutes are the recording's own at that scale, and a handful more
      const longFrames = later.intervals.filter((ms) => ms > LONG).length;
      expect(longFrames / later.intervals.length).toBeLessThanOrEqual(Math.max(longShare(trace), held ? longShare(WEBGPU_TRACES.get(above)?.[scenario] ?? []) : 0) + 0.006);
    });
  }

  it('play: the GPU is at the edge of the budget in bursts; the scale gives a step and tries again ever more rarely', () => {
    const controller = createScaleController({ targetMs: TARGET });
    const first = replay(controller, WEBGPU_TRACES, 'play', MINUTE);
    const later = replay(controller, WEBGPU_TRACES, 'play', 4 * MINUTE);
    // never the floor, and never more than a step under where it started out
    const start = first.scales[119] as number;
    expect(Math.min(...first.scales, ...later.scales)).toBeGreaterThan(0.5);
    expect(Math.min(...later.scales)).toBeGreaterThanOrEqual(DEFAULT_SCALE_STEPS[DEFAULT_SCALE_STEPS.indexOf(start) + 1] as number);
    // the changes thin out: after the first minute at most one in forty seconds
    expect(changes(first.scales)).toBeLessThanOrEqual(12);
    expect(changes(later.scales)).toBeLessThanOrEqual(6);
  });

  it('at rest there is no recurring burst of 30 fps frames', () => {
    const controller = createScaleController({ targetMs: TARGET });
    replay(controller, WEBGPU_TRACES, 'restNear', 120);
    const { intervals } = replay(controller, WEBGPU_TRACES, 'restNear', 5 * MINUTE);
    // runs of more than three long frames in a row: none, or the few tries of a higher step
    let run = 0;
    let bursts = 0;
    for (const ms of intervals) {
      run = ms > LONG ? run + 1 : 0;
      if (run === 4) bursts++;
    }
    expect(bursts).toBeLessThanOrEqual(4);
  });

  it('streaming does not push the scale below what the view at rest holds: late frames the page caused lower nothing', () => {
    const rest = createScaleController({ targetMs: TARGET });
    replay(rest, WEBGPU_TRACES, 'restNear', 600);
    const controller = createScaleController({ targetMs: TARGET });
    replay(controller, WEBGPU_TRACES, 'restNear', 600);
    const { scales } = replay(controller, WEBGPU_TRACES, 'streamingPan', MINUTE);
    expect(Math.min(...scales)).toBeGreaterThanOrEqual(rest.scale);
    // the recording does have late frames at that scale
    expect(longShare(WEBGPU_TRACES.get(rest.scale)?.streamingPan ?? [])).toBeGreaterThan(0.02);
  });
});

describe('createScaleController on recorded traces, WebGL without a GPU clock', () => {
  const MINUTE = 3600;

  it('the traces carry no GPU time', () => {
    expect([...WEBGL_TRACES.values()].every((t) => t.restNear.every((f) => f.gpuMs === null))).toBe(true);
  });

  for (const scenario of ['restNear', 'restMiddle', 'streamingPan', 'play'] as const) {
    it(`${scenario}: finds a scale that holds within three seconds and probes rarely and cheaply from there`, () => {
      const controller = createScaleController({ targetMs: TARGET });
      replay(controller, WEBGL_TRACES, scenario, 180);
      const rest = controller.scale;
      expect(longShare(WEBGL_TRACES.get(rest)?.[scenario] ?? [])).toBeLessThanOrEqual(0.3);
      const { scales } = replay(controller, WEBGL_TRACES, scenario, 3 * MINUTE);
      // in three minutes: a handful of tries upward at most, each a few frames long
      const above = scales.filter((scale) => scale > rest).length;
      const probes = scales.filter((scale, i) => scale > rest && (scales[i - 1] ?? rest) <= rest).length;
      expect(probes).toBeLessThanOrEqual(5);
      expect(above).toBeLessThanOrEqual(probes * (SETTLE_FRAMES + SCALE_WINDOW));
      expect(above / scales.length).toBeLessThan(0.02);
      // it may give a step for a while when hitches come thick (up to half the time in animated play, where the
      // page holds frames up every turn), but it does not sink to the floor and stay
      expect(scales.filter((scale) => scale < rest).length / scales.length).toBeLessThan(0.5);
      if (rest > 0.6) expect(Math.min(...scales)).toBeGreaterThan(0.5);
    });
  }
});

describe('renderPixelRatio', () => {
  it('caps the device pixel ratio by the tier and multiplies by the scale', () => {
    expect(renderPixelRatio(3, QUALITY_SETTINGS.high, 1)).toBe(2);
    expect(renderPixelRatio(2, QUALITY_SETTINGS.low, 0.85)).toBeCloseTo(0.85);
    expect(renderPixelRatio(1, QUALITY_SETTINGS.auto, 0.5)).toBe(0.5);
    expect(renderPixelRatio(0, QUALITY_SETTINGS.medium, 1)).toBe(0.5);
  });
});
