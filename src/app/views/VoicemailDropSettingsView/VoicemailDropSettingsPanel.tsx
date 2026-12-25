import {
  AppFooterNav,
  AppHeaderNav,
} from '@ringcentral-integration/micro-core/src/app/components';
import { useLocale } from '@ringcentral-integration/micro-core/src/app/hooks';
import { PageHeader } from '@ringcentral-integration/next-widgets/components';
import {
  AddVoicemailMd,
  EditMd,
  RefreshMd,
  TrashMd,
  VoicemailMd,
} from '@ringcentral/spring-icon';
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  EmptyState,
  FormLabel,
  IconButton,
  List,
  ListItem,
  ListItemText,
  Slider,
  Text,
} from '@ringcentral/spring-ui';
import React, { useEffect, useState } from 'react';

import type { VoicemailMessage } from '../../services/VoicemailDrop/VoicemailDrop.interface';
import type {
  VoicemailDropAgentStatus,
  VoicemailDropAgentTarget,
} from '../../services/VoicemailDropAgent';
import { useSideWidgetTabsShown } from '../SideWidgetView/useSideWidgetTabsShown';
import i18n from '../VoicemailDropView/i18n';
import { VoicemailDropSourceTag } from '../VoicemailDropView/VoicemailDropSourceTag';

import { AudioPreview } from './AudioPreview';
import { CloudMessageRow } from './CloudMessageRow';
import { VoicemailDropMessageEditor } from './VoicemailDropMessageEditor';
import { VOICEMAIL_DROP_LIMITS } from './VoicemailDropSettings.constants';

const NEW_MESSAGE_ID = '__new_voicemail_message__';
const NO_AGENT_TARGETS: VoicemailDropAgentTarget[] = [];
const resolveNothing = (): Promise<void> => Promise.resolve();
const ignoreFailure = (): void => undefined;

