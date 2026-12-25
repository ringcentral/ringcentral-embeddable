import {
  AppFeatures,
  track,
} from '@ringcentral-integration/micro-auth/src/app/services';
import { Toast } from '@ringcentral-integration/micro-core/src/app/services';
import {
  action,
  computed,
  delegate,
  injectable,
  RcModule,
  state,
  storage,
  StoragePlugin,
} from '@ringcentral-integration/next-core';

import voicemailAgentGreetingEndDetectorWorklet from './voicemail-agent-greeting-end-detector.worklet.js';
import voicemailGreetingEndDetectorWorklet from './voicemail-greeting-end-detector.worklet.js';

import type {
  VoicemailDropItem,
  VoicemailDropMediaHandle,
} from './VoicemailDrop.interface';
import { voicemailDropStatus } from '../WebphoneV2/voicemailDropStatus';
import type { VoicemailMessage } from './VoicemailDrop.interface';

import { embeddableTrackEvents } from '../Analytics/embeddableTrackEvents';
import type { AppFeatures as EmbeddableAppFeatures } from '../AppFeatures';
import { VoicemailDropAgent } from '../VoicemailDropAgent';

function isValidAudioUri(uri?: string) {
  if (!uri) {
    return false;
  }
  if (uri.startsWith('data:audio/mpeg;') || uri.startsWith('data:audio/wav;')) {
    return true;
  }
  if (uri.includes('javascript')) {
    return false;
  }
  return uri.startsWith('http://') || uri.startsWith('https://');
}

@injectable({
  name: 'VoicemailDrop',
})
export class VoicemailDrop extends RcModule {
  protected _audioContext?: AudioContext;
  /** The agent detector's module, added to the audio context on first use. */
  private _agentDetectorModule?: Promise<void>;
  protected _externalVoicemailFetcher:
    | (() => Promise<VoicemailMessage[]>)
    | null = null;

  constructor(
    protected _storage: StoragePlugin,
    protected _appFeatures: AppFeatures,
    protected _toast: Toast,
    protected _voicemailDropAgent: VoicemailDropAgent,
  ) {
    super();
    this._storage.enable(this);
  }

  private get _embeddableAppFeatures() {
    return this._appFeatures as EmbeddableAppFeatures;
  }

  @storage
  @state
  noBeepSilenceDuration = 4;

  @storage
  @state
  voicemailMessages: VoicemailMessage[] = [];

  @state
  externalVoicemailDropFiles: VoicemailMessage[] = [];

  @computed((that: VoicemailDrop) => [
    that.voicemailMessages,
    that.externalVoicemailDropFiles,
  ])
  get allMessages() {
    return [...this.voicemailMessages, ...this.externalVoicemailDropFiles];
  }

  /** Local messages: uploaded by the user, or from a third-party service. */
  get hasLocalVoicemailDropPermission(): boolean {
    return Boolean(this._embeddableAppFeatures.hasVoicemailDropPermission);
  }

  /** Cloud messages from the Voicemail Drop Agent service. */
  get hasVoicemailDropAgentPermission(): boolean {
    return this._voicemailDropAgent.enabled;
  }

  /** Either source is on: the settings page and the picker exist. */
  get hasVoicemailDropPermission(): boolean {
    return (
      this.hasLocalVoicemailDropPermission ||
      this.hasVoicemailDropAgentPermission
    );
  }

  /**
   * Whether a call can offer the drop action: local messages are on, or the
   * agent service lists at least one message for the account.
   */
  get canDropVoicemailOnCall(): boolean {
    return (
      this.hasLocalVoicemailDropPermission ||
      (this.hasVoicemailDropAgentPermission &&
        this._voicemailDropAgent.targets.length > 0)
    );
  }

  /** Local messages as picker entries. */
  @computed((that: VoicemailDrop) => [
    that.allMessages,
    that.hasLocalVoicemailDropPermission,
  ])
  get localDropItems(): VoicemailDropItem[] {
    if (!this.hasLocalVoicemailDropPermission) return [];
    return this.allMessages.map(({ id, label }) => ({
      key: `local:${id}`,
      source: 'local' as const,
      id,
      label,
    }));
  }

