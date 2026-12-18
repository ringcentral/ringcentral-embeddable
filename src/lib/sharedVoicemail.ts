export const SHARED_VOICEMAIL_EVENT_FILTER =
  '/restapi/v1.0/account/~/extension/~/shared-voicemail';

/**
 * Whether a subscription event is a shared voicemail notification.
 * Matches both `/shared-voicemail` and `/shared-voicemail?v=2`.
 */
export function isSharedVoicemailEvent(event?: string | null): boolean {
  return !!event && /\/shared-voicemail(\?|$)/.test(event);
}
