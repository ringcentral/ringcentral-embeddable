import { track } from '@ringcentral-integration/micro-auth/src/app/services';
import { Toast } from '@ringcentral-integration/micro-core/src/app/services';
import { Webphone as MicroPhoneWebphone } from '@ringcentral-integration/micro-phone/src/app/services';
import {
  action,
  delegate,
  inject,
  injectable,
  PortManager,
  RcViewModule,
  RouterPlugin,
  state,
  useConnector,
  watch,
} from '@ringcentral-integration/next-core';
import React, { useRef } from 'react';

import { embeddableTrackEvents } from '../../services/Analytics/embeddableTrackEvents';
import type {
  CxVoicemailDropAgentOptions,
  CxVoicemailDropPickerOptions,
} from '../../services/RingCX/RingCX.interface';
import { VoicemailDrop } from '../../services/VoicemailDrop';
import type { VoicemailDropItem } from '../../services/VoicemailDrop/VoicemailDrop.interface';
import {
  VoicemailDropAgent,
  type VoicemailDropAgentOutcome,
  type VoicemailDropAgentTarget,
} from '../../services/VoicemailDropAgent';
import { VoicemailDropAgentCall } from '../../services/VoicemailDropAgentCall';
import type { Webphone } from '../../services/WebphoneV2';
import {
  SideWidgetView,
  type SideWidgetCloseTabOptions,
  type SideWidgetContentViewProps,
} from '../SideWidgetView';

import {
  VoicemailDropPanel,
  type VoicemailDropFailure,
} from './VoicemailDropPanel';
import { t } from './i18n';

/** What the picker tells the rep when a cloud drop did not transfer. */
const AGENT_FAILURES: Readonly<
  Record<
    Exclude<VoicemailDropAgentOutcome, 'transferred' | 'clientDetection'>,
    VoicemailDropFailure
  >
> = {
  notReady: 'agentNotReady',
  messageUnavailable: 'agentMessageUnavailable',
  transferFailed: 'dropFailed',
};

/**
 * Drops a message on a RingCX call and resolves to whether it started. The
 * RingCX chunk supplies it, because only the chunk knows the CX call.
 */
export type CxVoicemailDropHandler = (
  cxCallId: string,
  messageId: string,
) => Promise<boolean>;

/**
 * Waits for the greeting to end on a RingCX call, then transfers it to the
 * message's announcement extension. Resolves to whether the wait started. With
 * `transferNow` it transfers at once and resolves to whether that worked. The
 * RingCX chunk supplies it, as the drop handler.
 */
export type CxVoicemailDropAgentHandler = (
  cxCallId: string,
  extensionNumber: string,
  options?: CxVoicemailDropAgentOptions,
) => Promise<boolean>;

/** How one kind of call goes to the service. */
interface AgentRoute {
  /** The message's extension for that kind of call. */
  numberOf: (target: VoicemailDropAgentTarget) => string | undefined;
  /** Sends the call there; resolves to whether it went. */
  transfer: (extensionNumber: string) => Promise<boolean>;
  /**
   * Listens for the greeting end here and then transfers to the announcement
   * extension, for when the service cannot take the call.
   */
  detectHere: () => Promise<VoicemailDropFailure | null>;
  /** What the rep is told then. */
  detectHereNotice: string;
}

/** The message sources a RingCX call can drop, as its chunk reported them. */
interface CxPickerSources {
  includeLocal: boolean;
  includeAgent: boolean;
}

@injectable({
  name: 'VoicemailDropView',
})
export class VoicemailDropView extends RcViewModule {
  constructor(
    private _sideWidgetView: SideWidgetView,
    private _voicemailDrop: VoicemailDrop,
    @inject(MicroPhoneWebphone) private _webphone: Webphone,
    private _router: RouterPlugin,
    private _portManager: PortManager,
    private _voicemailDropAgent: VoicemailDropAgent,
    private _toast: Toast,
    private _voicemailDropAgentCall: VoicemailDropAgentCall,
  ) {
    super();
  }

  @state
  currentSessionId: string | null = null;

  /** The RingCX call the picker is open for, instead of a RingEX session. */
  @state
  currentCxCallId: string | null = null;

  /** What the picker offers for `currentCxCallId`. */
  @state
  cxSources: CxPickerSources = { includeLocal: true, includeAgent: false };

  private _stopWatchingSession: (() => void) | null = null;

  /** Per port: the picker runs its drop on the port that shows it. */
  private _cxDropHandler: CxVoicemailDropHandler | null = null;

  /** Per port, as `_cxDropHandler`. */
  private _cxAgentDropHandler: CxVoicemailDropAgentHandler | null = null;