  /** Cloud messages from the agent service as picker entries. */
  @computed((that: VoicemailDrop) => [
    that._voicemailDropAgent.targets,
    that.hasVoicemailDropAgentPermission,
  ])
  get agentDropItems(): VoicemailDropItem[] {
    if (!this.hasVoicemailDropAgentPermission) return [];
    return this._voicemailDropAgent.targets.map(({ messageId, label }) => ({
      key: `agent:${messageId}`,
      source: 'agent' as const,
      id: messageId,
      label,
    }));
  }

  /**
   * Cloud messages a RingCX call can drop: the service hears the greeting, or
   * Embeddable does and transfers to the announcement extension, so the target
   * must name one of the two.
   */
  @computed((that: VoicemailDrop) => [
    that._voicemailDropAgent.targets,
    that.agentDropItems,
  ])
  get cxAgentDropItems(): VoicemailDropItem[] {
    return this.agentDropItems.filter(({ id }) =>
      this._voicemailDropAgent.targets.some(
        ({ messageId, ringCxExtensionNumber, announcementExtensionNumber }) =>
          messageId === id &&
          Boolean(ringCxExtensionNumber ?? announcementExtensionNumber),
      ),
    );
  }

  /** Every message a call can drop: cloud messages first, then local. */
  @computed((that: VoicemailDrop) => [that.agentDropItems, that.localDropItems])
  get dropItems(): VoicemailDropItem[] {
    return [...this.agentDropItems, ...this.localDropItems];
  }

  setExternalVoicemailFetcher(fetcher: () => Promise<VoicemailMessage[]>) {
    this._externalVoicemailFetcher = fetcher;
  }

  @action
  private _setNoBeepSilenceDuration(duration: number): void {
    this.noBeepSilenceDuration = duration;
  }

  @action
  private _addVoicemailMessage(voicemailMessage: VoicemailMessage): void {
    const id = voicemailMessage.id || `${Date.now()}`;
    const existingRecord = this.voicemailMessages.find(
      (message) => message.id === id,
    );
    if (existingRecord) {
      this.voicemailMessages = this.voicemailMessages.map((message) =>
        message.id === id
          ? {
              ...message,
              label: voicemailMessage.label,
              file: voicemailMessage.file || message.file,
              fileName: voicemailMessage.fileName || message.fileName,
            }
          : message,
      );
      return;
    }
    this.voicemailMessages = [
      ...this.voicemailMessages,
      {
        id,
        label: voicemailMessage.label,
        file: voicemailMessage.file,
        fileName: voicemailMessage.fileName,
      },
    ];
  }

  @action
  private _deleteVoicemailMessage(voicemailMessage: VoicemailMessage): void {
    this.voicemailMessages = this.voicemailMessages.filter(
      (message) => message.id !== voicemailMessage.id,
    );
  }

  @action
  private _setExternalVoicemailDropFiles(
    voicemailMessages: VoicemailMessage[],
  ): void {
    this.externalVoicemailDropFiles = voicemailMessages;
  }

  @delegate('server')
  @track((_that: VoicemailDrop, duration: number) => [
    embeddableTrackEvents.updateVoicemailDropSilenceDuration,
    { duration },
  ])
  async setNoBeepSilenceDuration(duration: number): Promise<void> {
    this._setNoBeepSilenceDuration(duration);
  }

  @delegate('server')
  @track(embeddableTrackEvents.saveVoicemailDropMessage)
  async addVoicemailMessage(voicemailMessage: VoicemailMessage): Promise<void> {
    this._addVoicemailMessage(voicemailMessage);
  }

  @delegate('server')
  @track(embeddableTrackEvents.deleteVoicemailDropMessage)
  async deleteVoicemailMessage(
    voicemailMessage: VoicemailMessage,
  ): Promise<void> {
    this._deleteVoicemailMessage(voicemailMessage);
  }

  @delegate('server')
  async setExternalVoicemailDropFiles(
    voicemailMessages: VoicemailMessage[],
  ): Promise<void> {
    this._setExternalVoicemailDropFiles(voicemailMessages);
  }

