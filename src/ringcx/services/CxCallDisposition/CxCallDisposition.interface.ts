/**
 * CxCallDisposition options for configuration
 */
export interface CxCallDispositionOptions {
  // Optional configuration options
}

/**
 * Call disposition data
 */
export interface CxCallDispositionData {
  dispositionId: string | null;
  notes: string;
  summary: string;
  /**
   * The picked categories, comma-joined. `undefined` until they are set for
   * the current disposition, from the call's preassigned categories.
   */
  categoryIds?: string;
  /**
   * The preassigned categories within the current disposition's options: the
   * base of the categories patch sent with the disposition.
   */
  initialCategoryIds?: string;
}

/**
 * Call disposition mapping
 */
export interface CxCallDispositionMapping {
  [callId: string]: CxCallDispositionData;
}

/**
 * Disposition state
 */
export interface CxDispositionState {
  disposed: boolean;
}

/**
 * Disposition state mapping
 */
export interface CxDispositionStateMapping {
  [callId: string]: CxDispositionState;
}

export interface CxCallSummaryState {
  segmentId: string;
  orderedPhases: Record<number, string>;
  summary: string;
  isFinal: boolean;
  isLoading: boolean;
  isEditedAfterFinal: boolean;
}

export interface CxCallSummaryStateMapping {
  [callId: string]: CxCallSummaryState;
}
