import type GetMessageInfoResponse from '@rc-ex/core/lib/definitions/GetMessageInfoResponse';
import type { Message } from '@ringcentral-integration/commons/interfaces/MessageStore.model';
import { messageIsDeleted } from '@ringcentral-integration/commons/lib/messageHelper';
import {
  AppFeatures,
  Auth,
  AvailabilityMonitor,
  Client,
  ConnectivityMonitor,
  DataFetcher,
  type WebSocketSubscription as Subscription,
} from '@ringcentral-integration/micro-auth/src/app/services';
import { Toast } from '@ringcentral-integration/micro-core/src/app/services';
import {
  MessageStore as MessageStoreBase,
  MessageStoreEventSubscriber,
  type MessageStoreOptions,
} from '@ringcentral-integration/micro-message/src/app/services';
import {
  action,
  computed,
  delegate,
  injectable,
  optional,
  state,
  takeUntilAppDestroy,
} from '@ringcentral-integration/next-core';
import { debounceTime, filter, switchMap, tap } from 'rxjs';

import type { AppFeatures as EmbeddableAppFeatures } from '../AppFeatures';
import { bindEventFilter } from '../TeamMessaging/TeamMessaging.helper';

import {
  getSharedVoicemailOwner,
  isSharedNonVoicemail,
  SHARED_VOICEMAIL_EVENT_FILTER,
  SHARED_VOICEMAIL_EVENT_PATTERN,
  type SharedMessageOwner,
} from './sharedVoicemail';
import {
  getTranscriptionUri,
  type TranscribedMessage,
  type VoicemailTranscription,
} from './voicemailTranscription';

/**
 * How long, in milliseconds, shared voicemail notifications are batched before
 * syncing again, same as the RingCentral app.
 */
const SHARED_VOICEMAIL_SYNC_DELAY = 1000;

/** `owner` of a full sync that returns both personal and shared messages. */
const ANY_OWNER = 'Any';

const MAX_VOICEMAIL_TRANSCRIPTIONS = 20;

type SharedVoicemailEventBody = Partial<Omit<Message, 'id' | 'owner'>> & {
  id?: string | number;
  eventType?: 'Create' | 'Update';
  owner?: SharedMessageOwner;
};

/**
 * Also syncs the voicemails of the boxes the user is a co-recipient of, and
 * fetches voicemail transcripts.
 *
 * They live next to the personal ones, told apart by their `owner`. Call queue
 * SMS comes back from the same sync but is dropped here, as
 * `QueueMessageStore` keeps its own copy for the Call queue tab.
 */
@injectable({
  name: 'MessageStore',
})
export class MessageStore extends MessageStoreBase {
  constructor(
    protected override _toast: Toast,
    protected override _auth: Auth,
    protected override _client: Client,
    protected override _dataFetcher: DataFetcher,
    protected override _connectivityMonitor: ConnectivityMonitor,
    protected override _appFeatures: AppFeatures,
    protected override _messageEventSubscriber: MessageStoreEventSubscriber,
    @optional()
    protected override _availabilityMonitor?: AvailabilityMonitor,
    @optional('TabManager') protected override _tabManager?: any,
    @optional('MessageStoreOptions')
    protected override _messageStoreOptions?: MessageStoreOptions,
    @optional('Subscription')
    private readonly _subscription?: Subscription,
  ) {
    super(
      _toast,
      _auth,
      _client,
      _dataFetcher,
      _connectivityMonitor,
      _appFeatures,
      _messageEventSubscriber,
      _availabilityMonitor,
      _tabManager,
      {
        ..._messageStoreOptions,
        messagesFilter: (records: GetMessageInfoResponse[]) =>
          (_messageStoreOptions?.messagesFilter?.(records) ?? records).filter(
            (record: GetMessageInfoResponse) => !isSharedNonVoicemail(record),
          ),
      },
    );
  }