  @delegate('mainClient')
  async fetchExternalVoicemailDropFiles(): Promise<void> {
    if (typeof this._externalVoicemailFetcher !== 'function') {
      return;
    }
    const externalMessages = await this._externalVoicemailFetcher();
    await this.setExternalVoicemailDropFiles(
      externalMessages.filter(
        (voicemailMessage) =>
          isValidAudioUri(voicemailMessage.uri) &&
          Boolean(voicemailMessage.label),
      ),
    );
  }

  async initAudioContext() {
    if (!globalThis.window) {
      throw new Error('AudioContext is not available');
    }
    let newAudioContext = false;
    if (!this._audioContext) {
      const AudioContextClass =
        window.AudioContext || (window as any).webkitAudioContext;
      this._audioContext = new AudioContextClass();
      newAudioContext = true;
    }
    if (this._audioContext.state === 'suspended') {
      await this._audioContext.resume();
    }
    if (newAudioContext) {
      await this._audioContext.audioWorklet.addModule(
        voicemailGreetingEndDetectorWorklet,
      );
    }
    return this._audioContext;
  }

  async prepareVoicemailDrop(
    webphoneSession: VoicemailDropMediaHandle,
    messageId: string,
  ) {
    let message = this.allMessages.find((item) => item.id === messageId);
    if (
      !message &&
      this._externalVoicemailFetcher &&
      this.externalVoicemailDropFiles.length === 0
    ) {
      await this.fetchExternalVoicemailDropFiles();
      message = this.allMessages.find((item) => item.id === messageId);
    }
    if (!message) {
      throw new Error('Pre-recorded message not found');
    }
    const peerConnection = webphoneSession.rtcPeerConnection;
    const receiver = peerConnection
      .getReceivers()
      .find(
        (receiverItem: RTCRtpReceiver) => receiverItem.track?.kind === 'audio',
      );
    if (!receiver) {
      throw new Error('Receiver not found for the call session');
    }
    const sender = peerConnection
      .getSenders()
      .find((senderItem: RTCRtpSender) => senderItem.track?.kind === 'audio');
    if (!sender) {
      throw new Error('Sender not found for the call session');
    }
    const audioContext = await this.initAudioContext();
    const audioUri = message.file || message.uri;
    let audioData: ArrayBuffer;
    let audioBuffer: AudioBuffer;
    try {
      audioData = await fetch(audioUri as string).then((res) =>
        res.arrayBuffer(),
      );
      audioBuffer = await audioContext.decodeAudioData(audioData);
    } catch (error) {
      throw new Error(
        'Failed to load audio data, please check or re-upload the audio message',
      );
    }
    return {
      audioBuffer,
      audioContext,
    };
  }

  /**
   * Waits for the greeting to end, then plays the message.
   *
   * `signal` stops the drop at any point without ending the call: the
   * microphone comes back and the status becomes `cancelled`.
   */
  async dropVoicemailMessage({
    webphoneSession,
    audioBuffer,
    audioContext,
    endCall,
    updateStatus,
    signal,
  }: {
    webphoneSession: VoicemailDropMediaHandle;
    audioBuffer: AudioBuffer;
    audioContext: AudioContext;
    endCall: () => Promise<unknown>;
    updateStatus: (status: string) => void;
    signal?: AbortSignal;
  }) {
    const result = await this._waitVoicemailGreetingEnd({
      webphoneSession,
      audioContext,
      endCall,
      signal,
    });
    if (signal?.aborted) {
      webphoneSession.restoreSessionAudio?.();
      updateStatus(voicemailDropStatus.cancelled);
      return;
    }
    if (!result) {
      // A call that ends here needs nothing back; one that outlives the drop
      // would otherwise keep a silenced microphone.
      webphoneSession.restoreSessionAudio?.();
      updateStatus(voicemailDropStatus.greetingDetectionFailed);
      this._trackVoicemailDropFailed('greetingDetectionFailed');
      return;
    }
    updateStatus(voicemailDropStatus.sending);
    try {
      await this._sendAudioData({
        webphoneSession,
        audioContext,
        audioBuffer,
        endCall,
        updateStatus,
        signal,
      });
    } catch (error) {
      this._trackVoicemailDropFailed('voicemailDropTerminated');
      throw error;
    }
  }