  override onInit(): void {
    // The tab and its call are server state, so only the server closes it.
    if (this._portManager.shared && !this._portManager.isServer) return;
    this._stopWatchingSession = watch(
      this,
      () =>
        [
          this.currentSessionId,
          this.currentSessionId === null ||
            this._webphone.sessions.some(
              ({ id }) => id === this.currentSessionId,
            ),
        ] as const,
      ([sessionId, sessionAvailable]) => {
        if (sessionId && !sessionAvailable) {
          // The call ending, not the user, closes the picker, so a drawer it
          // leaves empty folds.
          void this.close({ collapseWhenLast: true });
        }
      },
      { multiple: true },
    );
  }

  override onReset(): void {
    this._stopWatchingSession?.();
    this._stopWatchingSession = null;
    if (this.currentSessionId || this.currentCxCallId) {
      void this.close({ collapseWhenLast: true });
    }
    this._setTarget({ sessionId: null, cxCallId: null });
  }

  @action
  private _setTarget({
    sessionId,
    cxCallId,
  }: {
    sessionId: string | null;
    cxCallId: string | null;
  }): void {
    this.currentSessionId = sessionId;
    this.currentCxCallId = cxCallId;
  }

  @action
  private _setCxSources(sources: CxPickerSources): void {
    this.cxSources = sources;
  }

  /** Lets the RingCX chunk run drops for the CX calls it opens the picker for. */
  setCxDropHandler(handler: CxVoicemailDropHandler | null): void {
    this._cxDropHandler = handler;
  }

  /** Lets the RingCX chunk drop cloud messages on CX calls. */
  setCxAgentDropHandler(handler: CxVoicemailDropAgentHandler | null): void {
    this._cxAgentDropHandler = handler;
  }

  /**
   * Runs on the server port, which owns the side widget tabs. Opened only on
   * the client, the tab and its call would be replaced by the server's next
   * tab update, such as AI Assistant's, and never close when the call ends.
   */
  @delegate('server')
  @track(embeddableTrackEvents.openVoicemailDrop)
  async open(sessionId: string): Promise<void> {
    if (!this._voicemailDrop.hasVoicemailDropPermission) {
      return;
    }
    this._sideWidgetView.openContent(this._sideWidgetHandle);
    this._setTarget({ sessionId, cxCallId: null });
  }

  /**
   * Opens the picker for a RingCX call, with the sources the RingCX chunk can
   * drop on it. See {@link open} for the port.
   */
  @delegate('server')
  @track(embeddableTrackEvents.openVoicemailDrop)
  async openForCxCall(
    cxCallId: string,
    {
      includeLocal = true,
      includeAgent = false,
    }: CxVoicemailDropPickerOptions = {},
  ): Promise<void> {
    const sources = {
      includeLocal:
        includeLocal && this._voicemailDrop.hasLocalVoicemailDropPermission,
      includeAgent:
        includeAgent && this._voicemailDrop.hasVoicemailDropAgentPermission,
    };
    if (!sources.includeLocal && !sources.includeAgent) {
      return;
    }
    this._sideWidgetView.openContent(this._sideWidgetHandle);
    this._setCxSources(sources);
    this._setTarget({ sessionId: null, cxCallId });
  }

  /** Closes the picker if it is open for this RingCX call, e.g. when it ends. */
  @delegate('server')
  async closeForCxCall(cxCallId: string): Promise<void> {
    if (this.currentCxCallId !== cxCallId) return;
    this._sideWidgetView.closeContent(this._sideWidgetHandle, {
      collapseWhenLast: true,
    });
  }

  @delegate('server')
  async close(options?: SideWidgetCloseTabOptions): Promise<void> {
    this._sideWidgetView.closeContent(this._sideWidgetHandle, options);
  }

  /**
   * Drops the picked message the way its source needs (plan D1): a cloud
   * message transfers the call, a local one plays into it. They never mix.
   */
  @track((_that: VoicemailDropView, item: VoicemailDropItem) => [
    embeddableTrackEvents.dropVoicemailMessage,
    { source: item.source },
  ])
  private async _dropMessage(
    item: VoicemailDropItem,
  ): Promise<VoicemailDropFailure | null> {
    if (this.currentCxCallId) {
      return this._dropOnCxCall(this.currentCxCallId, item);
    }
    const sessionId = this.currentSessionId;
    if (!sessionId) {
      return 'dropFailed';
    }
    if (item.source === 'agent') {
      const target = await this._voicemailDropAgent.getFreshTarget(item.id);
      const detectHere = () => this._dropClientOnlyMessage(sessionId, item.id);
      const failure =
        target && !target.extensionNumber
          ? await detectHere()
          : await this._dropAgentMessage(item.id, {
              numberOf: ({ extensionNumber }) => extensionNumber,
              transfer: (extensionNumber) =>
                this._transferWebphoneCall(sessionId, extensionNumber),
              detectHere,
              detectHereNotice: t('agentBusyDetectingHere'),
            });
      if (!failure) this._router.push('/dialer');
      return failure;
    }
    return this._dropLocalMessage(sessionId, item.id);
  }

