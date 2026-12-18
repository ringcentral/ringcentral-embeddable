const messageTypes = require('@ringcentral-integration/commons/enums/messageTypes').default;
const { syncTypes } = require('@ringcentral-integration/commons/enums/syncTypes');
const { subscriptionFilters } = require('@ringcentral-integration/commons/enums/subscriptionFilters');
const { setStagedState } = require('@ringcentral-integration/core/lib/usm-redux/utils');
const { normalizeRecord } = require('@ringcentral-integration/commons/lib/messageHelper');

jest.mock('@ringcentral-integration/widgets/modules/ConversationsUI', () => ({
  ConversationsUI: class BaseConversationsUI {
    constructor(deps) {
      this._deps = deps;
    }

    getUIProps() {
      return {};
    }

    getUIFunctions() {
      return {};
    }
  },
}));

jest.mock('../../src/components/MainViewPanel/i18n', () => ({
  getString: jest.fn((key) => key),
}));

const {
  SHARED_VOICEMAIL_EVENT_FILTER,
  isSharedVoicemailEvent,
  normalizeSharedVoicemailRecord,
} = require('../../src/lib/sharedVoicemail');
const { MessageStore } = require('../../src/modules/MessageStore');
const { Conversations } = require('../../src/modules/Conversations');
const { ConversationsUI } = require('../../src/modules/ConversationsUI');

const MY_EXTENSION_ID = '101';
const OWNER_EXTENSION_ID = '202';

function setValue(target, key, value) {
  Object.defineProperty(target, key, {
    configurable: true,
    writable: true,
    value,
  });
}

function createSharedVoicemailRecord(overrides = {}) {
  return {
    id: 3001,
    type: messageTypes.voiceMail,
    direction: 'Inbound',
    readStatus: 'Unread',
    availability: 'Alive',
    messageStatus: 'Received',
    creationTime: '2026-12-17T08:00:00.000Z',
    lastModifiedTime: '2026-12-17T08:00:00.000Z',
    uri: `https://platform.ringcentral.com/restapi/v1.0/account/1/extension/${OWNER_EXTENSION_ID}/message-store/3001`,
    owner: { extensionId: OWNER_EXTENSION_ID },
    attachments: [{
      id: 4001,
      type: 'AudioRecording',
      uri: `https://media.ringcentral.com/restapi/v1.0/account/1/extension/${OWNER_EXTENSION_ID}/message-store/3001/content/4001`,
    }],
    ...overrides,
  };
}

// Shape of a real `/shared-voicemail` notification body (ids and numbers are made up)
function createNotificationBody(overrides = {}) {
  return {
    uri: `https://api.ringcentral.com/restapi/v1.0/account/1/extension/${OWNER_EXTENSION_ID}/message-store/3001`,
    id: 3001,
    to: [{
      phoneNumber: '+16505550100',
      extensionNumber: '10700',
      name: '(650) 555-0100 * 10700 (Front Desk)',
    }],
    from: {
      phoneNumber: '+16505550199',
      name: 'Caller',
    },
    type: 'VoiceMail',
    creationTime: '2026-12-17T08:43:21.000Z',
    readStatus: 'Unread',
    priority: 'Normal',
    attachments: [{
      id: 3001,
      uri: `https://media.ringcentral.com/restapi/v1.0/account/1/extension/${OWNER_EXTENSION_ID}/message-store/3001/content/3001`,
      type: 'AudioRecording',
      contentType: 'audio/mpeg',
      vmDuration: 15,
    }],
    direction: 'Inbound',
    availability: 'Alive',
    messageStatus: 'Received',
    lastModifiedTime: '2026-12-17T08:43:22.522Z',
    vmTranscriptionStatus: 'InProgress',
    eventType: 'Create',
    owner: { extensionId: OWNER_EXTENSION_ID },
    private: false,
    ...overrides,
  };
}

// A shared voicemail already in the store, synced from REST (has owner name)
const STORED_FRONT_DESK_VOICEMAIL = {
  id: 1000,
  conversationId: '1000',
  type: messageTypes.voiceMail,
  owner: { extensionId: OWNER_EXTENSION_ID, name: 'Front Desk' },
  unreadCounts: 0,
};