  override onInitOnce(): void {
    super.onInitOnce();
    this._bindSharedVoicemailEvents();
  }

  override async onReset(): Promise<void> {
    await super.onReset?.();
    this._transcriptionRequests.clear();
    this._clearVoicemailTranscriptions();
  }

  /** The latest fetched transcripts, newest first. */
  @state
  voicemailTranscriptions: VoicemailTranscription[] = [];

  /** Requests in flight by message id, so the page and the logger share one. */
  private readonly _transcriptionRequests = new Map<string, Promise<void>>();

  @action
  private _saveVoicemailTranscription(
    transcription: VoicemailTranscription,
  ): void {
    this.voicemailTranscriptions = [
      transcription,
      ...this.voicemailTranscriptions.filter(
        ({ messageId }) => messageId !== transcription.messageId,
      ),
    ].slice(0, MAX_VOICEMAIL_TRANSCRIPTIONS);
  }

  @action
  private _clearVoicemailTranscriptions(): void {
    this.voicemailTranscriptions = [];
  }

  /** Transcripts by message id. `text` is only set for a completed one. */
  @computed((that: MessageStore) => [that.voicemailTranscriptions])
  get voicemailTranscriptionMap(): Record<string, VoicemailTranscription> {
    return Object.fromEntries(
      this.voicemailTranscriptions.map((transcription) => [
        transcription.messageId,
        transcription,
      ]),
    );
  }

  /**
   * Fetches the transcript of a voicemail into `voicemailTranscriptionMap`.
   * Does nothing without a finished transcript, or when it is already there;
   * a failed one is fetched again.
   */
  @delegate('server')
  async fetchVoicemailTranscription(
    message: TranscribedMessage,
  ): Promise<void> {
    const uri = getTranscriptionUri(message);
    const messageId = String(message.id ?? '');
    if (
      !uri ||
      !messageId ||
      this.voicemailTranscriptionMap[messageId]?.status === 'completed'
    ) {
      return;
    }
    let request = this._transcriptionRequests.get(messageId);
    if (!request) {
      request = this._requestVoicemailTranscription(messageId, uri);
      this._transcriptionRequests.set(messageId, request);
    }
    await request;
  }

  private async _requestVoicemailTranscription(
    messageId: string,
    uri: string,
  ): Promise<void> {
    const { ownerId } = this._auth;
    let transcription: VoicemailTranscription;
    this._saveVoicemailTranscription({ messageId, status: 'fetching' });
    try {
      const response = await this._client.service.platform().get(uri);
      const text = await response.text();
      transcription = { messageId, status: 'completed', text };
    } catch (error) {
      this.logger.error('fetch voicemail transcription failed', error);
      transcription = { messageId, status: 'failed' };
    }
    // The user may have logged out, or changed, meanwhile.
    if (this._auth.loggedIn && this._auth.ownerId === ownerId) {
      this._transcriptionRequests.delete(messageId);
      this._saveVoicemailTranscription(transcription);
    }
  }

  get hasSharedVoicemailPermission(): boolean {
    return Boolean(
      (this._appFeatures as EmbeddableAppFeatures).hasSharedVoicemailPermission,
    );
  }

  @computed((that: MessageStore) => [that.voicemailMessages])
  get sharedVoicemailMessages() {
    return this.voicemailMessages.filter((message) =>
      Boolean(getSharedVoicemailOwner(message)),
    );
  }

  /** Whether there is any shared voicemail to filter on. */
  get hasSharedVoicemailAccess(): boolean {
    return (
      this.hasSharedVoicemailPermission &&
      this.sharedVoicemailMessages.length > 0
    );
  }

  /** Box names by owner extension id, from the synced shared voicemails. */
  @computed((that: MessageStore) => [that.sharedVoicemailMessages])
  get sharedVoicemailOwnerNames(): Record<string, string> {
    return Object.fromEntries(
      this.sharedVoicemailMessages
        .map((message) => getSharedVoicemailOwner(message)!)
        .filter(({ extensionId, name }) => extensionId && name)
        .map(({ extensionId, name }) => [String(extensionId), name!]),
    );
  }

