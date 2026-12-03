import { useLocale } from '@ringcentral-integration/micro-core/src/app/hooks';
import { ListItem, ListItemText } from '@ringcentral/spring-ui';
import React from 'react';

import type { VoicemailDropAgentTarget } from '../../services/VoicemailDropAgent';
import i18n from '../VoicemailDropView/i18n';
import { VoicemailDropSourceTag } from '../VoicemailDropView/VoicemailDropSourceTag';

import { formatMessageDuration } from './VoicemailDropSettings.helper';

/**
 * A message from the Voicemail Drop Agent service. Read-only: the account
 * admin manages it in the service's portal, and its audio stays in RingCentral.
 */
export function CloudMessageRow({
  target,
  showSourceTag,
}: {
  target: VoicemailDropAgentTarget;
  showSourceTag: boolean;
}) {
  const { t } = useLocale(i18n);
  const secondary =
    target.durationSeconds === undefined
      ? t('cloudMessagesInfo')
      : `${t('cloudMessagesInfo')} · ${formatMessageDuration(
          target.durationSeconds,
        )}`;

  return (
    <ListItem size="auto" data-sign={`voicemailDropCloud-${target.messageId}`}>
      <div className="flex min-w-0 flex-1 items-center gap-2 py-2">
        <ListItemText
          primary={target.label}
          secondary={secondary}
          classes={{
            root: 'min-w-0 flex-1',
            primary: 'truncate',
            secondary: 'truncate',
          }}
        />
        {showSourceTag ? <VoicemailDropSourceTag source="agent" /> : null}
      </div>
    </ListItem>
  );
}