  /** The audio context with the agent service's detector loaded. */
  async prepareGreetingEndDetection(): Promise<AudioContext> {
    const audioContext = await this.initAudioContext();
    this._agentDetectorModule ??= audioContext.audioWorklet
      .addModule(voicemailAgentGreetingEndDetectorWorklet)
      .catch((error: unknown) => {
        // Not kept, so the next drop tries again.
        this._agentDetectorModule = undefined;
        throw error;
      });
    await this._agentDetectorModule;
    return audioContext;
  }

  /**
   * Waits for the greeting to end and plays nothing: the caller transfers the
   * call on `greetingEnded`. The call always stays up. The microphone stays
   * silent after `greetingEnded` and comes back on every other outcome, unless
   * `keepSilent` leaves that to the caller: the agent may be on another call.
   */
  async detectGreetingEnd({
    webphoneSession,
    audioContext,
    updateStatus,
    signal,
    keepSilent = false,
  }: {
    webphoneSession: VoicemailDropMediaHandle;
    audioContext: AudioContext;
    updateStatus: (status: string) => void;
    signal?: AbortSignal;
    keepSilent?: boolean;
  }): Promise<void> {
    const ended = await this._waitVoicemailGreetingEnd({
      webphoneSession,
      audioContext,
      endCall: async () => undefined,
      signal,
      detector: {
        name: 'voicemail-agent-greeting-end-detector',
        processorOptions: {
          noBeepSilenceMs: this.noBeepSilenceDuration * 1000,
        },
      },
    }).catch((error: unknown) => {
      // The microphone must come back even when the detector cannot run.
      console.error('Failed to listen for the greeting end:', error);
      return false;
    });
    if (ended && !signal?.aborted) {
      updateStatus(voicemailDropStatus.greetingEnded);
      return;
    }
    if (!keepSilent) webphoneSession.restoreSessionAudio?.();
    if (signal?.aborted) {
      updateStatus(voicemailDropStatus.cancelled);
      return;
    }
    updateStatus(voicemailDropStatus.greetingDetectionFailed);
    this._trackVoicemailDropFailed('greetingDetectionFailed');
  }

  @track(embeddableTrackEvents.voicemailDropCompleted)
  private _trackVoicemailDropCompleted(): void {}

  @track((_that: VoicemailDrop, reason: string) => [
    embeddableTrackEvents.voicemailDropFailed,
    { reason },
  ])
  private _trackVoicemailDropFailed(_reason: string): void {}

  async _waitVoicemailGreetingEnd({
    webphoneSession,
    audioContext,
    endCall,
    signal,
    detector = {
      name: 'voicemail-greeting-end-detector',
      processorOptions: { noBeepSilenceDuration: this.noBeepSilenceDuration },
    },
  }: {
    webphoneSession: VoicemailDropMediaHandle;
    audioContext: AudioContext;
    endCall: () => Promise<unknown>;
    signal?: AbortSignal;
    detector?: { name: string; processorOptions: Record<string, unknown> };
  }) {
    if (signal?.aborted) {
      return false;
    }
    const peerConnection = webphoneSession.rtcPeerConnection;
    const receiver = peerConnection
      .getReceivers()
      .find(
        (receiverItem: RTCRtpReceiver) => receiverItem.track?.kind === 'audio',
      );
    if (!receiver) {
      return false;
    }
    const outputTrack = receiver.track!;
    // The receiver track has to still be live here: `stopSessionAudio` only
    // disables the outbound senders, never the inbound track the detector reads.
    const mediaStream = new MediaStream([outputTrack]);
    const mediaStreamSource = audioContext.createMediaStreamSource(mediaStream);
    const processorNode = new AudioWorkletNode(audioContext, detector.name, {
      processorOptions: detector.processorOptions,
    });
    // Chrome only delivers samples from a *remote* track into Web Audio while
    // that track is also attached to a media element. `stopSessionAudio()`
    // detaches the call's audio element, so without re-attaching here the
    // detector reads constant silence and fires after exactly
    // `noBeepSilenceDuration`, cutting into the greeting — and the callee's
    // recording then loses the start of the message.
    const gainNode = audioContext.createGain();
    gainNode.gain.value = 0;
    mediaStreamSource.connect(gainNode);
    gainNode.connect(audioContext.destination);
    const primingAudio = new Audio();
    primingAudio.muted = true;
    primingAudio.srcObject = mediaStream;
    // jsdom returns undefined from play(); browsers return a promise.
    void Promise.resolve(primingAudio.play?.()).catch((error: unknown) => {
      console.error('Failed to prime the remote audio track:', error);
    });

    const startAt = Date.now();
    const disconnect = () => {
      processorNode.port.onmessage = null;
      mediaStreamSource.disconnect();
      processorNode.disconnect();
      gainNode.disconnect();
      primingAudio.pause();
      primingAudio.srcObject = null;
    };
    return new Promise<boolean>((resolve) => {
      const onFailed = async () => {
        disconnect();
        await endCall();
        resolve(false);
      };
      const maxWaitTimer = window.setTimeout(onFailed, 45000);
      processorNode.port.onmessage = (event: MessageEvent) => {
        if (event.data === 'greeting-ended') {
          clearTimeout(maxWaitTimer);
          disconnect();
          console.log('Voicemail greeting ended', Date.now() - startAt);
          resolve(true);
        }
      };
      webphoneSession.once('disposed', () => {
        clearTimeout(maxWaitTimer);
        disconnect();
        resolve(false);
      });
      signal?.addEventListener(
        'abort',
        () => {
          clearTimeout(maxWaitTimer);
          disconnect();
          resolve(false);
        },
        { once: true },
      );
      mediaStreamSource.connect(processorNode);
      processorNode.connect(audioContext.destination);
    });
  }

