import { BehaviorSubject, Subject } from 'rxjs';

const mockBaseProcessNewCall = jest.fn();

jest.mock('@ringcentral-integration/next-core', () => ({
  autobind: (_target, _key, descriptor) => descriptor,
  fromWatchValue: jest.fn(),
  injectable: () => (target) => target,
  optional: () => () => undefined,
  PortManager: class PortManager {},
  Root: class Root {},
  RouterPlugin: class RouterPlugin {},
  takeUntilAppDestroy: (source) => source,
  useConnector: (selector) => selector(),
}));
jest.mock('@ringcentral-integration/micro-auth/src/app/services', () => ({}));
jest.mock('@ringcentral-integration/micro-core/src/app/components', () => ({}));
jest.mock('@ringcentral-integration/micro-core/src/app/views', () => ({}));
jest.mock('@ringcentral-integration/micro-phone/src/app/services', () => ({
  isRingingCall: (call) => call.telephonyStatus === 'Ringing',
}));
jest.mock(
  '@ringcentral-integration/micro-phone/src/app/views/CallView',
  () => ({
    CallView: class CallView {
      CallDetailForm() {}

      CallLogArea() {}

      processNewCall(call) {
        mockBaseProcessNewCall(call);
      }
    },
  }),
);
jest.mock(
  '@ringcentral-integration/micro-phone/src/app/views/CallView/services',
  () => ({}),
);
[
  'ActiveCallsViewSpring',
  'AddCallViewSpring',
  'CallControlViewSpring',
  'ForwardViewSpring',
  'IncomingCallViewSpring',
  'KeypadViewSpring',
  'PostCallViewSpring',
  'ReplyWithMessageViewSpring',
  'TransferViewSpring',
].forEach((route) => {
  jest.doMock(
    `@ringcentral-integration/micro-phone/src/app/views/CallView/routes/${route}`,
    () => ({}),
  );
});
jest.mock(
  '@ringcentral-integration/micro-phone/src/app/views/CallLogFormView',
  () => ({}),
);
jest.mock(
  '@ringcentral-integration/micro-phone/src/app/views/QuickCallActionView',
  () => ({}),
);
jest.mock('../../src/app/views/CallView/ParkView', () => ({}));
jest.mock('../../src/app/views/SideWidgetView', () => ({}));

const { CallView } = require('../../src/app/views/CallView/Call.view');

const SERVER_CALL = {
  id: 'presence-id',
  telephonySessionId: 's-1',
  telephonyStatus: 'CallConnected',
};
const LOCAL_CALL = { ...SERVER_CALL, webphoneSession: { id: 'wp-1' } };

function createCallView() {
  const info$ = new BehaviorSubject({ call: SERVER_CALL });
  const ended$ = new Subject();
  const callAction = {
    _updateCallMetaInfo: jest.fn(),
    fromCallAllInfo: jest.fn(() => info$),
  };
  const callMonitor = { addListener: jest.fn(() => ended$) };
  const dependencies = Array.from({ length: 26 }, () => ({}));
  dependencies[0] = callAction;
  dependencies[1] = callMonitor;
  dependencies[25] = undefined;
  return {
    callAction,
    callView: new CallView(...dependencies),
    ended$,
    info$,
  };
}

beforeEach(() => {
  mockBaseProcessNewCall.mockClear();
});

test('opens a picked-up call once its web phone session is known', () => {
  const { callAction, callView, info$ } = createCallView();

  callView.processNewCall(SERVER_CALL);
  expect(mockBaseProcessNewCall).not.toHaveBeenCalled();
  expect(callAction._updateCallMetaInfo).toHaveBeenCalledWith('s-1', {
    currentPath: 'controls',
  });

  info$.next({ call: LOCAL_CALL });
  info$.next({ call: { ...LOCAL_CALL } });

  expect(callAction.fromCallAllInfo).toHaveBeenCalledWith('s-1');
  expect(mockBaseProcessNewCall).toHaveBeenCalledTimes(1);
  expect(mockBaseProcessNewCall).toHaveBeenCalledWith(LOCAL_CALL);
});

test('keeps a call that stays on another device closed', () => {
  const { callView, ended$, info$ } = createCallView();

  callView.processNewCall(SERVER_CALL);
  info$.next({ call: { ...SERVER_CALL } });
  ended$.next({ telephonySessionId: 's-other' });
  expect(info$.observed).toBe(true);

  ended$.next(SERVER_CALL);

  expect(info$.observed).toBe(false);
  expect(mockBaseProcessNewCall).not.toHaveBeenCalled();
});

test('opens a call that already has its web phone session right away', () => {
  const { callView } = createCallView();

  callView.processNewCall(LOCAL_CALL);

  expect(mockBaseProcessNewCall).toHaveBeenCalledTimes(1);
});
