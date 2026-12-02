/**
 * The adaptive render scale: a controller that lowers the internal
 * resolution when frames cost too much and restores it when they do not.
 * Pure arithmetic on what is measured per frame, no Three.js.
 *
 * Frame times on a display are multiples of its refresh interval, so a
 * frame time at the target says nothing about how much headroom is left.
 * The controller therefore works from one of two things:
 *
 * - **The GPU's own time for a frame**, where the browser reports it
 *   (`gpuTimer.ts`). It says how much of the budget a frame uses, and what a
 *   higher scale would cost, so the scale goes straight to the highest step
 *   that fits. Part of that time does not follow the pixels (the passes of
 *   a frame are handed over one after the other); the controller learns how
 *   much from the times it has seen at two scales, and where it has seen
 *   only one and the GPU has plenty of room, it tries the next step, rarely.
 *   A frame that came late while the GPU had time to spare was held up by
 *   the main thread (terrain coming in, a turn being drawn), which a lower
 *   scale would not help: such frames are measured like any other and lower
 *   nothing.
 * - **The time between frames**, where it does not. Then a higher scale can
 *   only be tried: after a long calm stretch the scale steps up; if frames
 *   then run long it steps back within a few frames and waits twice as long
 *   before the next try.
 */

export interface ScaleControllerOptions {
  /** The frame time to hold, in milliseconds. */
  readonly targetMs: number;
  /** The scales to choose from, highest first. */
  readonly steps?: readonly number[];
}

/** What is known about the frame that just ended, besides how long it took to come. */
export interface FrameLoad {
  /** The GPU's time for a recent frame at the current scale, in milliseconds; `null` or absent if it is not measured. */
  readonly gpuMs?: number | null;
  /**
   * Time the frame spent in the page's own frame callback, in milliseconds.
   * A frame that came late because its callback ran long (terrain or trees
   * being built) says nothing about the scale.
   */
  readonly cpuMs?: number;
}

export interface ScaleController {
  /** The scale in use, from the list of steps. */
  readonly scale: number;
  /**
   * Feeds the time from one frame to the next, and what is known about the frame.
   *
   * @returns the scale to draw the next frame with.
   */
  sample(frameMs: number, load?: FrameLoad): number;
  /** Back to the highest scale, forgetting what was measured. */
  reset(): void;
}

export const DEFAULT_SCALE_STEPS: readonly number[] = [1, 0.85, 0.7, 0.6, 0.5];

/** Frames judged together: a third of a second at 60 frames per second. */
export const SCALE_WINDOW = 20;
/** A frame this much over the target counts as long. */
const LONG_FACTOR = 1.25;
/**
 * Where only the time between frames is known: a window with more than
 * `DROP_SHARE` of long frames drops the scale at once, and so do two
 * windows in a row with more than `HITCH_SHARE`. A scale that is too high
 * makes every other frame long or more; a turn being drawn or a busy page
 * makes a few frames long, now and then.
 */
const DROP_SHARE = 0.5;
const HITCH_SHARE = 0.3;
/** Share of long frames in a window up to which the window counts as calm. */
const CALM_SHARE = 0.15;
/**
 * The budget is 60 frames per second in the mean, on a display of any
 * refresh rate. A display of 60 Hz hands frames over every 16.67 ms and no
 * faster, so the mean of frames that hold the budget there is the target
 * itself; frames whose mean is this much over the target are under 60 per
 * second, whatever the display, and cost a step. On a display above 60 Hz
 * that is a steady 17 ms or more, which no count of late frames would show.
 *
 * The mean is taken over the frames of the last `SLOW_WINDOWS` windows,
 * three seconds in all (longer than a turn being drawn or a view coming
 * in), that did not come a whole refresh of 60 Hz late: a settled state,
 * not a passing one, not a frame dropped now and then, and not the jitter
 * of single frames around the target. Only where the GPU's queue is full
 * (its clock shows frames waiting many times their own length) do the late
 * frames count too. A step given for it that does not help (the
 * frames were late for the page's reasons, not for their pixels) is the
 * last one given for it.
 */
export const SLOW_MEAN = 1.012;
export const SLOW_WINDOWS = 9;
/** A frame that took this many targets or more was dropped once at 60 Hz: it is not part of the settled mean. */
const DROPPED_FRAME = 1.9;
/**
 * A step given for a slow mean is worth another only if it gained this share of what it would gain if all
 * of a frame followed the pixels.
 */
