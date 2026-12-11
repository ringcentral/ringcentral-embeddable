import { getCallAni, getCallDnis } from './getCxCallNumbers';
import { getEvServerTimestamp } from './getEvServerTimestamp';

const ENCODE_SYMBOL = '$';
const HISTORY_ID_SEPARATOR = '$$';

export interface RingCXCallParty {
  phoneNumber?: string;
  name?: string;
  extensionNumber?: string;
}

/**
 * A category the agent picked with the disposition, with its group.
 */
export interface RingCXCategoryRef {
  id: string;
  name: string;
  groupId: string;
  groupName: string;
}

export interface RingCXDispositionRef {
  id: string;
  name: string;
  requireNotes?: boolean;
}

export interface RingCXCallInfo {
  uii: string;
  /**
   * This agent's leg of the call. One uii can have several segments, e.g.
   * after a transfer.
   */
  segmentId?: string;
  /** Dialog id. A cold transfer starts a new dialog under the same uii. */
  dialogId?: string;
  callType: string;
  agentId: string;
  /** Inbound queue. Left out for campaign calls, which set `campaign`. */
  queue?: { id: string; name: string };
  /** Outbound campaign of a dialer (preview, predictive, progressive) call. */
  campaign?: { id: string; name: string };
  dialGroup?: { id: string; name: string };
  skillProfileId?: string;
  dispositions?: RingCXDispositionRef[];
  disposition?: { id: string; name: string };
  /**
   * The categories picked on the disposition form. Left out when there are
   * none.
   */
  categories?: RingCXCategoryRef[];
  notes?: string;
  recordingUrl?: string;
  scriptId?: string;
  isMonitoring?: boolean;
  lead?: { id: string; [key: string]: unknown };
}

/**
 * Host-facing CX call. `id` and `sessionId` are both the call uii, the stable
 * log key shared by live calls and history rows.
 */
export interface RingCXNormalizedCall {
  id: string;
  sessionId: string;
  direction: 'Inbound' | 'Outbound';
  from: RingCXCallParty;
  to: RingCXCallParty;
  startTime: string;
  endTime?: string;
  duration?: number;
  result?: string;
  toName?: string;
  fromName?: string;
  contactMatches?: Array<{ id?: string; name?: string; type?: string }>;
  /**
   * Call summary from the disposition form, AI generated or agent edited.
   * Same field as the RingEX AI note so hosts read one field for both.
   */
  aiNote?: string;
  source: 'ringcx';
  ringcx: RingCXCallInfo;
}

export interface FormatRingCXCallResult {
  call: RingCXNormalizedCall;
  startTimeMs?: number;
}

export interface FormatRingCXCallInput {
  id?: string;
  uii?: string;
  sessionId?: string;
  session?: {
    sessionId?: string;
    recordingUrl?: string;
    segmentId?: string;
    dialogId?: string;
  };
  segmentContext?: {
    segmentId?: string;
    dialog?: { dialogId?: string };
  };
  segmentId?: string;
  dialogId?: string;
  callType?: string;
  direction?: string;
  agentId?: string;
  ani?: string;
  dnis?: string;
  aniE164?: string;
  dnisE164?: string;
  queueDts?: string;
  /**
   * NEW-CALL `queue`. For campaign calls the agent library puts the campaign
   * here and sets `isCampaign`.
   */
  queue?: { number?: string; name?: string; id?: string; isCampaign?: boolean };
  queueName?: string;
  /** Campaign of a history row, from the history `outbound` block. */
  campaign?: { id?: string; name?: string };
  scriptId?: string;
  isMonitoring?: boolean;
  lead?: { leadId?: string; id?: string; [key: string]: unknown };
  recordingUrl?: string;
  endedCall?: {
    duration?: string;
    recordingUrl?: string;
    callDts?: string;
    termReason?: string;
  };
  duration?: number;
  durationMs?: number;
  startTime?: number;
  result?: string;
  termReason?: string;
  disposition?: string | { id?: string; name?: string };
  /** The categories picked on the disposition form. */
  categories?: RingCXCategoryRef[];
  notes?: string;
  summary?: string;
  contactMatches?: Array<{ id?: string; name?: string; type?: string }>;
  from?: { phoneNumber?: string; name?: string };
  to?: { phoneNumber?: string; name?: string };
  fromName?: string;
  toName?: string;
  outdialDispositions?: {
    dispositions?: Array<{
      dispositionId?: string;
      disposition?: string;
      requireNote?: boolean;
    }>;
  };
  dialGroup?: { id: string; name: string };
  skillProfileId?: string;
  localCallId?: string;
}

