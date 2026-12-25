import type { ModuleOptions } from 'reactant';
import type { ComponentType } from 'react';

export type CxLoginStatus =
  | 'noAuth'
  | 'authing'
  | 'authSuccess'
  | 'reauthing'
  | 'unauthing'
  | 'authFailure';

export interface StartAgentSessionOptions {
  readonly requestedByUser?: boolean;
}

export interface CxAuthModule {
  readonly agentId?: string;
  readonly isOnlyOneAgent: boolean;
  /** Authenticated with several agent accounts and none picked yet. */
  readonly isAgentSelectionPending: boolean;
  readonly loginStatus: CxLoginStatus;
  logout(): Promise<void>;
  logoutForUserSignOut(): Promise<void>;
  startAgentLogin(options?: StartAgentSessionOptions): Promise<void>;
}

export interface CxAgentSessionModule {
  /** A stored configuration exists, so a session can be restored. */
  readonly configured: boolean;
  /** The agent is configured with the RingCX server in this run. */
  readonly configSuccess: boolean;
}

export interface CxViewModule {
  readonly component: ComponentType<Record<string, never>>;
}

export interface RingCXOptions {
  readonly enableAgentScript?: boolean;
  readonly evServer?: string;
}

/**
 * Directory member a CX outbound is targeting. RingEX telephony sessions
 * expose this as `to.extensionId`; presence active calls expose `toName`.
 */
export interface CxExBridgeDirectory {
  readonly extensionId: string;
  readonly name: string;
  readonly mainNumber: string;
}

/**
 * The host modules the RingCX chunk needs, wrapped in a plain object.
 * A host module cannot be bound under a second DI token, because the store
 * registers one module state per token, so the chunk gets this instead.
 */
export interface CxHostIntegration {
  /** Whether the host RingEX call module has no call in progress. */
  readonly isCallIdle: boolean;
  /** Open the host widget if it is closed or minimized. */
  showClientWindow(): void;
  /**
   * Remember the directory member a CX outbound is targeting so RingEX can
   * hide the ghost session that may arrive before IQ NEW-CALL.
   */
  registerExBridgeDestination(
    destination: string,
    directory: CxExBridgeDirectory,
  ): void;
  /** Drop a previously registered CX directory destination. */
  clearExBridgeDestination(destination: string): void;
  /**
   * Close leftover RingEX post-call UI (Available Apps, post-call view)
   * so a CX call does not inherit it.
   */
  dismissExCallUiForCxCall(): void;
  /** Whether the user may drop local pre-recorded voicemail messages. */
  readonly hasVoicemailDropPermission: boolean;
  /**
   * Whether the Voicemail Drop Agent service lists cloud messages for the
   * user's RingEX account that a CX call can drop, by a cold transfer: at once
   * when the service hears the greeting, else once Embeddable hears it end.
   */
  readonly hasVoicemailDropAgentTargets: boolean;
  /**
   * The RingEX account's main number in E.164, which a CX transfer to a
   * RingEX extension needs (`<mainNumber>*<ext>@RC_EXT`). Null when unknown.
   */
  readonly ringExMainNumber: string | null;
  /** Open the host voicemail-drop picker for a CX call. */
  openVoicemailDropForCxCall(
    cxCallId: string,
    options?: CxVoicemailDropPickerOptions,
  ): Promise<void>;
  /** Close the picker if it is open for this CX call. */
  closeVoicemailDropForCxCall(cxCallId: string): Promise<void>;
  /**
   * Run picks made for CX calls through `handler`, which resolves to whether
   * the drop started. Per port: call it on every port the chunk loads on.
   */
  setVoicemailDropHandler(
    handler: (cxCallId: string, messageId: string) => Promise<boolean>,
  ): void;
  /**
   * Drop cloud messages on CX calls through `handler`. It waits for the
   * greeting to end, transfers the call to the message's announcement
   * extension, and resolves to whether the wait started. With `transferNow` the
   * service hears the greeting: it transfers at once, and resolves to whether
   * RingCX accepted. The host looks the extension up first. Per port, as
   * {@link setVoicemailDropHandler}.
   */
  setVoicemailDropAgentHandler(
    handler: (
      cxCallId: string,
      extensionNumber: string,
      options?: CxVoicemailDropAgentOptions,
    ) => Promise<boolean>,
  ): void;
}

/** How a cloud message leaves on a CX call. */
export interface CxVoicemailDropAgentOptions {
  /** The service hears the greeting, so there is nothing to wait for. */
  readonly transferNow?: boolean;
}

/** Which messages the picker offers for a CX call. */
export interface CxVoicemailDropPickerOptions {
  /** Local messages: they play on the offhook session, which must exist. */
  readonly includeLocal?: boolean;
  /** Cloud messages from the Voicemail Drop Agent service. */
  readonly includeAgent?: boolean;
}

export interface CxRuntimeOptions {
  /**
   * Client id of the Agent Assistant app. Its interop code is minted for this
   * id, not for the host app's own client id.
   */
  readonly agentAssistantClientId: string;
  readonly agentAssistantPageUrl: string;
  readonly agentScriptPageUrl: string;
  readonly authHost: string;
  readonly clientAppType: string;
  readonly clientAppVersion: string;
  readonly currentLocale: string;
  readonly enableAgentScript: boolean;
}

export interface CxChunk {
  getRingCXModules(options: CxRuntimeOptions): ModuleOptions[];
}