const WORTH_A_STEP = 0.25;
/** A step that was in vain is forgotten after this many windows in a row within budget: ten seconds. */
const FORGET_FUTILE_WINDOWS = 30;
/** A single window whose middle half is this much over the target in the mean is slow at once, where only the time between frames is known. */
const UNCAPPED_SLOW = 1.04;
/**
 * A step up is taken only where the mean time between frames, as it would
 * be at the higher scale, stays under this share of the target: 16 ms, a
 * margin under the 16.67 of the budget.
 */
export const UP_MEAN = 0.96;
/**
 * A mean within this share of the target is a display of 60 Hz handing
 * frames over as fast as it can: it says nothing about what a higher scale
 * would cost. Any other mean below the budget is of a faster display, where
 * the time between frames is what the frames cost.
 */
const LOCK_BAND = 0.025;
/**
 * The GPU's time for a frame is believed up to this many times the mean time between frames. A GPU that is over
 * budget at 60 Hz reports up to twice that mean; one whose queue is full reports twenty times and more.
 */
const GPU_PLAUSIBLE = 5;
/** A callback counts as having run long for once when it took this many times what callbacks usually take. */
const BUSY_OVER_USUAL = 1.6;
const USUAL_BLEND = 0.02;
/** A full queue on the GPU is taken to last this many windows after its clock last showed it: ten seconds. */
const QUEUED_WINDOWS = 30;
/** A try upward, unlike a step by estimate, may go where the estimate from the time between frames is this much over. */
const TRY_SLACK = 1.15;
/** A frame whose own callback took this share of the target came late by the page's doing, not the GPU's. */
const BUSY_SHARE = 0.6;
/** Frames after which a step up that makes most frames long is given up, without waiting for the window. */
export const PROBE_FRAMES = 5;
/** Calm windows before the first probe upward: seven seconds at 60 frames per second. */
export const FIRST_HOLD = 21;
const MAX_HOLD = 336;
/** Frames ignored after a change of scale, while buffers are reallocated and the GPU's time is still of the old scale. */
export const SETTLE_FRAMES = 8;
/** Longer gaps are pauses (a hidden tab, a stall), not slow frames. */
const PAUSE_MS = 250;

/** The GPU's time is over budget above this share of the target: the frame would miss the display's refresh. */
export const GPU_OVER = 0.9;
/** A higher scale is taken when the GPU's time, as it would be there, stays below this share of the target. */
export const GPU_FITS = 0.82;
/** Windows in a row whose GPU time fits a higher scale before the step up: two thirds of a second. */
export const GPU_CALM_WINDOWS = 2;
/**
 * A step up that the GPU's time allowed and that is over budget within this
 * many windows was a misjudgement: the next one waits twice as many windows.
 */
export const GPU_CONFIRM_WINDOWS = 30;
/**
 * The GPU's time at another scale is remembered for this many windows (four
 * seconds): with the time at the current scale it tells how much of a frame
 * follows the pixels and how much does not. Not for longer, because the view
 * moves on and the two times would be of different pictures.
 */
export const GPU_MEMORY_WINDOWS = 12;
/**
 * Where nothing is remembered from another scale, the estimate takes the
 * whole frame to follow the pixels, which is too careful. A GPU that uses
 * less than this share of the target then gets the next step to try, after
 * as many calm windows as a probe by the time between frames needs.
 */
export const GPU_ROOM = 0.7;
const MAX_GPU_CALM_WINDOWS = 128;
/**
 * Windows in a row of mostly long frames, with the GPU reporting room to
 * spare and the page's callback short, after which the scale drops a step
 * all the same: something the GPU's clock does not show is in the way.
 */
export const STUCK_WINDOWS = 6;

/** The value below which `share` of the sorted values lie. */
function quantile(sorted: readonly number[], share: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] as number;
}

