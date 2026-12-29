jest.mock('@ringcentral-integration/micro-phone/src/app/views', () => ({
  DialerView: class DialerView {},
}));
jest.mock(
  '@ringcentral-integration/micro-phone/src/app/views/CallView/services',
  () => ({
    CallViewState: class CallViewState {},
  }),
);
jest.mock('../../src/app/views/SideWidgetView', () => ({
  SideWidgetView: class SideWidgetView {},
}));
jest.mock('../../src/app/views/CustomizedPageView', () => ({
  CustomizedPageView: class CustomizedPageView {},
}));
jest.mock('../../src/app/views/LogCallView/LogCall.view', () => ({
  LogCallView: class LogCallView {},
}));
jest.mock('../../src/app/services/SmartNotes', () => ({
  SmartNotes: class SmartNotes {},
}));

const { Adapter } = require('../../src/app/services/Adapter');

function createAdapter() {
  const appFeatures = {
    configState: {},
    setConfigState: jest.fn((config) => {
      appFeatures.configState = config;
    }),
  };
  const adapter = Object.create(Adapter.prototype);
  adapter._appFeatures = appFeatures;
  return { adapter, appFeatures };
}

describe('Adapter rc-adapter-update-features-flags', () => {
  test('maps the 3.x keys to feature flags', async () => {
    const { adapter, appFeatures } = createAdapter();

    await adapter._onUpdateFeatureConfig({
      chat: true,
      text: false,
      fax: false,
      voicemail: true,
      meetings: false,
      contacts: true,
      recordings: false,
    });

    expect(appFeatures.setConfigState).toHaveBeenCalledWith({
      Glip: true,
      Pages: false,
      SMS: false,
      Fax: false,
      Voicemail: true,
      Meetings: false,
      Contacts: true,
      CallRecording: false,
    });
  });

  test('maps voicemailDropAgent to the VoicemailDropAgent flag', async () => {
    const { adapter, appFeatures } = createAdapter();

    await adapter._onUpdateFeatureConfig({ voicemailDropAgent: true });
    expect(appFeatures.configState).toEqual({ VoicemailDropAgent: true });

    await adapter._onUpdateFeatureConfig({ voicemailDropAgent: false });
    expect(appFeatures.configState).toEqual({ VoicemailDropAgent: false });
  });

  test('maps voicemailDrop to the VoicemailDrop flag, apart from cloud messages', async () => {
    const { adapter, appFeatures } = createAdapter();

    await adapter._onUpdateFeatureConfig({
      voicemailDrop: false,
      voicemailDropAgent: true,
    });
    expect(appFeatures.configState).toEqual({
      VoicemailDrop: false,
      VoicemailDropAgent: true,
    });

    await adapter._onUpdateFeatureConfig({ voicemailDrop: true });
    expect(appFeatures.configState).toEqual({ VoicemailDrop: true });
  });

  test('replaces the earlier update, as 3.x did', async () => {
    const { adapter, appFeatures } = createAdapter();

    await adapter._onUpdateFeatureConfig({ text: false });
    await adapter._onUpdateFeatureConfig({ fax: false });

    expect(appFeatures.configState).toEqual({ Fax: false });
  });

  test('ignores keys that are not booleans and other keys', async () => {
    const { adapter, appFeatures } = createAdapter();
    appFeatures.configState = { Fax: false };

    await adapter._onUpdateFeatureConfig({
      text: 'false',
      fax: 1,
      voicemailDrop: 'false',
      voicemailDropAgent: 'true',
      smsTemplate: true,
      sharedMessages: true,
    });

    expect(appFeatures.setConfigState).not.toHaveBeenCalled();
    expect(appFeatures.configState).toEqual({ Fax: false });
  });
});
