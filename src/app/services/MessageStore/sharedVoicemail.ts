import { messageTypes } from '@ringcentral-integration/commons/enums/messageTypes';

export const SHARED_VOICEMAIL_EVENT_FILTER =
  '/restapi/v1.0/account/~/extension/~/shared-voicemail';

/** Matches both `/shared-voicemail` and `/shared-voicemail?v=2`. */
export const SHARED_VOICEMAIL_EVENT_PATTERN = /\/shared-voicemail(\?|$)/;

/** The voicemail box, or call queue, a shared message belongs to. */
export interface SharedMessageOwner {
  extensionId?: string | number;
  /** Missing in push notifications; REST records have it. */
  name?: string;
}

interface OwnedMessage {
  type?: string;
  owner?: SharedMessageOwner | null;
}

/**
 * Returns the box a shared voicemail belongs to, or `undefined` for personal
 * voicemails and other messages.
 */
export function getSharedVoicemailOwner(
  message: object | null | undefined,
): SharedMessageOwner | undefined {
  const { type, owner } = (message ?? {}) as OwnedMessage;
  return type === messageTypes.voiceMail && owner ? owner : undefined;
}

/**
 * Whether the message is shared but not a voicemail, such as call queue SMS.
 */
export function isSharedNonVoicemail(message: object): boolean {
  const { type, owner } = message as OwnedMessage;
  return Boolean(owner) && type !== messageTypes.voiceMail;
}
