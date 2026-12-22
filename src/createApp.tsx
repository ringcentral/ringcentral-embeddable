import type { BrandConfig } from '@ringcentral-integration/micro-core/src/app/services';
import { createSharedApp } from '@ringcentral-integration/next-core';
import { getAppConfig } from './app/getAppConfig';
import { parseUri } from './lib/Adapter/parseUri';
import { resolveRuntimeSdkConfig } from './lib/resolveRuntimeSdkConfig';

export interface StaticAppConfig {
  prefix: string;
  brandConfig: {
    appName: string;
    defaultLocale: string;
    code: string;
  };
  version?: {
    appVersion?: string;
  };
}

export interface RuntimeSdkConfig {
  clientId?: string;
  clientSecret?: string;
  server?: string;
  discoveryServer?: string;
  enableDiscovery?: boolean;
  appKey?: string;
  appSecret?: string;
  apiKey?: string;
  apiSecret?: string;
  apiServer?: string;
}

interface UrlParams {
  brand?: string;
  clientId?: string;
  clientSecret?: string;
  appServer?: string;
  discovery?: boolean;
  discoverAppServer?: string;
  usedDeprecatedAppKey?: boolean;
  prefix?: string;
  authorizationCode?: string;
  authorizationCodeVerifier?: string;
  authProxy?: boolean;
  disableLoginPopup?: boolean;
  externalAuthId?: string;
  jwt?: string;
  redirectUri?: string;
  fromPopup?: boolean;
  mainTab?: boolean;
  enableSideWidget?: boolean;
  showSignUpButton?: boolean;
  enableRingCX?: boolean;
  evServer?: string;
  enableAgentScript?: boolean;
  enableAudioInitPrompt?: boolean;
  enableLoadMoreCalls?: boolean;
  enableVoicemailDrop?: boolean;
  enableVoicemailDropAgent?: boolean;
  enableSMSTemplate?: boolean;
  enableSharedMessages?: boolean;
  defaultCallWith?: string;
  /** Shown as the version on the settings page instead of the build's. */
  appVersion?: string;
  disableNoiseReduction?: boolean;
  enableSmartNote?: boolean;
  enableAnalytics?: boolean;
  userAgent?: string;
  defaultAutoLogCallEnabled?: boolean;
  defaultAutoLogMessageEnabled?: boolean;
  disableInactiveTabCallEvent?: boolean;
  enableFromNumberSetting?: boolean;
  enableRingoutCallerId?: boolean;
  enableSmsSettingEvent?: boolean;
  enableTypingTimeTracking?: boolean;
  showMyLocationNumbers?: boolean;
  disableCall?: boolean;
  disableCallHistory?: boolean;
  disableContacts?: boolean;
  disableGlip?: boolean;
  disableMeeting?: boolean;
  disableMessages?: boolean;
  disableReadText?: boolean;
  hasStylesUri?: boolean;
}

function parseBooleanParam(value: string | undefined): boolean {
  return value === '1' || value === 'true';
}

function parseOptionalBooleanParam(
  value: string | undefined,
): boolean | undefined {
  if (typeof value === 'undefined') {
    return undefined;
  }
  return parseBooleanParam(value);
}

