const mockOptionalTokens = [];
jest.mock('@ringcentral-integration/next-core', () => ({
  ...jest.requireActual('@ringcentral-integration/next-core'),
  optional: (token) => {
    mockOptionalTokens.push(token);
    return () => {};
  },
}));
jest.mock('@ringcentral-integration/micro-phone/src/app/views', () => ({
  DialerView: class DialerView {},
}));
jest.mock(
  '@ringcentral-integration/micro-phone/src/app/views/CallView/services',
  () => ({
    CallViewState: class CallViewState {},
  }),
);
jest.mock('../../src/app/views/SideWidgetView', () => ({
  SideWidgetView: class SideWidgetView {},
}));
jest.mock('../../src/app/views/CustomizedPageView', () => ({
  CustomizedPageView: class CustomizedPageView {},
}));
jest.mock('../../src/app/views/LogCallView/LogCall.view', () => ({
  LogCallView: class LogCallView {},
}));
jest.mock('../../src/app/services/SmartNotes', () => ({
  SmartNotes: class SmartNotes {},
}));
jest.mock('../../src/app/services/WebphoneV2/i18n', () => ({
  t: (key) => key,
}));

const { Adapter } = require('../../src/app/services/Adapter');
const {
  MonitoredExtensions,
} = require('../../src/app/services/MonitoredExtensions');

const QUEUED_CALL = {
  type: 'rc-adapter-pick-call',
  extensionId: 'queue-id',
  telephonySessionId: 's-waiting',
  partyId: 'p-waiting-1',
};
const LISTED_CALL = {
  telephonySessionId: 's-listed',
  direction: 'Inbound',
  from: '+16505550111',
  to: '+16505550222',
  sipData: { fromTag: 'presence-party', toTag: 'blf' },
};

describe('Adapter pick call', () => {
  function createAdapter({ type = 'Department', result = { id: 'call' } } = {}) {
    const adapter = new Adapter(
      {},
      { enable: jest.fn() },
      { shared: true, onClient: jest.fn(), onServer: jest.fn() },
      ...Array.from({ length: 20 }, () => ({})),
    );
    return Object.assign(adapter, {
      _callingSettings: {
        callingMode: 'callingModes-webphone',
        fromNumber: '+16505550100',
      },
      _monitoredExtensions: {
        monitoredExtensions: type
          ? [
              {
                extension: { id: 'queue-id', type },
                presence: { activeCalls: [LISTED_CALL] },
              },
            ]
          : [],
      },
      _webphone: {
        pickGroupCall: jest.fn(async () => result),
        pickParkLocation: jest.fn(async () => result),
      },
      _postMessage: jest.fn(),
    });
  }

  function pick(adapter, overrides = {}) {
    adapter._onWindowMessage({ data: { ...QUEUED_CALL, ...overrides } });
    return new Promise((resolve) => setImmediate(resolve));
  }

  function expectError(adapter, message) {
    expect(adapter._postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'rc-control-call-error', message }),
    );
  }

  // The app registers the module by class only, so a string token such as
  // 'MonitoredExtensions' resolves to undefined and no call is ever found.
  test('injects the monitored extensions by class', () => {
    expect(Reflect.getMetadata('design:paramtypes', Adapter)).toContain(
      MonitoredExtensions,
    );
    expect(mockOptionalTokens).not.toContain('MonitoredExtensions');
  });

  test.each(['Department', null])(
    'picks a waiting call that presence does not list (extension type %s)',
    async (type) => {
      const adapter = createAdapter({ type });

      await pick(adapter, {
        from: { phoneNumber: '+16505550199', name: 'Alice' },
      });

      expect(adapter._webphone.pickGroupCall).toHaveBeenCalledWith(
        'queue-id',
        {
          telephonySessionId: 's-waiting',
          direction: 'Inbound',
          from: '+16505550199',
          fromName: 'Alice',
          sipData: { fromTag: 'p-waiting-1', toTag: 'blf' },
        },
        '+16505550100',
        'qpk',
      );
      expect(adapter._postMessage).not.toHaveBeenCalled();
    },
  );

  test.each([undefined, null, {}, { phoneNumber: 1, name: 'Alice' }])(
    'picks without the caller when from is %p',
    async (from) => {
      const adapter = createAdapter();

      await pick(adapter, { from });

      expect(adapter._webphone.pickGroupCall.mock.calls[0][1]).toEqual({
        telephonySessionId: 's-waiting',
        direction: 'Inbound',
        sipData: { fromTag: 'p-waiting-1', toTag: 'blf' },
      });
    },
  );

  test('prefers the call presence lists', async () => {
    const adapter = createAdapter();

    await pick(adapter, {
      telephonySessionId: 's-listed',
      from: { phoneNumber: '+16505550199' },
    });

    expect(adapter._webphone.pickGroupCall.mock.calls[0][1]).toBe(LISTED_CALL);
  });

  test.each([undefined, '', 42])(
    'reports a call not found when the party id is %p',
    async (partyId) => {
      const adapter = createAdapter();

      await pick(adapter, { partyId });

      expect(adapter._webphone.pickGroupCall).not.toHaveBeenCalled();
      expectError(adapter, 'Call not found in monitored extensions');
    },
  );

  test.each(['ParkLocation', 'GroupCallPickup'])(
    'still requires presence for %s',
    async (type) => {
      const adapter = createAdapter({ type });

      await pick(adapter);

      expectError(adapter, 'Call not found in monitored extensions');
    },
  );

  test('reports a pickup that ends without a call', async () => {
    const adapter = createAdapter({ result: null });

    await pick(adapter);

    expectError(adapter, 'Failed to pick call');
  });
});