function createMessageStore(overrides = {}) {
  const {
    appFeatures = {},
    syncInfo = null,
    conversationStore = {},
    voicemailMessages = [STORED_FRONT_DESK_VOICEMAIL],
    ...directOverrides
  } = overrides;
  const list = jest.fn(async () => ({ records: [], syncInfo: {} }));
  const store = Object.create(MessageStore.prototype);
  Object.assign(store, {
    _conversationLoadLength: 2,
    _conversationsLoadLength: 3,
    _daySpan: 7,
    _source: 'messageStore',
    _sharedVoicemailSyncTimeout: null,
    _deps: {
      appFeatures: {
        hasCallQueueSmsRecipientPermission: false,
        hasSharedVoicemailPermission: true,
        hasSharedMessageStorePermission: true,
        ...appFeatures,
      },
      auth: { ownerId: MY_EXTENSION_ID },
      client: {
        account: jest.fn(() => ({
          extension: jest.fn(() => ({
            messageSync: jest.fn(() => ({ list })),
          })),
        })),
      },
      dataFetcherV2: {
        fetchData: jest.fn(),
        updateData: jest.fn(),
      },
      subscription: {
        message: null,
        subscribe: jest.fn(),
      },
      tabManager: { active: true },
    },
    _dispatchMessageHandlers: jest.fn(),
    _messagesFilter: jest.fn((records) => records),
    _processRawConversationList: jest.fn(({ records }) => records),
    _processRawConversationStore: jest.fn(({ records }) => records),
    fetchData: jest.fn(),
    ...directOverrides,
  });
  setValue(store, '_hasPermission', true);
  setValue(store, 'ready', true);
  setValue(store, 'syncInfo', syncInfo);
  setValue(store, 'conversationStore', conversationStore);
  setValue(store, 'data', { conversationList: [], conversationStore, syncInfo });
  setValue(store, 'voicemailMessages', voicemailMessages);
  store._testList = list;
  return store;
}

describe('shared voicemail helpers', () => {
  it('matches shared voicemail event filters', () => {
    expect(isSharedVoicemailEvent(SHARED_VOICEMAIL_EVENT_FILTER)).toBe(true);
    expect(isSharedVoicemailEvent('/restapi/v1.0/account/1/extension/101/shared-voicemail?v=2')).toBe(true);
    expect(isSharedVoicemailEvent('/restapi/v1.0/account/~/extension/~/message-store')).toBe(false);
    expect(isSharedVoicemailEvent('/restapi/v1.0/account/~/extension/~/shared-voicemail-x')).toBe(false);
    expect(isSharedVoicemailEvent(undefined)).toBe(false);
  });

  it('rewrites owner extension URIs and fills owner name', () => {
    const record = createSharedVoicemailRecord();
    const normalized = normalizeSharedVoicemailRecord(record, MY_EXTENSION_ID, {
      [OWNER_EXTENSION_ID]: 'Front Desk',
    });

    expect(normalized.uri).toBe('https://platform.ringcentral.com/restapi/v1.0/account/1/extension/101/message-store/3001');
    expect(normalized.attachments[0].uri).toBe(
      'https://media.ringcentral.com/restapi/v1.0/account/1/extension/101/message-store/3001/content/4001',
    );
    expect(normalized.owner).toEqual({ extensionId: OWNER_EXTENSION_ID, name: 'Front Desk' });
    // does not mutate the input
    expect(record.uri).toContain(`/extension/${OWNER_EXTENSION_ID}/`);
  });

  it('keeps personal records and existing owner names unchanged', () => {
    const personal = { id: 1, uri: 'https://platform/extension/101/message-store/1' };
    expect(normalizeSharedVoicemailRecord(personal, MY_EXTENSION_ID)).toBe(personal);

    const named = createSharedVoicemailRecord({
      owner: { extensionId: OWNER_EXTENSION_ID, name: 'Server Name' },
    });
    expect(normalizeSharedVoicemailRecord(named, MY_EXTENSION_ID, {
      [OWNER_EXTENSION_ID]: 'Grant Name',
    }).owner.name).toBe('Server Name');
  });
});