function readUrlParams(): UrlParams {
  const href =
    typeof window !== 'undefined'
      ? window.location.href
      : typeof self !== 'undefined'
        ? self.location.href
        : '';
  const params = parseUri(href);
  return {
    brand: params.brand || undefined,
    clientId: params.clientId || params.appKey || undefined,
    clientSecret: params.clientSecret || params.appSecret || undefined,
    appServer: params.appServer || undefined,
    discovery: Boolean(params.discovery),
    discoverAppServer: params.discoverAppServer || undefined,
    usedDeprecatedAppKey: Boolean(!params.clientId && params.appKey),
    prefix: params.prefix || undefined,
    authorizationCode: params.authorizationCode || undefined,
    authorizationCodeVerifier: params.authorizationCodeVerifier || undefined,
    authProxy: Boolean(params.authProxy),
    disableLoginPopup: Boolean(params.disableLoginPopup),
    externalAuthId: params.externalAuthId || undefined,
    jwt: params.jwt || undefined,
    redirectUri: params.redirectUri || undefined,
    fromPopup: parseBooleanParam(params.fromPopup),
    mainTab: parseOptionalBooleanParam(params.mainTab),
    enableSideWidget: parseBooleanParam(params.enableSideWidget),
    showSignUpButton: parseBooleanParam(params.showSignUpButton),
    enableRingCX: parseBooleanParam(params.enableRingCX),
    evServer: params.evServer || undefined,
    enableAgentScript: parseBooleanParam(params.enableAgentScript),
    enableAudioInitPrompt: parseBooleanParam(params.enableAudioInitPrompt),
    enableLoadMoreCalls: parseBooleanParam(params.enableLoadMoreCalls),
    enableVoicemailDrop: parseBooleanParam(params.enableVoicemailDrop),
    enableVoicemailDropAgent: parseBooleanParam(
      params.enableVoicemailDropAgent,
    ),
    enableSMSTemplate: parseBooleanParam(params.enableSMSTemplate),
    enableSharedMessages: parseBooleanParam(params.enableSharedMessages),
    defaultCallWith: params.defaultCallWith || undefined,
    appVersion: params.appVersion || undefined,
    disableNoiseReduction: parseBooleanParam(params.disableNoiseReduction),
    enableSmartNote: parseBooleanParam(params.enableSmartNote),
    enableAnalytics: Boolean(params.enableAnalytics),
    userAgent: params.userAgent || undefined,
    defaultAutoLogCallEnabled: parseBooleanParam(
      params.defaultAutoLogCallEnabled,
    ),
    defaultAutoLogMessageEnabled: parseBooleanParam(
      params.defaultAutoLogMessageEnabled,
    ),
    disableInactiveTabCallEvent: parseBooleanParam(
      params.disableInactiveTabCallEvent,
    ),
    enableFromNumberSetting: parseBooleanParam(params.enableFromNumberSetting),
    enableRingoutCallerId: parseBooleanParam(params.enableRingoutCallerId),
    enableSmsSettingEvent: parseBooleanParam(params.enableSmsSettingEvent),
    enableTypingTimeTracking: parseBooleanParam(
      params.enableTypingTimeTracking,
    ),
    showMyLocationNumbers: parseBooleanParam(params.showMyLocationNumbers),
    disableCall: parseBooleanParam(params.disableCall),
    disableCallHistory: parseBooleanParam(params.disableCallHistory),
    disableContacts: parseBooleanParam(params.disableContacts),
    disableGlip: parseOptionalBooleanParam(params.disableGlip),
    disableMeeting: parseBooleanParam(params.disableMeeting),
    disableMessages: parseBooleanParam(params.disableMessages),
    disableReadText: parseBooleanParam(params.disableReadText),
    hasStylesUri: Boolean(params.stylesUri),
  };
}

// Read once: DefinePlugin inlines the whole map at every reference.
const bundledBrandConfigs = process.env.BRAND_CONFIGS as unknown as
  | Record<string, BrandConfig>
  | undefined;

/**
 * Pick the brand config requested by the `brand` URL parameter,
 * falling back to the build's default brand when it is missing or unknown.
 */
function resolveBrandConfig(
  defaultBrandConfig: StaticAppConfig['brandConfig'],
  brand?: string,
): StaticAppConfig['brandConfig'] {
  const brandConfig = brand
    ? (bundledBrandConfigs?.[brand] as StaticAppConfig['brandConfig'])
    : undefined;
  return brandConfig || defaultBrandConfig;
}

/**
 * Create the Engage Voice Embeddable application
 */