export function createScaleController(options: ScaleControllerOptions): ScaleController {
  const steps = options.steps ?? DEFAULT_SCALE_STEPS;
  if (steps.length === 0) throw new RangeError('createScaleController: no steps');
  const target = options.targetMs;
  const longMs = target * LONG_FACTOR;
  const slowMs = target * SLOW_MEAN;

  const window: number[] = [];
  const gpuWindow: number[] = [];

  let index = 0;
  let frames = 0;
  let long = 0;
  let settle = 0;
  let calmWindows = 0;
  /** Calm windows required before the next probe. */
  let hold = FIRST_HOLD;
  /** True from a step up until one calm window confirms it. */
  let probing = false;
  /** Whether the window before had more than `HITCH_SHARE` of long frames. */
  let hitched = false;
  /** Windows in a row in which the GPU's time would fit a higher scale. */
  let fitWindows = 0;
  /** Windows in a row of mostly long frames that the GPU's time does not explain. */
  let stuckWindows = 0;
  /** Windows that have to fit before a step up by the GPU's time, and windows since the last such step. */
  let fitHold = GPU_CALM_WINDOWS;
  let sinceUp = Infinity;
  /** The GPU's time in the last window judged at the current scale. */
  let lastGpu: number | null = null;
  /** The GPU's time at the scale that was in use before, and the windows since. */
  let other: { readonly index: number; readonly gpuMs: number; age: number } | null = null;
  /** The mean time between frames in the last window judged at the current scale, and at the scale before. */
  let lastMean: number | null = null;
  let otherMean: { readonly index: number; readonly meanMs: number; age: number } | null = null;
  /** Sum and count of the frames of the last windows at this scale that go into the settled mean, oldest first. */
  const recent: (readonly [sum: number, count: number, sumOfAll: number, countOfAll: number])[] = [];
  /**
   * The settled mean before the last step that was given for a slow mean, with what the step would gain if
   * all of a frame followed the pixels, until the step is judged; and whether such a step was in vain.
   */
  let slowStep: { readonly meanMs: number; readonly expected: number } | null = null;
  let futile = false;
  /** Windows in a row whose settled mean was within budget. */
  let withinBudget = 0;
  /** Sum and count of the current window's frames that go into the mean. */
  let meanSum = 0;
  let meanCount = 0;
  let plainSum = 0;
  /** What a frame's callback usually takes: a running mean. */
  let usualCpu = 0;
  /** Windows since the GPU's clock last showed frames waiting in its queue. */
  let sinceQueued = Infinity;
  /** Windows in a row with room on the GPU while the estimate says the next step does not fit. */
  let roomWindows = 0;
  /** Whether the last step up was a try and not the estimate's doing. */
  let triedUp = false;

  const scaleAt = (i: number): number => steps[i] as number;

  const change = (next: number): void => {
    if (lastGpu !== null) other = { index, gpuMs: lastGpu, age: 0 };
    lastGpu = null;
    if (lastMean !== null) otherMean = { index, meanMs: lastMean, age: 0 };
    lastMean = null;
    recent.length = 0;
    meanSum = 0;
    meanCount = 0;
    plainSum = 0;
    roomWindows = 0;
    index = next;
    frames = 0;
    long = 0;
    window.length = 0;
    gpuWindow.length = 0;
    calmWindows = 0;
    fitWindows = 0;
    stuckWindows = 0;
    settle = SETTLE_FRAMES;
  };

  /** Whether the time remembered from another scale can be used with the time at the current one. */
  const remembered = (): boolean => other !== null && other.index !== index && other.age <= GPU_MEMORY_WINDOWS;

  /**
   * The GPU's time at step `to`, from its time at the current step. A frame
   * costs a part that follows its pixels and a part that does not: with a
   * time remembered from another scale the two are told apart; without one
   * the whole frame is taken to follow the pixels.
   */
  const gpuAt = (gpuMs: number, to: number): number => {
    const here = scaleAt(index) ** 2;
    const there = scaleAt(to) ** 2;
    if (other !== null && remembered()) {
      const perPixel = (gpuMs - other.gpuMs) / (here - scaleAt(other.index) ** 2);
      const fixed = gpuMs - perPixel * here;
      // times that do not fit a frame of a fixed and a per-pixel part are of different views: not used
      if (perPixel >= 0 && fixed >= 0) return fixed + perPixel * there;
    }
    return (gpuMs * there) / here;
  };

  /** Whether a mean is that of a 60 Hz display handing frames over as fast as it can. */
  const locked = (meanMs: number): boolean => Math.abs(meanMs - target) <= target * LOCK_BAND;

  /**
   * Whether the time between frames allows step `to`, a higher one. On a
   * display faster than the frames come, that time is what a frame costs,
   * and it grows with the pixels: with the mean remembered from another
   * scale its fixed and per-pixel parts are told apart, without one the
   * whole of it is taken to follow the pixels. A mean locked to 60 Hz says
   * nothing and allows everything.
   *
   * @param slack how far over the mark the estimate may be.
   */
  const meanAllows = (meanMs: number | null, to: number, slack = 1): boolean => {
    if (meanMs === null || locked(meanMs)) return true;
    const here = scaleAt(index) ** 2;
    const there = scaleAt(to) ** 2;
    let estimate = (meanMs * there) / here;
    if (otherMean !== null && otherMean.index !== index && otherMean.age <= GPU_MEMORY_WINDOWS && !locked(otherMean.meanMs)) {
      const perPixel = (meanMs - otherMean.meanMs) / (here - scaleAt(otherMean.index) ** 2);
      const fixed = meanMs - perPixel * here;
      if (perPixel >= 0 && fixed >= 0) estimate = fixed + perPixel * there;
    }
    return estimate <= target * UP_MEAN * slack;
  };

  /**
   * One window with the GPU's time known.
   *
   * @param gpuMs the GPU's time in the middle of the window.
   * @param gpuLow its time in the better frames of the window: over budget means over budget throughout,
   *   not a passing burst (the GPU's span also stretches when the page is slow to hand its passes over).
   * @param meanMs the mean time between the frames the page did not hold up, or `null` if there were too few.
   * @param settledSlow whether the mean of the last second of such frames is over budget.
   */
  const judgeByGpu = (gpuMs: number, gpuLow: number, share: number, meanMs: number | null, settledSlow: boolean): void => {
    lastGpu = gpuMs;
    if (other !== null) other.age++;
    if (gpuLow > target * GPU_OVER) {
      // a step up that did not hold: the estimate was too kind, or the try failed; the next one is asked for longer
      if (sinceUp < GPU_CONFIRM_WINDOWS) {
        if (triedUp) hold = Math.min(hold * 4, MAX_HOLD);
        else fitHold = Math.min(fitHold * 2, MAX_GPU_CALM_WINDOWS);
      }
      sinceUp = Infinity;
      // straight to the highest step that is within budget by the window's better frames, and at least one
      // step down: the first frames of a new view also carry work that does not come again
      let next = index + 1;
      while (next < steps.length - 1 && gpuAt(gpuLow, next) > target * GPU_OVER) next++;
      probing = false;
      if (index < steps.length - 1) change(Math.min(next, steps.length - 1));
      return;
    }
    if (share > 0.5) {
      // long frames the GPU's time does not explain: the page was busy, or something outside its view is
      stuckWindows++;
      fitWindows = 0;
      if (stuckWindows >= STUCK_WINDOWS && index < steps.length - 1) {
        hold = Math.min(hold * 2, MAX_HOLD);
        change(index + 1);
        // the way back up is earned like a probe's: by a long calm stretch
        calmWindows = -hold;
      }
      return;
    }
    stuckWindows = 0;
    if (settledSlow) {
      // under 60 frames per second in the mean though the GPU's own time is within budget: its span does not
      // hold all a frame costs (the page's share, the compositor's), and on a display above 60 Hz no frame
      // has to come a whole refresh late for the rate to be short
      if (index < steps.length - 1) {
        if (sinceUp < GPU_CONFIRM_WINDOWS) {
          if (triedUp) hold = Math.min(hold * 4, MAX_HOLD);
          else fitHold = Math.min(fitHold * 2, MAX_GPU_CALM_WINDOWS);
        }
        sinceUp = Infinity;
        change(index + 1);
      }
      return;
    }
    sinceUp++;
    if (sinceUp === GPU_CONFIRM_WINDOWS) {
      if (triedUp) hold = FIRST_HOLD;
      else fitHold = GPU_CALM_WINDOWS;
    }
    if (index === 0) return;
    if (calmWindows < 0) {
      // after a drop the GPU did not explain, calm windows are counted before its time is trusted again
      if (share <= CALM_SHARE) calmWindows++;
      return;
    }
    if (gpuAt(gpuMs, index - 1) <= target * GPU_FITS && meanAllows(meanMs, index - 1)) {
      fitWindows++;
      if (fitWindows >= fitHold) {
        let next = index - 1;
        while (next > 0 && gpuAt(gpuMs, next - 1) <= target * GPU_FITS && meanAllows(meanMs, next - 1)) next--;
        change(next);
        sinceUp = 0;
        triedUp = false;
      }
    } else {
      fitWindows = 0;
      // the estimate says no, on one scale's evidence alone, and the GPU has plenty of room: try the next step, rarely
      if (!remembered() && gpuMs <= target * GPU_ROOM && share <= CALM_SHARE && meanAllows(meanMs, index - 1, TRY_SLACK)) {
        roomWindows++;
        if (roomWindows >= hold) {
          change(index - 1);
          sinceUp = 0;
          triedUp = true;
        }
      } else {
        roomWindows = 0;
      }
    }
  };

  /** One window with only the time between frames known. */
  /**
   * @param slow whether the settled mean is over budget, or, where frames are not held to a display's refresh, the window's.
   */
  const judgeByInterval = (share: number, slow: boolean, meanMs: number | null): void => {
    if (share > DROP_SHARE || slow || (share > HITCH_SHARE && (hitched || probing))) {
      if (probing) hold = Math.min(hold * 2, MAX_HOLD);
      probing = false;
      hitched = false;
      if (index < steps.length - 1) change(index + 1);
      else calmWindows = 0;
    } else if (share > HITCH_SHARE) {
      // one such window may be a passing hitch: the next one decides
      hitched = true;
      calmWindows = 0;
    } else if (share <= CALM_SHARE) {
      hitched = false;
      if (probing) {
        // the higher scale holds: the next probe may come as soon as the first did
        probing = false;
        hold = FIRST_HOLD;
      }
      calmWindows++;
      // no probe into a scale the time between frames already rules out
      if (index > 0 && calmWindows >= hold && meanAllows(meanMs, index - 1, TRY_SLACK)) {
        change(index - 1);
        probing = true;
      }
    } else {
      // neither calm nor bad: the count of calm windows waits
      hitched = false;
    }
  };

  return {
    get scale() {
      return scaleAt(index);
    },
    sample(frameMs, load = {}) {
      if (!(frameMs > 0) || frameMs > PAUSE_MS) return scaleAt(index);
      if (settle > 0) {
        settle--;
        return scaleAt(index);
      }
      const gpuMs = load.gpuMs ?? null;
      const timed = gpuMs !== null && gpuMs > 0;
      // a frame held up by the page's own work is no evidence against the scale. That is a callback that ran
      // long for once: where every callback runs long, drawing itself takes that time (a browser that waits
      // for the GPU inside the call), and that is the cost of a frame
      const cpuMs = load.cpuMs ?? 0;
      const busy = cpuMs > target * BUSY_SHARE && cpuMs > usualCpu * BUSY_OVER_USUAL;
      usualCpu += (cpuMs - usualCpu) * USUAL_BLEND;
      frames++;
      if (timed) gpuWindow.push(gpuMs);
      plainSum += frameMs;
      if (!busy && frameMs <= target * DROPPED_FRAME) {
        meanSum += frameMs;
        meanCount++;
      }
      if (!busy) {
        window.push(frameMs);
        if (frameMs > longMs) long++;
      }
      // a step up that does not hold shows at once: do not stutter through a whole window
      const failedProbe = probing && !timed && frames >= PROBE_FRAMES && long / frames > 0.5;
      if (frames < SCALE_WINDOW && !failedProbe) return scaleAt(index);

      if (!timed && window.length * 2 < frames) {
        // nearly every frame was held up by the page: the window says nothing either way
        frames = 0;
        long = 0;
        window.length = 0;
        gpuWindow.length = 0;
        return scaleAt(index);
      }
      const share = long / Math.max(window.length, 1);
      // the frames that did not come a whole 60 Hz refresh late (a frame dropped now and then is a hitch, which
      // the count of long frames sees); too few say nothing
      const sum = meanSum;
      const count = meanCount;
      const plain = plainSum;
      meanSum = 0;
      meanCount = 0;
      plainSum = 0;
      const meanMs = count >= 4 && count * 2 >= frames ? sum / count : null;
      if (meanMs === null) recent.length = 0;
      else {
        recent.push([sum, count, plain, frames]);
        if (recent.length > SLOW_WINDOWS) recent.shift();
      }
      let settledSum = 0;
      let settledCount = 0;
      let allSum = 0;
      let allCount = 0;
      for (const [s, c, a, n] of recent) {
        settledSum += s;
        settledCount += c;
        allSum += a;
        allCount += n;
      }
      const settled = recent.length === SLOW_WINDOWS;
      // the GPU's time counts when most of the window has it
      const timedWindow = gpuWindow.length * 2 >= frames;
      gpuWindow.sort((p, q) => p - q);
      const gpu = timedWindow ? quantile(gpuWindow, 0.5) : null;
      const gpuLow = timedWindow ? quantile(gpuWindow, 0.25) : 0;
      // a GPU that reports far more time per frame than passes between frames is reporting how long frames wait
      // in its queue, not what they cost: it has more to do than it can, and its time is not used as a cost
      const queuedNow = gpu !== null && meanMs !== null && gpu > meanMs * GPU_PLAUSIBLE;
      // with its queue full the GPU's answers also come late and seldom: the state is taken to last a while
      sinceQueued = queuedNow ? 0 : sinceQueued + 1;
      const queued = sinceQueued <= QUEUED_WINDOWS;
      // with the GPU's queue full, late frames are its doing and count: the mean of all frames; otherwise of
      // the frames that were not dropped
      const settledMean = !settled ? null : queued ? allSum / allCount : settledSum / settledCount;
      const overBudget = settledMean !== null && settledMean > slowMs;
      if (settledMean !== null) {
        if (slowStep !== null) {
          // a step given for a slow mean that gained little of what the pixels it saved would have gained was
          // not about the pixels (a turn being drawn, a busy page): no further one for that reason
          futile = slowStep.meanMs - settledMean < slowStep.expected * WORTH_A_STEP;
          slowStep = null;
          withinBudget = 0;
        }
        // until the mean has been within budget for a good while by itself
        withinBudget = overBudget ? 0 : withinBudget + 1;
        if (withinBudget >= FORGET_FUTILE_WINDOWS) futile = false;
      }
      const settledSlow = settledMean !== null && overBudget && (queued || !futile);
      if (settledSlow && index < steps.length - 1) {
        slowStep = { meanMs: settledMean, expected: settledMean * (1 - (scaleAt(index + 1) / scaleAt(index)) ** 2) };
      }
      // without a display's refresh to wait for, frames all run a little long: the middle half of one window shows it
      window.sort((p, q) => p - q);
      const quarter = Math.floor(window.length / 4);
      let middle = 0;
      for (let i = quarter; i < window.length - quarter; i++) middle += window[i] as number;
      const slow = settledSlow || (window.length >= 4 && middle / (window.length - 2 * quarter) > target * UNCAPPED_SLOW);
      frames = 0;
      long = 0;
      window.length = 0;
      gpuWindow.length = 0;
      if (otherMean !== null) otherMean.age++;
      lastMean = meanMs;
      if (gpu !== null && !queuedNow) judgeByGpu(gpu, gpuLow, share, meanMs, settledSlow);
      else judgeByInterval(share, slow, meanMs);
      return scaleAt(index);
    },
    reset() {
      change(0);
      settle = 0;
      hold = FIRST_HOLD;
      probing = false;
      hitched = false;
      fitHold = GPU_CALM_WINDOWS;
      sinceUp = Infinity;
      lastGpu = null;
      other = null;
      lastMean = null;
      otherMean = null;
      slowStep = null;
      futile = false;
      withinBudget = 0;
      sinceQueued = Infinity;
      triedUp = false;
    },
  };
}

