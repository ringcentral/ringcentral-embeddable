import { useLocale } from '@ringcentral-integration/micro-core/src/app/hooks';
import { VoicemailMd } from '@ringcentral/spring-icon';
import {
  Alert,
  Button,
  CircularProgressIndicator,
  EmptyState,
  Icon,
  List,
  ListItem,
  ListItemText,
  Tag,
  Text,
} from '@ringcentral/spring-ui';
import React, { useEffect, useRef, useState } from 'react';

import type { VoicemailDropItem } from '../../services/VoicemailDrop/VoicemailDrop.interface';
import { SideWidgetPageHeader } from '../SideWidgetView/SideWidgetPageHeader';

import { VoicemailDropSourceTag } from './VoicemailDropSourceTag';
import i18n from './i18n';

/** Why a drop did not start, as the picker words it. */
export type VoicemailDropFailure =
  | 'dropFailed'
  | 'agentNotReady'
  | 'agentMessageUnavailable';

type PickerError = VoicemailDropFailure | 'loadFailed';

export function VoicemailDropPanel({
  forCxCall = false,
  items,
  showSourceTag = false,
  agentLoadFailed = false,
  canCreateMessages = true,
  onClose,
  onDrop,
  onLoad,
  showCloseButton,
}: {
  /** The picker drops on a RingCX call, which has its own hint and tag. */
  forCxCall?: boolean;
  items: VoicemailDropItem[];
  /** Tag each message Cloud or Local: both sources are offered. */
  showSourceTag?: boolean;
  /** The cloud messages could not be loaded; local ones still drop. */
  agentLoadFailed?: boolean;
  /** The rep can add messages in Settings (local messages are on). */
  canCreateMessages?: boolean;
  onClose: () => void;
  onDrop: (item: VoicemailDropItem) => Promise<VoicemailDropFailure | null>;
  onLoad: () => Promise<void>;
  showCloseButton: boolean;
}) {
  const { t } = useLocale(i18n);
  const [droppingKey, setDroppingKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<PickerError | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    let mounted = true;
    mountedRef.current = true;
    void onLoad()
      .catch(() => {
        if (mounted) {
          setError('loadFailed');
        }
      })
      .finally(() => {
        if (mounted) {
          setLoading(false);
        }
      });
    return () => {
      mounted = false;
      mountedRef.current = false;
    };
  }, [onLoad]);

  const dropMessage = async (item: VoicemailDropItem): Promise<void> => {
    setError(null);
    setDroppingKey(item.key);
    try {
      const failure = await onDrop(item);
      if (failure && mountedRef.current) {
        setError(failure);
      }
    } catch {
      if (mountedRef.current) {
        setError('dropFailed');
      }
    } finally {
      if (mountedRef.current) {
        setDroppingKey(null);
      }
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-neutral-base">
      {/* Side widget tabs already name the page and close it. */}
      {showCloseButton ? (
        <SideWidgetPageHeader
          title={t('voicemailDrop')}
          onClose={onClose}
          closeLabel={t('close')}
          data-sign="voicemailDropHeader"
          closeDataSign="voicemailDropClose"
        />
      ) : null}
      {/* The list runs edge to edge: its items carry their own inset. */}
      <div className="flex-auto overflow-y-auto py-4">
        <div className="mb-2 px-4">
          <div className="flex items-center gap-2">
            <Text
              component="h2"
              className="typography-labelSemiBold text-neutral-b0"
            >
              {t('prerecordedMessages')}
            </Text>
            {/* Dropping on a RingCX call is new. */}
            {forCxCall ? (
              <Tag
                color="warning"
                variant="inverted"
                className="shrink-0"
                data-sign="voicemailDropExperimental"
              >
                {t('experimental')}
              </Tag>
            ) : null}
          </div>
          <Text
            component="p"
            className="typography-descriptor mt-1 text-neutral-b2"
          >
            {t(forCxCall ? 'cxPickerInfo' : 'pickerInfo')}
          </Text>
          {error ? (
            <Alert severity="error" className="mt-3">
              {t(error)}
            </Alert>
          ) : null}
          {agentLoadFailed ? (
            <Alert severity="warning" className="mt-3">
              {t('agentLoadFailed')}
            </Alert>
          ) : null}
        </div>
        {loading && items.length === 0 ? (
          <div className="flex min-h-32 items-center justify-center">
            <CircularProgressIndicator size="medium" />
          </div>
        ) : items.length === 0 ? (
          <div className="flex min-h-48 items-center justify-center">
            <EmptyState
              icon={VoicemailMd}
              title={t('noMessages')}
              description={t(
                canCreateMessages
                  ? 'noMessagesDescription'
                  : 'noCloudMessagesDescription',
              )}
            />
          </div>
        ) : (
          <List aria-label={t('prerecordedMessages')}>
            {items.map((item) => (
              <ListItem key={item.key} size="small">
                <Icon
                  symbol={VoicemailMd}
                  size="medium"
                  className="text-neutral-b2"
                  aria-hidden
                />
                <ListItemText
                  primary={item.label}
                  classes={{ root: 'min-w-0', primary: 'truncate' }}
                />
                {/* The list item spaces its own children only around the
                    text, so the tag and the button get their own gap. */}
                <div className="flex shrink-0 items-center gap-2">
                  {showSourceTag ? (
                    <VoicemailDropSourceTag source={item.source} />
                  ) : null}
                  <Button
                    variant="outlined"
                    color="primary"
                    size="small"
                    className="shrink-0"
                    disabled={droppingKey !== null}
                    data-sign={
                      // Local keeps its existing sign for automation.
                      item.source === 'agent'
                        ? `voicemailDrop-agent-${item.id}`
                        : `voicemailDrop-${item.id}`
                    }
                    aria-label={t('dropMessage', { name: item.label })}
                    onClick={() => void dropMessage(item)}
                  >
                    {t('drop')}
                  </Button>
                </div>
              </ListItem>
            ))}
          </List>
        )}
      </div>
    </div>
  );
}
