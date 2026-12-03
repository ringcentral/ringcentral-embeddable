import {
  injectable,
  RcViewModule,
  RouterPlugin,
  useConnector,
} from '@ringcentral-integration/next-core';
import React, { useRef } from 'react';

import { ThirdParty } from '../../services/ThirdParty';
import {
  VoicemailDrop,
  type VoicemailMessage,
} from '../../services/VoicemailDrop';
import { VoicemailDropAgent } from '../../services/VoicemailDropAgent';

import { VoicemailDropSettingsPanel } from './VoicemailDropSettingsPanel';

@injectable({
  name: 'VoicemailDropSettingsView',
})
export class VoicemailDropSettingsView extends RcViewModule {
  constructor(
    private _voicemailDrop: VoicemailDrop,
    private _router: RouterPlugin,
    private _thirdParty: ThirdParty,
    private _voicemailDropAgent: VoicemailDropAgent,
  ) {
    super();
  }

  component() {
    const uiProps = useConnector(() => ({
      messages: this._voicemailDrop.voicemailMessages.slice(),
      externalMessages: this._voicemailDrop.externalVoicemailDropFiles.slice(),
      noBeepSilenceDuration: this._voicemailDrop.noBeepSilenceDuration,
      externalServiceName: this._thirdParty.serviceName,
      localEnabled: this._voicemailDrop.hasLocalVoicemailDropPermission,
      agentEnabled: this._voicemailDrop.hasVoicemailDropAgentPermission,
      agentTargets: this._voicemailDropAgent.targets.slice(),
      agentStatus: this._voicemailDropAgent.listStatus,
    }));
    const { current: uiFunctions } = useRef({
      onBack: () => this._router.push('/settings'),
      onDelete: (message: VoicemailMessage) =>
        void this._voicemailDrop.deleteVoicemailMessage(message),
      onLoad: () => this._voicemailDrop.fetchExternalVoicemailDropFiles(),
      onLoadAgent: () => this._voicemailDropAgent.fetchTargetsIfStale(),
      onRefreshAgent: () => this._voicemailDropAgent.fetchTargets(),
      onSave: (message: VoicemailMessage) =>
        void this._voicemailDrop.addVoicemailMessage(message),
      onSilenceDurationChange: (duration: number) =>
        void this._voicemailDrop.setNoBeepSilenceDuration(duration),
    });

    return <VoicemailDropSettingsPanel {...uiProps} {...uiFunctions} />;
  }
}
