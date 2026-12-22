import Adapter from './lib/Adapter';
import { parseUri } from './lib/Adapter/parseUri';

declare const process: {
  env: Record<string, string | undefined>;
};

declare global {
  interface Window {
    RCAdapter?: Adapter | null;
    RCAdapterInit?: typeof init;
    RCAdapterDispose?: () => void;
    RC_EMBEDDABLE_ADAPTER_MANUAL_INIT?: boolean;
    __ON_RC_POPUP_WINDOW?: number | boolean;
  }
}

const defaultPrefix = process.env.PREFIX;

if (
  typeof NodeList !== 'undefined' &&
  NodeList.prototype &&
  !NodeList.prototype.forEach
) {
  (NodeList.prototype as any).forEach = Array.prototype.forEach;
}

const version = process.env.APP_VERSION;
const adapterName = process.env.ADAPTER_NAME;

let currentScript = document.currentScript as HTMLScriptElement | null;
if (!currentScript) {
  currentScript = document.querySelector(
    `script[src*="${adapterName}"]`,
  ) as HTMLScriptElement | null;
}

function getBrandFromAdapterName() {
  const name = adapterName.split('.')[1];
  if (name === 'js' || name === 'min') {
    return undefined;
  }
  return name;
}

function getDefaultAppUrl() {
  if (process.env.HOSTING_URL) {
    return `${process.env.HOSTING_URL}/app.html`;
  }
  if (currentScript?.src) {
    return new URL('./app.html', currentScript.src).toString();
  }
  return null;
}

function obj2uri(obj?: Record<string, unknown>) {
  if (!obj) {
    return '';
  }
  const urlParams: string[] = [];
  Object.keys(obj).forEach((key) => {
    const value = obj[key];
    if (value) {
      urlParams.push(
        `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`,
      );
    }
  });
  return urlParams.join('&');
}

const DOCS_URL = 'https://ringcentral.github.io/ringcentral-embeddable/docs';

/**
 * Documented 3.x parameters that 3.1 no longer reads, with why.
 */
const UNSUPPORTED_PARAM_WARNINGS: Record<string, string> = {
  stylesUri: `stylesUri is not supported since 3.1. ${DOCS_URL}/config/styles/`,
  multipleTabsSupport: `multipleTabsSupport is not needed since 3.1: tabs always share one connection. ${DOCS_URL}/config/multiple-tabs/`,
  disconnectInactiveWebphone: `disconnectInactiveWebphone is not needed since 3.1: tabs always share one connection. ${DOCS_URL}/config/multiple-tabs/`,
  enableRingtoneSettings: 'enableRingtoneSettings is not needed since 3.1: ringtone settings are always available.',
};

function warnUnsupportedParams(options: Record<string, string>): void {
  Object.keys(UNSUPPORTED_PARAM_WARNINGS).forEach((name) => {
    if (options[name]) {
      console.warn(UNSUPPORTED_PARAM_WARNINGS[name]);
    }
  });
}

let paramsUri = currentScript?.src || '';
const fromPopup = window.__ON_RC_POPUP_WINDOW;
if (fromPopup) {
  paramsUri = window.location.href;
}

function init({
  appUrl = getDefaultAppUrl(),
  options = parseUri(paramsUri),
}: {
  appUrl?: string | null;
  options?: Record<string, string>;
} = {}) {
  if (window.RCAdapter || !appUrl) {
    return;
  }

  const {
    appKey,
    clientId,
    appSecret,
    clientSecret,
    appServer,
    appVersion,
    redirectUri,
    notification,
    disableCall,
    disableMessages,
    disableReadText,
    disableConferenceInvite,
    disableGlip,
    disableMeeting,
    disableMinimize,
    disableContacts,
    disableCallHistory,
    authProxy,
    prefix,
    userAgent,
    newAdapterUI,
    enableAnalytics,
    authorizationCode,
    authorizationCodeVerifier,
    jwt,
    externalAuthId,
    defaultCallWith,
    enableFromNumberSetting,
    enableRingoutCallerId,
    showMyLocationNumbers,
    enableSmsSettingEvent,
    disableInactiveTabCallEvent,
    disableLoginPopup,
    zIndex,
    discovery,
    discoverAppServer,
    enablePopup,
    popupPageUri,
    disableNoiseReduction,
    showSignUpButton,
    defaultDirection,
    defaultAutoLogCallEnabled,
    defaultAutoLogMessageEnabled,
    enableSMSTemplate,
    enableSmartNote,
    enableAudioInitPrompt,
    enableLoadMoreCalls,
    mainTab,
    enableSharedMessages,
    enableSideWidget,
    enableVoicemailDrop,
    enableVoicemailDropAgent,
    enableTypingTimeTracking,
    enableRingCX,
    evServer,
    enableAgentScript,
  } = options;

  warnUnsupportedParams(options);

  const appUri = `${appUrl}?${obj2uri({
    appKey,
    clientId,
    appSecret,
    clientSecret,
    brand: getBrandFromAdapterName(),
    appServer,
    discovery,
    discoverAppServer,
    appVersion,
    redirectUri,
    disableCall,
    disableMessages,
    disableReadText,
    disableConferenceInvite,
    disableGlip,
    disableMeeting,
    disableContacts,
    disableCallHistory,
    authProxy,
    prefix,
    userAgent,
    enableAnalytics,
    authorizationCode,
    authorizationCodeVerifier,
    jwt,
    externalAuthId,
    defaultCallWith,
    enableFromNumberSetting,
    enableRingoutCallerId,
    showMyLocationNumbers,
    enableSmsSettingEvent,
    disableInactiveTabCallEvent,
    disableLoginPopup,
    fromAdapter: 1,
    fromPopup,
    disableNoiseReduction,
    showSignUpButton,
    defaultAutoLogCallEnabled,
    defaultAutoLogMessageEnabled,
    enableSMSTemplate,
    enableSmartNote,
    enableSideWidget,
    enableAudioInitPrompt,
    enableSharedMessages,
    enableLoadMoreCalls,
    enableVoicemailDrop,
    enableVoicemailDropAgent,
    mainTab,
    enableTypingTimeTracking,
    enableRingCX,
    evServer,
    enableAgentScript,
    _t: Date.now(),
  })}`;

  window.RCAdapter = new Adapter({
    appUrl: appUri,
    version,
    prefix: prefix || defaultPrefix,
    enableNotification: !!notification,
    newAdapterUI: !!newAdapterUI,
    zIndex: zIndex ? Number.parseInt(zIndex, 10) : 999,
    fromPopup: !!fromPopup,
    disableMinimize: !!disableMinimize,
    enablePopup: !!enablePopup,
    popupPageUri,
    defaultDirection,
  });
}

if (!window.RC_EMBEDDABLE_ADAPTER_MANUAL_INIT) {
  if (document.readyState === 'complete') {
    init();
  } else {
    window.addEventListener('load', () => init());
  }
}

window.RCAdapterInit = init;
window.RCAdapterDispose = () => {
  if (!window.RCAdapter) {
    return;
  }
  window.RCAdapter.dispose();
  window.RCAdapter = null;
};
