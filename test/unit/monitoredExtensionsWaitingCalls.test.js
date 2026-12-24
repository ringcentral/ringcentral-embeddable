jest.mock('@ringcentral-integration/micro-auth/src/app/services', () => ({
  ...jest.requireActual('@ringcentral-integration/micro-auth/src/app/services'),
  DataFetcherConsumer: class DataFetcherConsumer {},
}));
jest.mock(
  '@ringcentral-integration/micro-auth/src/app/services/AppFeatures',
  () => ({ AppFeatures: class AppFeatures {} }),
);

const {
  MonitoredExtensions,
} = require('../../src/app/services/MonitoredExtensions/MonitoredExtensions');

const extension = (type, callCount) => ({
  extension: { id: `${type}-${callCount}`, type },
  presence: { activeCalls: Array.from({ length: callCount }, () => ({})) },
});

function getCount({ hasHUDPermission = true, enabled = true } = {}) {
  const service = Object.create(MonitoredExtensions.prototype, {
    monitoredExtensions: {
      value: [
        extension('Department', 2),
        extension('ParkLocation', 1),
        extension('GroupCallPickup', 0),
        extension('User', 1),
        { extension: { id: 'loading', type: 'Department' } },
      ],
    },
  });
  service._appFeatures = { hasHUDPermission };
  Object.defineProperty(service, 'enabled', { value: enabled });
  return service.waitingCallsCount;
}

test('counts queues, park locations and groups with calls, not colleagues', () => {
  expect(getCount()).toBe(2);
});

test('ignores persisted presence when the HUD is not available', () => {
  expect(getCount({ hasHUDPermission: false })).toBe(0);
  expect(getCount({ enabled: false })).toBe(0);
});
