// RingCX category groups: loaded lazily for a disposition that allows
// categories, the call's preassigned categories as the starting picks, and the
// patch sent with the disposition.

jest.mock('../../src/ringcx/services/CxClient', () => ({
  CxClient: class CxClient {},
}));

jest.mock('../../src/ringcx/services/CxPresence', () => ({
  CxPresence: class CxPresence {},
}));

jest.mock('../../src/ringcx/services/CxSubscription', () => ({
  CxSubscription: class CxSubscription {},
}));

jest.mock('../../src/ringcx/services/CxAuth', () => ({
  CxAuth: class CxAuth {},
}));

const {
  CxCallDisposition,
} = require('../../src/ringcx/services/CxCallDisposition/CxCallDisposition');
const {
  CxClient: RealCxClient,
} = require('../../src/ringcx/services/CxClient/CxClient');

const CALL_ID = 'uii-1$session-1';
const AGENT_ID = 'agent-1';

const GROUPS = [
  {
    id: 'g-alerts',
    name: 'Alerts',
    mandatory: false,
    multiple: true,
    categories: [
      { id: 'c1', name: 'Profanity' },
      { id: 'c2', name: 'Fraud' },
    ],
  },
  {
    id: 'g-skill',
    name: 'Skill',
    mandatory: true,
    multiple: false,
    categories: [
      { id: 'c3', name: 'Spanish' },
      { id: 'c4', name: 'French' },
    ],
  },
];

function createCall({ preassigned = 'c1,c3,c9' } = {}) {
  return {
    uii: 'uii-1',
    segmentContext: { categoryIds: preassigned },
    outdialDispositions: {
      dispositions: [
        {
          dispositionId: 'd-categories',
          disposition: 'testing categories',
          dispositionCategories: 'c1,c2,c3,c4',
        },
        { dispositionId: 'd-alerts', disposition: 'Alerts only', dispositionCategories: 'c2' },
        { dispositionId: 'd-plain', disposition: 'Plain', dispositionCategories: '' },
      ],
    },
  };
}

function createService({
  call = createCall(),
  results = [{ status: 200, groups: GROUPS }],
  refreshed = true,
} = {}) {
  const cxClient = {
    getCategoryGroups: jest.fn(async () => results.shift() ?? { status: 200, groups: GROUPS }),
    dispositionCall: jest.fn(async () => undefined),
  };
  const cxPresence = { callsMapping: { [CALL_ID]: call } };
  const logoutListeners = [];
  const cxAuth = {
    agentId: AGENT_ID,
    refreshEvToken: jest.fn(async () => refreshed),
    beforeAgentLogout: jest.fn((listener) => logoutListeners.push(listener)),
  };
  const cxSubscription = { subscribe: jest.fn() };
  const service = new CxCallDisposition(
    cxClient,
    cxPresence,
    cxSubscription,
    { enable: jest.fn() },
    undefined,
    cxAuth,
  );
  return { cxAuth, cxClient, cxPresence, logoutListeners, service };
}

