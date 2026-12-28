/**
 * A message from the Voicemail Drop Agent service that a rep can drop now
 * (`DropTarget` in the service's OpenAPI document, client-facing v1).
 */
export interface VoicemailDropAgentTarget {
  readonly messageId: string;
  readonly label: string;
  readonly durationSeconds?: number;
  /**
   * Where to blind-transfer a RingEX call. Valid only while the list is fresh: an
   * admin repair can renumber it (service guarantee C2). Absent when the service
   * cannot hear a RingEX call: this app must hear the greeting end itself and
   * use `announcementExtensionNumber`.
   */
  readonly extensionNumber?: string;
  /**
   * The same for a RingCX call: where to cold-transfer it at once, because the
   * service hears the greeting (service guarantee C9). Never for a RingEX call.
   */
  readonly ringCxExtensionNumber?: string;
  /**
   * The extension that plays the message as soon as it answers. Transfer to it
   * only once the greeting has ended (service guarantee C8). It changes when
   * the admin replaces the audio.
   */
  readonly announcementExtensionNumber?: string;
}

/** The last answer the service gave for the rep's account. */
export type VoicemailDropAgentStatus =
  /** Not fetched yet, or the feature is off. */
  | 'idle'
  /** The service is on for the account; `targets` holds its messages. */
  | 'available'
  /** The service is not enabled on the account, or switched off (C3). */
  | 'unavailable'
  /** The list could not be loaded. */
  | 'failed';

/** How an attempt to drop a cloud message ended. */
export type VoicemailDropAgentOutcome =
  | 'transferred'
  /** The media agent is down, draining, or full: nothing was transferred. */
  | 'notReady'
  /** As `notReady`, but this app now listens for the greeting instead. */
  | 'clientDetection'
  /** The message is no longer droppable. */
  | 'messageUnavailable'
  | 'transferFailed';

/** A parsed `GET /v1/drop-targets` answer. */
export interface VoicemailDropAgentList {
  readonly available: boolean;
  readonly targets: VoicemailDropAgentTarget[];
  /** How long the list may be reused, from `Cache-Control` (C4). */
  readonly maxAgeMs: number;
}
