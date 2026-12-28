import { watch } from '@ringcentral-integration/next-core';

import { VoicemailDropAgent } from '../../src/app/services/VoicemailDropAgent/VoicemailDropAgent';
import {
  checkReadiness,
  parseDropTargetList,
  parseMaxAgeMs,
} from '../../src/app/services/VoicemailDropAgent/voicemailDropAgentHelper';

const SERVER_URL = 'https://agent.example.test';
const READINESS_URL = 'https://media.example.test/v1/readiness';
const ACCESS_TOKEN = 'fake-access-token';
const target = { messageId: 'm1', label: 'Intro', durationSeconds: 21.4, extensionNumber: '8001' };

function jsonResponse(status, body, headers = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => headers[name.toLowerCase()] ?? null },
    json: async () => body,
  };
}

function listResponse(records = [target], maxAge = 60) {
  return jsonResponse(
    200,
    { available: true, records },
    { 'cache-control': `private, max-age=${maxAge}` },
  );
}

describe('voicemail drop agent helpers', () => {
  test.each([
    ['private, max-age=60', 60000],
    ['max-age=30, private', 30000],
    [null, 60000],
    ['no-cache', 60000],
    ['private, s-maxage=5', 60000],
    // C2: never reuse an extension number for long, whatever the header says.
    ['max-age=86400', 300000],
  ])('reads %p as %i ms', (header, expected) => {
    expect(parseMaxAgeMs(header)).toBe(expected);
  });

  test('keeps well-formed targets, ignores unknown fields, and drops malformed ones', () => {
    const list = parseDropTargetList(
      {
        available: true,
        futureField: 'ignored',
        records: [
          { ...target, color: 'blue' },
          { messageId: 'm2', label: 'No duration', extensionNumber: '8002' },
          { messageId: 'm3', label: 'Bad duration', durationSeconds: '9', extensionNumber: '8003' },
          { messageId: 'm4', label: '', extensionNumber: '8004' },
          { label: 'No id', extensionNumber: '8005' },
          { messageId: 'm6', label: 'SIP URI', extensionNumber: 'sip:8006@example.test' },
          { messageId: 'm7', label: 'Spaces', extensionNumber: '80 07' },
          null,
        ],
      },
      60000,
    );
    expect(list).toEqual({
      available: true,
      maxAgeMs: 60000,
      targets: [
        target,
        { messageId: 'm2', label: 'No duration', extensionNumber: '8002' },
        { messageId: 'm3', label: 'Bad duration', extensionNumber: '8003' },
      ],
    });
  });

  test.each([
    [{ available: false, records: [] }],
    [{ available: false, records: [target] }],
    [{ available: true }],
    [null],
  ])('treats %p as not available with no targets (C3)', (body) => {
    expect(parseDropTargetList(body, 60000)).toEqual({
      available: false,
      targets: [],
      maxAgeMs: 60000,
    });
  });

  test('reads the announcement extension, digits only', () => {
    const list = parseDropTargetList(
      {
        available: true,
        records: [
          { ...target, announcementExtensionNumber: '9001' },
          { ...target, messageId: 'm2', announcementExtensionNumber: 'sip:9002@example.test' },
        ],
      },
      60000,
    );
    expect(list.targets).toEqual([
      { ...target, announcementExtensionNumber: '9001' },
      { ...target, messageId: 'm2' },
    ]);
  });

  test('C9: reads the RingCX transfer number, digits only, beside the announcement extension', () => {
    const onSip = { messageId: 'm1', label: 'SIP', announcementExtensionNumber: '9001' };
    const list = parseDropTargetList(
      {
        available: true,
        records: [
          { ...onSip, ringCxExtensionNumber: '8001' },
          { ...onSip, messageId: 'm2', ringCxExtensionNumber: 'sip:8002@example.test' },
        ],
      },
      60000,
    );
    // No RingEX number: such a call is dropped with this app's own detection.
    expect(list.targets).toEqual([
      { ...onSip, ringCxExtensionNumber: '8001' },
      { ...onSip, messageId: 'm2' },
    ]);
  });

  test('CM10: keeps a message without an instance number when it has an announcement extension', () => {
    const list = parseDropTargetList(
      {
        available: true,
        records: [
          { messageId: 'm1', label: 'Client only', announcementExtensionNumber: '9001' },
          { messageId: 'm2', label: 'No number' },
          {
            messageId: 'm3',
            label: 'Malformed',
            extensionNumber: 'sip:8003@example.test',
            announcementExtensionNumber: '9003',
          },
        ],
      },
      60000,
    );
    expect(list.targets).toEqual([
      { messageId: 'm1', label: 'Client only', announcementExtensionNumber: '9001' },
    ]);
  });

  describe('checkReadiness', () => {
    afterEach(() => {
      delete global.fetch;
      jest.useRealTimers();
    });

    test('is true only for 200 with ready true, and never uses a cached answer (C6)', async () => {
      global.fetch = jest.fn(async () => jsonResponse(200, { ready: true }));
      await expect(checkReadiness(READINESS_URL)).resolves.toBe(true);
      expect(global.fetch).toHaveBeenCalledWith(
        READINESS_URL,
        expect.objectContaining({ cache: 'no-store' }),
      );
    });

    test.each([
      ['503', () => jsonResponse(503, { ready: false })],
      ['200 not ready', () => jsonResponse(200, { ready: false })],
      ['200 without a body flag', () => jsonResponse(200, {})],
      ['a network error', () => Promise.reject(new TypeError('Failed to fetch'))],
    ])('is false on %s', async (_label, answer) => {
      global.fetch = jest.fn(answer);
      await expect(checkReadiness(READINESS_URL)).resolves.toBe(false);
    });

    test('is false when the agent does not answer within the timeout', async () => {
      jest.useFakeTimers();
      global.fetch = jest.fn(
        (_url, { signal }) =>
          new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () => reject(new Error('aborted')));
          }),
      );
      const result = checkReadiness(READINESS_URL, 2000);
      jest.advanceTimersByTime(2000);
      await expect(result).resolves.toBe(false);
    });
  });
});