  private async _dropLocalMessage(
    sessionId: string,
    messageId: string,
  ): Promise<VoicemailDropFailure | null> {
    const dropped = await this._webphone.dropVoicemailMessage(
      sessionId,
      messageId,
    );
    if (!dropped) {
      return 'dropFailed';
    }
    void this.close();
    this._router.push('/dialer');
    return null;
  }

  /**
   * A cloud message goes to the service at once when the service can hear RingCX
   * calls (service guarantee C9). Otherwise both sources wait for the greeting
   * on the CX voice channel: then a cloud message transfers the call, and a
   * local one plays into it.
   */
  private async _dropOnCxCall(
    cxCallId: string,
    item: VoicemailDropItem,
  ): Promise<VoicemailDropFailure | null> {
    if (item.source === 'agent') {
      const target = await this._voicemailDropAgent.getFreshTarget(item.id);
      if (!target?.ringCxExtensionNumber) {
        return this._dropAgentMessageOnCxCall(cxCallId, item.id);
      }
      return this._dropAgentMessage(item.id, {
        numberOf: ({ ringCxExtensionNumber }) => ringCxExtensionNumber,
        transfer: async (extensionNumber) =>
          Boolean(
            await this._cxAgentDropHandler?.(cxCallId, extensionNumber, {
              transferNow: true,
            }),
          ),
        detectHere: () => this._dropAgentMessageOnCxCall(cxCallId, item.id),
        detectHereNotice: t('agentBusyDetectingHereCx'),
      });
    }
    const dropped = await this._dropCxMessage(cxCallId, item.id);
    return dropped ? null : 'dropFailed';
  }

  /**
   * Where RingCX calls reach the service's media agent without the callee's
   * audio, Embeddable hears the greeting end itself and transfers straight to the
   * announcement extension. The media agent takes no part: no readiness check.
   * The CX call page shows the progress, so the picker only closes.
   */
  private async _dropAgentMessageOnCxCall(
    cxCallId: string,
    messageId: string,
  ): Promise<VoicemailDropFailure | null> {
    const extensionNumber =
      await this._voicemailDropAgent.getAnnouncementExtensionNumber(messageId);
    if (!extensionNumber) {
      return AGENT_FAILURES.messageUnavailable;
    }
    let started: boolean | undefined;
    try {
      started = await this._cxAgentDropHandler?.(
        cxCallId,
        extensionNumber,
      );
    } catch (error) {
      this.logger.warn('Voicemail drop on the RingCX call failed', error);
    }
    if (!started) {
      return 'dropFailed';
    }
    void this.close();
    return null;
  }

  /**
   * A message without cloud detection: this app hears the greeting end and
   * then transfers (service rule CM10), so there is no readiness check. The
   * wait goes on in the background, so the rep can start the next call.
   */
  private async _dropClientOnlyMessage(
    sessionId: string,
    messageId: string,
  ): Promise<VoicemailDropFailure | null> {
    const extensionNumber =
      await this._voicemailDropAgent.getAnnouncementExtensionNumber(messageId);
    if (!extensionNumber) {
      return AGENT_FAILURES.messageUnavailable;
    }
    const started = await this._voicemailDropAgentCall.start(
      sessionId,
      extensionNumber,
    );
    if (!started) {
      return 'dropFailed';
    }
    void this.close();
    return null;
  }

  /**
   * Hands the call to the Voicemail Drop Agent service. The rep is off the
   * call once the transfer is accepted; the service plays the message when
   * the greeting ends, so the rep is told it is being delivered, not that it
   * was. When the service cannot take the call, this app does the waiting.
   */
  private async _dropAgentMessage(
    messageId: string,
    route: AgentRoute,
  ): Promise<VoicemailDropFailure | null> {
    const outcome = await this._transferToAgent(messageId, route);
    if (outcome === 'notReady') {
      const failure = await route.detectHere();
      this._trackAgentTransfer(failure ? 'notReady' : 'clientDetection');
      if (!failure) {
        this._toast.info({ message: route.detectHereNotice });
        return null;
      }
      return failure === 'dropFailed' ? AGENT_FAILURES.notReady : failure;
    }
    this._trackAgentTransfer(outcome);
    if (outcome !== 'transferred' && outcome !== 'clientDetection') {
      return AGENT_FAILURES[outcome];
    }
    this._toast.success({ message: t('agentDropStarted') });
    void this.close();
    return null;
  }