describe('MessageStore shared voicemail', () => {
  beforeEach(() => {
    setStagedState({});
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
    setStagedState(undefined);
    jest.restoreAllMocks();
  });

  it('subscribes to shared voicemail events only with permission', () => {
    const store = createMessageStore();
    store.onInit();
    expect(store._deps.subscription.subscribe).toHaveBeenCalledWith([
      subscriptionFilters.messageStore,
      SHARED_VOICEMAIL_EVENT_FILTER,
    ]);

    const noPermissionStore = createMessageStore({
      appFeatures: { hasSharedVoicemailPermission: false },
    });
    noPermissionStore.onInit();
    expect(noPermissionStore._deps.subscription.subscribe).toHaveBeenCalledWith([
      subscriptionFilters.messageStore,
    ]);
  });

  it('full syncs with owner=Any and keeps it for incremental syncs', async () => {
    const store = createMessageStore();

    const result = await store._syncFunction({
      conversationLoadLength: 2,
      recordCount: 3,
    });
    expect(store._testList).toHaveBeenCalledWith({
      recordCountPerConversation: 2,
      recordCount: 3,
      syncType: syncTypes.fSync,
      owner: 'Any',
    });
    expect(result.syncInfo).toEqual({ owner: 'Any' });

    store.syncInfo = { syncToken: 'token', owner: 'Any' };
    const iSyncResult = await store._syncFunction({
      conversationLoadLength: 2,
      recordCount: 3,
      syncToken: 'token',
    });
    expect(store._testList).toHaveBeenLastCalledWith({
      syncToken: 'token',
      syncType: syncTypes.iSync,
    });
    expect(iSyncResult.syncInfo.owner).toBe('Any');
  });

  it('does not send owner without shared message access', async () => {
    const store = createMessageStore({
      appFeatures: {
        hasSharedVoicemailPermission: false,
        hasSharedMessageStorePermission: false,
      },
    });
    await store._syncFunction({ conversationLoadLength: 2, recordCount: 3 });
    expect(store._testList.mock.calls[0][0].owner).toBeUndefined();
  });

  it('forces a full sync when shared message access changes', () => {
    expect(createMessageStore({
      syncInfo: { syncToken: 'token' },
    })._shouldForceFullSync()).toBe(true);
    expect(createMessageStore({
      syncInfo: { syncToken: 'token', owner: 'Any' },
    })._shouldForceFullSync()).toBe(false);
    expect(createMessageStore({
      appFeatures: { hasSharedMessageStorePermission: false },
      syncInfo: { syncToken: 'token', owner: 'Any' },
    })._shouldForceFullSync()).toBe(true);
    expect(createMessageStore({
      appFeatures: { hasSharedMessageStorePermission: false },
      syncInfo: { syncToken: 'token' },
    })._shouldForceFullSync()).toBe(false);
  });

  it('runs a full sync with normalized records', async () => {
    const store = createMessageStore({
      syncInfo: { syncToken: 'token', owner: 'Personal' },
    });
    store._syncFunction = jest.fn(async () => ({
      records: [createSharedVoicemailRecord()],
      syncInfo: { syncToken: 'new-token', owner: 'Any' },
    }));

    await store._syncData();

    expect(store._syncFunction).toHaveBeenCalledWith(expect.objectContaining({ syncToken: null }));
    const [{ records }] = store._processRawConversationStore.mock.calls[0];
    expect(records[0].attachments[0].uri).toContain(`/extension/${MY_EXTENSION_ID}/`);
    expect(records[0].owner.name).toBe('Front Desk');
  });

  it('pushes a new shared voicemail at once, keyed by message id', () => {
    const store = createMessageStore();
    const pushMessages = jest.spyOn(store, 'pushMessages').mockImplementation(() => {});

    // Same shape as a real `/shared-voicemail` Create notification body
    store._handleSharedVoicemailNotification(createNotificationBody({ id: '3001' }));

    const [[pushed]] = pushMessages.mock.calls[0];
    expect(pushed.id).toBe(3001);
    expect(pushed.eventType).toBeUndefined();
    expect(pushed.uri).toContain(`/extension/${MY_EXTENSION_ID}/`);
    expect(pushed.attachments[0].uri).toContain(`/extension/${MY_EXTENSION_ID}/`);
    expect(pushed.owner).toEqual({ extensionId: OWNER_EXTENSION_ID, name: 'Front Desk' });
    expect(normalizeRecord(pushed).conversationId).toBe('3001');

    // batched re-sync
    store._handleSharedVoicemailNotification(createNotificationBody({ id: 3002 }));
    expect(store.fetchData).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1000);
    expect(store.fetchData).toHaveBeenCalledTimes(1);
    expect(store.fetchData).toHaveBeenCalledWith({ passive: true });
  });

  it('leaves a voicemail of an unknown box to the re-sync for its name', () => {
    const store = createMessageStore({ voicemailMessages: [] });
    const pushMessages = jest.spyOn(store, 'pushMessages').mockImplementation(() => {});

    store._handleSharedVoicemailNotification(createNotificationBody());

    expect(pushMessages).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1000);
    expect(store.fetchData).toHaveBeenCalledWith({ passive: true });
  });

  it('updates a stored shared voicemail and keeps its owner name', () => {
    const stored = normalizeRecord({
      ...createSharedVoicemailRecord(),
      owner: { extensionId: OWNER_EXTENSION_ID, name: 'Front Desk' },
      vmTranscriptionStatus: 'InProgress',
    });
    const store = createMessageStore({
      voicemailMessages: [],
      conversationStore: { 3001: [stored] },
    });
    const pushMessages = jest.spyOn(store, 'pushMessages').mockImplementation(() => {});

    store._handleSharedVoicemailNotification(createNotificationBody({
      eventType: 'Update',
      readStatus: 'Read',
      vmTranscriptionStatus: 'Completed',
      lastModifiedTime: '2026-12-17T08:50:00.000Z',
    }));

    const [[pushed]] = pushMessages.mock.calls[0];
    const message = normalizeRecord(pushed);
    expect(message.conversationId).toBe('3001');
    expect(message.readStatus).toBe('Read');
    expect(message.vmTranscriptionStatus).toBe('Completed');
    expect(message.owner).toEqual({ extensionId: OWNER_EXTENSION_ID, name: 'Front Desk' });
    expect(message.lastModifiedTime).toBeGreaterThan(stored.lastModifiedTime);
  });

  it('removes a deleted shared voicemail', () => {
    const stored = normalizeRecord(createSharedVoicemailRecord());
    const store = createMessageStore({
      conversationStore: { 3001: [stored] },
    });
    const pushMessages = jest.spyOn(store, 'pushMessages').mockImplementation(() => {});

    // Deleted notifications can be incomplete
    store._handleSharedVoicemailNotification({
      id: 3001,
      availability: 'Deleted',
      owner: { extensionId: OWNER_EXTENSION_ID },
      eventType: 'Update',
    });
    const [[pushed]] = pushMessages.mock.calls[0];
    expect(normalizeRecord(pushed)).toMatchObject({
      id: 3001,
      conversationId: '3001',
      availability: 'Deleted',
    });

    // unknown messages: nothing to change locally, only re-sync
    pushMessages.mockClear();
    store._handleSharedVoicemailNotification({ id: 9999, availability: 'Deleted' });
    store._handleSharedVoicemailNotification({ id: 'not-a-number' });
    expect(pushMessages).not.toHaveBeenCalled();
  });

  it('removes a voicemail with the real Deleted event through upstream processing', () => {
    const stored = normalizeRecord({
      ...createSharedVoicemailRecord(),
      owner: { extensionId: OWNER_EXTENSION_ID, name: 'Front Desk' },
    });
    const other = normalizeRecord({
      ...createSharedVoicemailRecord(),
      id: 3002,
      uri: undefined,
      attachments: [],
      creationTime: '2026-12-17T07:00:00.000Z',
    });
    const conversationStore = { 3001: [stored], 3002: [other] };
    const store = createMessageStore({
      conversationStore,
      _processRawConversationList: MessageStore.prototype._processRawConversationList,
      _processRawConversationStore: MessageStore.prototype._processRawConversationStore,
    });
    setValue(store, 'data', {
      conversationList: [
        { id: '3001', creationTime: stored.creationTime, type: stored.type, messageId: 3001 },
        { id: '3002', creationTime: other.creationTime, type: other.type, messageId: 3002 },
      ],
      conversationStore,
      syncInfo: null,
    });

    // Real `/shared-voicemail` Deleted body: no lastModifiedTime, uri or attachments
    store._handleSharedVoicemailNotification({
      id: 3001,
      type: 'VoiceMail',
      availability: 'Deleted',
      eventType: 'Update',
      owner: { extensionId: OWNER_EXTENSION_ID },
      private: false,
    });

    const [, data] = store._deps.dataFetcherV2.updateData.mock.calls[0];
    expect(Object.keys(data.conversationStore)).toEqual(['3002']);
    expect(data.conversationList.map((item) => item.id)).toEqual(['3002']);
  });

  it('normalizes read/unread API responses pushed into the store', () => {
    const store = createMessageStore();
    // Real `PUT message-store/{id}` response shape: `uri` is on my extension,
    // attachment URIs stay on the box owner's extension.
    const response = {
      ...createSharedVoicemailRecord(),
      uri: `https://platform.example.com/restapi/v1.0/account/1/extension/${MY_EXTENSION_ID}/message-store/3001`,
      readStatus: 'Read',
      owner: { extensionId: OWNER_EXTENSION_ID, name: 'Front Desk', extensionType: 'Department' },
    };
    const callQueueSms = {
      id: 4001,
      type: messageTypes.sms,
      uri: `https://platform.example.com/restapi/v1.0/account/1/extension/${OWNER_EXTENSION_ID}/message-store/4001`,
      owner: { extensionId: OWNER_EXTENSION_ID, name: 'Support queue' },
      conversation: { id: '5001' },
    };

    store.pushMessages([response, callQueueSms]);

    const [{ records }] = store._processRawConversationStore.mock.calls[0];
    expect(records[0].uri).toBe(response.uri);
    expect(records[0].attachments.every(
      (attachment) => attachment.uri.includes(`/extension/${MY_EXTENSION_ID}/`),
    )).toBe(true);
    expect(records[0].owner.name).toBe('Front Desk');
    expect(records[1]).toBe(callQueueSms);
    expect(store._dispatchMessageHandlers).toHaveBeenCalledWith(records);
  });

  it('routes shared voicemail subscription messages to the handler', () => {
    const store = createMessageStore();
    const handler = jest.spyOn(store, '_handleSharedVoicemailNotification').mockImplementation(() => {});
    const body = createSharedVoicemailRecord();

    store._onSubscriptionMessage({
      event: '/restapi/v1.0/account/1/extension/101/shared-voicemail?v=2',
      body,
    });
    expect(handler).toHaveBeenCalledWith(body);

    handler.mockClear();
    store._deps.tabManager.active = false;
    store._onSubscriptionMessage({
      event: '/restapi/v1.0/account/1/extension/101/shared-voicemail',
      body,
    });
    expect(handler).not.toHaveBeenCalled();
  });

  it('collects shared voicemails and box names', () => {
    const store = createMessageStore({
      voicemailMessages: [
        { id: 'personal', owner: undefined, unreadCounts: 1 },
        { id: 'shared-1', owner: { extensionId: '202', name: 'Front Desk' }, unreadCounts: 2 },
        { id: 'shared-2', owner: { extensionId: '303' }, unreadCounts: 3 },
      ],
    });
    expect(store.sharedVoicemailConversations).toHaveLength(2);
    expect(store.sharedVoicemailOwnerNames).toEqual({ 202: 'Front Desk' });
    expect(store.hasSharedVoicemailAccess).toBe(true);

    expect(createMessageStore({
      voicemailMessages: [{ id: 'personal', unreadCounts: 1 }],
    }).hasSharedVoicemailAccess).toBe(false);
    expect(createMessageStore({
      appFeatures: { hasSharedVoicemailPermission: false },
    }).hasSharedVoicemailAccess).toBe(false);
  });
});

