import type {
  VoicemailDropAgentList,
  VoicemailDropAgentTarget,
} from './VoicemailDropAgent.interface';

/** Used when the service sends no `max-age` (C4). */
const DEFAULT_MAX_AGE_SECONDS = 60;
/** Never reuse the list longer than this, whatever the service says (C2). */
const MAX_MAX_AGE_SECONDS = 300;
/** How long to wait for the readiness check before giving up (C6). */
export const READINESS_TIMEOUT_MS = 2000;
/**
 * The same when this app can listen for the greeting itself instead. Shorter,
 * since a beep during the check is missed; long enough for a new connection
 * from another continent.
 */
export const READINESS_WITH_FALLBACK_TIMEOUT_MS = 1200;
/**
 * How long to wait for the drop-target list. Loads share one request, so a
 * request that never answered would hold every later load and drop.
 */
export const LIST_TIMEOUT_MS = 10000;

const EXTENSION_NUMBER_PATTERN = /^\d{1,16}$/;

/** Reads `max-age` from a `Cache-Control` header, in milliseconds. */
export function parseMaxAgeMs(cacheControl: string | null): number {
  const match = /(?:^|,)\s*max-age=(\d+)/i.exec(cacheControl ?? '');
  const seconds = match ? Number(match[1]) : DEFAULT_MAX_AGE_SECONDS;
  return Math.min(seconds, MAX_MAX_AGE_SECONDS) * 1000;
}

/** The numbers go into a SIP transfer: accept digits only. */
const isExtensionNumber = (value: unknown): value is string =>
  typeof value === 'string' && EXTENSION_NUMBER_PATTERN.test(value);

function toTarget(record: unknown): VoicemailDropAgentTarget | null {
  if (!record || typeof record !== 'object') return null;
  const {
    messageId,
    label,
    durationSeconds,
    extensionNumber,
    ringCxExtensionNumber,
    announcementExtensionNumber,
  } = record as Record<string, unknown>;
  if (typeof messageId !== 'string' || !messageId) return null;
  if (typeof label !== 'string' || !label) return null;
  const announced = isExtensionNumber(announcementExtensionNumber);
  // Without an instance number the message is client-only and needs the
  // other one; a malformed number is never taken for a missing one.
  if (extensionNumber === undefined ? !announced : !isExtensionNumber(extensionNumber)) {
    return null;
  }
  return {
    messageId,
    label,
    ...(isExtensionNumber(extensionNumber) ? { extensionNumber } : {}),
    ...(isExtensionNumber(ringCxExtensionNumber)
      ? { ringCxExtensionNumber }
      : {}),
    ...(typeof durationSeconds === 'number' && durationSeconds >= 0
      ? { durationSeconds }
      : {}),
    ...(announced ? { announcementExtensionNumber } : {}),
  };
}

/**
 * Parses a `GET /v1/drop-targets` body. Unknown fields are ignored (the
 * contract is additive within v1); malformed records are dropped.
 */
export function parseDropTargetList(
  body: unknown,
  maxAgeMs: number,
): VoicemailDropAgentList {
  const { available, records } = (body ?? {}) as Record<string, unknown>;
  if (available !== true || !Array.isArray(records)) {
    return { available: false, targets: [], maxAgeMs };
  }
  const targets = records
    .map(toTarget)
    .filter((target): target is VoicemailDropAgentTarget => target !== null);
  return { available: true, targets, maxAgeMs };
}

/**
 * Asks the media agent whether it can take a session now (C6). True only for
 * a `200` with `ready: true` within the timeout; never cached.
 */
export async function checkReadiness(
  url: string,
  timeoutMs: number = READINESS_TIMEOUT_MS,
): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      cache: 'no-store',
      signal: controller.signal,
    });
    if (response.status !== 200) return false;
    const body = (await response.json()) as { ready?: unknown };
    return body?.ready === true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
