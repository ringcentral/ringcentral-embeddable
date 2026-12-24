import { watch } from '@ringcentral-integration/next-core';
import { Subject } from 'rxjs';

import {
  MessageStore,
  SHARED_VOICEMAIL_EVENT_FILTER,
} from '../../src/app/services/MessageStore';

// Runs the real upstream message store under the app's subclass. Only the
// framework and the data fetcher are fakes.
jest.mock('@ringcentral-integration/next-core', () => {
  const actual = jest.requireActual('@ringcentral-integration/next-core');
  const passThrough = (...args) =>
    args.length === 3 ? args[2] : (_target, _key, descriptor) => descriptor;
  return { ...actual, computed: passThrough, delegate: () => passThrough };
});

jest.mock('@ringcentral-integration/micro-auth/src/app/services', () =>
  mockMicroServices(),
);

function mockMicroServices() {
  const { RcModule } = require('@ringcentral-integration/next-core');
  class DataSource {
    constructor(options) {
      this.options = options;
    }
  }
  class DataFetcherConsumer extends RcModule {
    constructor(dataFetcher) {
      super();
      this._dataFetcher = dataFetcher;
    }
  }
  const services = {
    ...jest.requireActual(
      '@ringcentral-integration/micro-auth/src/app/services',
    ),
    DataFetcherConsumer,
    DataSource,
    track: () => (_target, _key, descriptor) => descriptor,
  };
  return Object.defineProperty(services, 'MessageStore', {
    enumerable: true,
    get: () =>
      jest.requireActual(
        '@ringcentral-integration/micro-message/src/app/services/MessageStore/MessageStore',
      ).MessageStore,
  });
}

const CREATED = '2026-12-01T00:00:00.000Z';
const owner = { extensionId: '9', name: 'Support queue' };
const voicemail = (id, fields = {}) => ({
  id,
  type: 'VoiceMail',
  direction: 'Inbound',
  availability: 'Alive',
  readStatus: 'Unread',
  messageStatus: 'Received',
  creationTime: CREATED,
  lastModifiedTime: CREATED,
  ...fields,
});

const flush = async () => {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
};

function setup({ permission = true, options } = {}) {
  const list = jest.fn(async (params) => ({
    records: [],
    syncInfo: { syncToken: `token-${params.syncType}` },
  }));
  const get = jest.fn(async () => ({ text: async () => 'Hello there' }));
  const client = {
    service: { platform: () => ({ get }) },
    account: () => ({ extension: () => ({ messageSync: () => ({ list }) }) }),
  };
  const dataFetcher = {
    data: null,
    getData: () => dataFetcher.data,
    getTimestamp: () => 1,
    register: jest.fn(),
    updateData: jest.fn((_source, data) => {
      dataFetcher.data = data;
    }),
  };
  const events = new Subject();
  const subscription = {
    ready: true,
    filters: [],
    fromMessage$: jest.fn(() => events),
    subscribe: jest.fn(async (filters) => {
      subscription.filters.push(...filters);
    }),
    unsubscribe: jest.fn(async () => {}),
  };
  const auth = { loggedIn: true, ownerId: 'me' };
  const appFeatures = { hasSharedVoicemailPermission: permission };
  const store = new MessageStore(
    {},
    auth,
    client,
    dataFetcher,
    undefined,
    appFeatures,
    { messageEvents: undefined },
    undefined,
    undefined,
    options,
    subscription,
  );
  store.status = 'ready';
  store.logger.log = jest.fn();
  return {
    appFeatures,
    auth,
    dataFetcher,
    events,
    get,
    list,
    store,
    subscription,
  };
}

const respond = (list, records) =>
  list.mockResolvedValueOnce({ records, syncInfo: { syncToken: 'token' } });
const ids = (messages) => messages.map(({ id }) => id);