describe('VoicemailDropAgent', () => {
  let now;

  beforeEach(() => {
    process.env.VOICEMAIL_DROP_AGENT_SERVER = SERVER_URL;
    process.env.VOICEMAIL_DROP_AGENT_READINESS_URL = READINESS_URL;
    now = 1_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    global.fetch = jest.fn(async () => listResponse());
    watch.mockClear();
  });

  afterEach(() => {
    delete process.env.VOICEMAIL_DROP_AGENT_SERVER;
    delete process.env.VOICEMAIL_DROP_AGENT_READINESS_URL;
    delete global.fetch;
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  function createAgent(overrides = {}) {
    const platform = {
      ensureLoggedIn: jest.fn(async () => {}),
      refresh: jest.fn(async () => {}),
      auth: () => ({ data: async () => ({ access_token: ACCESS_TOKEN }) }),
    };
    const dependencies = {
      auth: { loggedIn: true },
      client: { service: { platform: () => platform } },
      appFeatures: { hasVoicemailDropAgentPermission: true },
      portManager: { shared: false, isServer: false },
      ...overrides,
    };
    const agent = new VoicemailDropAgent(
      dependencies.auth,
      dependencies.client,
      dependencies.appFeatures,
      dependencies.portManager,
    );
    return { agent, dependencies, platform };
  }

  test('loads the list with the token in the Authorization header only', async () => {
    const { agent, platform } = createAgent();

    await agent.fetchTargets();

    expect(platform.ensureLoggedIn).toHaveBeenCalled();
    expect(global.fetch).toHaveBeenCalledWith(`${SERVER_URL}/v1/drop-targets`, {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${ACCESS_TOKEN}` },
      signal: expect.any(AbortSignal),
    });
    expect(agent.listStatus).toBe('available');
    expect(agent.targets).toEqual([target]);
    expect(agent.maxAgeMs).toBe(60000);
    expect(agent.isFresh).toBe(true);
    // RcModule's own lifecycle status is left alone.
    expect(agent.status).toBe('pending');
  });

  test('C3: an account without the service is unavailable, not an error', async () => {
    global.fetch = jest.fn(async () => jsonResponse(200, { available: false, records: [] }));
    const { agent } = createAgent();
    await agent.fetchTargets();
    expect(agent.listStatus).toBe('unavailable');
    expect(agent.targets).toEqual([]);
  });

  test('does not retry a 401 or refresh the token, and never logs it', async () => {
    global.fetch = jest.fn(async () => jsonResponse(401, { errorCode: 'Unauthenticated' }));
    const { agent, platform } = createAgent();

    await agent.fetchTargets();

    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(platform.refresh).not.toHaveBeenCalled();
    expect(agent.listStatus).toBe('failed');
    expect(agent.logger.warn).toHaveBeenCalledWith('Voicemail drop agent list failed', {
      status: 401,
    });
    expect(JSON.stringify(agent.logger.warn.mock.calls)).not.toContain(ACCESS_TOKEN);
  });

  test('C4: a failed reload keeps a list that is still fresh, and fails once it is stale', async () => {
    const { agent } = createAgent();
    await agent.fetchTargets();
    global.fetch = jest.fn(async () => jsonResponse(429, { errorCode: 'RateLimited' }));

    now += 30000;
    await agent.fetchTargets();
    expect(agent.listStatus).toBe('available');
    expect(agent.targets).toEqual([target]);

    now += 31000;
    await agent.fetchTargets();
    expect(agent.listStatus).toBe('failed');
    expect(agent.targets).toEqual([]);
  });

  test('a network error is a failure, not a rejection', async () => {
    global.fetch = jest.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    const { agent } = createAgent();
    await expect(agent.fetchTargets()).resolves.toBeUndefined();
    expect(agent.listStatus).toBe('failed');
  });

  test('gives up on a list request that never answers, so later loads are not held', async () => {
    jest.useFakeTimers();
    global.fetch = jest.fn(
      (_url, { signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );
    const { agent } = createAgent();

    const load = agent.fetchTargets();
    // Let the token lookups run before the request goes out.
    for (let i = 0; i < 5; i += 1) await Promise.resolve();
    jest.advanceTimersByTime(10000);
    await load;

    expect(agent.listStatus).toBe('failed');
    expect(agent._pendingFetch).toBeNull();
    global.fetch = jest.fn(async () => listResponse());
    await agent.fetchTargets();
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(agent.listStatus).toBe('available');
  });

  test('sends one request for concurrent loads', async () => {
    let resolveFetch;
    global.fetch = jest.fn(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        }),
    );
    const { agent } = createAgent();
    const first = agent.fetchTargets();
    const second = agent.fetchTargets();
    await Promise.resolve();
    await Promise.resolve();
    resolveFetch(listResponse());
    await Promise.all([first, second]);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['the flag is off', { appFeatures: { hasVoicemailDropAgentPermission: false } }, true],
    ['the build names no service', {}, false],
    ['the rep is logged out', { auth: { loggedIn: false } }, true],
  ])('loads nothing when %s', async (_label, overrides, hasServer) => {
    if (!hasServer) delete process.env.VOICEMAIL_DROP_AGENT_SERVER;
    const { agent } = createAgent(overrides);
    await agent.fetchTargets();
    expect(global.fetch).not.toHaveBeenCalled();
    expect(agent.listStatus).toBe('idle');
  });

  test('C8: always reloads the list for the announcement extension', async () => {
    const announced = { ...target, announcementExtensionNumber: '9001' };
    global.fetch = jest.fn(async () => listResponse([announced]));
    const { agent } = createAgent();
    await agent.fetchTargets();
    await expect(agent.getAnnouncementExtensionNumber('m1')).resolves.toBe('9001');

    // Replacing the audio changes the number while the list is still fresh.
    global.fetch = jest.fn(async () =>
      listResponse([{ ...announced, announcementExtensionNumber: '9002' }]),
    );
    await expect(agent.getAnnouncementExtensionNumber('m1')).resolves.toBe('9002');

    await expect(agent.getAnnouncementExtensionNumber('gone')).resolves.toBeNull();
    global.fetch = jest.fn(async () => listResponse([target]));
    await expect(agent.getAnnouncementExtensionNumber('m1')).resolves.toBeNull();
  });

  test.each([
    ['1.2 s when this app can listen instead', { hasFallback: true }, 1200],
    ['2 s otherwise', undefined, 2000],
  ])('C6: gives up on the readiness check after %s', async (_name, options, timeoutMs) => {
    const { agent } = createAgent();
    jest.useFakeTimers();
    try {
      global.fetch = jest.fn(
        (_url, { signal }) =>
          new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () => reject(new Error('aborted')));
          }),
      );
      let answer;
      void agent.checkReadiness(options).then((ready) => {
        answer = ready;
      });
      await jest.advanceTimersByTimeAsync(timeoutMs - 1);
      expect(answer).toBeUndefined();
      await jest.advanceTimersByTimeAsync(1);
      expect(answer).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });

  test('C2: a transfer target comes from a fresh list', async () => {
    const { agent } = createAgent();
    await agent.fetchTargets();

    await expect(agent.getFreshTarget('m1')).resolves.toEqual(target);
    expect(global.fetch).toHaveBeenCalledTimes(1);

    now += 61000;
    const renumbered = { ...target, extensionNumber: '8101' };
    global.fetch = jest.fn(async () => listResponse([renumbered]));
    await expect(agent.getFreshTarget('m1')).resolves.toEqual(renumbered);
    expect(global.fetch).toHaveBeenCalledTimes(1);

    await expect(agent.getFreshTarget('gone')).resolves.toBeNull();
  });

  test('gives no target when the list cannot be refreshed', async () => {
    const { agent } = createAgent();
    await agent.fetchTargets();
    now += 61000;
    global.fetch = jest.fn(async () => jsonResponse(502, { errorCode: 'PlatformUnavailable' }));
    await expect(agent.getFreshTarget('m1')).resolves.toBeNull();
  });

  test('asks the build-time readiness URL', async () => {
    global.fetch = jest.fn(async () => jsonResponse(200, { ready: true }));
    const { agent } = createAgent();
    await expect(agent.checkReadiness()).resolves.toBe(true);
    expect(global.fetch).toHaveBeenCalledWith(READINESS_URL, expect.anything());

    delete process.env.VOICEMAIL_DROP_AGENT_READINESS_URL;
    global.fetch.mockClear();
    await expect(agent.checkReadiness()).resolves.toBe(false);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  describe('lifecycle', () => {
    test('loads after login on the server port, then every 5 minutes', async () => {
      jest.useFakeTimers();
      const { agent } = createAgent({ portManager: { shared: true, isServer: true } });

      agent.onInit();
      await agent._pendingFetch;
      expect(global.fetch).toHaveBeenCalledTimes(1);

      jest.advanceTimersByTime(5 * 60 * 1000);
      await agent._pendingFetch;
      expect(global.fetch).toHaveBeenCalledTimes(2);
    });

    test('follows login and logout, and clears the list on logout', async () => {
      const { agent, dependencies } = createAgent();
      dependencies.auth.loggedIn = false;
      agent.onInitOnce();
      agent.onInit();
      expect(global.fetch).not.toHaveBeenCalled();

      const [, selector, onChange] = watch.mock.calls.at(-1);
      dependencies.auth.loggedIn = true;
      expect(selector()).toBe(true);
      onChange(true);
      await agent._pendingFetch;
      expect(agent.targets).toEqual([target]);

      jest.useFakeTimers();
      dependencies.auth.loggedIn = false;
      onChange(false);
      expect(agent.listStatus).toBe('idle');
      expect(agent.targets).toEqual([]);
      global.fetch.mockClear();
      jest.advanceTimersByTime(10 * 60 * 1000);
      expect(global.fetch).not.toHaveBeenCalled();
    });

    test('follows the feature flag turned on and off at run time', async () => {
      const { agent, dependencies } = createAgent({
        appFeatures: { hasVoicemailDropAgentPermission: false },
      });
      agent.onInitOnce();
      agent.onInit();
      expect(global.fetch).not.toHaveBeenCalled();
      expect(agent.enabled).toBe(false);

      const [, selector, onChange] = watch.mock.calls.at(-1);
      dependencies.appFeatures.hasVoicemailDropAgentPermission = true;
      expect(selector()).toBe(true);
      onChange(true);
      await agent._pendingFetch;
      expect(global.fetch).toHaveBeenCalledTimes(1);
      expect(agent.targets).toEqual([target]);

      jest.useFakeTimers();
      dependencies.appFeatures.hasVoicemailDropAgentPermission = false;
      expect(selector()).toBe(false);
      onChange(false);
      expect(agent.listStatus).toBe('idle');
      expect(agent.targets).toEqual([]);
      global.fetch.mockClear();
      jest.advanceTimersByTime(10 * 60 * 1000);
      expect(global.fetch).not.toHaveBeenCalled();
    });

    test('drops a list that arrives after the flag is turned off', async () => {
      let answer;
      global.fetch = jest.fn(
        () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      );
      const { agent, dependencies } = createAgent();
      const loading = agent.fetchTargets();
      await new Promise((resolve) => setImmediate(resolve));

      dependencies.appFeatures.hasVoicemailDropAgentPermission = false;
      agent.onReset();
      answer(listResponse());
      await loading;

      expect(agent.listStatus).toBe('idle');
      expect(agent.targets).toEqual([]);
    });

    test('does not mark the list failed after the flag is turned off', async () => {
      let fail;
      global.fetch = jest.fn(
        () =>
          new Promise((_resolve, reject) => {
            fail = reject;
          }),
      );
      const { agent, dependencies } = createAgent();
      const loading = agent.fetchTargets();
      await new Promise((resolve) => setImmediate(resolve));

      dependencies.appFeatures.hasVoicemailDropAgentPermission = false;
      agent.onReset();
      fail(new TypeError('network'));
      await loading;

      expect(agent.listStatus).toBe('idle');
    });

    test('leaves loading to the server port', () => {
      const { agent } = createAgent({ portManager: { shared: true, isServer: false } });
      agent.onInitOnce();
      agent.onInit();
      expect(watch).not.toHaveBeenCalled();
      expect(global.fetch).not.toHaveBeenCalled();
    });

    test('clears the list when the module resets', async () => {
      const { agent } = createAgent();
      await agent.fetchTargets();
      agent.onReset();
      expect(agent.listStatus).toBe('idle');
      expect(agent.targets).toEqual([]);
      expect(agent.isFresh).toBe(false);
    });
  });
});
