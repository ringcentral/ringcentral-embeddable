import {
  AppFeatures,
  Auth,
  Client,
} from '@ringcentral-integration/micro-auth/src/app/services';
import {
  action,
  delegate,
  injectable,
  PortManager,
  RcModule,
  state,
  watch,
} from '@ringcentral-integration/next-core';

import type { AppFeatures as EmbeddableAppFeatures } from '../AppFeatures';

import type {
  VoicemailDropAgentList,
  VoicemailDropAgentStatus,
  VoicemailDropAgentTarget,
} from './VoicemailDropAgent.interface';
import {
  checkReadiness,
  LIST_TIMEOUT_MS,
  parseDropTargetList,
  parseMaxAgeMs,
  READINESS_TIMEOUT_MS,
  READINESS_WITH_FALLBACK_TIMEOUT_MS,
} from './voicemailDropAgentHelper';

/**
 * Set at build time only (`webpack.config.ts`); developers cannot change them.
 * Read on use, which `DefinePlugin` replaces the same way.
 */
const getServerUrl = (): string | undefined =>
  process.env.VOICEMAIL_DROP_AGENT_SERVER;
const getReadinessUrl = (): string | undefined =>
  process.env.VOICEMAIL_DROP_AGENT_READINESS_URL;
/** Reloads the list in the background, so the drop action follows admin changes. */
const REFRESH_INTERVAL_MS = 5 * 60 * 1000;

/**
 * The account's messages from the Voicemail Drop Agent service.
 *
 * Loads `GET /v1/drop-targets` with the rep's RingCentral access token and
 * keeps it in memory only, for no longer than the service allows: an extension
 * number can change after an admin repair (service guarantees C2, C4). Dropping
 * one of these messages is a blind transfer of the call to its extension, which
 * `VoicemailDropView` performs after {@link VoicemailDropAgent.checkReadiness}.
 */
@injectable({
  name: 'VoicemailDropAgent',
})
export class VoicemailDropAgent extends RcModule {
  private _refreshTimer: ReturnType<typeof setInterval> | null = null;
  private _pendingFetch: Promise<void> | null = null;

  constructor(
    private _auth: Auth,
    private _client: Client,
    private _appFeatures: AppFeatures,
    private _portManager: PortManager,
  ) {
    super();
  }

  /** Not `status`: RcModule uses that for its own lifecycle. */
  @state
  listStatus: VoicemailDropAgentStatus = 'idle';

  @state
  targets: VoicemailDropAgentTarget[] = [];

  @state
  fetchedAt = 0;

  @state
  maxAgeMs = 0;

  /**
   * Whether the developer turned the feature on and the build names a service.
   * The flag can change at run time (`rc-adapter-update-features-flags`).
   */
  get enabled(): boolean {
    const appFeatures = this._appFeatures as EmbeddableAppFeatures;
    return Boolean(
      appFeatures.hasVoicemailDropAgentPermission && getServerUrl(),
    );
  }

  /** Whether the current list may still be used for a transfer (C2, C4). */
  get isFresh(): boolean {
    return (
      this.listStatus === 'available' &&
      Date.now() - this.fetchedAt < this.maxAgeMs
    );
  }

  private get _isServerPort(): boolean {
    return !this._portManager.shared || this._portManager.isServer;
  }

  /** Signed in with the feature on: the list is loaded and kept fresh. */
  private get _isActive(): boolean {
    return this._auth.loggedIn && this.enabled;
  }

  override onInitOnce(): void {
    if (!this._isServerPort) return;
    watch(
      this,
      () => this._isActive,
      (active) => {
        if (active) {
          this._startRefreshing();
          return;
        }
        this._stopRefreshing();
      },
    );
  }

  override onInit(): void {
    if (this._isServerPort && this._isActive) {
      this._startRefreshing();
    }
  }

  override onReset(): void {
    this._stopRefreshing();
  }

  @action
  private _setList({ available, targets, maxAgeMs }: VoicemailDropAgentList) {
    this.listStatus = available ? 'available' : 'unavailable';
    this.targets = targets;
    this.maxAgeMs = maxAgeMs;
    this.fetchedAt = Date.now();
  }

  @action
  private _setFailed() {
    this.listStatus = 'failed';
    this.targets = [];
    this.fetchedAt = 0;
  }

  @action
  private _clear() {
    this.listStatus = 'idle';
    this.targets = [];
    this.fetchedAt = 0;
    this.maxAgeMs = 0;
  }