describe('MessageStore shared voicemail', () => {
  beforeEach(() => {
    watch.mockClear();
    jest.useFakeTimers();
  });

  afterEach(() => jest.useRealTimers());

  test('asks for shared messages in full syncs only', async () => {
    const { list, store } = setup();
    respond(list, [voicemail(1), voicemail(2, { owner })]);

    await store.fetchData();
    await store.fetchData();

    expect(list.mock.calls[0][0]).toEqual(
      expect.objectContaining({ syncType: 'FSync', owner: 'Any' }),
    );
    expect(list.mock.calls[1][0]).toEqual(
      expect.objectContaining({ syncType: 'ISync', syncToken: 'token' }),
    );
    expect(list.mock.calls[1][0]).not.toHaveProperty('owner');
    expect(ids(store.voicemailMessages).sort()).toEqual([1, 2]);
    expect(ids(store.sharedVoicemailMessages)).toEqual([2]);
    expect(store.hasSharedVoicemailAccess).toBe(true);
    expect(store.sharedVoicemailOwnerNames).toEqual({ 9: 'Support queue' });
  });

  test('syncs personal messages only without permission', async () => {
    const { list, store } = setup({ permission: false });

    await store.fetchData();
    await store.fetchData();

    expect(list.mock.calls[0][0]).not.toHaveProperty('owner');
    expect(list.mock.calls[1][0].syncType).toBe('ISync');
    expect(store.hasSharedVoicemailAccess).toBe(false);
  });

  test('replaces the stored messages by a full sync when access changes', async () => {
    const { appFeatures, list, store } = setup({ permission: false });
    respond(list, [voicemail(1)]);
    await store.fetchData();

    appFeatures.hasSharedVoicemailPermission = true;
    respond(list, [voicemail(1), voicemail(2, { owner })]);
    await store.fetchData();
    expect(list.mock.calls[1][0].syncType).toBe('FSync');
    expect(store.sharedVoicemailMessages).toHaveLength(1);

    appFeatures.hasSharedVoicemailPermission = false;
    respond(list, [voicemail(1)]);
    await store.fetchData();
    expect(list.mock.calls[2][0].syncType).toBe('FSync');
    expect(list.mock.calls[2][0]).not.toHaveProperty('owner');
    expect(ids(store.voicemailMessages)).toEqual([1]);
  });

  test('drops call queue SMS, and keeps the configured filter', async () => {
    const messagesFilter = jest.fn((records) =>
      records.filter(({ id }) => id !== 1),
    );
    const { list, store } = setup({ options: { messagesFilter } });
    respond(list, [
      voicemail(1),
      voicemail(2, { owner }),
      { ...voicemail(3, { owner }), type: 'SMS', conversation: { id: '30' } },
      { ...voicemail(4), type: 'SMS', conversation: { id: '40' } },
    ]);

    await store.fetchData();

    expect(messagesFilter).toHaveBeenCalled();
    expect(ids(store.allConversations).sort()).toEqual([2, 4]);
  });

  test('subscribes to the events only while permitted', () => {
    const { appFeatures, store, subscription } = setup({ permission: false });
    store.onInitOnce();
    expect(subscription.subscribe).not.toHaveBeenCalled();

    appFeatures.hasSharedVoicemailPermission = true;
    const [, select, onChange] = watch.mock.calls.at(-1);
    onChange(select());

    expect(subscription.subscribe).toHaveBeenCalledWith([
      SHARED_VOICEMAIL_EVENT_FILTER,
    ]);
    const [pattern] = subscription.fromMessage$.mock.calls[0];
    expect(pattern.test(`${SHARED_VOICEMAIL_EVENT_FILTER}?v=2`)).toBe(true);
    expect(pattern.test('/extension/~/voicemail')).toBe(false);
  });

  describe('events', () => {
    async function setupWithVoicemail() {
      const context = setup();
      respond(context.list, [voicemail(2, { owner })]);
      await context.store.fetchData();
      context.store.onInitOnce();
      context.list.mockClear();
      return context;
    }

    test('adds a voicemail of a known box at once, with the box name', async () => {
      const { events, store } = await setupWithVoicemail();

      events.next({
        ...voicemail('3'),
        eventType: 'Create',
        owner: { extensionId: 9 },
      });

      const added = store.voicemailMessages.find(({ id }) => id === 3);
      expect(added.owner.name).toBe('Support queue');
      expect(added).not.toHaveProperty('eventType');
    });

    test('leaves a voicemail of an unknown box to the sync', async () => {
      const { events, list, store } = await setupWithVoicemail();

      events.next({ ...voicemail(3), owner: { extensionId: '8' } });
      expect(ids(store.voicemailMessages)).toEqual([2]);

      const synced = { extensionId: '8', name: 'Sales' };
      respond(list, [voicemail(3, { owner: synced })]);
      jest.advanceTimersByTime(1000);
      await flush();
      expect(store.sharedVoicemailOwnerNames).toEqual({
        8: 'Sales',
        9: 'Support queue',
      });
    });

    test('updates a stored voicemail and keeps the fields the event misses', async () => {
      const { events, store } = await setupWithVoicemail();

      events.next({
        id: '2',
        readStatus: 'Read',
        lastModifiedTime: '2026-12-01T00:01:00.000Z',
        owner: { extensionId: '9' },
      });

      expect(store.voicemailMessages).toEqual([
        expect.objectContaining({ id: 2, readStatus: 'Read', owner }),
      ]);
    });

    test('removes a deleted voicemail, and ignores unknown or invalid ones', async () => {
      const { events, store } = await setupWithVoicemail();

      events.next({ id: 'invalid' });
      events.next({ ...voicemail(5, { owner }), availability: 'Deleted' });
      expect(ids(store.voicemailMessages)).toEqual([2]);

      events.next({ id: '2', availability: 'Deleted' });
      expect(store.voicemailMessages).toEqual([]);
    });

    test('syncs once per batch, and survives a failed sync', async () => {
      const { events, list, store } = await setupWithVoicemail();
      list.mockRejectedValueOnce(new Error('network'));

      events.next({ id: '2' });
      jest.advanceTimersByTime(500);
      events.next({ id: '2' });
      jest.advanceTimersByTime(999);
      expect(list).not.toHaveBeenCalled();
      jest.advanceTimersByTime(1);
      await flush();
      expect(list).toHaveBeenCalledTimes(1);
      expect(store.logger.error).toHaveBeenCalled();

      events.next({ id: '2' });
      jest.advanceTimersByTime(1000);
      await flush();
      expect(list).toHaveBeenCalledTimes(2);
    });

    test('ignores events once access is gone', async () => {
      const { appFeatures, events, list, store } = await setupWithVoicemail();
      appFeatures.hasSharedVoicemailPermission = false;

      events.next({ id: '2', availability: 'Deleted' });
      jest.advanceTimersByTime(1000);
      await flush();

      expect(ids(store.voicemailMessages)).toEqual([2]);
      expect(list).not.toHaveBeenCalled();
    });
  });
});