  async _sendAudioData({
    webphoneSession,
    audioContext,
    audioBuffer,
    endCall,
    updateStatus,
    signal,
  }: {
    webphoneSession: VoicemailDropMediaHandle;
    audioContext: AudioContext;
    audioBuffer: AudioBuffer;
    endCall: () => Promise<unknown>;
    updateStatus: (status: string) => void;
    signal?: AbortSignal;
  }) {
    const peerConnection = webphoneSession.rtcPeerConnection;
    const sender = peerConnection
      .getSenders()
      .find((senderItem: RTCRtpSender) => senderItem.track?.kind === 'audio');
    if (!sender) {
      updateStatus(voicemailDropStatus.terminated);
      this._trackVoicemailDropFailed('terminated');
      return;
    }
    const destination = audioContext.createMediaStreamDestination();
    const source = audioContext.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(destination);
    const [audioTrack] = destination.stream.getAudioTracks();
    const originalTrack = sender.track;
    if (!audioTrack || !originalTrack) {
      updateStatus(voicemailDropStatus.terminated);
      this._trackVoicemailDropFailed('terminated');
      return;
    }
    await sender.replaceTrack(audioTrack);
    await audioContext.resume();
    source.start();

    const stopSource = () => {
      try {
        source.stop();
      } catch {
        // Already stopped.
      }
    };

    const cleanup = async (
      status: string,
      { restoreTrack = true }: { restoreTrack?: boolean } = {},
    ) => {
      source.onended = null;
      webphoneSession.off('disposed', onDisposed);
      signal?.removeEventListener('abort', onAbort);
      audioTrack.stop();
      if (restoreTrack) {
        try {
          await sender.replaceTrack(originalTrack);
          // The track was disabled rather than stopped, so it has to be
          // re-enabled for the microphone to work again.
          webphoneSession.restoreSessionAudio?.();
        } catch (error) {
          console.error(error);
        }
      }
      updateStatus(status);
    };

    // The peer connection is already closed when the session is disposed,
    // so there is no sender to restore the microphone track on.
    const onDisposed = () => {
      void cleanup(voicemailDropStatus.terminated, {
        restoreTrack: false,
      }).then(stopSource);
    };

    // Stopping the source would fire `onended`, which hangs up; cleanup
    // clears that handler first.
    const onAbort = () => {
      void cleanup(voicemailDropStatus.cancelled).then(stopSource);
    };

    webphoneSession.once('disposed', onDisposed);
    signal?.addEventListener('abort', onAbort, { once: true });
    // Cancelled while the track was being swapped in.
    if (signal?.aborted) {
      onAbort();
      return;
    }
    source.onended = async () => {
      await cleanup(voicemailDropStatus.finished);
      this._trackVoicemailDropCompleted();
      await endCall();
    };
  }
}
