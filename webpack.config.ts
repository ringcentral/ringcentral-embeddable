import path from 'path';
import type { WebpackConfigOptions } from '@ringcentral-integration/next-builder';
import { DefinePlugin, type Configuration, type RuleSetRule } from 'webpack';
import { getBaseWebpackConfig, merge } from './src/lib/webpack/builder.webpack';
import { brandConfigs, type AppConfig } from './src/config';

interface AppWebpackConfigOptions extends WebpackConfigOptions<AppConfig> {
  buildId?: string;
  outputPath?: string;
}

const DEFAULT_PROD_HOSTING_URL =
  'https://ringcentral.github.io/ringcentral-embeddable';
const DEFAULT_RECORDING_LINK =
  'https://ringcentral.github.io/ringcentral-media-reader/';
const DEFAULT_NOISE_REDUCTION_SDK_URL =
  'https://apps.ringcentral.com/integration/ringcentral-embeddable/noise-reduction/1.0.13.1';
const DEFAULT_AGENT_ASSISTANT_PAGE_URL =
  'https://cdn.labs.ringcentral.com/ringcx-embeddable/ai-assistant/0.0.1/index.html';
const DEFAULT_AGENT_SCRIPT_PAGE_URL =
  'https://cdn.labs.ringcentral.com/ringcx-embeddable/agent-script/0.0.2/index.html';
const DEFAULT_SMART_NOTES_MFE_URI =
  'https://cdn.labs.ringcentral.com/smart-note-plugin/0.0.1/remoteEntry.js';
// The Voicemail Drop Agent service. Set at build time only: developers cannot
// point Embeddable at another service.
const DEFAULT_VOICEMAIL_DROP_AGENT_SERVER =
  'https://voicemail-agent-admin.labs.ringcentral.com';
const DEFAULT_VOICEMAIL_DROP_AGENT_READINESS_URL =
  'https://voicemail-drop-agent.labs.ringcentral.com/v1/readiness';
const RINGCX_AGENT_SDK_ASSET = /[\\/]assets[\\/]ringcx[\\/]agentLibrary\.js$/;

const readEnv = (...names: string[]) => {
  for (const name of names) {
    const value = process.env[name];
    if (typeof value !== 'undefined' && value !== '') {
      return value;
    }
  }
  return undefined;
};

const toDefineValue = (value: unknown) =>
  value === undefined ? 'undefined' : JSON.stringify(value);

const isExtensionBuild = (options: AppWebpackConfigOptions): boolean =>
  options.projectConfig.runtimeEnvironment === 'extension';

const getAdapterName = (options: AppWebpackConfigOptions): string =>
  options.projectConfig.projectConfig.pages.find(
    ({ main }) => path.parse(main).name === 'adapter',
  )?.filename || 'adapter.js';

const getHostingUrl = (
  options: AppWebpackConfigOptions,
): string | undefined => {
  if (isExtensionBuild(options)) {
    return undefined;
  }
  return (
    readEnv('HOSTING_URL') ||
    (options.devServer
      ? `http://localhost:${options.projectConfig.devServerPort}`
      : DEFAULT_PROD_HOSTING_URL)
  );
};

const getNoiseReductionSdkUrl = (
  options: AppWebpackConfigOptions,
): string => {
  if (options.devServer || isExtensionBuild(options)) {
    return '/noise-reduction';
  }

  return (
    readEnv('NOISE_REDUCTION_SDK_URL') || DEFAULT_NOISE_REDUCTION_SDK_URL
  );
};

/**
 * Chrome Web Store forbids remotely hosted code, so extension builds get no
 * default Smart Notes MFE. They can still opt in through `plugins.json`.
 */
const getSmartNotesMfeUri = (
  options: AppWebpackConfigOptions,
): string | undefined => {
  if (isExtensionBuild(options)) {
    return undefined;
  }
  return readEnv('SMART_NOTES_MFE_URI') || DEFAULT_SMART_NOTES_MFE_URI;
};

/**
 * The vendored RingCX Agent SDK ships minified, so its copy skips the
 * minimizer pass. The bundle reads the `evAuthHost` global itself (on the page
 * or in the shared worker), so it is copied unchanged.
 */
const markRingCXAgentSdkMinified = (options: AppWebpackConfigOptions): void => {
  const assetsEntry = options.projectConfig.assetsEntries?.find(
    ({ to }) => to === 'assets',
  );
  if (!assetsEntry) {
    return;
  }
  Object.assign(assetsEntry, {
    info: ({ absoluteFilename }: { absoluteFilename: string }) =>
      RINGCX_AGENT_SDK_ASSET.test(absoluteFilename) ? { minimized: true } : {},
  });
};

/**
 * `plugins.json` (Smart Notes MFE endpoints) is environment specific and not
 * committed, so builds without it must still succeed. SmartNotes treats a
 * missing file as "no plugins".
 */
const markPluginsConfigOptional = (options: AppWebpackConfigOptions): void => {
  const assetsEntry = options.projectConfig.assetsEntries?.find(
    ({ to }) => to === 'plugins.json',
  );
  if (!assetsEntry) {
    return;
  }
  Object.assign(assetsEntry, { noErrorOnMissing: true });
};

