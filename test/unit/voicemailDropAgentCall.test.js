// A cloud message without cloud detection on a RingEX call: the app waits for
// the greeting to end on the call, then transfers to the announcement
// extension. The rep may start another call meanwhile.

jest.mock('../../src/app/services/VoicemailDropAgentCall/i18n', () => ({
  __esModule: true,
  default: {},
  t: (key) => key,
}));

import { VoicemailDropAgentCall } from '../../src/app/services/VoicemailDropAgentCall/VoicemailDropAgentCall';
import { voicemailDropStatus } from '../../src/app/services/WebphoneV2/voicemailDropStatus';

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function create({ started = true } = {}) {
  let report;
  const webphone = {
    sessions: [{ id: 'wp-1' }],
    onVoicemailDropStatusChanged: jest.fn((handler) => {
      report = handler;
    }),
    detectGreetingEnd: jest.fn(async () => started),
    cancelVoicemailDrop: jest.fn(async () => true),
    resumeFromVoicemailDrop: jest.fn(async () => {}),
    hangup: jest.fn(async () => {}),
    transfer: jest.fn(async () => {}),
  };
  const toast = { danger: jest.fn(), success: jest.fn() };
  const drop = new VoicemailDropAgentCall(webphone, toast);
  drop.logger ??= { warn: jest.fn() };
  return { drop, webphone, toast, report: (...args) => report(...args) };
}

describe('VoicemailDropAgentCall', () => {
  test('CM10: transfers only once the greeting has ended', async () => {
    const { drop, webphone, toast, report } = create();
    await expect(drop.start('wp-1', '9001')).resolves.toBe(true);
    expect(webphone.detectGreetingEnd).toHaveBeenCalledWith('wp-1', { releaseAgent: true });
    report('wp-1', voicemailDropStatus.waitingForGreetingEnd);
    expect(drop.isWaiting('wp-1')).toBe(true);
    expect(webphone.transfer).not.toHaveBeenCalled();

    report('wp-1', voicemailDropStatus.greetingEnded);
    expect(drop.isWaiting('wp-1')).toBe(false);
    await flush();

    expect(webphone.transfer).toHaveBeenCalledTimes(1);
    expect(webphone.transfer).toHaveBeenCalledWith('9001', 'wp-1');
    expect(toast.success).toHaveBeenCalledWith({ message: 'messageDelivering' });
  });

  test('VF4: without a greeting end the rep keeps the call and is told', async () => {
    const { drop, webphone, toast, report } = create();
    await drop.start('wp-1', '9001');
    report('wp-1', voicemailDropStatus.greetingDetectionFailed);

    expect(webphone.transfer).not.toHaveBeenCalled();
    expect(webphone.resumeFromVoicemailDrop).toHaveBeenCalledWith('wp-1');
    expect(toast.danger).toHaveBeenCalledWith({ message: 'greetingNotDetected' });
    expect(drop.isWaiting('wp-1')).toBe(false);
  });

  test('says nothing when the call ended during the wait', async () => {
    const { drop, webphone, toast, report } = create();
    await drop.start('wp-1', '9001');
    webphone.sessions = [];
    report('wp-1', voicemailDropStatus.greetingDetectionFailed);
    expect(toast.danger).not.toHaveBeenCalled();
    expect(drop.waitingSessionIds).toEqual([]);
  });

  test('taking over stops the wait, and only a wait', async () => {
    const { drop, webphone, toast, report } = create();
    await expect(drop.takeOver('wp-1')).resolves.toBe(false);
    await drop.start('wp-1', '9001');
    await expect(drop.takeOver('wp-1')).resolves.toBe(true);
    expect(webphone.cancelVoicemailDrop).toHaveBeenCalledTimes(1);

    report('wp-1', voicemailDropStatus.cancelled);
    expect(webphone.resumeFromVoicemailDrop).toHaveBeenCalledWith('wp-1');
    expect(toast.danger).not.toHaveBeenCalled();
    // The call is free for another drop.
    await expect(drop.start('wp-1', '9001')).resolves.toBe(true);
  });

  test('a refused transfer gives the microphone and the call back', async () => {
    const { drop, webphone, toast, report } = create();
    webphone.transfer.mockRejectedValue(new Error('refused'));
    await drop.start('wp-1', '9001');
    report('wp-1', voicemailDropStatus.greetingEnded);
    await flush();
    expect(webphone.resumeFromVoicemailDrop).toHaveBeenCalledWith('wp-1');
    expect(toast.danger).toHaveBeenCalledWith({ message: 'transferFailed' });
  });

  describe('with the rep on another call', () => {
    const other = { id: 'wp-2', direction: 'Outbound', isOnHold: false };

    test.each([
      ['no greeting end is found', async ({ report }) => {
        report('wp-1', voicemailDropStatus.greetingDetectionFailed);
      }, 'greetingNotDetectedCallEnded'],
      ['the transfer is refused', async ({ webphone, report }) => {
        webphone.transfer.mockRejectedValue(new Error('refused'));
        report('wp-1', voicemailDropStatus.greetingEnded);
      }, 'transferFailedCallEnded'],
    ])('ends the call when %s, with its microphone still off', async (_name, fail, message) => {
      const context = create();
      const { drop, webphone, toast } = context;
      await drop.start('wp-1', '9001');
      webphone.sessions.push(other);
      await fail(context);
      await flush();
      expect(webphone.hangup).toHaveBeenCalledWith('wp-1');
      expect(webphone.resumeFromVoicemailDrop).not.toHaveBeenCalled();
      expect(toast.danger).toHaveBeenCalledWith({ message });
    });

    test('taking over gives the call back all the same', async () => {
      const { drop, webphone, report } = create();
      await drop.start('wp-1', '9001');
      webphone.sessions.push(other);
      report('wp-1', voicemailDropStatus.cancelled);
      expect(webphone.resumeFromVoicemailDrop).toHaveBeenCalledWith('wp-1');
      expect(webphone.hangup).not.toHaveBeenCalled();
    });

    test.each([
      ['held', { isOnHold: true }],
      ['ringing in', { direction: 'Inbound', callStatus: 'webphone-session-connecting' }],
      ['waiting for its own drop', { voicemailDropStatus: voicemailDropStatus.waitingForGreetingEnd }],
    ])('a call that is %s does not count', async (_name, overrides) => {
      const { drop, webphone, report } = create();
      await drop.start('wp-1', '9001');
      webphone.sessions.push({ ...other, ...overrides });
      report('wp-1', voicemailDropStatus.greetingDetectionFailed);
      expect(webphone.hangup).not.toHaveBeenCalled();
      expect(webphone.resumeFromVoicemailDrop).toHaveBeenCalledWith('wp-1');
    });
  });

  test('refuses a second drop on the call, and forgets one that did not start', async () => {
    const running = create();
    await running.drop.start('wp-1', '9001');
    await expect(running.drop.start('wp-1', '9002')).resolves.toBe(false);

    const failed = create({ started: false });
    await expect(failed.drop.start('wp-1', '9001')).resolves.toBe(false);
    expect(failed.drop.waitingSessionIds).toEqual([]);
  });

  test('ignores drops it did not start', async () => {
    const { webphone, report } = create();
    report('wp-1', voicemailDropStatus.greetingEnded);
    report('wp-1', voicemailDropStatus.greetingDetectionFailed);
    await flush();
    expect(webphone.transfer).not.toHaveBeenCalled();
    expect(webphone.resumeFromVoicemailDrop).not.toHaveBeenCalled();
  });
});
