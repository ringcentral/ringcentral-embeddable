// The detector of cloud drops on RingCX calls is a port of `packages/detector`
// in the voicemail-agent-service repository; the cases mirror its tests, at
// the rates a browser gives. Synthetic signals only.
import fs from 'fs';
import path from 'path';

const SOURCE = fs.readFileSync(
  path.resolve(
    __dirname,
    '../../src/app/services/VoicemailDrop/voicemail-agent-greeting-end-detector.worklet.js',
  ),
  'utf8',
);
const RENDER_QUANTUM = 128;

/** Runs the worklet file with the globals of AudioWorkletGlobalScope. */
function loadProcessor(sampleRate) {
  const processors = {};
  class AudioWorkletProcessor {
    constructor() {
      this.port = { postMessage: jest.fn() };
    }
  }
  // eslint-disable-next-line no-new-func
  new Function('AudioWorkletProcessor', 'registerProcessor', 'sampleRate', SOURCE)(
    AudioWorkletProcessor,
    (name, processor) => {
      processors[name] = processor;
    },
    sampleRate,
  );
  return processors['voicemail-agent-greeting-end-detector'];
}

function random(seed) {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648 - 0.5;
  };
}

const silence = () => 0;
const tone =
  (hz, amplitude = 0.25) =>
  (t) =>
    amplitude * Math.sin(2 * Math.PI * hz * t);
const speech = (gain = 1) => {
  const next = random(11);
  return (t) => {
    const pitch = 140 + 40 * Math.sin(2 * Math.PI * 3 * t);
    let value = 0;
    for (let harmonic = 1; harmonic <= 8; harmonic += 1) {
      value += (0.09 / harmonic) * Math.sin(2 * Math.PI * pitch * harmonic * t);
    }
    return gain * (value + 0.024 * next());
  };
};

/** Plays the parts and returns when each message was posted, in ms. */
function play(parts, { sampleRate = 48000, processorOptions } = {}) {
  const Processor = loadProcessor(sampleRate);
  const processor = new Processor({ processorOptions });
  const posted = [];
  let played = 0;
  processor.port.postMessage.mockImplementation((message) =>
    posted.push([message, (played * 1000) / sampleRate]),
  );
  const samples = [];
  parts.forEach(([segment, ms]) => {
    const count = Math.round((ms * sampleRate) / 1000);
    for (let i = 0; i < count; i += 1) {
      samples.push(segment(samples.length / sampleRate));
    }
  });
  while (played < samples.length) {
    const block = Float32Array.from(
      samples.slice(played, played + RENDER_QUANTUM),
    );
    played += block.length;
    processor.process([[block]]);
  }
  return posted;
}

function expectOnceNear(posted, ms) {
  expect(posted).toHaveLength(1);
  expect(posted[0][0]).toBe('greeting-ended');
  // One detector frame, and one block of audio.
  expect(Math.abs(posted[0][1] - ms)).toBeLessThanOrEqual(30);
}

describe('voicemail agent greeting-end detector', () => {
  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test.each([48000, 44100, 16000])(
    'decides one second after the beep at %i Hz',
    (sampleRate) => {
      expectOnceNear(
        play([[speech(), 3000], [tone(1000), 400], [silence, 3000]], { sampleRate }),
        4400,
      );
      expect(JSON.parse(console.log.mock.calls[0][1])).toMatchObject({ reason: 'Beep' });
    },
  );

  test.each([440, 620, 850, 1115, 1400, 2000])('recognises a beep at %i Hz', (hz) => {
    expectOnceNear(play([[speech(), 1000], [tone(hz), 300], [silence, 2000]]), 2300);
  });

  test('finds a beep wherever it starts within a frame', () => {
    [0, 3, 7, 11, 16, 19].forEach((offset) => {
      expectOnceNear(
        play([[speech(), 1000 + offset], [tone(1000), 307], [silence, 2000]]),
        2307 + offset,
      );
    });
  });

  test('takes long silence for the end when there is no beep', () => {
    expectOnceNear(play([[speech(), 2000], [silence, 6000]]), 6000);
  });

  test("uses the no-beep wait it is given", () => {
    const parts = [[speech(), 2000], [silence, 9000]];
    expectOnceNear(play(parts, { processorOptions: { noBeepSilenceMs: 8000 } }), 10000);
  });

  test('does not take a pause, or a tone inside the greeting, for the end', () => {
    expect(
      play([
        [speech(), 1500],
        [silence, 1500],
        [tone(1000), 300],
        [silence, 200],
        [speech(), 2000],
      ]),
    ).toEqual([]);
  });

  test('waits for the beep of a quiet greeting', () => {
    const words = Array.from({ length: 15 }, () => [
      [speech(0.05), 300],
      [silence, 100],
    ]).flat();
    expectOnceNear(play([...words, [tone(1000), 300], [silence, 2000]]), 7300);
  });

  test('waits while the call has no audio input yet', () => {
    const Processor = loadProcessor(48000);
    const processor = new Processor();
    expect(processor.process([[]])).toBe(true);
    expect(processor.port.postMessage).not.toHaveBeenCalled();
  });
});
