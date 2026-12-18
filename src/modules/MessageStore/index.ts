import { Module } from '@ringcentral-integration/commons/lib/di';
import {
  action,
  state,
  computed,
  watch,
} from '@ringcentral-integration/core';
import {
  MessageStore as MessageStoreBase,
} from '@ringcentral-integration/commons/modules/MessageStore';
import messageTypes from '@ringcentral-integration/commons/enums/messageTypes';
import messageDirection from '@ringcentral-integration/commons/enums/messageDirection';
import { sleep } from '@ringcentral-integration/utils';
import { syncTypes } from '@ringcentral-integration/commons/enums/syncTypes';
import { subscriptionFilters } from '@ringcentral-integration/commons/enums/subscriptionFilters';
import { messageIsDeleted } from '@ringcentral-integration/commons/lib/messageHelper';

import {
  SHARED_VOICEMAIL_EVENT_FILTER,
  isSharedVoicemailEvent,
  normalizeSharedVoicemailRecord,
} from '../../lib/sharedVoicemail';

import type {
  MessageSyncList,
} from '@ringcentral-integration/commons/interfaces/MessageStore.model';
import type {
  SyncFunctionOptions,
} from '@ringcentral-integration/commons/modules/MessageStore/MessageStore.interface';

// reference: https://developers.ringcentral.com/api-reference/Message-Store/syncMessages
const INVALID_TOKEN_ERROR_CODES = ['CMN-101', 'MSG-333', 'MSG-411'];

// Batch shared voicemail notifications before re-syncing (same as the RingCentral app)
const SHARED_VOICEMAIL_SYNC_DELAY = 1000;

type GetSyncParamsOptions = Pick<
  SyncFunctionOptions,
  Exclude<keyof SyncFunctionOptions, 'receivedRecordsLength'>
>;

interface SyncParams {
  syncToken?: string;
  syncType: string;
  recordCountPerConversation?: GetSyncParamsOptions['conversationLoadLength'];
  recordCount?: GetSyncParamsOptions['recordCount'];
  dateFrom?: string;
  dateTo?: string;
  // Any: personal + shared messages (call queue SMS and shared voicemail box)
  owner?: 'Any' | 'Personal' | 'Shared';
}

const getSyncParams = ({
  recordCount,
  conversationLoadLength,
  dateFrom,
  dateTo,
  syncToken,
  hasSharedAccess,
}: GetSyncParamsOptions) => {
  if (syncToken) {
    return {
      syncToken,
      syncType: syncTypes.iSync,
    } as SyncParams;
  }
  const params: SyncParams = {
    recordCountPerConversation: conversationLoadLength,
    syncType: syncTypes.fSync,
  };
  if (hasSharedAccess) {
    params.owner = 'Any';
  }
  if (recordCount) {
    params.recordCount = recordCount;
  }
  if (dateFrom) {
    params.dateFrom = dateFrom.toISOString();
  }
  if (dateTo) {
    params.dateTo = dateTo.toISOString();
  }
  return params;
};

@Module({
  name: 'MessageStore',
  deps: [],
})
export class MessageStore extends MessageStoreBase {
  private _sharedVoicemailSyncTimeout: ReturnType<typeof setTimeout> | null = null;

  get hasSharedAccess() {
    return this._deps.appFeatures.hasSharedMessageStorePermission;
  }

  get hasSharedSmsAccess() {
    return !!this._deps.appFeatures.hasCallQueueSmsRecipientPermission;
  }

  get hasSharedVoicemailPermission() {
    return !!this._deps.appFeatures.hasSharedVoicemailPermission;
  }

  get syncOwner() {
    return this.syncInfo?.owner;
  }

  override onInit() {
    if (this._hasPermission) {
      const filters = [subscriptionFilters.messageStore];
      if (this.hasSharedSmsAccess) {
        filters.push('/restapi/v1.0/account/~/extension/~/shared-sms');
      }
      if (this.hasSharedVoicemailPermission) {
        filters.push(SHARED_VOICEMAIL_EVENT_FILTER);
      }
      this._deps.subscription.subscribe(filters);
    }
  }

  onReset() {
    this._clearSharedVoicemailSyncTimeout();
  }

  override onInitOnce() {
    if (this._deps.connectivityMonitor) {
      watch(
        this,
        () => this._deps.connectivityMonitor.connectivity,
        (newValue) => {
          if (this.ready && this._deps.connectivityMonitor.ready && newValue) {
            this._deps.dataFetcherV2.fetchData(this._source);
          }
        },
      );
    }
    watch(
      this,
      () => this._deps.subscription.message,
      (newValue) => this._onSubscriptionMessage(newValue),
    );
  }