/** What a quality tier fixes. `auto` adapts the scale; the others hold it. */
export interface QualitySettings {
  /** Upper bound of the device pixel ratio used. */
  readonly maxPixelRatio: number;
  /** Fixed render scale, or `null` for the adaptive one. */
  readonly scale: number | null;
  /** Target size of a terrain triangle edge, as a fraction of the view height. */
  readonly edgeFraction: number;
}

export const QUALITY_TIERS = ['low', 'medium', 'high', 'auto'] as const;
export type Quality = (typeof QUALITY_TIERS)[number];

export const QUALITY_SETTINGS: Readonly<Record<Quality, QualitySettings>> = {
  low: { maxPixelRatio: 1, scale: 0.85, edgeFraction: 0.028 },
  medium: { maxPixelRatio: 1.5, scale: 1, edgeFraction: 0.02 },
  high: { maxPixelRatio: 2, scale: 1, edgeFraction: 0.013 },
  auto: { maxPixelRatio: 2, scale: null, edgeFraction: 0.018 },
};

/**
 * The pixel ratio to render with.
 *
 * @param devicePixelRatio of the display.
 * @param scale the render scale, 1 for full resolution.
 */
export function renderPixelRatio(devicePixelRatio: number, settings: QualitySettings, scale: number): number {
  return Math.min(Math.max(devicePixelRatio, 0.5), settings.maxPixelRatio) * scale;
}
