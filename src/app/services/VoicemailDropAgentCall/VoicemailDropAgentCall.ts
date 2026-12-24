import callDirections from '@ringcentral-integration/commons/enums/callDirections';
import { sessionStatus } from '@ringcentral-integration/commons/modules/Webphone/sessionStatus';
import { Toast } from '@ringcentral-integration/micro-core/src/app/services';
import { Webphone as MicroPhoneWebphone } from '@ringcentral-integration/micro-phone/src/app/services';
import {
  action,
  delegate,
  inject,
  injectable,
  RcModule,
  state,
} from '@ringcentral-integration/next-core';

import type { Webphone } from '../WebphoneV2';
import {
  isVoicemailDropRunning,
  voicemailDropStatus,
} from '../WebphoneV2/voicemailDropStatus';
import { isDroppingVoicemail } from '../WebphoneV2/webphoneHelper';

import { t } from './i18n';

/**
 * Drops a cloud message that has no cloud detection on a RingEX webphone call.
 *
 * Nobody but this app hears the greeting then: it waits for the greeting to
 * end on the call, and only then transfers to the announcement extension,
 * which plays the message as soon as it answers (service rule CM10). The call
 * is silent both ways meanwhile, so the rep can start the next one. When the
 * message is not dropped the rep keeps the call, unless they are on another
 * one by then: it is ended, so that it cannot record them (VF4). RingCX calls do the same in `CxVoicemailDrop`.
 */
@injectable({
  name: 'VoicemailDropAgentCall',
})
export class VoicemailDropAgentCall extends RcModule {
  /** The calls waiting for their greeting to end, which a rep can take back. */
  @state
  waitingSessionIds: string[] = [];

  /** Server only: where each call goes once its greeting has ended. */
  private _destinations = new Map<string, string>();

  constructor(
    @inject(MicroPhoneWebphone) private _webphone: Webphone,
    private _toast: Toast,
  ) {
    super();
    // Drop progress is reported where the webphone sessions live, the server.
    this._webphone.onVoicemailDropStatusChanged((sessionId, status) =>
      this._handleDropStatus(sessionId, status),
    );
  }

  override onReset(): void {
    this._destinations.clear();
    this._setWaiting([]);
  }

  /** Whether the rep can still take this call back from a drop. */
  isWaiting(sessionId?: string): boolean {
    return Boolean(sessionId && this.waitingSessionIds.includes(sessionId));
  }

  /** Starts listening for the greeting end; resolves to whether it did. */
  @delegate('server')
  async start(sessionId: string, extensionNumber: string): Promise<boolean> {
    if (this._destinations.has(sessionId)) {
      return false;
    }
    // Recorded first: a wait that fails at once reports before it returns.
    this._destinations.set(sessionId, extensionNumber);
    this._setWaiting([...this.waitingSessionIds, sessionId]);
    const started = await this._webphone.detectGreetingEnd(sessionId, {
      releaseAgent: true,
    });
    if (!started) {
      this._forget(sessionId);
    }
    return started;
  }

  /** Stops waiting and gives the call back; resolves to whether it did. */
  @delegate('server')
  async takeOver(sessionId: string): Promise<boolean> {
    if (!this.isWaiting(sessionId)) {
      return false;
    }
    return this._webphone.cancelVoicemailDrop(sessionId);
  }

  @action
  private _setWaiting(sessionIds: string[]) {
    this.waitingSessionIds = sessionIds;
  }

  private _stopWaiting(sessionId: string) {
    this._setWaiting(this.waitingSessionIds.filter((id) => id !== sessionId));
  }

  private _forget(sessionId: string) {
    this._destinations.delete(sessionId);
    this._stopWaiting(sessionId);
  }

  /** False once the call has ended, when there is nothing to tell the rep. */
  private _isOnCall(sessionId: string): boolean {
    return this._webphone.sessions.some(({ id }) => id === sessionId);
  }

  private _handleDropStatus(sessionId: string, status: string) {
    const extensionNumber = this._destinations.get(sessionId);
    if (!extensionNumber || isVoicemailDropRunning(status)) {
      return;
    }
    if (status === voicemailDropStatus.greetingEnded) {
      this._stopWaiting(sessionId);
      void this._transfer(sessionId, extensionNumber);
      return;
    }
    this._forget(sessionId);
    if (!this._isOnCall(sessionId)) {
      return;
    }
    if (status === voicemailDropStatus.greetingDetectionFailed) {
      void this._giveUp(sessionId, {
        kept: t('greetingNotDetected'),
        ended: t('greetingNotDetectedCallEnded'),
      });
      return;
    }
    // Taken over: the rep wants this call, whatever else they are on.
    void this._webphone.resumeFromVoicemailDrop(sessionId);
  }

  /**
   * Whether the rep is talking on, or placing, a call other than this one. One
   * that is held, ringing in, or itself waiting for a drop does not count.
   */
  private _isOnAnotherCall(sessionId: string): boolean {
    return this._webphone.sessions.some(
      (session) =>
        session.id !== sessionId &&
        !session.isOnHold &&
        !isDroppingVoicemail(session.voicemailDropStatus) &&
        !(
          session.direction === callDirections.inbound &&
          session.callStatus === sessionStatus.connecting
        ),
    );
  }

  /** The message was not dropped: the rep gets the call back, or it ends. */
  private async _giveUp(
    sessionId: string,
    messages: { kept: string; ended: string },
  ) {
    if (!this._isOnAnotherCall(sessionId)) {
      this._toast.danger({ message: messages.kept });
      await this._webphone.resumeFromVoicemailDrop(sessionId);
      return;
    }
    this._toast.danger({ message: messages.ended });
    try {
      await this._webphone.hangup(sessionId);
    } catch (error) {
      this.logger.warn('Voicemail drop hang-up failed', error);
    }
  }

  private async _transfer(sessionId: string, extensionNumber: string) {
    try {
      await this._webphone.transfer(extensionNumber, sessionId);
      this._toast.success({ message: t('messageDelivering') });
    } catch (error) {
      this.logger.warn('Voicemail drop transfer failed', error);
      if (this._isOnCall(sessionId)) {
        await this._giveUp(sessionId, {
          kept: t('transferFailed'),
          ended: t('transferFailedCallEnded'),
        });
      }
    } finally {
      this._forget(sessionId);
    }
  }
}