  _onSubscriptionMessage(newValue) {
    if (
      !this.ready ||
      (this._deps.tabManager && !this._deps.tabManager.active)
    ) {
      return;
    }
    const accountExtensionEndPoint = /\/message-store$/;
    if (
      newValue &&
      accountExtensionEndPoint.test(newValue.event) &&
      newValue.body?.changes
    ) {
      this.fetchData({ passive: true });
    } else if (
      newValue &&
      newValue.event.indexOf('/shared-sms') !== -1 &&
      newValue.body
    ) {
      this.pushMessages([{
        ...newValue.body,
        id: Number.parseInt(newValue.body.id, 10), // Fix different id type in shared sms notification
      }]);
      this.fetchData({ passive: true });
    } else if (
      newValue &&
      isSharedVoicemailEvent(newValue.event) &&
      newValue.body
    ) {
      this._handleSharedVoicemailNotification(newValue.body);
    }
  }

  /**
   * Shared voicemail box names by owner extension id, from stored messages.
   * Push notifications have no `owner.name`, REST records have it.
   */
  @computed((that: MessageStore) => [that.sharedVoicemailConversations])
  get sharedVoicemailOwnerNames(): Record<string, string> {
    return this.sharedVoicemailConversations.reduce((acc, conversation) => {
      const { extensionId, name } = conversation.owner || {};
      if (extensionId && name) {
        acc[String(extensionId)] = name;
      }
      return acc;
    }, {} as Record<string, string>);
  }

  /**
   * Rewrite shared voicemail URIs to the current extension and fill owner name.
   */
  normalizeSharedVoicemailRecords<T extends { owner?: any }>(records: T[] = []): T[] {
    if (!records || records.length === 0) {
      return records;
    }
    if (!records.some((record: any) => record?.owner?.extensionId && record.type === messageTypes.voiceMail)) {
      return records;
    }
    const ownerNames = this.sharedVoicemailOwnerNames;
    return records.map((record) => normalizeSharedVoicemailRecord(
      record as any,
      this._deps.auth.ownerId,
      ownerNames,
    ));
  }

  _findStoredMessage(messageId: number) {
    const conversationStore = this.conversationStore || {};
    const conversationIds = Object.keys(conversationStore);
    for (let i = 0; i < conversationIds.length; i += 1) {
      const message = (conversationStore[conversationIds[i]] || []).find(
        (item) => item.id === messageId,
      );
      if (message) {
        return message;
      }
    }
    return null;
  }

  /**
   * Handle `/shared-voicemail` notification: apply the change locally at once,
   * then re-sync (batched) because push delivery is not reliable.
   * Voicemail has no conversation id, so the message id is the conversation key
   * for both pushed and synced records.
   */
  _handleSharedVoicemailNotification(body: any) {
    const id = Number.parseInt(String(body.id), 10);
    if (Number.isNaN(id)) {
      return;
    }
    const { eventType, ...record } = body;
    const stored = this._findStoredMessage(id);
    if (stored) {
      // Deleted/updated notifications can miss fields, merge with stored record
      this.pushMessages([{
        ...stored,
        ...record,
        id,
        owner: { ...stored.owner, ...record.owner },
      }]);
    } else if (record.creationTime && !messageIsDeleted(record)) {
      const [message] = this.normalizeSharedVoicemailRecords([{ ...record, id }]);
      // A synced record with the same lastModifiedTime does not replace a stored
      // one, so only push when the box name is known; otherwise let the re-sync
      // add it (the passive sync also dispatches the new message handlers).
      if (!message.owner || message.owner.name) {
        this.pushMessages([message]);
      }
    }
    this._scheduleSharedVoicemailSync();
  }

  _scheduleSharedVoicemailSync() {
    this._clearSharedVoicemailSyncTimeout();
    this._sharedVoicemailSyncTimeout = setTimeout(() => {
      this._sharedVoicemailSyncTimeout = null;
      this.fetchData({ passive: true });
    }, SHARED_VOICEMAIL_SYNC_DELAY);
  }

  _clearSharedVoicemailSyncTimeout() {
    if (this._sharedVoicemailSyncTimeout) {
      clearTimeout(this._sharedVoicemailSyncTimeout);
      this._sharedVoicemailSyncTimeout = null;
    }
  }

