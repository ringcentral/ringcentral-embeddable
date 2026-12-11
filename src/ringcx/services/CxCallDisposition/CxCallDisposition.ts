import {
  action,
  delegate,
  injectable,
  optional,
  PortManager,
  RcModule,
  state,
  storage,
  StoragePlugin,
} from '@ringcentral-integration/next-core';

import { CxCallbackTypes } from '../CxClient/enums';
import { CxClient } from '../CxClient';
import type {
  CxCategoryGroup,
  CxDisposition,
  CxDispositionSummaryErrorResponse,
  CxDispositionSummaryPhaseResponse,
} from '../CxClient/interfaces';
import { CxAuth } from '../CxAuth';
import { CxPresence } from '../CxPresence';
import {
  createCategoriesPatch,
  findMissingCategoryIds,
  fromCategoryValue,
  getCategoryOptions,
  getCategoryRefs,
  parseCategoryIds,
  toCategoryValue,
} from '../../lib/dispositionCategories';
import type { CategoryRef } from '../../lib/dispositionCategories';
import { CxSubscription } from '../CxSubscription';
import type {
  CxCallSummaryState,
  CxCallSummaryStateMapping,
  CxCallDispositionOptions,
  CxCallDispositionData,
  CxCallDispositionMapping,
  CxDispositionState,
  CxDispositionStateMapping,
} from './CxCallDisposition.interface';

/** How long streamed summary phases are collected before being applied. */
const SUMMARY_FLUSH_INTERVAL = 200;

/**
 * CxCallDisposition module - Call disposition management
 * Handles call disposition selection and submission
 */
@injectable({
  name: 'CxCallDisposition',
})
class CxCallDisposition extends RcModule {
  constructor(
    private cxClient: CxClient,
    private cxPresence: CxPresence,
    private cxSubscription: CxSubscription,
    private storagePlugin: StoragePlugin,
    private portManager: PortManager,
    private cxAuth: CxAuth,
    @optional('CxCallDispositionOptions')
    private evCallDispositionOptions?: CxCallDispositionOptions,
  ) {
    super();
    this.storagePlugin.enable(this);
    if (this.portManager?.shared) {
      this.portManager.onServer(() => {
        this.initialize();
      });
    } else {
      this.initialize();
    }
  }

  @storage
  @state
  callsMapping: CxCallDispositionMapping = {};

  @storage
  @state
  dispositionStateMapping: CxDispositionStateMapping = {};

  @state
  callSummaryMapping: CxCallSummaryStateMapping = {};

  /**
   * The account's category groups, loaded the first time a call's disposition
   * allows categories. Account data, so not persisted and cleared on logout.
   */
  @state
  categoryGroups: CxCategoryGroup[] = [];

  /** The agent `categoryGroups` were loaded for. */
  @state
  categoryGroupsAgentId = '';

  /** The category groups request in flight; one runs at a time. */
  private _categoryGroupsRequest?: Promise<{
    loaded: boolean;
    groups: CxCategoryGroup[];
  }>;

  /**
   * Ids a disposition allows that the last successful load did not have, so
   * that a deleted category does not refetch the groups on every pick.
   */
  private _knownMissingCategoryIds = new Set<string>();

  private _pendingSummaryPhases = new Map<
    string,
    CxDispositionSummaryPhaseResponse[]
  >();

  private _summaryFlushTimer?: ReturnType<typeof setTimeout>;

  @action
  setDisposition(id: string, data: CxCallDispositionData) {
    this.callsMapping[id] = data;
  }

  @action
  private _setCategoryGroups(agentId: string, groups: CxCategoryGroup[]) {
    this.categoryGroups = groups;
    this.categoryGroupsAgentId = agentId;
  }

  @action
  private _setCallCategories(
    id: string,
    categoryIds: string,
    initialCategoryIds?: string,
  ) {
    const data = this.callsMapping[id];
    if (!data) {
      return;
    }
    data.categoryIds = categoryIds;
    if (initialCategoryIds !== undefined) {
      data.initialCategoryIds = initialCategoryIds;
    }
  }

  @action
  removeDisposition(id: string) {
    delete this.callsMapping[id];
    delete this.callSummaryMapping[id];
  }

  @action
  setDispositionState(id: string, state: CxDispositionState) {
    this.dispositionStateMapping[id] = state;
  }

  @action
  startSummaryRequest(callId: string, segmentId: string) {
    this.callSummaryMapping[callId] = {
      segmentId,
      orderedPhases: {},
      summary: '',
      isFinal: false,
      isLoading: true,
      isEditedAfterFinal: false,
    };
    const currentDisposition = this.callsMapping[callId];
    if (!currentDisposition) {
      this.callsMapping[callId] = {
        dispositionId: null,
        notes: '',
        summary: '',
      };
      return;
    }
    this.callsMapping[callId].summary = '';
  }

