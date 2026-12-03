import { useLocale } from '@ringcentral-integration/micro-core/src/app/hooks';
import { CloudMd } from '@ringcentral/spring-icon';
import { Tag } from '@ringcentral/spring-ui';
import React from 'react';

import type { VoicemailDropSource } from '../../services/VoicemailDrop/VoicemailDrop.interface';

import i18n from './i18n';

/**
 * Names where a message comes from (plan D7): "Cloud" for the Voicemail Drop
 * Agent service, which takes the call over, "Local" for messages played from
 * the browser while the rep stays on the call.
 */
export function VoicemailDropSourceTag({
  source,
}: {
  source: VoicemailDropSource;
}) {
  const { t } = useLocale(i18n);
  const cloud = source === 'agent';
  return (
    <Tag
      color={cloud ? 'primary' : 'neutral'}
      variant="inverted"
      startIcon={cloud ? CloudMd : undefined}
      className="shrink-0"
      data-sign={`voicemailDropSource-${source}`}
    >
      {t(cloud ? 'cloudSource' : 'localSource')}
    </Tag>
  );
}
