import {
  AppFooterNav,
  AppHeaderNav,
  CopyIconButtonSpring,
} from '@ringcentral-integration/micro-core/src/app/components';
import { useLocale } from '@ringcentral-integration/micro-core/src/app/hooks';
import { VoicemailPlayer } from '@ringcentral-integration/micro-message/src/app/components';
import type { VoicemailPagePanelProps } from '@ringcentral-integration/micro-message/src/app/views/VoicemailView/Voicemail.view.interface';
import i18n from '@ringcentral-integration/micro-message/src/app/views/VoicemailView/VoicemailPage/i18n';
import {
  ActionMenuList,
  PageHeader,
  useHistoryActionButtons,
} from '@ringcentral-integration/next-widgets/components';
import { Block, BlockHeader } from '@ringcentral/spring-ui';
import clsx from 'clsx';
import React, { type FunctionComponent } from 'react';

import { getSharedVoicemailOwner } from '../../services/MessageStore/sharedVoicemail';
import type { TranscribedMessage } from '../../services/MessageStore/voicemailTranscription';
import { MESSAGE_DETAIL_ACTION_DISPLAY_COUNT } from '../ConversationsView/MESSAGE_DETAIL_ACTION_DISPLAY_COUNT';
import { useAdditionalMessageButtons } from '../ConversationsView/useAdditionalMessageButtons';

import { VoicemailTranscript } from './VoicemailTranscript';

/**
 * The upstream voicemail page, plus the voicemail transcript and the
 * third-party `messageAction` buttons that the upstream action list cannot
 * render. Spacing is
 * tighter than upstream, so that a short transcript fits the default widget
 * height without scrolling.
 */
export const VoicemailPage: FunctionComponent<VoicemailPagePanelProps> = ({
  currentVoicemail,
  className,
  goBack,
  onDownload,
  onStartLoad,
  useConversationItemInfo,
  useActionsHandler,
  audioStatus,
  updateAudioStatus,
  children,
}) => {
  const { t } = useLocale(i18n);
  const { info, actions } = useConversationItemInfo(currentVoicemail);
  const onAction = useActionsHandler(
    currentVoicemail,
    info,
    'Voicemail detail page',
  );
  const {
    DisplayName,
    formattedPhoneNumber,
    Avatar,
    creationTime,
    myCallerIdTitle,
    myCallerId,
  } = info;
  const historyButtons = useHistoryActionButtons(actions, onAction);
  const additionalButtons = useAdditionalMessageButtons(currentVoicemail);
  const buttons = [...historyButtons, ...additionalButtons];
  const sharedOwnerName = getSharedVoicemailOwner(currentVoicemail)?.name;
  const recipient = `${myCallerId} (${sharedOwnerName ?? t('me')})`;
  const voicemailAttachmentUri = currentVoicemail.voicemailAttachment?.uri;

  return (
    <>
      <AppHeaderNav override>
        <PageHeader onBackClick={goBack} />
      </AppHeaderNav>
      {/* The side widget clips its content, so the page scrolls by itself. */}
      <div
        className="flex-1 min-h-0 overflow-y-auto"
        data-sign="voicemailDetailScrollableContent"
      >
        <div
          className={clsx(
            'mb-4 flex flex-col gap-3 justify-center items-center',
            className,
          )}
          data-sign="contactDetail"
        >
          <Avatar size="xlarge" />
          <div className="flex flex-col gap-2 items-center">
            <h2 className="typography-title truncate w-full px-4 text-center text-neutral-b0 flex flex-col items-center gap-1">
              <DisplayName
                displayControl={{
                  maybe: true,
                  matchCounts: true,
                  align: 'center',
                }}
              />
            </h2>
            {formattedPhoneNumber && (
              <div className="flex gap-1 items-center">
                <p
                  className="typography-subtitle text-neutral-b2"
                  title={formattedPhoneNumber}
                >
                  {formattedPhoneNumber}
                </p>
                <CopyIconButtonSpring getText={() => formattedPhoneNumber} />
              </div>
            )}
          </div>
          <div className="flex gap-6">
            <ActionMenuList
              buttons={buttons}
              displayCount={MESSAGE_DETAIL_ACTION_DISPLAY_COUNT}
              variant="plain"
            />
          </div>
        </div>
        <div className="flex flex-col gap-2 px-3 pb-2">
          <div data-sign="toNumber">
            <Block>
              <BlockHeader>
                <span className="typography-descriptorMini">{myCallerIdTitle}</span>
                <div
                  className="text-neutral-b2 typography-mainText truncate"
                  title={recipient}
                >
                  {recipient}
                </div>
              </BlockHeader>
            </Block>
          </div>
          <div>
            <Block>
              <BlockHeader>
                <span
                  className="typography-descriptorMini"
                  data-sign="voicemailCreationTime"
                >
                  {creationTime}
                </span>
                <div className="text-neutral-b2">
                  {currentVoicemail.voicemailAttachment && voicemailAttachmentUri ? (
                    <VoicemailPlayer
                      data-sign="voicemailPlayer"
                      uri={voicemailAttachmentUri}
                      duration={currentVoicemail.voicemailAttachment.duration}
                      onStartLoad={onStartLoad}
                      onDownload={onDownload}
                      audioStatus={audioStatus}
                      updateAudioStatus={updateAudioStatus}
                      loadSourceExternally
                    />
                  ) : (
                    t('notAvailable')
                  )}
                </div>
              </BlockHeader>
            </Block>
          </div>
          <VoicemailTranscript
            voicemail={currentVoicemail as TranscribedMessage}
          />
        </div>
        <div data-sign="log-notes-transcript-section">{children}</div>
      </div>
      <AppFooterNav />
    </>
  );
};

VoicemailPage.displayName = 'VoicemailPage';
