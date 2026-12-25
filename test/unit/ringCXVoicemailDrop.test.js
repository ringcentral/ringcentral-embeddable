// A CX voicemail drop plays the message on the hidden RingEX webphone session
// that carries the CX audio (the offhook session). CxVoicemailDrop follows the
// drop: it hangs up the CX call once the message ends and puts the voice
// channel back when the CX call ends, so the next CX call has working audio.
// A cloud message from the Voicemail Drop Agent service plays nothing here: once
// the greeting ends, the CX call is cold-transferred to the RingEX announcement
// extension that plays the message.

jest.mock('../../src/ringcx/services/CxActiveCallControl', () => ({
  CxActiveCallControl: class CxActiveCallControl {},
}));
jest.mock('../../src/ringcx/services/CxCallDisposition', () => ({
  CxCallDisposition: class CxCallDisposition {},
}));
jest.mock('../../src/ringcx/services/CxClient', () => ({
  CxClient: class CxClient {},
}));
jest.mock('../../src/ringcx/services/CxPresence', () => ({
  CxPresence: class CxPresence {},
}));
jest.mock('../../src/app/views/RoutedSideWidgetView', () => ({
  RoutedSideWidgetView: class RoutedSideWidgetView {},
}));
jest.mock('../../src/ringcx/services/CxVoicemailDrop/i18n', () => ({
  __esModule: true,
  default: {},
  t: (key) => key,
}));

import { voicemailDropStatus } from '../../src/app/services/WebphoneV2/voicemailDropStatus';
import { cxPath } from '../../src/ringcx/routes';
import { CxVoicemailDrop } from '../../src/ringcx/services/CxVoicemailDrop/CxVoicemailDrop';

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

const OFFHOOK_SESSION_ID = 'offhook-session';
const CX_CALL_ID = 'uii-1$session-1';
const MESSAGE_ID = 'message-1';
const MAIN_NUMBER = '+16504360000';

function createCall(overrides = {}) {
  return {
    session: { uii: 'uii-1', sessionId: 'session-1' },
    callType: 'OUTBOUND',
    endedCall: false,
    outdialDispositions: { dispositions: [{ dispositionId: 'd-1' }] },
    ...overrides,
  };
}

function createVoicemailDrop({
  call = createCall(),
  hasPermission = true,
  offhookSessionId = OFFHOOK_SESSION_ID,
  dropStarts = true,
  disposed = false,
  hasAgentTargets = false,
  mainNumber = MAIN_NUMBER,
} = {}) {
  let callEndedHandler;
  let dropStatusHandler;
  const cxClient = {
    encodeUii: jest.fn((session) => `${session.uii}$${session.sessionId}`),
    coldTransferCall: jest.fn(async () => ({ status: 'OK' })),
  };
  const cxPresence = {
    callsMapping: call ? { [CX_CALL_ID]: call } : {},
    onCallEnded: jest.fn(function onCallEnded(handler) {
      callEndedHandler = handler;
      return this;
    }),
  };
  const cxActiveCallControl = { hangUp: jest.fn(async () => undefined) };
  const cxCallDisposition = { isDisposed: jest.fn(() => disposed) };
  const toast = { danger: jest.fn(), success: jest.fn() };
  const webphone = {
    cxOffhookSessionId: offhookSessionId,
    dropVoicemailMessage: jest.fn(async () => dropStarts),
    detectGreetingEnd: jest.fn(async () => dropStarts),
    cancelVoicemailDrop: jest.fn(async () => true),
    restoreCxVoiceChannel: jest.fn(async () => undefined),
    onVoicemailDropStatusChanged: jest.fn((handler) => {
      dropStatusHandler = handler;
    }),
  };
  const host = {
    hasVoicemailDropPermission: hasPermission,
    hasVoicemailDropAgentTargets: hasAgentTargets,
    ringExMainNumber: mainNumber,
    setVoicemailDropHandler: jest.fn(),
    setVoicemailDropAgentHandler: jest.fn(),
    openVoicemailDropForCxCall: jest.fn(async () => undefined),
    closeVoicemailDropForCxCall: jest.fn(async () => undefined),
  };
  const bridge = { onVoicemailDropped: jest.fn() };
  const routedSideWidgetView = { showPage: jest.fn(async () => undefined) };
  const voicemailDrop = new CxVoicemailDrop(
    cxClient,
    cxPresence,
    cxActiveCallControl,
    cxCallDisposition,
    toast,
    webphone,
    host,
    bridge,
    routedSideWidgetView,
  );
  return {
    voicemailDrop,
    call,
    cxClient,
    cxPresence,
    cxActiveCallControl,
    toast,
    webphone,
    host,
    bridge,
    routedSideWidgetView,
    endCall: async (endedCall = call) => {
      callEndedHandler(endedCall);
      await flush();
    },
    reportStatus: async (status, details, sessionId = OFFHOOK_SESSION_ID) => {
      dropStatusHandler(sessionId, status, details);
      await flush();
    },
  };
}

