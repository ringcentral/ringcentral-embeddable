export const SHARED_VOICEMAIL_EVENT_FILTER =
  '/restapi/v1.0/account/~/extension/~/shared-voicemail';

export interface SharedVoicemailOwner {
  extensionId?: string;
  name?: string;
}

interface AttachmentLike {
  uri?: string;
  [key: string]: unknown;
}

export interface SharedVoicemailRecordLike {
  id?: number | string;
  type?: string;
  uri?: string;
  owner?: SharedVoicemailOwner | null;
  attachments?: AttachmentLike[];
  [key: string]: unknown;
}

/**
 * Whether a subscription event is a shared voicemail notification.
 * Matches both `/shared-voicemail` and `/shared-voicemail?v=2`.
 */
export function isSharedVoicemailEvent(event?: string | null): boolean {
  return !!event && /\/shared-voicemail(\?|$)/.test(event);
}

function replaceOwnerExtension(
  uri: string | undefined,
  ownerExtensionId: string,
  extensionId: string,
): string | undefined {
  if (!uri) {
    return uri;
  }
  return uri.replace(
    `/extension/${ownerExtensionId}/`,
    `/extension/${extensionId}/`,
  );
}

/**
 * Normalize a shared voicemail record for the current extension:
 * - `attachments[].uri` (REST and push) and `uri` (push) point to the owner's
 *   extension; read them through the current user's message-store instead.
 * - push payloads have no `owner.name`; fill it from `ownerNames`.
 *
 * Non-voicemail records (e.g. call queue SMS) and records without `owner`
 * are returned unchanged.
 */
export function normalizeSharedVoicemailRecord<T extends SharedVoicemailRecordLike>(
  record: T,
  extensionId: string | number | undefined,
  ownerNames: Record<string, string | undefined> = {},
): T {
  const ownerExtensionId = record?.owner?.extensionId;
  if (!ownerExtensionId || record.type !== 'VoiceMail') {
    return record;
  }
  const normalized: T = { ...record };
  const myExtensionId = extensionId ? String(extensionId) : '';
  if (myExtensionId && String(ownerExtensionId) !== myExtensionId) {
    normalized.uri = replaceOwnerExtension(
      record.uri,
      String(ownerExtensionId),
      myExtensionId,
    );
    if (Array.isArray(record.attachments)) {
      normalized.attachments = record.attachments.map((attachment) => ({
        ...attachment,
        uri: replaceOwnerExtension(
          attachment.uri,
          String(ownerExtensionId),
          myExtensionId,
        ),
      }));
    }
  }
  const ownerName = ownerNames[String(ownerExtensionId)];
  if (!record.owner?.name && ownerName) {
    normalized.owner = {
      ...record.owner,
      name: ownerName,
    };
  }
  return normalized;
}