function MessageRow({
  message,
  external,
  externalServiceName,
  showSourceTag,
  onEdit,
  onDelete,
}: {
  message: VoicemailMessage;
  external: boolean;
  externalServiceName: string | null;
  showSourceTag: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { t } = useLocale(i18n);
  const source = message.file || message.uri;
  const externalSource = externalServiceName
    ? t('externalMessageFrom', { name: externalServiceName })
    : t('externalMessage');

  return (
    <ListItem size="auto">
      <div className="min-w-0 flex-1 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <ListItemText
            primary={message.label}
            secondary={external ? externalSource : message.fileName}
            classes={{
              root: 'min-w-0 flex-1',
              primary: 'truncate',
              secondary: 'truncate',
            }}
          />
          {showSourceTag ? <VoicemailDropSourceTag source="local" /> : null}
          {!external ? (
            <div className="flex flex-none items-center">
              <IconButton
                variant="icon"
                color="secondary"
                size="small"
                symbol={EditMd}
                TooltipProps={{ title: t('edit', { name: message.label }) }}
                onClick={onEdit}
              />
              <IconButton
                variant="icon"
                color="secondary"
                size="small"
                symbol={TrashMd}
                TooltipProps={{ title: t('delete', { name: message.label }) }}
                onClick={onDelete}
              />
            </div>
          ) : null}
        </div>
        <div className="mt-1">
          <AudioPreview
            source={source}
            name={message.label}
            playLabel={t('play', { name: message.label })}
            stopLabel={t('stop', { name: message.label })}
          />
        </div>
      </div>
    </ListItem>
  );
}

export function VoicemailDropSettingsPanel({
  messages,
  externalMessages,
  externalServiceName = null,
  noBeepSilenceDuration,
  onBack,
  onDelete,
  onLoad,
  onSave,
  onSilenceDurationChange,
  localEnabled = true,
  agentEnabled = false,
  agentTargets = NO_AGENT_TARGETS,
  agentStatus = 'idle',
  onLoadAgent = resolveNothing,
  onRefreshAgent = resolveNothing,
}: {
  messages: VoicemailMessage[];
  externalMessages: VoicemailMessage[];
  externalServiceName?: string | null;
  noBeepSilenceDuration: number;
  onBack: () => void;
  onDelete: (message: VoicemailMessage) => void;
  onLoad: () => Promise<void>;
  onSave: (message: VoicemailMessage) => void;
  onSilenceDurationChange: (duration: number) => void;
  /** Local messages are on: they show and can be edited. */
  localEnabled?: boolean;
  /** Cloud messages from the Voicemail Drop Agent service are on. */
  agentEnabled?: boolean;
  agentTargets?: VoicemailDropAgentTarget[];
  agentStatus?: VoicemailDropAgentStatus;
  onLoadAgent?: () => Promise<void>;
  onRefreshAgent?: () => Promise<void>;
}) {
  const { t } = useLocale(i18n);
  const tabsShown = useSideWidgetTabsShown();
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<VoicemailMessage | null>(
    null,
  );
  const [silenceDuration, setSilenceDuration] = useState(noBeepSilenceDuration);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    let mounted = true;
    void onLoad().catch(() => {
      if (mounted) {
        setLoadFailed(true);
      }
    });
    return () => {
      mounted = false;
    };
  }, [onLoad]);

  useEffect(() => {
    if (agentEnabled) {
      // A failure shows as `agentStatus`; the call itself is only awaited.
      onLoadAgent().catch(ignoreFailure);
    }
  }, [agentEnabled, onLoadAgent]);

  useEffect(() => {
    setSilenceDuration(noBeepSilenceDuration);
  }, [noBeepSilenceDuration]);

  const editingMessage =
    editingMessageId && editingMessageId !== NEW_MESSAGE_ID
      ? messages.find((message) => message.id === editingMessageId)
      : undefined;

  if (editingMessageId) {
    return (
      <VoicemailDropMessageEditor
        key={editingMessageId}
        message={editingMessage}
        onBack={() => setEditingMessageId(null)}
        onSave={(message) => {
          onSave(message);
          setEditingMessageId(null);
        }}
      />
    );
  }

  // Messages kept from an earlier local setup stay hidden when it is off.
  const allMessages = localEnabled
    ? [
        ...messages.map((message) => ({ external: false, message })),
        ...externalMessages.map((message) => ({ external: true, message })),
      ]
    : [];
  const cloudTargets = agentEnabled ? agentTargets : [];
  const showSourceTag = localEnabled && agentEnabled;
  const hasMessages = cloudTargets.length + allMessages.length > 0;
  const reachedMessageLimit =
    messages.length >= VOICEMAIL_DROP_LIMITS.maxMessages;

  return (
    <>
      {/* The side widget tab already names the page and hides the back
          button. */}
      {tabsShown ? null : (
        <AppHeaderNav override>
          <PageHeader onBackClick={onBack}>{t('settingsTitle')}</PageHeader>
        </AppHeaderNav>
      )}
      {/* Lists run edge to edge: their items carry their own inset. */}
      <div
        data-sign="voicemailDropSettingsContent"
        className="flex-auto overflow-y-auto overflow-x-hidden py-4"
      >
        {loadFailed ? (
          <div className="mb-4 px-4">
            <Alert severity="error">{t('loadFailed')}</Alert>
          </div>
        ) : null}
        {agentEnabled && agentStatus === 'failed' ? (
          <div className="mb-4 px-4">
            <Alert severity="error">{t('agentLoadFailed')}</Alert>
          </div>
        ) : null}
        {agentEnabled && agentStatus === 'unavailable' ? (
          <div className="mb-4 px-4">
            <Alert severity="info">{t('cloudNotSetUp')}</Alert>
          </div>
        ) : null}
        <section aria-labelledby="voicemail-messages-label">
          <div className="px-4">
            <div className="flex items-center justify-between gap-2">
              <Text
                id="voicemail-messages-label"
                component="h2"
                className="typography-labelSemiBold text-neutral-b0"
              >
                {t('prerecordedMessages')}
              </Text>
              {agentEnabled ? (
                <IconButton
                  variant="icon"
                  color="secondary"
                  size="small"
                  symbol={RefreshMd}
                  data-sign="voicemailDropRefreshCloud"
                  TooltipProps={{ title: t('refreshCloudMessages') }}
                  onClick={() => onRefreshAgent().catch(ignoreFailure)}
                />
              ) : null}
            </div>
            <Text
              component="p"
              className="typography-descriptor mt-1 text-neutral-b2"
            >
              {t('settingsInfo')}
            </Text>
          </div>
          {!hasMessages ? (
            <div className="flex min-h-40 items-center justify-center px-4">
              <EmptyState
                icon={VoicemailMd}
                title={t('noMessages')}
                description={t(
                  localEnabled
                    ? 'noMessagesDescription'
                    : 'noCloudMessagesDescription',
                )}
              />
            </div>
          ) : (
            <List className="mt-2" aria-label={t('prerecordedMessages')}>
              {cloudTargets.map((target) => (
                <CloudMessageRow
                  key={`agent-${target.messageId}`}
                  target={target}
                  showSourceTag={showSourceTag}
                />
              ))}
              {allMessages.map(({ external, message }) => (
                <MessageRow
                  key={`${external ? 'external' : 'local'}-${message.id}`}
                  message={message}
                  external={external}
                  externalServiceName={externalServiceName}
                  showSourceTag={showSourceTag}
                  onEdit={() => setEditingMessageId(message.id)}
                  onDelete={() => setDeleteTarget(message)}
                />
              ))}
            </List>
          )}
          {localEnabled ? (
            <div className="mt-3 px-4">
              <Button
                fullWidth
                variant="outlined"
                startIcon={AddVoicemailMd}
                disabled={reachedMessageLimit}
                focusableWhenDisabled
                TooltipProps={
                  reachedMessageLimit
                    ? {
                        title: t('maxMessages', {
                          count: VOICEMAIL_DROP_LIMITS.maxMessages,
                        }),
                      }
                    : undefined
                }
                onClick={() => setEditingMessageId(NEW_MESSAGE_ID)}
              >
                {t('addMessage')}
              </Button>
            </div>
          ) : null}
        </section>
        {localEnabled || agentEnabled ? (
          <section
            className="mt-8 px-4"
            aria-labelledby="voicemail-silence-label"
          >
            {/* The value sits beside the label: a value label on the thumb
              would cover the label above it. */}
            <div className="flex items-center justify-between gap-2">
              <FormLabel id="voicemail-silence-label">
                {t('silenceDuration')}
              </FormLabel>
              <Text
                component="span"
                className="typography-descriptor shrink-0 text-neutral-b1"
              >
                {t('seconds', { count: silenceDuration })}
              </Text>
            </div>
            <Slider
              className="mt-2"
              aria-labelledby="voicemail-silence-label"
              min={2}
              max={8}
              step={1}
              marks
              value={silenceDuration}
              getAriaValueText={(value) => t('seconds', { count: value })}
              onChange={(_, value) => setSilenceDuration(value)}
              onChangeCommitted={(_, value) => onSilenceDurationChange(value)}
            />
            <Text
              component="p"
              className="typography-descriptor mt-2 text-neutral-b2"
            >
              {t('silenceDurationDescription')}
            </Text>
            {agentEnabled ? (
              <Text
                component="p"
                className="typography-descriptor mt-1 text-neutral-b2"
              >
                {t('silenceDurationScope')}
              </Text>
            ) : null}
          </section>
        ) : null}
      </div>
      <AppFooterNav />
      <Dialog
        open={Boolean(deleteTarget)}
        size="small"
        onClose={() => setDeleteTarget(null)}
      >
        <DialogTitle>{t('deleteTitle')}</DialogTitle>
        <DialogContent>
          {deleteTarget
            ? t('deleteDescription', { name: deleteTarget.label })
            : null}
        </DialogContent>
        <DialogActions>
          <Button
            variant="text"
            color="secondary"
            onClick={() => setDeleteTarget(null)}
          >
            {t('cancel')}
          </Button>
          <Button
            color="danger"
            onClick={() => {
              if (deleteTarget) {
                onDelete(deleteTarget);
              }
              setDeleteTarget(null);
            }}
          >
            {t('deleteAction')}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