  /** Loads the list now. Never rejects: a failure shows as `listStatus`. */
  @delegate('server')
  async fetchTargets(): Promise<void> {
    if (!this.enabled || !this._auth.loggedIn) return;
    this._pendingFetch ??= this._loadTargets().finally(() => {
      this._pendingFetch = null;
    });
    await this._pendingFetch;
  }

  /** Loads the list unless the current one is still fresh. */
  @delegate('server')
  async fetchTargetsIfStale(): Promise<void> {
    if (!this.isFresh) {
      await this.fetchTargets();
    }
  }

  /**
   * The message as the service lists it now, with the extension number to
   * transfer to, or null when it is no longer droppable.
   */
  @delegate('server')
  async getFreshTarget(
    messageId: string,
  ): Promise<VoicemailDropAgentTarget | null> {
    await this.fetchTargetsIfStale();
    return this._findFreshTarget(messageId);
  }

  /**
   * The extension that plays the message, for a call whose greeting Embeddable listens to
   * itself (C8), or null when it cannot be dropped that way. Always reloads
   * the list: the transfer comes only after the greeting, and replacing the
   * audio changes the number.
   */
  @delegate('server')
  async getAnnouncementExtensionNumber(
    messageId: string,
  ): Promise<string | null> {
    await this.fetchTargets();
    return (
      this._findFreshTarget(messageId)?.announcementExtensionNumber ?? null
    );
  }

  private _findFreshTarget(messageId: string): VoicemailDropAgentTarget | null {
    if (!this.isFresh) return null;
    return (
      this.targets.find((target) => target.messageId === messageId) ?? null
    );
  }

  /**
   * Whether the media agent can take a call now. Ask immediately before every
   * transfer and transfer only on true (C6): a call transferred to an agent
   * that is down, draining, or full is ended by RingCentral. With
   * `hasFallback` the answer comes sooner, so that little greeting is missed.
   */
  async checkReadiness({
    hasFallback = false,
  }: { hasFallback?: boolean } = {}): Promise<boolean> {
    const readinessUrl = getReadinessUrl();
    if (!readinessUrl) return false;
    return checkReadiness(
      readinessUrl,
      hasFallback ? READINESS_WITH_FALLBACK_TIMEOUT_MS : READINESS_TIMEOUT_MS,
    );
  }

  private _startRefreshing(): void {
    if (!this.enabled || this._refreshTimer) return;
    void this.fetchTargets();
    this._refreshTimer = setInterval(
      () => void this.fetchTargets(),
      REFRESH_INTERVAL_MS,
    );
  }

  private _stopRefreshing(): void {
    if (this._refreshTimer) {
      clearInterval(this._refreshTimer);
      this._refreshTimer = null;
    }
    this._clear();
  }

  private async _loadTargets(): Promise<void> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), LIST_TIMEOUT_MS);
    try {
      const response = await this._requestTargets(controller.signal);
      if (!response.ok) {
        this.logger.warn('Voicemail drop agent list failed', {
          status: response.status,
        });
        this._keepOrFail();
        return;
      }
      const maxAgeMs = parseMaxAgeMs(response.headers.get('Cache-Control'));
      const list = parseDropTargetList(await response.json(), maxAgeMs);
      // Turned off or signed out while the request ran: the list was cleared
      // and must stay so.
      if (this._isActive) this._setList(list);
    } catch (error) {
      this.logger.warn('Voicemail drop agent list failed', {
        error: error instanceof Error ? error.name : 'unknown',
      });
      this._keepOrFail();
    } finally {
      clearTimeout(timer);
    }
  }

  /** A failed reload keeps a list that is still fresh (C4). */
  private _keepOrFail(): void {
    if (this._isActive && !this.isFresh) {
      this._setFailed();
    }
  }

  /**
   * Sends the request with the current access token, only in the
   * `Authorization` header and never logged (service ADR-0003).
   * `ensureLoggedIn` refreshes an expired token first, so a 401 from the
   * service is not retried: it means the service rejects this token, e.g. one
   * from another RingCentral environment, and a refresh would not help.
   */
  private async _requestTargets(signal: AbortSignal): Promise<Response> {
    const platform = this._client.service.platform();
    await platform.ensureLoggedIn();
    const { access_token: accessToken } = await platform.auth().data();
    return fetch(`${getServerUrl()}/v1/drop-targets`, {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${accessToken}` },
      signal,
    });
  }
}