function createConversations(overrides = {}) {
  const {
    filteredConversations,
    hasSharedVoicemailAccess = true,
    hasSharedVoicemailPermission = true,
    records = [],
    ...directOverrides
  } = overrides;
  const list = jest.fn(async () => ({ records }));
  const conversations = Object.create(Conversations.prototype);
  Object.assign(conversations, {
    _daySpan: 7,
    _olderDataExisted: true,
    _olderMessagesExisted: true,
    _perPage: 10,
    currentPage: 1,
    ownerFilter: 'Threads',
    searchFilter: 'All',
    typeFilter: messageTypes.voiceMail,
    _deps: {
      client: {
        account: jest.fn(() => ({
          extension: jest.fn(() => ({
            messageStore: jest.fn(() => ({ list })),
          })),
        })),
      },
      messageStore: {
        hasSharedAccess: false,
        hasSharedVoicemailAccess,
        hasSharedVoicemailPermission,
        sharedSmsConversations: [],
        normalizeSharedVoicemailRecords: jest.fn((items) => items.map((item) => ({
          ...item,
          normalized: true,
        }))),
      },
      messageThreads: { threads: [] },
    },
    _fetchOldConversationsSuccess: jest.fn(),
    _updateFetchConversationsStatus: jest.fn(),
    loadNextPage: jest.fn(),
    updateSearchFilter: jest.fn(),
    ...directOverrides,
  });
  setValue(conversations, 'filteredConversations', filteredConversations || [
    { id: 'personal', owner: null, unreadCounts: 1, conversationMatches: [] },
    { id: 'shared', owner: { extensionId: '202' }, unreadCounts: 0, conversationMatches: [] },
  ]);
  setValue(conversations, 'formattedMessageThreads', []);
  setValue(conversations, 'loadingOldConversations', false);
  setValue(conversations, 'earliestTime', new Date('2026-12-10T00:00:00.000Z').getTime());
  conversations._testList = list;
  return conversations;
}

