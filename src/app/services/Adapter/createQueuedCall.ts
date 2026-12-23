import type { WebphoneLegacyPickupCall } from '../WebphoneV2/Webphone';

/** The caller party of a queued call, as the telephony session API has it. */
export interface QueuedCallParty {
  phoneNumber?: string;
  name?: string;
}

interface CreateQueuedCallParams {
  telephonySessionId: string;
  /** The queue's party id in the call's telephony session. */
  partyId: string;
  from?: QueuedCallParty;
}

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0;

/**
 * Builds a pickable call for a call waiting in a queue that presence does not
 * list, as presence lists only one of the queue's waiting calls.
 *
 * Presence publishes the queue's party id as the call's `sipData.fromTag` and
 * the constant `blf` as its `toTag`, which is all the `qpk` pickup needs. The
 * widget doesn't know the caller, so the call shows the pickup target unless
 * the host passes the caller in `from`.
 */
export function createQueuedCall({
  telephonySessionId,
  partyId,
  from,
}: CreateQueuedCallParams): WebphoneLegacyPickupCall {
  const caller = isNonEmptyString(from?.phoneNumber)
    ? {
        from: from.phoneNumber,
        ...(isNonEmptyString(from.name) ? { fromName: from.name } : {}),
      }
    : {};
  return {
    telephonySessionId,
    direction: 'Inbound',
    sipData: { fromTag: partyId, toTag: 'blf' },
    ...caller,
  };
}