  /**
   * Transfers only to an extension number from a fresh list (C2), and only
   * when the media agent says it is ready immediately before (C6).
   */
  private async _transferToAgent(
    messageId: string,
    { numberOf, transfer }: AgentRoute,
  ): Promise<VoicemailDropAgentOutcome> {
    const target = await this._voicemailDropAgent.getFreshTarget(messageId);
    const extensionNumber = target && numberOf(target);
    if (!extensionNumber) {
      return 'messageUnavailable';
    }
    const ready = await this._voicemailDropAgent.checkReadiness({
      hasFallback: Boolean(target.announcementExtensionNumber),
    });
    if (!ready) {
      return 'notReady';
    }
    try {
      const transferred = await transfer(extensionNumber);
      return transferred ? 'transferred' : 'transferFailed';
    } catch {
      return 'transferFailed';
    }
  }

  /** Blind transfer of the webphone session; rejects when refused. */
  private async _transferWebphoneCall(
    sessionId: string,
    extensionNumber: string,
  ): Promise<boolean> {
    await this._webphone.transfer(extensionNumber, sessionId);
    return true;
  }

  @track((_that: VoicemailDropView, outcome: VoicemailDropAgentOutcome) => [
    embeddableTrackEvents.voicemailDropAgentTransfer,
    { outcome },
  ])
  private _trackAgentTransfer(_outcome: VoicemailDropAgentOutcome): void {
    // Recorded by the decorator.
  }

  /**
   * The agent stays on the CX call page, which shows the drop status, so the
   * picker only closes.
   */
  private async _dropCxMessage(
    cxCallId: string,
    messageId: string,
  ): Promise<boolean> {
    if (!this._cxDropHandler) {
      return false;
    }
    const dropped = await this._cxDropHandler(cxCallId, messageId);
    if (dropped) {
      void this.close();
    }
    return dropped;
  }

  /**
   * Rejects only when local external files fail; a cloud list failure shows
   * as the agent's status, so local messages still drop.
   */
  private async _loadMessages(): Promise<void> {
    // A cloud failure shows as the agent's status, never as the external
    // files' load error.
    const agentLoad = this._showsAgentMessages()
      ? this._voicemailDropAgent.fetchTargetsIfStale().catch(() => undefined)
      : Promise.resolve();
    await Promise.all([
      this._voicemailDrop.fetchExternalVoicemailDropFiles(),
      agentLoad,
    ]);
  }

  /** Cloud messages: on RingEX calls with the flag, on CX calls as reported. */
  private _showsAgentMessages(): boolean {
    if (this.currentCxCallId) {
      return this.cxSources.includeAgent;
    }
    return this._voicemailDrop.hasVoicemailDropAgentPermission;
  }

  private _showsLocalMessages(): boolean {
    if (this.currentCxCallId) {
      return this.cxSources.includeLocal;
    }
    return this._voicemailDrop.hasLocalVoicemailDropPermission;
  }

  private readonly _sideWidgetHandle = this._sideWidgetView.createContent({
    id: 'voicemail-drop',
    name: t('voicemailDrop'),
    getName: () => t('voicemailDrop'),
    onClose: () => this._setTarget({ sessionId: null, cxCallId: null }),
    view: ({ showCloseButton }: SideWidgetContentViewProps) => {
      const uiProps = useConnector(() => {
        const forCxCall = Boolean(this.currentCxCallId);
        const showAgent = this._showsAgentMessages();
        const showLocal = this._showsLocalMessages();
        const agentItems = forCxCall
          ? this._voicemailDrop.cxAgentDropItems
          : this._voicemailDrop.agentDropItems;
        return {
          items: [
            ...(showAgent ? agentItems : []),
            ...(showLocal ? this._voicemailDrop.localDropItems : []),
          ],
          forCxCall,
          // Tags tell the sources apart only when both are offered.
          showSourceTag: showAgent && showLocal,
          agentLoadFailed:
            showAgent && this._voicemailDropAgent.listStatus === 'failed',
          canCreateMessages:
            this._voicemailDrop.hasLocalVoicemailDropPermission,
        };
      });
      const { current: uiFunctions } = useRef({
        onClose: () => this.close(),
        onDrop: (item: VoicemailDropItem) => this._dropMessage(item),
        onLoad: () => this._loadMessages(),
      });

      return (
        <VoicemailDropPanel
          {...uiProps}
          showCloseButton={showCloseButton}
          {...uiFunctions}
        />
      );
    },
  });

  component() {
    return null;
  }
}