let now;

beforeEach(() => {
  now = 1000;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('CxVoicemailDrop.canDropVoicemail', () => {
  test('allows a live outbound call on the offhook session', () => {
    const { voicemailDrop } = createVoicemailDrop();

    expect(voicemailDrop.canDropVoicemail(CX_CALL_ID)).toBe(true);
  });

  test.each([
    ['the user has no voicemail drop permission', { hasPermission: false }],
    ['there is no offhook session', { offhookSessionId: null }],
    ['the call is unknown', { call: null }],
    ['the call has ended', { call: createCall({ endedCall: true }) }],
    ['the call is inbound', { call: createCall({ callType: 'INBOUND' }) }],
  ])('refuses when %s', (_name, options) => {
    const { voicemailDrop } = createVoicemailDrop(options);

    expect(voicemailDrop.canDropVoicemail(CX_CALL_ID)).toBe(false);
  });

  test('refuses while a drop is running on the call', async () => {
    const { voicemailDrop } = createVoicemailDrop();

    await voicemailDrop.startDrop(CX_CALL_ID, MESSAGE_ID);

    expect(voicemailDrop.canDropVoicemail(CX_CALL_ID)).toBe(false);
  });
});

describe('CxVoicemailDrop.startDrop', () => {
  test('plays the message on the offhook session and keeps the session', async () => {
    const { voicemailDrop, webphone } = createVoicemailDrop();

    await expect(voicemailDrop.startDrop(CX_CALL_ID, MESSAGE_ID)).resolves.toBe(
      true,
    );

    expect(webphone.dropVoicemailMessage).toHaveBeenCalledWith(
      OFFHOOK_SESSION_ID,
      MESSAGE_ID,
      { keepSession: true },
    );
    expect(voicemailDrop.drops[CX_CALL_ID]).toEqual({
      status: voicemailDropStatus.waitingForGreetingEnd,
      startedAt: 1000,
    });
  });

  test('records nothing when the drop does not start', async () => {
    const { voicemailDrop, webphone, endCall } = createVoicemailDrop({
      dropStarts: false,
    });

    await expect(voicemailDrop.startDrop(CX_CALL_ID, MESSAGE_ID)).resolves.toBe(
      false,
    );

    expect(voicemailDrop.drops).toEqual({});
    await endCall();
    expect(webphone.restoreCxVoiceChannel).not.toHaveBeenCalled();
  });

  test('does not start when a drop is not allowed', async () => {
    const { voicemailDrop, webphone } = createVoicemailDrop({
      hasPermission: false,
    });

    await expect(voicemailDrop.startDrop(CX_CALL_ID, MESSAGE_ID)).resolves.toBe(
      false,
    );

    expect(webphone.dropVoicemailMessage).not.toHaveBeenCalled();
    expect(voicemailDrop.drops).toEqual({});
  });
});

describe('CxVoicemailDrop.dropVoicemail', () => {
  test('opens the disposition in the side panel once the drop starts', async () => {
    const { voicemailDrop, routedSideWidgetView } = createVoicemailDrop();

    await expect(
      voicemailDrop.dropVoicemail(CX_CALL_ID, MESSAGE_ID),
    ).resolves.toBe(true);

    expect(routedSideWidgetView.showPage).toHaveBeenCalledWith(
      cxPath.disposition(CX_CALL_ID),
    );
  });

  test.each([
    [
      'the call has no dispositions',
      { call: createCall({ outdialDispositions: { dispositions: [] } }) },
    ],
    [
      'the disposition is suppressed',
      { call: createCall({ surveyPopType: 'SUPPRESS' }) },
    ],
    ['the call is already disposed', { disposed: true }],
    ['the drop does not start', { dropStarts: false }],
  ])('leaves the side panel alone when %s', async (_name, options) => {
    const { voicemailDrop, routedSideWidgetView } =
      createVoicemailDrop(options);

    await voicemailDrop.dropVoicemail(CX_CALL_ID, MESSAGE_ID);

    expect(routedSideWidgetView.showPage).not.toHaveBeenCalled();
  });
});

describe('CxVoicemailDrop drop status', () => {
  test('keeps the start time and records the message timing once it plays', async () => {
    const { voicemailDrop, reportStatus } = createVoicemailDrop();
    await voicemailDrop.startDrop(CX_CALL_ID, MESSAGE_ID);
    now = 5000;

    await reportStatus(voicemailDropStatus.sending, { messageDuration: 12 });

    expect(voicemailDrop.drops[CX_CALL_ID]).toEqual({
      status: voicemailDropStatus.sending,
      startedAt: 1000,
      sendingStartedAt: 5000,
      messageDuration: 12,
    });
  });

  test('hangs up the CX call when the message has finished', async () => {
    const { voicemailDrop, cxActiveCallControl, reportStatus } =
      createVoicemailDrop();
    await voicemailDrop.startDrop(CX_CALL_ID, MESSAGE_ID);

    await reportStatus(voicemailDropStatus.finished);

    expect(voicemailDrop.drops[CX_CALL_ID]).toBeUndefined();
    expect(cxActiveCallControl.hangUp).toHaveBeenCalledWith('session-1');
  });

  test.each([
    voicemailDropStatus.sending,
    voicemailDropStatus.finished,
    voicemailDropStatus.cancelled,
    voicemailDropStatus.terminated,
  ])('forwards %s to the host', async (status) => {
    const { voicemailDrop, call, bridge, reportStatus } = createVoicemailDrop();
    await voicemailDrop.startDrop(CX_CALL_ID, MESSAGE_ID);

    await reportStatus(status);

    expect(bridge.onVoicemailDropped).toHaveBeenCalledWith(call, status);
  });

  test('ignores statuses of a session that carries no drop', async () => {
    const { voicemailDrop, bridge, cxActiveCallControl, reportStatus } =
      createVoicemailDrop();
    await voicemailDrop.startDrop(CX_CALL_ID, MESSAGE_ID);

    await reportStatus(voicemailDropStatus.finished, undefined, 'other');

    expect(bridge.onVoicemailDropped).not.toHaveBeenCalled();
    expect(cxActiveCallControl.hangUp).not.toHaveBeenCalled();
    expect(voicemailDrop.getDropStatus(CX_CALL_ID)).toBe(
      voicemailDropStatus.waitingForGreetingEnd,
    );
  });
});

describe('CxVoicemailDrop CX call end', () => {
  test('closes the picker for the ended call', async () => {
    const { host, endCall } = createVoicemailDrop();

    await endCall();

    expect(host.closeVoicemailDropForCxCall).toHaveBeenCalledWith(CX_CALL_ID);
  });

  test('cancels a running drop and tells the host', async () => {
    const { voicemailDrop, call, bridge, endCall } = createVoicemailDrop();
    await voicemailDrop.startDrop(CX_CALL_ID, MESSAGE_ID);

    await endCall();

    expect(bridge.onVoicemailDropped).toHaveBeenCalledWith(
      call,
      voicemailDropStatus.cancelled,
    );
    expect(voicemailDrop.drops[CX_CALL_ID]).toBeUndefined();
  });

  test('puts the voice channel back once after a drop', async () => {
    const { voicemailDrop, webphone, host, reportStatus, endCall } =
      createVoicemailDrop();
    await voicemailDrop.startDrop(CX_CALL_ID, MESSAGE_ID);
    await reportStatus(voicemailDropStatus.finished);

    await endCall();
    await endCall();

    expect(webphone.restoreCxVoiceChannel).toHaveBeenCalledTimes(1);
    expect(webphone.restoreCxVoiceChannel).toHaveBeenCalledWith(
      OFFHOOK_SESSION_ID,
    );
    expect(host.closeVoicemailDropForCxCall).toHaveBeenCalledTimes(2);
  });
});

describe('CxVoicemailDrop.getDropStatus and getDrop', () => {
  test('return null for a call without a drop', () => {
    const { voicemailDrop } = createVoicemailDrop();

    expect(voicemailDrop.getDropStatus(CX_CALL_ID)).toBeNull();
    expect(voicemailDrop.getDrop(CX_CALL_ID)).toBeNull();
  });

  test('return the running drop of a call', async () => {
    const { voicemailDrop } = createVoicemailDrop();
    await voicemailDrop.startDrop(CX_CALL_ID, MESSAGE_ID);

    expect(voicemailDrop.getDropStatus(CX_CALL_ID)).toBe(
      voicemailDropStatus.waitingForGreetingEnd,
    );
    expect(voicemailDrop.getDrop(CX_CALL_ID)).toEqual({
      status: voicemailDropStatus.waitingForGreetingEnd,
      startedAt: 1000,
    });
  });
});

describe('CxVoicemailDrop cloud messages', () => {
  const cloudOnly = { hasPermission: false, hasAgentTargets: true };
  const ANNOUNCEMENT = '9001';
  const { greetingEnded, waitingForGreetingEnd } = voicemailDropStatus;

  async function startCloudDrop(options = {}) {
    const context = createVoicemailDrop({ ...cloudOnly, ...options });
    await expect(
      context.voicemailDrop.startAgentDrop(CX_CALL_ID, ANNOUNCEMENT),
    ).resolves.toBe(true);
    return context;
  }

  test('offers a drop with cloud messages only', () => {
    const { voicemailDrop } = createVoicemailDrop(cloudOnly);

    expect(voicemailDrop.canDropVoicemail(CX_CALL_ID)).toBe(true);
  });

  const refusals = [
    // Without the voice channel Embeddable cannot hear the greeting.
    ['there is no voice channel', { offhookSessionId: null }],
    ['the RingEX main number is unknown', { mainNumber: null }],
    ['the service lists no messages', { hasAgentTargets: false }],
    ['the call is inbound', { call: createCall({ callType: 'INBOUND' }) }],
    ['the call has ended', { call: createCall({ endedCall: true }) }],
    ['the call is unknown', { call: null }],
  ];

  test.each(refusals)('offers and starts no cloud drop when %s', async (_name, options) => {
    const { voicemailDrop, webphone } = createVoicemailDrop({ ...cloudOnly, ...options });

    expect(voicemailDrop.canDropVoicemail(CX_CALL_ID)).toBe(false);
    await expect(voicemailDrop.startAgentDrop(CX_CALL_ID, ANNOUNCEMENT)).resolves.toBe(false);
    expect(webphone.detectGreetingEnd).not.toHaveBeenCalled();
  });

  test.each([
    ['both sources', { hasAgentTargets: true }, { includeLocal: true, includeAgent: true }],
    ['local messages only', {}, { includeLocal: true, includeAgent: false }],
    ['cloud messages only', cloudOnly, { includeLocal: false, includeAgent: true }],
  ])('opens the picker with %s', async (_name, options, sources) => {
    const { voicemailDrop, host } = createVoicemailDrop(options);

    await voicemailDrop.openPicker(CX_CALL_ID);

    expect(host.openVoicemailDropForCxCall).toHaveBeenCalledWith(CX_CALL_ID, sources);
  });

  test('registers its drop with the host and opens the disposition once it starts', async () => {
    const { host, routedSideWidgetView, webphone } = createVoicemailDrop(cloudOnly);
    const [handler] = host.setVoicemailDropAgentHandler.mock.calls[0];

    await expect(handler(CX_CALL_ID, ANNOUNCEMENT)).resolves.toBe(true);

    expect(webphone.detectGreetingEnd).toHaveBeenCalledWith(OFFHOOK_SESSION_ID);
    expect(routedSideWidgetView.showPage).toHaveBeenCalledWith(cxPath.disposition(CX_CALL_ID));
  });

  describe('C9: when the service can hear RingCX calls', () => {
    const SERVICE = '8001';

    test('cold-transfers to the service at once, without listening', async () => {
      const { bridge, call, cxClient, host, routedSideWidgetView, voicemailDrop, webphone } =
        createVoicemailDrop(cloudOnly);
      const [handler] = host.setVoicemailDropAgentHandler.mock.calls[0];

      await expect(handler(CX_CALL_ID, SERVICE, { transferNow: true })).resolves.toBe(true);

      expect(cxClient.coldTransferCall.mock.calls).toEqual([
        [{ dialDest: '+16504360000*8001@RC_EXT' }],
      ]);
      expect(webphone.detectGreetingEnd).not.toHaveBeenCalled();
      expect(bridge.onVoicemailDropped.mock.calls).toEqual([[call, voicemailDropStatus.finished]]);
      expect(routedSideWidgetView.showPage).toHaveBeenCalledWith(cxPath.disposition(CX_CALL_ID));
      expect(voicemailDrop.drops).toEqual({});
    });

    test('leaves the agent on the call when RingCX refuses', async () => {
      const { bridge, cxClient, routedSideWidgetView, voicemailDrop } =
        createVoicemailDrop(cloudOnly);
      cxClient.coldTransferCall.mockRejectedValue({ status: 'FAILURE' });

      await expect(
        voicemailDrop.dropAgentMessage(CX_CALL_ID, SERVICE, { transferNow: true }),
      ).resolves.toBe(false);

      expect(bridge.onVoicemailDropped).not.toHaveBeenCalled();
      expect(routedSideWidgetView.showPage).not.toHaveBeenCalled();
      expect(voicemailDrop.canDropVoicemail(CX_CALL_ID)).toBe(true);
    });

    test('does not transfer twice', async () => {
      const { cxClient, voicemailDrop } = createVoicemailDrop(cloudOnly);
      const [first, second] = await Promise.all([
        voicemailDrop.transferToAgent(CX_CALL_ID, SERVICE),
        voicemailDrop.transferToAgent(CX_CALL_ID, SERVICE),
      ]);
      expect([first, second]).toEqual([true, false]);
      expect(cxClient.coldTransferCall).toHaveBeenCalledTimes(1);
    });

    test.each(refusals)('does not transfer when %s', async (_name, options) => {
      const { cxClient, voicemailDrop } = createVoicemailDrop({ ...cloudOnly, ...options });
      await expect(voicemailDrop.transferToAgent(CX_CALL_ID, SERVICE)).resolves.toBe(false);
      expect(cxClient.coldTransferCall).not.toHaveBeenCalled();
    });
  });

  test('VF1: does not transfer before the greeting ends', async () => {
    const { voicemailDrop, cxClient, webphone, reportStatus } = await startCloudDrop();
    await reportStatus(waitingForGreetingEnd);

    expect(voicemailDrop.getDropStatus(CX_CALL_ID)).toBe(waitingForGreetingEnd);
    expect(voicemailDrop.canDropVoicemail(CX_CALL_ID)).toBe(false);
    expect(cxClient.coldTransferCall).not.toHaveBeenCalled();
    // Nothing plays from the agent's line.
    expect(webphone.dropVoicemailMessage).not.toHaveBeenCalled();
  });

  test('cold-transfers to the announcement extension once the greeting ends', async () => {
    const { voicemailDrop, call, bridge, cxActiveCallControl, cxClient, toast, reportStatus } =
      await startCloudDrop();

    await reportStatus(greetingEnded);

    expect(cxClient.coldTransferCall.mock.calls).toEqual([
      [{ dialDest: '+16504360000*9001@RC_EXT' }],
    ]);
    expect(toast.success).toHaveBeenCalledWith({ message: 'agentMessageDelivering' });
    expect(bridge.onVoicemailDropped.mock.calls).toEqual([[call, voicemailDropStatus.finished]]);
    expect(voicemailDrop.drops).toEqual({});
    // RingCX ends the agent's leg itself.
    expect(cxActiveCallControl.hangUp).not.toHaveBeenCalled();
  });

  test('gives the call back when RingCX refuses the transfer', async () => {
    const { voicemailDrop, call, bridge, cxClient, toast, webphone, reportStatus } =
      await startCloudDrop();
    cxClient.coldTransferCall.mockRejectedValue({ status: 'FAILURE' });

    await reportStatus(greetingEnded);

    expect(webphone.restoreCxVoiceChannel).toHaveBeenCalledWith(OFFHOOK_SESSION_ID);
    expect(toast.danger).toHaveBeenCalledWith({ message: 'agentTransferFailed' });
    expect(toast.success).not.toHaveBeenCalled();
    expect(bridge.onVoicemailDropped.mock.calls).toEqual([[call, voicemailDropStatus.terminated]]);
    expect(voicemailDrop.canDropVoicemail(CX_CALL_ID)).toBe(true);
  });

  test('VF4: keeps the agent on the call when no greeting end is found', async () => {
    const { voicemailDrop, cxActiveCallControl, cxClient, toast, reportStatus } =
      await startCloudDrop();

    await reportStatus(voicemailDropStatus.greetingDetectionFailed);

    expect(cxClient.coldTransferCall).not.toHaveBeenCalled();
    expect(cxActiveCallControl.hangUp).not.toHaveBeenCalled();
    expect(toast.danger).toHaveBeenCalledWith({ message: 'greetingNotDetectedOnCall' });
    expect(voicemailDrop.drops).toEqual({});
  });

  test('take-over stops the wait, and nothing is transferred', async () => {
    const { voicemailDrop, cxClient, webphone, reportStatus } = await startCloudDrop();

    await expect(voicemailDrop.takeOver(CX_CALL_ID)).resolves.toBe(true);
    await reportStatus(voicemailDropStatus.cancelled);
    await reportStatus(greetingEnded);

    expect(webphone.cancelVoicemailDrop).toHaveBeenCalledWith(OFFHOOK_SESSION_ID);
    expect(voicemailDrop.drops).toEqual({});
    expect(cxClient.coldTransferCall).not.toHaveBeenCalled();
  });

  test('does not transfer the next call when the customer hangs up first', async () => {
    const { call, bridge, cxClient, endCall, reportStatus } = await startCloudDrop();

    await endCall();
    await reportStatus(greetingEnded);

    expect(bridge.onVoicemailDropped.mock.calls).toEqual([[call, voicemailDropStatus.cancelled]]);
    expect(cxClient.coldTransferCall).not.toHaveBeenCalled();
  });

  test('does not transfer a call already marked as ended', async () => {
    const { voicemailDrop, call, cxClient, reportStatus } = await startCloudDrop({
      call: createCall(),
    });
    call.endedCall = true;

    await reportStatus(greetingEnded);

    expect(cxClient.coldTransferCall).not.toHaveBeenCalled();
    expect(voicemailDrop.drops).toEqual({});
  });

  test.each([
    ['accepts', (settle) => settle.resolve({ status: 'OK' }), voicemailDropStatus.finished],
    ['refuses', (settle) => settle.reject({ status: 'FAILURE' }), voicemailDropStatus.terminated],
  ])(
    'reports one result when the call ends before RingCX %s the transfer',
    async (_name, answer, status) => {
      const { call, bridge, cxClient, toast, endCall, reportStatus } = await startCloudDrop();
      let settle;
      cxClient.coldTransferCall.mockImplementation(
        () =>
          new Promise((resolve, reject) => {
            settle = { resolve, reject };
          }),
      );
      await reportStatus(greetingEnded);

      await endCall();
      answer(settle);
      await flush();

      expect(bridge.onVoicemailDropped.mock.calls).toEqual([[call, status]]);
      // The agent is no longer on the call.
      expect(toast.danger).not.toHaveBeenCalled();
    },
  );

  test('records nothing when the wait does not start', async () => {
    const { voicemailDrop, routedSideWidgetView, webphone, endCall } = createVoicemailDrop({
      ...cloudOnly,
      dropStarts: false,
    });

    await expect(voicemailDrop.dropAgentMessage(CX_CALL_ID, ANNOUNCEMENT)).resolves.toBe(false);

    expect(voicemailDrop.drops).toEqual({});
    expect(routedSideWidgetView.showPage).not.toHaveBeenCalled();
    await endCall();
    expect(webphone.restoreCxVoiceChannel).not.toHaveBeenCalled();
  });

  test('does not get stuck when the wait fails before it returns', async () => {
    const { voicemailDrop, toast, webphone, reportStatus } = createVoicemailDrop(cloudOnly);
    webphone.detectGreetingEnd.mockImplementation(async () => {
      await reportStatus(voicemailDropStatus.greetingDetectionFailed);
      return true;
    });

    await voicemailDrop.startAgentDrop(CX_CALL_ID, ANNOUNCEMENT);

    expect(voicemailDrop.drops).toEqual({});
    expect(toast.danger).toHaveBeenCalledTimes(1);
  });

  test('a local message still hangs up when no greeting end is found', async () => {
    const { voicemailDrop, cxActiveCallControl, reportStatus } = createVoicemailDrop({
      hasAgentTargets: true,
    });
    await voicemailDrop.startDrop(CX_CALL_ID, MESSAGE_ID);

    await reportStatus(voicemailDropStatus.greetingDetectionFailed);

    expect(cxActiveCallControl.hangUp).toHaveBeenCalledWith('session-1');
  });

  test('does not play a local message when only cloud messages are allowed', async () => {
    const { voicemailDrop, webphone } = createVoicemailDrop(cloudOnly);

    await expect(voicemailDrop.startDrop(CX_CALL_ID, MESSAGE_ID)).resolves.toBe(false);

    expect(webphone.dropVoicemailMessage).not.toHaveBeenCalled();
  });
});
