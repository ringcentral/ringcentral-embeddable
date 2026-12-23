import { messageTypes } from '@ringcentral-integration/commons/enums/messageTypes';

const TRANSCRIPTION_ATTACHMENT_TYPE = 'AudioTranscription';

/** The access token is sent along, so only fetch from RingCentral hosts. */
const MEDIA_HOST_PATTERN = /^media(\.devtest)?\.ringcentral\.(com|biz)$/;

export interface VoicemailTranscription {
  messageId: string;
  status: 'fetching' | 'completed' | 'failed';
  /** Only set once completed. */
  text?: string;
}

interface TranscriptionAttachment {
  id?: string | number;
  type?: string;
  uri?: string;
}

/** The message fields that tell whether, and where, there is a transcript. */
export interface TranscribedMessage {
  id?: string | number;
  type?: string;
  vmTranscriptionStatus?: string;
  attachments?: TranscriptionAttachment[];
}

function isMediaUri(uri: string): boolean {
  try {
    const { hostname, protocol } = new URL(uri);
    return protocol === 'https:' && MEDIA_HOST_PATTERN.test(hostname);
  } catch {
    return false;
  }
}

/** Whether the server is still transcribing the voicemail. */
export function isTranscriptionInProgress({
  type,
  vmTranscriptionStatus,
}: TranscribedMessage): boolean {
  return (
    type === messageTypes.voiceMail &&
    (vmTranscriptionStatus === 'InProgress' ||
      vmTranscriptionStatus === 'CompletedPartially')
  );
}

/** Returns the uri of a finished transcript, or `undefined` without one. */
export function getTranscriptionUri({
  attachments,
  type,
  vmTranscriptionStatus,
}: TranscribedMessage): string | undefined {
  if (
    type !== messageTypes.voiceMail ||
    vmTranscriptionStatus !== 'Completed'
  ) {
    return undefined;
  }
  const uri = attachments?.find(
    (attachment) => attachment.type === TRANSCRIPTION_ATTACHMENT_TYPE,
  )?.uri;
  return uri && isMediaUri(uri) ? uri : undefined;
}
