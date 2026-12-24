import { useLocale } from '@ringcentral-integration/micro-core/src/app/hooks';
import { useConnector, useContainer } from '@ringcentral-integration/next-core';
import { Block, BlockHeader } from '@ringcentral/spring-ui';
import React, { type FC, useEffect } from 'react';

import type { MessageStore } from '../../services/MessageStore';
import {
  getTranscriptionUri,
  isTranscriptionInProgress,
  type TranscribedMessage,
} from '../../services/MessageStore/voicemailTranscription';

import i18n from './i18n';

interface VoicemailTranscriptProps {
  voicemail: TranscribedMessage;
}

/**
 * The transcript of a voicemail, fetched when shown. Renders nothing for a
 * voicemail without one.
 */
export const VoicemailTranscript: FC<VoicemailTranscriptProps> = ({
  voicemail,
}) => {
  const { t } = useLocale(i18n);
  const messageStore = useContainer<MessageStore>('MessageStore');
  const { id, type, vmTranscriptionStatus, attachments } = voicemail;
  const transcription = useConnector(
    () => messageStore.voicemailTranscriptionMap[String(id)],
  );
  const uri = getTranscriptionUri(voicemail);
  const inProgress = isTranscriptionInProgress(voicemail);

  useEffect(() => {
    if (uri) {
      void messageStore.fetchVoicemailTranscription({
        id,
        type,
        vmTranscriptionStatus,
        attachments,
      });
    }
    // Fetch once per transcript, not on every update of the message.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, messageStore, uri]);

  if (!uri && !inProgress) {
    return null;
  }

  const getContent = (): string => {
    if (inProgress) return t('transcriptInProgress');
    if (transcription?.status === 'completed') return transcription.text ?? '';
    if (transcription?.status === 'failed') return t('transcriptFailed');
    return t('transcriptLoading');
  };

  return (
    <div data-sign="voicemailTranscript">
      <Block>
        <BlockHeader>
          <span className="typography-descriptorMini">{t('transcript')}</span>
          <div className="typography-mainText text-neutral-b2 whitespace-pre-wrap break-words select-text">
            {getContent()}
          </div>
        </BlockHeader>
      </Block>
    </div>
  );
};