const getCustomRules = (): RuleSetRule[] => [
  // Fix scss syntax error in widgets: `and(max-width` → `and (max-width`
  {
    test: /\.scss$/,
    enforce: 'pre',
    use: {
      loader: 'string-replace-loader',
      options: {
        search: /and\(max-width/g,
        replace: 'and (max-width',
      },
    },
  },
  {
    test: /\.worklet\.js$/,
    type: 'asset/resource',
    generator: {
      filename: 'worklets/[name][ext]'
    },
  },
];

export const getWebpackConfig = (
  options: AppWebpackConfigOptions,
): Configuration => {
  markRingCXAgentSdkMinified(options);
  markPluginsConfigOptional(options);
  const baseWebpackConfig = getBaseWebpackConfig(options);
  const { projectConfig } = options;
  const { appConfig } = projectConfig;
  const brandCode = appConfig.brandConfig.code;
  const releaseVersion =
    appConfig.version.releaseVersion || appConfig.version.appVersion || '';
  const buildHash = readEnv('BUILD_HASH');
  const appVersion =
    readEnv('APP_VERSION') ||
    (buildHash ? `${releaseVersion} (${buildHash})` : releaseVersion);
  const runtimeAppConfig = {
    prefix: appConfig.prefix || '',
    brandConfig: appConfig.brandConfig,
    version: {
      buildHash: buildHash || appConfig.version.buildHash || '',
      releaseVersion,
      appVersion,
    },
  };
  const apiConfig = {
    appKey: readEnv('API_KEY', 'RINGCENTRAL_CLIENT_ID'),
    appSecret: readEnv('API_SECRET', 'RINGCENTRAL_CLIENT_SECRET'),
    server: readEnv('API_SERVER', 'RINGCENTRAL_SERVER'),
  };

  return merge(baseWebpackConfig, {
    ...(options.outputPath
      ? {
          output: {
            path: options.outputPath,
          },
        }
      : {}),
    module: {
      rules: getCustomRules(),
    },
    plugins: [
      new DefinePlugin({
        'process.env.APP_CONFIG': toDefineValue(runtimeAppConfig),
        'process.env.HOSTING_URL': toDefineValue(getHostingUrl(options)),
        'process.env.APP_VERSION': toDefineValue(appVersion),
        'process.env.API_CONFIG': toDefineValue(apiConfig),
        'process.env.PREFIX': toDefineValue(appConfig.prefix || ''),
        'process.env.BRAND': toDefineValue(brandCode || ''),
        'process.env.BRAND_CONFIGS': toDefineValue({
          ...brandConfigs,
          [brandCode]: appConfig.brandConfig,
        }),
        'process.env.REDIRECT_URI': toDefineValue(readEnv('REDIRECT_URI')),
        'process.env.PROXY_URI': toDefineValue(readEnv('PROXY_URI')),
        'process.env.ERROR_REPORT_KEY': toDefineValue(
          readEnv('ERROR_REPORT_KEY'),
        ),
        'process.env.RECORDING_LINK': toDefineValue(
          readEnv('RECORDING_LINK') || DEFAULT_RECORDING_LINK,
        ),
        'process.env.ADAPTER_NAME': toDefineValue(getAdapterName(options)),
        'process.env.MIXPANEL_KEY': toDefineValue(readEnv('MIXPANEL_KEY')),
        'process.env.ANALYTICS_SECRET_KEY': toDefineValue(
          readEnv('ANALYTICS_SECRET_KEY'),
        ),
        'process.env.NOISE_REDUCTION_SDK_URL': toDefineValue(
          getNoiseReductionSdkUrl(options),
        ),
        'process.env.RINGCX_AUTH_HOST': toDefineValue(
          readEnv('RINGCX_AUTH_HOST'),
        ),
        'process.env.AGENT_ASSISTANT_PAGE_URL': toDefineValue(
          readEnv('AGENT_ASSISTANT_PAGE_URL') ||
            DEFAULT_AGENT_ASSISTANT_PAGE_URL,
        ),
        'process.env.AGENT_ASSISTANT_CLIENT_ID': toDefineValue(
          readEnv('AGENT_ASSISTANT_CLIENT_ID'),
        ),
        'process.env.AGENT_SCRIPT_PAGE_URL': toDefineValue(
          readEnv('AGENT_SCRIPT_PAGE_URL') || DEFAULT_AGENT_SCRIPT_PAGE_URL,
        ),
        'process.env.SMART_NOTES_MFE_URI': toDefineValue(
          getSmartNotesMfeUri(options),
        ),
        'process.env.VOICEMAIL_DROP_AGENT_SERVER': toDefineValue(
          readEnv('VOICEMAIL_DROP_AGENT_SERVER') ||
            DEFAULT_VOICEMAIL_DROP_AGENT_SERVER,
        ),
        'process.env.VOICEMAIL_DROP_AGENT_READINESS_URL': toDefineValue(
          readEnv('VOICEMAIL_DROP_AGENT_READINESS_URL') ||
            DEFAULT_VOICEMAIL_DROP_AGENT_READINESS_URL,
        ),
      }),
    ],
    resolve: {
      alias: {
        // Brand logo path alias for dynamic brand theming
        'brand-logo-path': projectConfig.themePath,
        // next-widgets' release transform references Juno's internal
        // RcUseTheme name even though Juno exports it as useTheme.
        '@ringcentral/juno/es6/foundation/styled-components.js$': path.resolve(
          __dirname,
          './src/shims/juno-styled-components.ts',
        ),
        // Fix @ringcentral/juno path resolution issue
        // The package exports maps ./* to ./es6/*, so es6/ prefix in imports causes double path
        '@ringcentral/juno/es6': path.resolve(
          __dirname,
          './node_modules/@ringcentral/juno/es6',
        ),
        // Same fix for juno-icon
        '@ringcentral/juno-icon/es6': path.resolve(
          __dirname,
          './node_modules/@ringcentral/juno-icon/es6',
        ),
        // Note: the project's own webphone code imports `ringcentral-web-phone-v2`
        // (npm alias -> ringcentral-web-phone@^2.5.3), while the legacy
        // `@ringcentral-integration/*` packages keep using the real
        // `ringcentral-web-phone@0.8.x`. Both resolve natively, so no alias is needed.
      },
    },
  });
};