describe('loading the category groups', () => {
  test('loads once, on first use, and not for a disposition without categories', async () => {
    const { cxClient, service } = createService();

    await expect(service.loadCategoryGroups([])).resolves.toEqual([]);
    expect(cxClient.getCategoryGroups).not.toHaveBeenCalled();

    const [first, second] = await Promise.all([
      service.loadCategoryGroups(['c1']),
      service.loadCategoryGroups(['c3']),
    ]);
    expect(first).toEqual(GROUPS);
    expect(second).toEqual(GROUPS);
    await service.loadCategoryGroups(['c1', 'c4']);

    expect(cxClient.getCategoryGroups).toHaveBeenCalledTimes(1);
    expect(service.categoryGroupsAgentId).toBe(AGENT_ID);
  });

  test('loads again for an id the loaded groups do not have, once', async () => {
    const { cxClient, service } = createService();
    await service.loadCategoryGroups(['c1']);

    await service.loadCategoryGroups(['c1', 'c-new']);
    await service.loadCategoryGroups(['c-new']);

    expect(cxClient.getCategoryGroups).toHaveBeenCalledTimes(2);
  });

  test('refreshes an expired Engage token and tries again', async () => {
    const { cxAuth, cxClient, service } = createService({
      results: [{ status: 401, groups: [] }, { status: 200, groups: GROUPS }],
    });

    await expect(service.loadCategoryGroups(['c1'])).resolves.toEqual(GROUPS);
    expect(cxAuth.refreshEvToken).toHaveBeenCalledTimes(1);
    expect(cxClient.getCategoryGroups).toHaveBeenCalledTimes(2);
  });

  test('gives no groups, without throwing, when the request fails', async () => {
    const { cxClient, service } = createService({
      results: [{ status: 500, groups: [] }],
    });

    await expect(service.loadCategoryGroups(['c1'])).resolves.toEqual([]);
    // A failure is not remembered: the next use tries again.
    await expect(service.loadCategoryGroups(['c1'])).resolves.toEqual(GROUPS);
    expect(cxClient.getCategoryGroups).toHaveBeenCalledTimes(2);
  });

  test('gives no groups when the token cannot be refreshed', async () => {
    const { service } = createService({
      results: [{ status: 401, groups: [] }],
      refreshed: false,
    });

    await expect(service.loadCategoryGroups(['c1'])).resolves.toEqual([]);
  });

  test('does not use another agent groups, and clears them on logout', async () => {
    const { cxAuth, logoutListeners, service } = createService();
    await service.loadCategoryGroups(['c1']);

    cxAuth.agentId = 'agent-2';
    expect(service.loadedCategoryGroups).toEqual([]);

    cxAuth.agentId = AGENT_ID;
    logoutListeners.forEach((listener) => listener());
    expect(service.categoryGroups).toEqual([]);
    expect(service.loadedCategoryGroups).toEqual([]);
  });
});

describe('the call categories', () => {
  test('start from the preassigned categories within the disposition options', async () => {
    const { service } = createService();
    service.setDisposition(CALL_ID, {
      dispositionId: 'd-categories',
      notes: '',
      summary: '',
    });

    await service.syncCallCategories(CALL_ID);

    // c9 is not an option, so it is left alone. The ids follow the options:
    // the mandatory group first.
    expect(service.getDisposition(CALL_ID)).toMatchObject({
      categoryIds: 'c3,c1',
      initialCategoryIds: 'c3,c1',
    });
    expect(service.getCategoryOptions(CALL_ID).map((group) => group.id)).toEqual([
      'g-skill',
      'g-alerts',
    ]);
    expect(service.getCallCategories(CALL_ID)).toEqual([
      { id: 'c3', name: 'Spanish', groupId: 'g-skill', groupName: 'Skill' },
      { id: 'c1', name: 'Profanity', groupId: 'g-alerts', groupName: 'Alerts' },
    ]);
  });

  test('are set once, keeping the agent picks', async () => {
    const { cxClient, service } = createService();
    service.setDisposition(CALL_ID, {
      dispositionId: 'd-categories',
      notes: '',
      summary: '',
    });
    await service.syncCallCategories(CALL_ID);

    service.setCallCategories(CALL_ID, 'c2,c4');
    await service.syncCallCategories(CALL_ID);

    expect(service.getDisposition(CALL_ID)).toMatchObject({
      categoryIds: 'c2,c4',
      initialCategoryIds: 'c3,c1',
    });
    expect(cxClient.getCategoryGroups).toHaveBeenCalledTimes(1);
  });

  test('are empty, with no request, for a disposition without categories', async () => {
    const { cxClient, service } = createService();
    service.setDisposition(CALL_ID, {
      dispositionId: 'd-plain',
      notes: '',
      summary: '',
    });

    await service.syncCallCategories(CALL_ID);

    expect(service.getDisposition(CALL_ID)).toMatchObject({
      categoryIds: '',
      initialCategoryIds: '',
    });
    expect(cxClient.getCategoryGroups).not.toHaveBeenCalled();
  });

  test('stay unset when the groups cannot be loaded, so a later sync retries', async () => {
    const { service } = createService({ results: [{ status: 500, groups: [] }] });
    service.setDisposition(CALL_ID, {
      dispositionId: 'd-categories',
      notes: '',
      summary: '',
    });

    await service.syncCallCategories(CALL_ID);
    expect(service.getDisposition(CALL_ID).categoryIds).toBeUndefined();

    await service.syncCallCategories(CALL_ID);
    expect(service.getDisposition(CALL_ID).categoryIds).toBe('c3,c1');
  });

  test('are not set for a disposition changed while the groups load', async () => {
    const { service } = createService();
    service.setDisposition(CALL_ID, {
      dispositionId: 'd-categories',
      notes: '',
      summary: '',
    });

    const sync = service.syncCallCategories(CALL_ID);
    service.setDisposition(CALL_ID, {
      dispositionId: 'd-alerts',
      notes: '',
      summary: '',
    });
    await sync;

    expect(service.getDisposition(CALL_ID).categoryIds).toBeUndefined();
  });
});

