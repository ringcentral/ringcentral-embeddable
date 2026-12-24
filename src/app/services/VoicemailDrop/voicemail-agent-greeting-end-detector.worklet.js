// Greeting-end detector for messages of the Voicemail Drop Agent service, when
// Embeddable hears the call itself (RingCX calls).
//
// A port of `packages/detector` in the voicemail-agent-service repository: the
// service requires the same rules on both sides (voicemail drop spec, VF2).
// Change them there first, then here. Local messages keep their own detector.
//
// Globals in AudioWorkletGlobalScope: sampleRate, registerProcessor.

const DETECTOR_RATE_HZ = 8000;
const FRAME_DURATION_MS = 20;
const FRAME_SIZE = (DETECTOR_RATE_HZ * FRAME_DURATION_MS) / 1000;

const DEFAULT_CONFIG = {
  // A beep is one steady frequency anywhere in this range.
  minBeepHz: 400,
  maxBeepHz: 2400,
  minBeepMs: 120,
  maxBeepMs: 5000,
  beepDriftHz: 25,
  // Sound this short after a beep belongs to it: its decay, or a click.
  beepTailMs: 60,
  postBeepSilenceMs: 1000,
  noBeepSilenceMs: 4000,
  // The highest level that can be silence; lower on a quiet call.
  silenceDbfs: -40,
  quietestSilenceDbfs: -55,
  // Share of a frame's energy at one frequency that makes it a tone.
  toneEnergyRatio: 0.7,
};

const BELOW_PEAK_DB = 20;
const ABOVE_FLOOR_DB = 8;
const FLOOR_WINDOW_FRAMES = 2000 / FRAME_DURATION_MS;
const TONE_STEP_HZ = 20;

function levelDbfs(frame) {
  let sum = 0;
  for (const sample of frame) sum += sample * sample;
  const rms = Math.sqrt(sum / frame.length);
  return rms === 0 ? -Infinity : 20 * Math.log10(rms);
}

function goertzelPower(frame, frequencyHz) {
  const coefficient =
    2 * Math.cos((2 * Math.PI * frequencyHz) / DETECTOR_RATE_HZ);
  let previous = 0;
  let beforePrevious = 0;
  for (const sample of frame) {
    const current = sample + coefficient * previous - beforePrevious;
    beforePrevious = previous;
    previous = current;
  }
  return (
    previous * previous +
    beforePrevious * beforePrevious -
    coefficient * previous * beforePrevious
  );
}

/**
 * Takes 20 ms frames at 8 kHz, samples from -1 to 1, and decides once: after a
 * beep and then silence, or after long silence with no beep.
 */