  @action
  setSummaryRequestError(callId: string, segmentId?: string) {
    const currentSummaryState = this.callSummaryMapping[callId];
    if (!currentSummaryState) {
      return;
    }
    if (segmentId && currentSummaryState.segmentId !== segmentId) {
      return;
    }
    currentSummaryState.isLoading = false;
  }

  @action
  upsertSummaryPhases(
    callId: string,
    phases: readonly CxDispositionSummaryPhaseResponse[],
  ) {
    const currentSummaryState = this.callSummaryMapping[callId];
    if (!currentSummaryState) {
      return;
    }
    let hasAcceptedPhase = false;
    phases.forEach((phase) => {
      const sequence = Number(phase.sequenceNo);
      if (Number.isNaN(sequence)) {
        this.logger.warn('Invalid summary sequence number', phase.sequenceNo);
        return;
      }
      if (String(currentSummaryState.segmentId) !== String(phase.segmentId)) {
        return;
      }
      currentSummaryState.orderedPhases[sequence] = phase.summary ?? '';
      currentSummaryState.isFinal = currentSummaryState.isFinal || phase.final;
      hasAcceptedPhase = true;
    });
    if (!hasAcceptedPhase) {
      return;
    }
    const aggregatedSummary = this.buildSummaryBySequence(currentSummaryState.orderedPhases);
    currentSummaryState.summary = aggregatedSummary;
    currentSummaryState.isLoading = !currentSummaryState.isFinal;
    if (!currentSummaryState.isEditedAfterFinal) {
      this.setSummary(callId, aggregatedSummary, false);
    }
  }

  @action
  setSummary(callId: string, summary: string, shouldMarkEdited = true) {
    const currentDisposition = this.callsMapping[callId];
    const previousSummary = currentDisposition?.summary ?? '';
    if (!currentDisposition) {
      this.callsMapping[callId] = {
        dispositionId: null,
        notes: '',
        summary,
      };
    } else {
      currentDisposition.summary = summary;
    }
    const currentSummaryState = this.callSummaryMapping[callId];
    if (!shouldMarkEdited || !currentSummaryState || !currentSummaryState.isFinal) {
      return;
    }
    if (previousSummary === summary) {
      return;
    }
    currentSummaryState.isEditedAfterFinal = true;
  }

  getSummaryState(callId: string): CxCallSummaryState | undefined {
    return this.callSummaryMapping[callId];
  }

  override onInitOnce() {
    // Set default disposition when call is answered
    // This would typically be connected to CxCallMonitor events
  }

  /**
   * A summary streams in as one phase per fragment, so applying each one as
   * its own state update floods every port with patches for text the agent
   * reads once. Phases are collected instead and written in batches, and the
   * final phase is written straight away so the summary never looks unfinished.
   */
  private _bufferSummaryPhase(
    callId: string,
    phase: CxDispositionSummaryPhaseResponse,
  ): void {
    const pending = this._pendingSummaryPhases.get(callId) ?? [];
    pending.push(phase);
    this._pendingSummaryPhases.set(callId, pending);
    if (phase.final) {
      this._flushSummaryPhases();
      return;
    }
    if (this._summaryFlushTimer) {
      return;
    }
    this._summaryFlushTimer = setTimeout(
      () => this._flushSummaryPhases(),
      SUMMARY_FLUSH_INTERVAL,
    );
  }

  private _flushSummaryPhases(): void {
    if (this._summaryFlushTimer) {
      clearTimeout(this._summaryFlushTimer);
      this._summaryFlushTimer = undefined;
    }
    const batches = [...this._pendingSummaryPhases.entries()];
    this._pendingSummaryPhases.clear();
    batches.forEach(([callId, phases]) => {
      this.upsertSummaryPhases(callId, phases);
    });
  }

  /**
   * The category groups of the agent signed in now; another agent's are not
   * used.
   */
  get loadedCategoryGroups(): CxCategoryGroup[] {
    if (!this.cxAuth.agentId || this.categoryGroupsAgentId !== this.cxAuth.agentId) {
      return [];
    }
    return this.categoryGroups;
  }

