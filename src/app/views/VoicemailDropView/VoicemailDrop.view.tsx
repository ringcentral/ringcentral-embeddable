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
import type { CxVoicemailDropPickerOptions } from '../../services/RingCX/RingCX.interface';
import { VoicemailDrop } from '../../services/VoicemailDrop';
import type { VoicemailDropItem } from '../../services/VoicemailDrop/VoicemailDrop.interface';
import {
  VoicemailDropAgent,
  type VoicemailDropAgentOutcome,
} from '../../services/VoicemailDropAgent';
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
    Exclude<VoicemailDropAgentOutcome, 'transferred'>,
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
 * Cold-transfers a RingCX call to a RingEX extension and resolves to whether
 * RingCX accepted it. The RingCX chunk supplies it, as the drop handler.
 */
export type CxVoicemailDropAgentTransferHandler = (
  cxCallId: string,
  extensionNumber: string,
) => Promise<boolean>;

/** Sends the call to a cloud message's extension; resolves to whether it went. */
type AgentTransfer = (extensionNumber: string) => Promise<boolean>;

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
  private _cxAgentTransferHandler: CxVoicemailDropAgentTransferHandler | null =
    null;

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

  /** Lets the RingCX chunk transfer CX calls for cloud messages. */
  setCxAgentTransferHandler(
    handler: CxVoicemailDropAgentTransferHandler | null,
  ): void {
    this._cxAgentTransferHandler = handler;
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
      return this._dropAgentMessage(item.id, {
        transfer: (extensionNumber) =>
          this._transferWebphoneCall(sessionId, extensionNumber),
        goToDialer: true,
      });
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
   * A cloud message cold-transfers the CX call through the RingCX chunk; the
   * agent then dispositions the call, so the widget stays where it is. A
   * local message plays on the CX voice channel.
   */
  private async _dropOnCxCall(
    cxCallId: string,
    item: VoicemailDropItem,
  ): Promise<VoicemailDropFailure | null> {
    if (item.source === 'agent') {
      return this._dropAgentMessage(item.id, {
        transfer: (extensionNumber) =>
          this._transferCxCall(cxCallId, extensionNumber),
        goToDialer: false,
      });
    }
    const dropped = await this._dropCxMessage(cxCallId, item.id);
    return dropped ? null : 'dropFailed';
  }

  /**
   * Hands the call to the Voicemail Drop Agent service. The rep is off the
   * call once the transfer is accepted; the service plays the message when
   * the greeting ends, so the rep is told it is being delivered, not that it
   * was.
   */
  private async _dropAgentMessage(
    messageId: string,
    { transfer, goToDialer }: { transfer: AgentTransfer; goToDialer: boolean },
  ): Promise<VoicemailDropFailure | null> {
    const outcome = await this._transferToAgent(messageId, transfer);
    this._trackAgentTransfer(outcome);
    if (outcome !== 'transferred') {
      return AGENT_FAILURES[outcome];
    }
    this._toast.success({ message: t('agentDropStarted') });
    void this.close();
    if (goToDialer) {
      this._router.push('/dialer');
    }
    return null;
  }

  /**
   * Transfers only to an extension number from a fresh list (C2), and only
   * when the media agent says it is ready immediately before (C6).
   */
  private async _transferToAgent(
    messageId: string,
    transfer: AgentTransfer,
  ): Promise<VoicemailDropAgentOutcome> {
    const target = await this._voicemailDropAgent.getFreshTarget(messageId);
    if (!target) {
      return 'messageUnavailable';
    }
    const ready = await this._voicemailDropAgent.checkReadiness();
    if (!ready) {
      return 'notReady';
    }
    try {
      const transferred = await transfer(target.extensionNumber);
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

  private async _transferCxCall(
    cxCallId: string,
    extensionNumber: string,
  ): Promise<boolean> {
    if (!this._cxAgentTransferHandler) {
      return false;
    }
    return this._cxAgentTransferHandler(cxCallId, extensionNumber);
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
        return {
          items: [
            ...(showAgent ? this._voicemailDrop.agentDropItems : []),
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