export function isRingCXHistoryId(id: string): boolean {
  return id.includes(HISTORY_ID_SEPARATOR);
}

/** Live call id used by Agent routes and disposition state: `uii$sessionId`. */
export function ringCXLiveCallId(uii: string, sessionId: string): string {
  const decoded = uii.split(ENCODE_SYMBOL)[0];
  return `${decoded}${ENCODE_SYMBOL}${sessionId}`;
}

/**
 * Call-log id for a CX call: the decoded uii. Live calls (`uii$sessionId`)
 * and server history rows (`<segmentId>$$<uii>`) resolve to the same id.
 */
export function ringCXLogId(input: { id?: string; uii?: string }): string {
  if (input.uii) {
    return input.uii.split(ENCODE_SYMBOL)[0];
  }
  if (!input.id) {
    return '';
  }
  if (isRingCXHistoryId(input.id)) {
    const index = input.id.indexOf(HISTORY_ID_SEPARATOR);
    return input.id.slice(index + HISTORY_ID_SEPARATOR.length);
  }
  return input.id.split(ENCODE_SYMBOL)[0];
}

/** Remote party phone number. Matching keys are plain numbers, not call type. */
export function ringCXContactPhone(input: FormatRingCXCallInput): string {
  return (
    getCallAni(input) ||
    input.from?.phoneNumber ||
    input.to?.phoneNumber ||
    ''
  );
}

function isOutboundCall(input: FormatRingCXCallInput): boolean {
  const callType = (input.callType || '').toUpperCase();
  if (
    callType === 'OUTBOUND' ||
    callType === 'MANUAL' ||
    callType === 'PREVIEW'
  ) {
    return true;
  }
  if (callType === 'INBOUND') {
    return false;
  }
  return input.direction === 'Outbound' || input.direction === 'OUTBOUND';
}

function toIso(timestamp?: number): string | undefined {
  if (!timestamp || Number.isNaN(timestamp)) {
    return undefined;
  }
  return new Date(timestamp).toISOString();
}

function mapResult(
  input: FormatRingCXCallInput,
  duration?: number,
): string | undefined {
  if (input.result) {
    return input.result;
  }
  const reason = (
    input.termReason ||
    input.endedCall?.termReason ||
    ''
  ).toLowerCase();
  if (!reason && duration == null && !input.endedCall) {
    return undefined;
  }
  if (
    reason.includes('miss') ||
    reason.includes('abandon') ||
    reason.includes('no answer') ||
    reason.includes('rna')
  ) {
    return 'Missed';
  }
  if (duration && duration > 0) {
    return 'Call connected';
  }
  return input.termReason || input.endedCall?.termReason;
}

function mapDispositions(
  input: FormatRingCXCallInput,
): RingCXDispositionRef[] | undefined {
  const items = input.outdialDispositions?.dispositions;
  if (!items?.length) {
    return undefined;
  }
  const dispositions = items
    .filter((item) => item.dispositionId && item.disposition)
    .map((item) => ({
      id: item.dispositionId as string,
      name: item.disposition as string,
      requireNotes: item.requireNote,
    }));
  return dispositions.length > 0 ? dispositions : undefined;
}

function mapDisposition(
  input: FormatRingCXCallInput,
): { id: string; name: string } | undefined {
  if (!input.disposition) {
    return undefined;
  }
  if (typeof input.disposition === 'string') {
    return { id: input.disposition, name: input.disposition };
  }
  if (!input.disposition.id) {
    return undefined;
  }
  return {
    id: input.disposition.id,
    name: input.disposition.name || input.disposition.id,
  };
}

/**
 * Normalize a live or history CX call into the host third-party call shape.
 */