  /**
   * Loads the category groups when a disposition allows categories they do
   * not have yet: on first use, and again when they are out of date, as Agent
   * One does. A failed load leaves the loaded groups as they are and never
   * throws, so the disposition is not blocked.
   *
   * @param dispositionCategoryIds the category ids a disposition allows
   */
  @delegate('server')
  async loadCategoryGroups(
    dispositionCategoryIds: string | string[] = [],
  ): Promise<CxCategoryGroup[]> {
    const missing = findMissingCategoryIds(
      dispositionCategoryIds,
      this.loadedCategoryGroups,
    ).filter((id) => !this._knownMissingCategoryIds.has(id));
    if (missing.length === 0) {
      return this.loadedCategoryGroups;
    }
    if (!this._categoryGroupsRequest) {
      this._categoryGroupsRequest = this._fetchCategoryGroups().finally(() => {
        this._categoryGroupsRequest = undefined;
      });
    }
    const { loaded, groups } = await this._categoryGroupsRequest;
    if (loaded) {
      findMissingCategoryIds(missing, groups).forEach((id) =>
        this._knownMissingCategoryIds.add(id),
      );
    }
    return groups;
  }

  /**
   * @returns the groups, and whether they were loaded now
   */
  private async _fetchCategoryGroups(): Promise<{
    loaded: boolean;
    groups: CxCategoryGroup[];
  }> {
    const agentId = this.cxAuth.agentId;
    const failed = () => ({ loaded: false, groups: this.loadedCategoryGroups });
    try {
      let result = await this.cxClient.getCategoryGroups();
      // An expired Engage token answers 401: refresh it and try once more.
      if (result.status === 401) {
        const authorized = await this.cxAuth.refreshEvToken();
        if (!authorized) {
          return failed();
        }
        result = await this.cxClient.getCategoryGroups();
      }
      if (result.status < 200 || result.status >= 300) {
        return failed();
      }
      // The agent signed out or changed while the request ran.
      if (!agentId || agentId !== this.cxAuth.agentId) {
        return failed();
      }
      this._knownMissingCategoryIds.clear();
      this._setCategoryGroups(agentId, result.groups);
      return { loaded: true, groups: result.groups };
    } catch (error) {
      this.logger.error('loadCategoryGroups failed', error);
      return failed();
    }
  }

  /**
   * Clears the category groups. Done locally: on teardown the ports may
   * already be going away.
   */
  private _clearCategoryGroups(): void {
    this._categoryGroupsRequest = undefined;
    this._knownMissingCategoryIds.clear();
    if (this.categoryGroups.length > 0 || this.categoryGroupsAgentId) {
      this._setCategoryGroups('', []);
    }
  }

  override onReset() {
    this._clearCategoryGroups();
  }

  /**
   * The disposition of a call with the given id, from the call's list.
   */
  private _findCallDisposition(
    callId: string,
    dispositionId?: string | null,
  ): CxDisposition | undefined {
    if (!dispositionId) {
      return undefined;
    }
    const call = this.cxPresence.callsMapping[callId];
    const dispositions: CxDisposition[] =
      call?.outdialDispositions?.dispositions ?? [];
    return dispositions.find((item) => item.dispositionId === dispositionId);
  }

  /**
   * The category groups and categories the call's picked disposition allows.
   */
  getCategoryOptions(callId: string): CxCategoryGroup[] {
    const data = this.callsMapping[callId];
    const disposition = this._findCallDisposition(callId, data?.dispositionId);
    return getCategoryOptions(
      disposition?.dispositionCategories,
      this.loadedCategoryGroups,
    );
  }

  /**
   * The call's picked categories, with their names and groups.
   */
  getCallCategories(callId: string): CategoryRef[] {
    const data = this.callsMapping[callId];
    if (!data?.categoryIds) {
      return [];
    }
    return getCategoryRefs(data.categoryIds, this.getCategoryOptions(callId));
  }

  /**
   * Sets the call's categories for its picked disposition, once: the call's
   * preassigned categories (NEW-CALL `segment_context.category_ids`, set by
   * routing or AI) within the disposition's options, as Agent One resets them
   * on a disposition change. Loads the category groups first when needed.
   * Left unset while the groups cannot be loaded, so a later call retries.
   */
  @delegate('server')
  async syncCallCategories(callId: string): Promise<void> {
    const data = this.callsMapping[callId];
    if (!data || data.categoryIds !== undefined || this.isDisposed(callId)) {
      return;
    }
    const dispositionId = data.dispositionId;
    const disposition = this._findCallDisposition(callId, dispositionId);
    const allowedIds = parseCategoryIds(disposition?.dispositionCategories);
    if (allowedIds.length === 0) {
      this._setCallCategories(callId, '', '');
      return;
    }
    const groups = await this.loadCategoryGroups(allowedIds);
    const current = this.callsMapping[callId];
    // The disposition changed, or the categories were set, while the groups
    // loaded.
    if (
      !current ||
      current.categoryIds !== undefined ||
      current.dispositionId !== dispositionId
    ) {
      return;
    }
    const options = getCategoryOptions(allowedIds, groups);
    if (options.length === 0) {
      return;
    }
    const preassigned =
      this.cxPresence.callsMapping[callId]?.segmentContext?.categoryIds;
    const initial = fromCategoryValue(toCategoryValue(preassigned, options));
    this._setCallCategories(callId, initial, initial);
  }