  /**
   * The sync token keeps the owner of the full sync it came from. When shared
   * voicemail access has changed since, hide the token so the next sync is a
   * full one: it brings the shared voicemails in, or drops them.
   */
  override get syncInfo() {
    const syncInfo = this.data?.syncInfo as
      | (NonNullable<MessageStoreBase['syncInfo']> & { owner?: string })
      | undefined;
    const isSyncedWithShared = syncInfo?.owner === ANY_OWNER;
    return isSyncedWithShared === this.hasSharedVoicemailPermission
      ? syncInfo
      : undefined;
  }

  override async _syncFunction(
    options: Parameters<MessageStoreBase['_syncFunction']>[0],
  ): ReturnType<MessageStoreBase['_syncFunction']> {
    // Message sync returns personal messages only by default.
    const ownerParams = this.hasSharedVoicemailPermission
      ? { owner: ANY_OWNER }
      : {};
    this._fSyncRequestParams = {
      ...this._messageStoreOptions?.fSyncRequestParams,
      ...ownerParams,
    };
    const result = await super._syncFunction(options);
    return { ...result, syncInfo: { ...result.syncInfo, ...ownerParams } };
  }

  private _bindSharedVoicemailEvents(): void {
    if (!this._subscription) {
      return;
    }
    bindEventFilter({
      module: this,
      subscription: this._subscription,
      filter: SHARED_VOICEMAIL_EVENT_FILTER,
      isEnabled: () => this.hasSharedVoicemailPermission,
    });
    const canHandleEvent = (): boolean =>
      this.ready && this.hasSharedVoicemailPermission;
    this._subscription
      .fromMessage$<SharedVoicemailEventBody>(SHARED_VOICEMAIL_EVENT_PATTERN)
      .pipe(
        filter(canHandleEvent),
        tap((body) => this._applySharedVoicemailEvent(body)),
        // Push delivery is not reliable, so sync after each batch as well.
        debounceTime(SHARED_VOICEMAIL_SYNC_DELAY),
        filter(canHandleEvent),
        switchMap(async () => {
          try {
            await this.fetchData({ passive: true });
          } catch (error) {
            this.logger.error('Shared voicemail sync failed', error);
          }
        }),
        takeUntilAppDestroy,
      )
      .subscribe();
  }

  /**
   * Applies the notification to the stored voicemails at once. Voicemails have
   * no conversation id, so pushed and synced records are both keyed by the
   * message id.
   */
  private _applySharedVoicemailEvent({
    eventType,
    ...body
  }: SharedVoicemailEventBody): void {
    const id = Number.parseInt(String(body.id), 10);
    if (Number.isNaN(id)) {
      return;
    }
    const stored = this.conversationStore[String(id)]?.find(
      (message) => message.id === id,
    ) as (Message & { owner?: SharedMessageOwner }) | undefined;
    if (stored) {
      // Update and delete notifications can miss fields.
      void this.pushMessage({
        ...stored,
        ...body,
        id,
        owner: { ...stored.owner, ...body.owner },
      } as unknown as GetMessageInfoResponse);
      return;
    }
    if (!body.creationTime || messageIsDeleted(body as Message)) {
      return;
    }
    // Notifications have no box name, and the synced record would not replace
    // a stored one with the same `lastModifiedTime`. So only add the voicemail
    // now when the name is known; otherwise the sync adds it.
    const name =
      body.owner?.name ??
      this.sharedVoicemailOwnerNames[String(body.owner?.extensionId)];
    if (!name) {
      return;
    }
    void this.pushMessage({
      ...body,
      id,
      owner: { ...body.owner, name },
    } as unknown as GetMessageInfoResponse);
  }
}