export function formatRingCXCall(
  input: FormatRingCXCallInput,
): FormatRingCXCallResult | null {
  const uii = input.uii || '';
  const id = ringCXLogId({ id: input.id, uii });
  if (!id) {
    return null;
  }
  const outbound = isOutboundCall(input);
  const ani =
    getCallAni(input) ||
    (outbound ? input.to?.phoneNumber : input.from?.phoneNumber) ||
    '';
  const dnis =
    getCallDnis(input) ||
    (outbound ? input.from?.phoneNumber : input.to?.phoneNumber) ||
    '';
  const fromNumber = outbound ? dnis : ani;
  const toNumber = outbound ? ani : dnis;
  const matchName = input.contactMatches?.[0]?.name;
  const startTimeMs =
    input.startTime ||
    (input.queueDts ? getEvServerTimestamp(input.queueDts) : undefined) ||
    (input.endedCall?.callDts
      ? getEvServerTimestamp(input.endedCall.callDts)
      : undefined);
  const parsedDuration = input.endedCall?.duration
    ? Number.parseInt(input.endedCall.duration, 10)
    : undefined;
  const duration =
    input.duration ??
    (input.durationMs != null ? Math.round(input.durationMs / 1000) : undefined) ??
    (parsedDuration != null && !Number.isNaN(parsedDuration)
      ? parsedDuration
      : undefined);
  const recordingUrl =
    input.recordingUrl ||
    input.endedCall?.recordingUrl ||
    input.session?.recordingUrl;
  const queueName = input.queue?.name || input.queueName;
  const queueRef = queueName
    ? { id: input.queue?.number || input.queue?.id || '', name: queueName }
    : undefined;
  const isCampaign = !!input.queue?.isCampaign;
  const campaignRef = input.campaign?.name
    ? { id: input.campaign.id || '', name: input.campaign.name }
    : undefined;
  // The agent library fills absent fields with '', so empty values fall through.
  const segmentId =
    input.session?.segmentId ||
    input.segmentContext?.segmentId ||
    input.segmentId ||
    undefined;
  const dialogId =
    input.session?.dialogId ||
    input.segmentContext?.dialog?.dialogId ||
    input.dialogId ||
    undefined;
  const leadId = input.lead?.leadId || input.lead?.id;
  const fromName = !outbound
    ? matchName || input.fromName || input.from?.name
    : input.fromName;
  const toName = outbound
    ? matchName || input.toName || input.to?.name
    : input.toName;
  const call: RingCXNormalizedCall = {
    id,
    sessionId: id,
    direction: outbound ? 'Outbound' : 'Inbound',
    from: {
      phoneNumber: fromNumber || undefined,
      name: fromName,
    },
    to: {
      phoneNumber: toNumber || undefined,
      name: toName,
    },
    startTime: toIso(startTimeMs) || new Date().toISOString(),
    endTime:
      startTimeMs && duration != null
        ? toIso(startTimeMs + duration * 1000)
        : undefined,
    duration,
    result: mapResult(input, duration),
    fromName,
    toName,
    contactMatches: input.contactMatches,
    aiNote: input.summary || undefined,
    source: 'ringcx',
    ringcx: {
      uii: uii.split(ENCODE_SYMBOL)[0] || uii,
      segmentId,
      dialogId,
      callType: input.callType || (outbound ? 'OUTBOUND' : 'INBOUND'),
      agentId: input.agentId || '',
      queue: isCampaign ? undefined : queueRef,
      campaign: campaignRef || (isCampaign ? queueRef : undefined),
      dialGroup: input.dialGroup,
      skillProfileId: input.skillProfileId,
      dispositions: mapDispositions(input),
      disposition: mapDisposition(input),
      categories:
        input.categories && input.categories.length > 0
          ? input.categories.map(({ id, name, groupId, groupName }) => ({
              id,
              name,
              groupId,
              groupName,
            }))
          : undefined,
      notes: input.notes,
      recordingUrl,
      scriptId: input.scriptId || undefined,
      isMonitoring: input.isMonitoring,
      lead: leadId
        ? { ...input.lead, id: String(leadId) }
        : undefined,
    },
  };
  return { call, startTimeMs };
}
