import { AppFeatures } from '../../src/app/services/AppFeatures';

const available = { available: true };

function hasPermission({ config = { SharedMessages: true }, features }) {
  const appFeatures = Object.create(AppFeatures.prototype);
  Object.defineProperties(appFeatures, {
    _extensionFeatures: { value: { features } },
    config: { value: config },
  });
  return appFeatures.hasSharedVoicemailPermission;
}

describe('AppFeatures shared voicemail permission', () => {
  const features = { SharedVoicemail: available, Voicemail: available };

  test('needs shared messages and both voicemail features', () => {
    expect(hasPermission({ features })).toBe(true);
  });

  test.each([
    ['shared messages are off', { config: {}, features }],
    ['the features are not loaded', { features: undefined }],
    ['shared voicemail is missing', { features: { Voicemail: available } }],
    [
      'voicemail is not available',
      { features: { ...features, Voicemail: { available: false } } },
    ],
  ])('is off when %s', (_, params) => {
    expect(hasPermission(params)).toBe(false);
  });
});