describe('MessageStore voicemail transcripts', () => {
  const uri = 'https://media.ringcentral.com/transcript/1';
  const transcribed = (fields = {}) => ({
    ...voicemail(1),
    vmTranscriptionStatus: 'Completed',
    attachments: [
      { id: 1, type: 'AudioRecording', uri: 'https://media.ringcentral.com/1' },
      { id: 2, type: 'AudioTranscription', uri },
    ],
    ...fields,
  });

  test('fetches a finished transcript once', async () => {
    const { get, store } = setup();

    await Promise.all([
      store.fetchVoicemailTranscription(transcribed()),
      store.fetchVoicemailTranscription(transcribed()),
    ]);
    await store.fetchVoicemailTranscription(transcribed());

    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith(uri);
    expect(store.voicemailTranscriptionMap['1']).toEqual({
      messageId: '1',
      status: 'completed',
      text: 'Hello there',
    });
  });

  const attachment = (value) => [{ type: 'AudioTranscription', uri: value }];
  test.each([
    ['in progress', { vmTranscriptionStatus: 'InProgress' }],
    ['failed', { vmTranscriptionStatus: 'Failed' }],
    ['of another type', { type: 'Fax' }],
    ['without attachment', { attachments: undefined }],
    ['on another host', { attachments: attachment('https://media.ringcentral.com.evil.test/1') }],
    ['on plain http', { attachments: attachment('http://media.ringcentral.com/1') }],
    ['with an invalid uri', { attachments: attachment('invalid') }],
  ])('does not fetch a transcript %s', async (_, fields) => {
    const { get, store } = setup();

    await store.fetchVoicemailTranscription(transcribed(fields));

    expect(get).not.toHaveBeenCalled();
    expect(store.voicemailTranscriptionMap).toEqual({});
  });

  test('has no text while fetching or after a failure, and can retry', async () => {
    const { get, store } = setup();
    get.mockRejectedValueOnce(new Error('network'));

    const request = store.fetchVoicemailTranscription(transcribed());
    expect(store.voicemailTranscriptionMap['1']).toEqual({
      messageId: '1',
      status: 'fetching',
    });
    await request;
    expect(store.voicemailTranscriptionMap['1']).toEqual({
      messageId: '1',
      status: 'failed',
    });

    await store.fetchVoicemailTranscription(transcribed());
    expect(store.voicemailTranscriptionMap['1'].text).toBe('Hello there');
  });

  test('keeps the latest 20 transcripts', async () => {
    const { store } = setup();

    for (let id = 1; id <= 21; id += 1) {
      await store.fetchVoicemailTranscription(transcribed({ id }));
    }

    expect(store.voicemailTranscriptions).toHaveLength(20);
    expect(store.voicemailTranscriptionMap['1']).toBeUndefined();
    expect(store.voicemailTranscriptionMap['21']).toBeDefined();
  });

  test('clears on reset, and drops a response that arrives after logout', async () => {
    const { auth, store } = setup();
    const request = store.fetchVoicemailTranscription(transcribed());

    auth.loggedIn = false;
    await store.onReset();
    await request;

    expect(store.voicemailTranscriptions).toEqual([]);
  });
});