describe('Conversations shared voicemail', () => {
  beforeEach(() => {
    setStagedState({});
  });

  afterEach(() => {
    setStagedState(undefined);
  });

  it('shows shared voicemails in All and filters them with Shared', () => {
    const conversations = createConversations();
    expect(conversations.pagingConversations.map((c) => c.id)).toEqual(['personal', 'shared']);

    conversations.searchFilter = 'Shared';
    expect(conversations.pagingConversations.map((c) => c.id)).toEqual(['shared']);

    conversations.searchFilter = 'Unread';
    expect(conversations.pagingConversations.map((c) => c.id)).toEqual(['personal']);
  });

  it('loads older personal and shared voicemails and normalizes them', async () => {
    const conversations = createConversations({
      records: [{ id: 'older', owner: { extensionId: '202' } }],
    });

    await conversations.fetchOldConversations();

    expect(conversations._testList).toHaveBeenCalledWith(expect.objectContaining({
      messageType: [messageTypes.voiceMail],
      owner: 'Any',
    }));
    expect(conversations._fetchOldConversationsSuccess).toHaveBeenCalledWith(
      [{ id: 'older', owner: { extensionId: '202' }, normalized: true }],
      expect.anything(),
    );
  });

  it('loads older shared voicemails only with the Shared filter', async () => {
    const conversations = createConversations({ searchFilter: 'Shared' });
    await conversations.fetchOldConversations();
    expect(conversations._testList.mock.calls[0][0].owner).toBe('Shared');
  });

  it('does not send owner without shared voicemail permission or on other pages', async () => {
    const noPermission = createConversations({ hasSharedVoicemailPermission: false });
    await noPermission.fetchOldConversations();
    expect(noPermission._testList.mock.calls[0][0].owner).toBeUndefined();

    const faxPage = createConversations({ typeFilter: messageTypes.fax });
    await faxPage.fetchOldConversations();
    expect(faxPage._testList.mock.calls[0][0].owner).toBeUndefined();
  });
});