describe('disposing the call', () => {
  async function disposeWith(dispositionId, picks) {
    const created = createService();
    const { service } = created;
    service.setDisposition(CALL_ID, { dispositionId, notes: 'n', summary: '' });
    await service.syncCallCategories(CALL_ID);
    if (picks !== undefined) {
      service.setCallCategories(CALL_ID, picks);
    }
    await service.disposeCall(CALL_ID);
    return created;
  }

  test('sends the changes from the preassigned categories', async () => {
    const { cxClient } = await disposeWith('d-categories', 'c2,c3');

    const [{ categories }] = cxClient.dispositionCall.mock.calls[0];
    expect(JSON.parse(categories)).toEqual([
      { categoryId: 'c2', change: 'ADD' },
      { categoryId: 'c1', change: 'REMOVE' },
    ]);
  });

  test('sends an empty patch list when nothing changed', async () => {
    const { cxClient } = await disposeWith('d-categories');

    expect(cxClient.dispositionCall.mock.calls[0][0].categories).toBe('[]');
  });

  test('sends no patch for a disposition without categories', async () => {
    const { cxClient } = await disposeWith('d-plain');

    expect(cxClient.dispositionCall).toHaveBeenCalledWith({
      uii: 'uii-1',
      dispId: 'd-plain',
      notes: 'n',
      categories: '',
    });
  });
});

describe('CxClient', () => {
  function createClient(sdk) {
    return Object.assign(Object.create(RealCxClient.prototype), {
      _sdk: sdk,
      _options: { authHost: 'https://ringcx.example.com' },
      logger: { error: jest.fn() },
      decodeUii: (uii) => uii,
    });
  }

  test('passes the categories patch as the 11th agent library argument', async () => {
    const sdk = { dispositionCall: jest.fn() };

    await createClient(sdk).dispositionCall({
      uii: 'uii-1',
      dispId: 'd1',
      notes: 'n',
      categories: '[{"categoryId":"c1","change":"ADD"}]',
    });

    const args = sdk.dispositionCall.mock.calls[0];
    expect(args).toHaveLength(11);
    expect(args[0]).toBe('uii-1');
    expect(args[1]).toBe('d1');
    expect(args[10]).toBe('[{"categoryId":"c1","change":"ADD"}]');
  });

  test('sends no categories by default', async () => {
    const sdk = { dispositionCall: jest.fn() };

    await createClient(sdk).dispositionCall({ uii: 'uii-1', dispId: 'd1' });

    expect(sdk.dispositionCall.mock.calls[0][10]).toBe('');
  });

  describe('getCategoryGroups', () => {
    const sdk = {
      getAgentSettings: () => ({ agentId: 7, accountId: 99 }),
      getAuthenticateRequest: () => ({ engageAccessToken: 'engage-token' }),
    };
    const originalFetch = global.fetch;
    afterEach(() => {
      global.fetch = originalFetch;
    });

    test('requests the agent sub-account groups with the Engage token', async () => {
      global.fetch = jest.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => [{ id: 1, name: 'G', categories: [{ id: 2, name: 'C' }] }],
      }));

      const result = await createClient(sdk).getCategoryGroups();

      expect(global.fetch).toHaveBeenCalledWith(
        'https://ringcx.example.com/omni/config/v1/agents/7/sub-accounts/99/category-groups/with-children',
        {
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer engage-token',
          },
        },
      );
      expect(result).toEqual({
        status: 200,
        groups: [{ id: '1', name: 'G', categories: [{ id: '2', name: 'C' }] }],
      });
    });

    test('returns the status of a failed request', async () => {
      global.fetch = jest.fn(async () => ({ ok: false, status: 401 }));

      await expect(createClient(sdk).getCategoryGroups()).resolves.toEqual({
        status: 401,
        groups: [],
      });
    });

    test('returns no groups when the request throws', async () => {
      global.fetch = jest.fn(async () => {
        throw new TypeError('Failed to fetch');
      });

      await expect(createClient(sdk).getCategoryGroups()).resolves.toEqual({
        status: 0,
        groups: [],
      });
    });
  });
});