export const createApp = async (
  options?: Parameters<typeof createSharedApp>[0]['share'],
  additionalModules: Parameters<typeof createSharedApp>[0]['modules'] = [],
) => {
  const config = process.env.APP_CONFIG as unknown as StaticAppConfig;
  const { prefix, version } = config;

  const urlParams =
    typeof window !== 'undefined' || typeof self !== 'undefined'
      ? readUrlParams()
      : ({} as UrlParams);
  const brandConfig = resolveBrandConfig(config.brandConfig, urlParams.brand);
  const mergedSdkConfig = resolveRuntimeSdkConfig(
    process.env.API_CONFIG as RuntimeSdkConfig,
    urlParams,
  ) as Required<Pick<RuntimeSdkConfig, 'clientId' | 'server'>> &
    RuntimeSdkConfig;

  if (!urlParams.authProxy && urlParams.usedDeprecatedAppKey) {
    console.warn(
      'appKey is deprecated, please change to clientId. https://ringcentral.github.io/ringcentral-embeddable/docs/config/client-id/',
    );
  }
  if (urlParams.hasStylesUri) {
    console.warn(
      'stylesUri is not supported since 3.1. https://ringcentral.github.io/ringcentral-embeddable/docs/config/styles/',
    );
  }
  if (!urlParams.authProxy && !mergedSdkConfig.clientId) {
    console.error(
      'RingCentral App Client Id is required. https://ringcentral.github.io/ringcentral-embeddable/docs/app-registration/',
    );
    const hostname =
      typeof window !== 'undefined'
        ? window.location.hostname
        : typeof self !== 'undefined'
          ? self.location.hostname
          : '';
    if (hostname !== 'localhost') {
      throw new Error('RingCentral App Client Id is required.');
    }
  }

  const redirectUri = urlParams.redirectUri || process.env.REDIRECT_URI;
  const analyticsKey = process.env.MIXPANEL_KEY || '';

  const appVersion = process.env.APP_VERSION || version?.appVersion || '';

  const appConfig = getAppConfig({
    appVersion,
    prefix: urlParams.prefix || prefix,
    brandConfig,
    brandConfigs: bundledBrandConfigs,
    sdkConfig: mergedSdkConfig,
    modules: additionalModules,
    share: options ?? {
      name: 'rc-embeddable',
      type: 'Base',
    },
    analyticsKey,
    authorizationCode: urlParams.authorizationCode,
    authorizationCodeVerifier: urlParams.authorizationCodeVerifier,
    authProxy: urlParams.authProxy,
    disableLoginPopup: urlParams.disableLoginPopup,
    externalAuthId: urlParams.externalAuthId,
    redirectUri,
    jwt: urlParams.jwt,
    fromPopup: urlParams.fromPopup,
    mainTab: urlParams.mainTab,
    enableSideWidget: urlParams.enableSideWidget,
    showSignUpButton: urlParams.showSignUpButton,
    enableRingCX: urlParams.enableRingCX,
    evServer: urlParams.evServer,
    enableAgentScript: urlParams.enableAgentScript,
    enableAudioInitPrompt: urlParams.enableAudioInitPrompt,
    enableLoadMoreCalls: urlParams.enableLoadMoreCalls,
    enableVoicemailDrop: urlParams.enableVoicemailDrop,
    enableVoicemailDropAgent: urlParams.enableVoicemailDropAgent,
    enableSMSTemplate: urlParams.enableSMSTemplate,
    enableSharedMessages: urlParams.enableSharedMessages,
    defaultCallWith: urlParams.defaultCallWith,
    displayAppVersion: urlParams.appVersion,
    disableNoiseReduction: urlParams.disableNoiseReduction,
    enableSmartNote: urlParams.enableSmartNote,
    enableAnalytics: urlParams.enableAnalytics,
    userAgent: urlParams.userAgent,
    defaultAutoLogCallEnabled: urlParams.defaultAutoLogCallEnabled,
    defaultAutoLogMessageEnabled: urlParams.defaultAutoLogMessageEnabled,
    disableInactiveTabCallEvent: urlParams.disableInactiveTabCallEvent,
    enableFromNumberSetting: urlParams.enableFromNumberSetting,
    enableRingoutCallerId: urlParams.enableRingoutCallerId,
    enableSmsSettingEvent: urlParams.enableSmsSettingEvent,
    enableTypingTimeTracking: urlParams.enableTypingTimeTracking,
    showMyLocationNumbers: urlParams.showMyLocationNumbers,
    disableCall: urlParams.disableCall,
    disableCallHistory: urlParams.disableCallHistory,
    disableContacts: urlParams.disableContacts,
    disableGlip: urlParams.disableGlip,
    disableMeeting: urlParams.disableMeeting,
    disableMessages: urlParams.disableMessages,
    disableReadText: urlParams.disableReadText,
  });

  const app = await createSharedApp(appConfig);

  return app;
};

export default createApp;