class GreetingEndDetector {
  constructor(config) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.state = { name: 'Listening', silenceMs: 0 };
    this.elapsedMs = 0;
    this.peakDbfs = -Infinity;
    this.recent = [];
  }

  push(frame) {
    if (this.state.name === 'Decided') return undefined;
    this.elapsedMs += FRAME_DURATION_MS;
    const level = levelDbfs(frame);
    const silent = level < this._silenceThreshold(level);
    const tone = silent ? undefined : this._toneOf(frame);
    // A beep is often far louder than the voice; only other sound says how
    // loud the greeting is.
    if (tone === undefined) this.peakDbfs = Math.max(this.peakDbfs, level);
    this.state = this._next(this.state, silent, tone);
    return this.state.name === 'Decided' ? this.state.decision : undefined;
  }

  _silenceThreshold(level) {
    this.recent.push(level);
    if (this.recent.length > FLOOR_WINDOW_FRAMES) this.recent.shift();
    const { silenceDbfs, quietestSilenceDbfs } = this.config;
    const relative = Math.max(
      Math.max(this.peakDbfs, level) - BELOW_PEAK_DB,
      Math.min(...this.recent) + ABOVE_FLOOR_DB,
      quietestSilenceDbfs,
    );
    return Math.min(relative, silenceDbfs);
  }

  _next(state, silent, tone) {
    const frame = FRAME_DURATION_MS;
    const {
      minBeepMs,
      maxBeepMs,
      beepTailMs,
      postBeepSilenceMs,
      noBeepSilenceMs,
    } = this.config;
    switch (state.name) {
      case 'Listening': {
        if (silent) {
          const silenceMs = state.silenceMs + frame;
          return silenceMs >= noBeepSilenceMs
            ? {
                name: 'Decided',
                decision: { reason: 'Silence', atMs: this.elapsedMs },
              }
            : { name: 'Listening', silenceMs };
        }
        return tone === undefined
          ? { name: 'Listening', silenceMs: 0 }
          : { name: 'ToneCandidate', frequencyHz: tone, toneMs: frame };
      }
      case 'ToneCandidate': {
        if (this._sameTone(tone, state.frequencyHz)) {
          const toneMs = state.toneMs + frame;
          // Too long for a beep: a held note, hold music, or a dial tone.
          return toneMs > maxBeepMs
            ? { name: 'LongTone', frequencyHz: state.frequencyHz }
            : { ...state, toneMs };
        }
        if (state.toneMs < minBeepMs) {
          return this._next({ name: 'Listening', silenceMs: 0 }, silent, tone);
        }
        return this._next(
          { ...state, name: 'AfterTone', silenceMs: 0, soundMs: 0 },
          silent,
          tone,
        );
      }
      case 'LongTone':
        return this._sameTone(tone, state.frequencyHz)
          ? state
          : this._next({ name: 'Listening', silenceMs: 0 }, silent, tone);
      case 'AfterTone': {
        const { frequencyHz, toneMs } = state;
        if (!silent) {
          const soundMs = state.soundMs + frame;
          if (soundMs <= beepTailMs) {
            return { ...state, silenceMs: state.silenceMs + frame, soundMs };
          }
          // Sound resumed: the tone was part of the greeting. A second tone
          // may be the beep, and counts from its start.
          return tone === undefined
            ? { name: 'Listening', silenceMs: 0 }
            : { name: 'ToneCandidate', frequencyHz: tone, toneMs: soundMs };
        }
        const silenceMs = state.silenceMs + frame;
        return silenceMs >= postBeepSilenceMs
          ? {
              name: 'Decided',
              decision: {
                reason: 'Beep',
                atMs: this.elapsedMs,
                beep: { frequencyHz, durationMs: toneMs },
              },
            }
          : { ...state, silenceMs, soundMs: 0 };
      }
      default:
        return state;
    }
  }

  _sameTone(tone, frequencyHz) {
    return (
      tone !== undefined &&
      Math.abs(tone - frequencyHz) <= this.config.beepDriftHz
    );
  }

  _toneOf(frame) {
    let energy = 0;
    for (const sample of frame) energy += sample * sample;
    if (energy === 0) return undefined;
    // Near 1 for a pure tone at that frequency, near 0 for anything else.
    const share = (frequencyHz) =>
      (2 * goertzelPower(frame, frequencyHz)) / (frame.length * energy);
    const { minBeepHz, maxBeepHz, toneEnergyRatio } = this.config;
    let best = minBeepHz;
    let bestShare = 0;
    const consider = (frequencyHz) => {
      const value = share(frequencyHz);
      if (value > bestShare) {
        bestShare = value;
        best = frequencyHz;
      }
    };
    for (let hz = minBeepHz; hz <= maxBeepHz; hz += TONE_STEP_HZ) consider(hz);
    const coarse = best;
    for (const offset of [-10, -5, 5, 10]) consider(coarse + offset);
    return bestShare >= toneEnergyRatio ? best : undefined;
  }
}

/**
 * Averages the browser's samples down to 8 kHz frames. Telephone audio holds
 * nothing above 4 kHz, so an average is filter enough.
 */
class FrameSource {
  constructor(inputRate) {
    this.step = DETECTOR_RATE_HZ / inputRate;
    this.phase = 0;
    this.sum = 0;
    this.count = 0;
    this.frame = new Float32Array(FRAME_SIZE);
    this.filled = 0;
  }

  push(samples, onFrame) {
    for (const sample of samples) {
      this.sum += sample;
      this.count += 1;
      this.phase += this.step;
      // The tolerance absorbs rounding, so 48 kHz gives exactly 1 in 6.
      if (this.phase >= 1 - 1e-9) {
        this.phase -= 1;
        this.frame[this.filled] = this.sum / this.count;
        this.filled += 1;
        this.sum = 0;
        this.count = 0;
        if (this.filled === FRAME_SIZE) {
          this.filled = 0;
          onFrame(this.frame);
        }
      }
    }
  }
}

// @ts-ignore
class VoicemailAgentGreetingEndDetector extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const { noBeepSilenceMs } = options?.processorOptions || {};
    this.detector = new GreetingEndDetector(
      noBeepSilenceMs ? { noBeepSilenceMs } : {},
    );
    // @ts-ignore
    this.source = new FrameSource(sampleRate);
  }

  process(inputs) {
    const input = inputs[0][0];
    if (!input) return true;
    this.source.push(input, (frame) => {
      const decision = this.detector.push(frame);
      if (!decision) return;
      // Numbers only, never audio.
      console.log('Voicemail agent greeting end', JSON.stringify(decision));
      // @ts-ignore
      this.port.postMessage('greeting-ended');
    });
    return true;
  }
}

try {
  // @ts-ignore
  registerProcessor(
    'voicemail-agent-greeting-end-detector',
    VoicemailAgentGreetingEndDetector,
  );
} catch (error) {
  console.error(
    'Failed to register VoicemailAgentGreetingEndDetector processor:',
    error,
  );
}