  async _syncFunction({
    recordCount,
    conversationLoadLength,
    dateFrom,
    dateTo,
    syncToken,
    receivedRecordsLength = 0,
  }: SyncFunctionOptions): Promise<MessageSyncList> {
    const params = getSyncParams({
      recordCount,
      conversationLoadLength,
      dateFrom,
      dateTo,
      syncToken,
      hasSharedAccess: this.hasSharedAccess,
    });
    const owner = syncToken ? this.syncOwner : params.owner;
    const { records, syncInfo = {} }: MessageSyncList = await this._deps.client
      .account()
      .extension()
      .messageSync()
      .list(params);
    receivedRecordsLength += records.length;
    if (!syncInfo.olderRecordsExist || receivedRecordsLength >= recordCount) {
      return {
        records,
        syncInfo: {
          ...syncInfo,
          owner,
        },
      };
    }
    await sleep(500);
    const olderDateTo = new Date(records[records.length - 1].creationTime);
    const olderRecordResult = await this._syncFunction({
      conversationLoadLength,
      dateFrom,
      dateTo: olderDateTo,
    });
    return {
      records: records.concat(olderRecordResult.records),
      syncInfo: {
        ...syncInfo,
        owner,
      },
    };
  }

  /**
   * The sync token keeps the owner filter of its full sync, so run a full
   * sync when shared message access (call queue SMS or shared voicemail) changes:
   * get shared messages firstly, or drop them after permission removed.
   */
  _shouldForceFullSync() {
    return !!this.hasSharedAccess !== (this.syncOwner === 'Any');
  }

  // TODO: fix sync token error issue
  override async _syncData({ dateTo = null as Date, passive = false } = {}) {
    const conversationsLoadLength = this._conversationsLoadLength;
    const conversationLoadLength = this._conversationLoadLength;
    const { ownerId } = this._deps.auth;
    try {
      const dateFrom = new Date();
      dateFrom.setDate(dateFrom.getDate() - this._daySpan);
      let syncToken = dateTo ? null : this.syncInfo?.syncToken;
      if (this._shouldForceFullSync()) {
        syncToken = null;
      }
      const recordCount = conversationsLoadLength * conversationLoadLength;
      let data;
      try {
        data = await this._syncFunction({
          recordCount,
          conversationLoadLength,
          dateFrom,
          // @ts-expect-error
          syncToken,
          dateTo,
        });
      } catch (e: unknown) {
        const error = e;
        if (
          error.response?.status === 400 &&
          (await error.response?.clone().json())?.errors?.some(
            ({ errorCode = '' } = {}) =>
              INVALID_TOKEN_ERROR_CODES.includes(errorCode),
          )
        ) {
          data = await this._syncFunction({
            recordCount,
            conversationLoadLength,
            dateFrom,
            // @ts-expect-error
            syncToken: null,
            dateTo,
          });
          syncToken = null;
        } else {
          throw error;
        }
      }
      if (this._deps.auth.ownerId === ownerId) {
        const records = this.normalizeSharedVoicemailRecords(
          this._messagesFilter(data.records),
        );
        const isFSyncSuccess = !syncToken;
        // this is only executed in passive sync mode (aka. invoked by subscription)
        // if (passive) {
        //   this._handledRecord = records;
        // }
        // Override: only handle recent 30 minutes records
        this._handledRecord = (records || []).filter((record) => {
          const lastModifiedTime = new Date(record.lastModifiedTime);
          return Date.now() - lastModifiedTime.getTime() < 30 * 60 * 1000;
        });
        if (!passive && this._handledRecord && this._handledRecord.length > 0) {
          this._dispatchMessageHandlers(this._handledRecord);
          this._handledRecord = null;
        }
        return {
          conversationList: this._processRawConversationList({
            records,
            conversationStore: this.conversationStore,
            isFSyncSuccess,
          }),
          conversationStore: this._processRawConversationStore({
            records,
            isFSyncSuccess,
          }),
          syncInfo: data.syncInfo,
        };
      }
    } catch (error: any /** TODO: confirm with instanceof */) {
      if (this._deps.auth.ownerId === ownerId) {
        console.error(error);
        throw error;
      }
    }
  }

  override async pushMessages(rawRecords) {
    // Also covers upstream read/unread updates, whose API response keeps
    // attachment URIs on the shared voicemail box owner's extension.
    const records = this.normalizeSharedVoicemailRecords(rawRecords);
    this._deps.dataFetcherV2.updateData(
      this._source,
      {
        ...this.data,
        conversationList: this._processRawConversationList({
          records,
          conversationStore: this.conversationStore,
        }),
        conversationStore: this._processRawConversationStore({
          records,
        }),
      },
      Date.now(), // Fix new message is not saved into DB
    );
    this._dispatchMessageHandlers(records); // Send message event immediately
  }