function createConversationsUIDeps(overrides = {}) {
  return {
    appFeatures: {},
    conversationLogger: { loggerSourceReady: false, ...overrides.conversationLogger },
    conversations: {
      typeFilter: messageTypes.voiceMail,
      ownerFilter: 'Threads',
      hasSharedSmsAccess: false,
      hasMessageThreadsPermission: true,
      hasSharedVoicemailAccess: true,
      updateOwnerFilter: jest.fn(),
      ...overrides.conversations,
    },
    locale: { currentLocale: 'en-US' },
    messageStore: {
      personalTextUnreadCounts: 1,
      sharedTextUnreadCounts: 0,
    },
    messageThreads: { unreadCounts: 4 },
  };
}

describe('ConversationsUI shared voicemail filter', () => {
  it('adds a Shared search filter on the voicemail page, with no owner tabs', () => {
    const conversationsUI = new ConversationsUI(createConversationsUIDeps());
    expect(conversationsUI.ownerTabs).toEqual([]);
    // Threads filters belong to the text page only
    expect(conversationsUI.searchFilterList).toEqual(['All', 'Unread', 'Shared']);

    const withLogger = new ConversationsUI(createConversationsUIDeps({
      conversationLogger: { loggerSourceReady: true },
    }));
    expect(withLogger.searchFilterList).toEqual(['All', 'UnLogged', 'Unread', 'Shared']);
  });

  it('has no Shared filter without a shared voicemail', () => {
    const conversationsUI = new ConversationsUI(createConversationsUIDeps({
      conversations: { hasSharedVoicemailAccess: false },
    }));
    expect(conversationsUI.searchFilterList).toEqual(['All', 'Unread']);
  });

  it('keeps text tabs and filters on the text page', () => {
    const conversationsUI = new ConversationsUI(createConversationsUIDeps({
      conversations: { typeFilter: messageTypes.text },
    }));
    expect(conversationsUI.ownerTabs.map((tab) => tab.value)).toEqual(['Personal', 'Threads']);
    expect(conversationsUI.searchFilterList).toContain('Resolved');
    expect(conversationsUI.searchFilterList).not.toContain('Shared');
  });
});