  /**
   * Sets the categories the agent picked for the call.
   *
   * @param categoryIds comma-joined category ids
   */
  setCallCategories(callId: string, categoryIds: string): void {
    this._setCallCategories(callId, categoryIds);
  }

  /**
   * The categories patch to send with the call's disposition: `''` when the
   * disposition allows no categories or they were never set.
   */
  private _getCategoriesPatch(callId: string): string {
    const data = this.callsMapping[callId];
    if (!data || data.categoryIds === undefined) {
      return '';
    }
    if (this.getCategoryOptions(callId).length === 0) {
      return '';
    }
    return createCategoriesPatch(data.categoryIds, data.initialCategoryIds ?? '');
  }

  private initialize() {
    // The category groups are account data; they must not outlive the agent.
    this.cxAuth.beforeAgentLogout(() => {
      this._clearCategoryGroups();
    });
    this.cxSubscription.subscribe(
      CxCallbackTypes.SUMMARY,
      (phase?: CxDispositionSummaryPhaseResponse) => {
        if (!phase || phase.status !== 'OK' || phase.type !== 'SUMMARY') {
          return;
        }
        const callId = this.getCallIdBySegmentId(String(phase.segmentId));
        if (!callId) {
          return;
        }
        this._bufferSummaryPhase(callId, phase);
      },
    );
    this.cxSubscription.subscribe(
      CxCallbackTypes.SUMMARY_ERROR,
      (error?: CxDispositionSummaryErrorResponse) => {
        if (error?.segmentId) {
          const callId = this.getCallIdBySegmentId(error.segmentId);
          if (callId) {
            this.setSummaryRequestError(callId, error.segmentId);
          }
          return;
        }
        const callIds = Object.keys(this.callSummaryMapping);
        callIds.forEach((callId) => this.setSummaryRequestError(callId));
      },
    );
  }

  /**
   * Dispose a call with the selected disposition
   * Includes safety check to ensure callDisposition exists
   */
  async disposeCall(id: string) {
    const call = this.cxPresence.callsMapping[id];
    const callDisposition = this.callsMapping[id];
    // Safety check - return early if no disposition data
    if (!callDisposition) {
      return;
    }
    const isDisposed =
      this.dispositionStateMapping[id] &&
      this.dispositionStateMapping[id].disposed;
    if (!call?.outdialDispositions || isDisposed) {
      return;
    }
    await this.cxClient.dispositionCall({
      uii: call.uii,
      dispId: callDisposition.dispositionId || '',
      notes: callDisposition.notes,
      categories: this._getCategoriesPatch(id),
    });
    this.setDispositionState(id, { disposed: true });
  }

  /**
   * Initialize disposition for a call with default value
   */
  initDisposition(callId: string, outdialDispositions: any) {
    if (outdialDispositions) {
      const disposition = outdialDispositions.dispositions?.find(
        (d: any) => d.isDefault,
      );
      this.setDisposition(callId, {
        dispositionId: disposition ? disposition.dispositionId : null,
        notes: '',
        summary: '',
      });
    }
  }

  /**
   * Get disposition for a specific call
   */
  getDisposition(id: string): CxCallDispositionData | undefined {
    return this.callsMapping[id];
  }

  /**
   * Check if a call has been disposed
   */
  isDisposed(id: string): boolean {
    return this.dispositionStateMapping[id]?.disposed || false;
  }

  private buildSummaryBySequence(orderedPhases: Record<number, string>): string {
    return Object.keys(orderedPhases)
      .map((key) => Number(key))
      .sort((left, right) => left - right)
      .map((sequence) => orderedPhases[sequence])
      .join('');
  }

  private getCallIdBySegmentId(segmentId: string): string {
    const callIds = Object.keys(this.callSummaryMapping);
    const segmentIdValue = String(segmentId);
    return callIds.find((callId) => {
      const currentSegmentId = this.callSummaryMapping[callId]?.segmentId;
      return String(currentSegmentId) === segmentIdValue;
    }) || '';
  }
}

export { CxCallDisposition };