  // override to support unread Text conversation
  override async unreadMessage(conversationId: string) {
    let messageId = conversationId;
    const messageList = this.conversationStore[conversationId];
    if (!messageList || messageList.length === 0) {
      this._deps.alert.warning({ message: 'noUnreadForOldMessages' });
      return;
    }
    const firstMessage = messageList[0];
    if (
      firstMessage.type === messageTypes.sms ||
      firstMessage.type === messageTypes.text ||
      firstMessage.type === messageTypes.pager
    ) {
      const inboundMessage = messageList.find(
        (message) => message.direction === messageDirection.inbound,
      );
      if (!inboundMessage) {
        this._deps.alert.warning({ message: 'noUnreadForOutboundMessages' });
        return;
      }
      messageId = inboundMessage.id;
    }
    await super.unreadMessage(messageId);
  }

  @computed((that: MessageStore) => [that.textConversations])
  get sharedSmsConversations() {
    return this.textConversations.filter((conversation) => {
      return !!conversation.owner;
    });
  }

  @computed((that: MessageStore) => [that.textConversations])
  get personalTextUnreadCounts() {
    return this.textConversations.reduce((a, b) => {
      if (!b.owner) {
        return a + b.unreadCounts;
      }
      return a;
    }, 0);
  }

  @computed((that: MessageStore) => [that.textConversations])
  get sharedTextUnreadCounts() {
    return this.textConversations.reduce((a, b) => {
      if (b.owner) {
        return a + b.unreadCounts;
      }
      return a;
    }, 0);
  }

  @computed((that: MessageStore) => [that.voicemailMessages])
  get sharedVoicemailConversations() {
    return this.voicemailMessages.filter((conversation) => !!conversation.owner);
  }

  /**
   * Show the Shared voicemail filter when the user has shared voicemails.
   */
  get hasSharedVoicemailAccess() {
    return (
      this.hasSharedVoicemailPermission &&
      this.sharedVoicemailConversations.length > 0
    );
  }

  @state
  voicemailTranscriptions = [];

  @action
  addVoicemailTranscription({ id, text, messageId }) {
    let newData = this.voicemailTranscriptions.filter((item) => item.messageId !== messageId);
    newData = [{
      id,
      text,
      messageId,
    }].concat(newData);
    if (newData.length > 20) {
      newData = newData.slice(0, 20);
    }
    this.voicemailTranscriptions = newData;
  }

  @computed((that: MessageStore) => [that.voicemailTranscriptions])
  get voicemailTranscriptionMap() {
    return this.voicemailTranscriptions.reduce((map, item) => {
      map[item.messageId] = item;
      return map;
    }, {});
  }

  async fetchVoicemailTranscription(message) {
    if (!message || message.type !== messageTypes.voiceMail) {
      return;
    }
    if (
      message.vmTranscriptionStatus === 'InProgress' ||
      message.vmTranscriptionStatus === 'CompletedPartially'
    ) {
      this.addVoicemailTranscription({
        text: 'In progress',
        id: null,
        messageId: message.id
      });
      return;
    }
    if (message.vmTranscriptionStatus !== 'Completed') {
      return;
    }
    const existingTranscription = this.voicemailTranscriptionMap[message.id];
    if (existingTranscription && existingTranscription.id) {
      return;
    }
    const attachment = message.attachments?.find(
      (attachment) => attachment.type === 'AudioTranscription'
    );
    if (!attachment) {
      return;
    }
    let uri = attachment.uri;
    if (
      uri.indexOf('https://media.ringcentral.com/') !== 0 &&
      uri.indexOf('https://media.ringcentral.biz/') !== 0
    ) {
      return;
    }
    try {
      this.addVoicemailTranscription({
        text: 'Fetching transcription',
        id: null,
        messageId: message.id
      });
      const platform = this._deps.client.service.platform();
      const response = await platform.get(uri);
      const transcription = await response.text();
      this.addVoicemailTranscription({
        text: transcription,
        id: attachment.id,
        messageId: message.id
      });
    } catch (e) {
      console.error(e);
      this.addVoicemailTranscription({
        text: 'Failed to fetch transcription',
        id: null,
        messageId: message.id
      });
    }
  }
}
