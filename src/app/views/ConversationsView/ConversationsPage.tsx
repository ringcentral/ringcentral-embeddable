import { messageTypes } from '@ringcentral-integration/commons/enums/messageTypes';
import { useLocale } from '@ringcentral-integration/micro-core/src/app/hooks';
import type { ConversationsPanelSpringProps } from '@ringcentral-integration/micro-message/src/app/views/ConversationsViewSpring/Conversations.view.interface';
import { ConversationsPage as BaseConversationsPage } from '@ringcentral-integration/micro-message/src/app/views/ConversationsViewSpring/ConversationsPage';
import { ConversationsList } from '@ringcentral-integration/micro-message/src/app/views/ConversationsViewSpring/ConversationsPage/ConversationsList';
import { Filter } from '@ringcentral-integration/micro-message/src/app/views/ConversationsViewSpring/ConversationsPage/Filter';
import i18n from '@ringcentral-integration/micro-message/src/app/views/ConversationsViewSpring/ConversationsPage/i18n';
import { useVirtuosoScrollPosition } from '@ringcentral-integration/react-hooks';
import {
  CircularProgressIndicator,
  VirtualizedList,
} from '@ringcentral/spring-ui';
import React, { forwardRef, useEffect, useState } from 'react';

import type { ConversationFilter } from '../../services/Conversations';

import { ConversationsListItem } from './ConversationsListItem';
import { SharedVoicemailFilter } from './SharedVoicemailFilter';

type ConversationsPageProps = ConversationsPanelSpringProps & {
  conversationFilter?: ConversationFilter;
  hasSharedFilter?: boolean;
  onFilterChange?: (filter: ConversationFilter) => void;
  onRefreshContact?: (phoneNumber: string) => Promise<void> | void;
};

/**
 * Shown below the list while older conversations are loading.
 */
const LoadingOlderFooter = () => (
  <div
    className="flex justify-center py-2"
    data-sign="loadingOlderConversations"
  >
    <CircularProgressIndicator size="xsmall" />
  </div>
);

export const ConversationsPage = forwardRef<
  HTMLDivElement,
  ConversationsPageProps
>((props, ref) => {
  const {
    conversations,
    conversationFilter = props.readStatusFilter,
    createNewEntityTooltip,
    disableLinks,
    hasSharedFilter,
    lastPosition,
    loadingNextPage,
    onEndReached,
    onFilterChange,
    onSearchInputChange,
    onRefreshContact,
    readStatusFilter,
    searchInput,
    setLastPosition,
    showLogPopover,
    typeFilter,
    updateReadStatusFilterMap,
    useActionsHandler,
    useConversationItemInfo,
    useItemRender,
  } = props;
  const { t } = useLocale(i18n);
  const { scrollerRef, virtuosoActionsRef } = useVirtuosoScrollPosition(
    (snapshot) =>
      setLastPosition(`${typeFilter}-${conversationFilter}`, snapshot),
  );
  const isEmpty = conversations.length === 0;
  const [atBottom, setAtBottom] = useState(false);
  const endVisible = isEmpty || atBottom;

  // Keep loading older conversations while the end of the list is visible,
  // so a short or empty tab fills itself. A one-shot `endReached` would be
  // lost if it fired while a previous page was still loading.
  useEffect(() => {
    if (endVisible && !loadingNextPage) {
      onEndReached?.();
    }
    // Re-check when the list or loading state changes, not on handler identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    endVisible,
    loadingNextPage,
    conversations.length,
    typeFilter,
    conversationFilter,
  ]);

  // The upstream empty page has no `Shared` filter to switch back from.
  if (isEmpty && !hasSharedFilter) {
    return <BaseConversationsPage ref={ref} {...props} />;
  }

  const sharedVoicemailFilter = hasSharedFilter ? (
    <SharedVoicemailFilter
      filter={conversationFilter}
      onFilterChange={(filter) => onFilterChange?.(filter)}
      onSearchInputChange={onSearchInputChange}
      searchInput={searchInput}
    />
  ) : null;

  if (isEmpty) {
    return (
      <div
        className="flex h-full flex-col"
        data-sign="ConversationsPage"
        ref={ref}
      >
        {sharedVoicemailFilter}
        <ConversationsList
          {...props}
          notFoundMessage={searchInput ? t('noSearchResults') : undefined}
        />
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col" data-sign="ConversationsPage">
      <div className="flex h-full flex-auto flex-col overflow-hidden" ref={ref}>
        {sharedVoicemailFilter ?? (
          <Filter
            inputPlaceholder={
              typeFilter === messageTypes.fax
                ? t('searchFax')
                : typeFilter === messageTypes.text
                ? t('searchText')
                : t('searchAll')
            }
            onSearchInputChange={onSearchInputChange}
            readStatusFilter={readStatusFilter}
            searchInput={searchInput}
            updateReadStatusFilter={(status) =>
              updateReadStatusFilterMap(status, typeFilter)
            }
          />
        )}
        <VirtualizedList
          className="flex-auto overflow-auto"
          components={{
            Footer: loadingNextPage ? LoadingOlderFooter : undefined,
          }}
          atBottomStateChange={setAtBottom}
          data={conversations}
          data-sign="conversationList"
          key={`${typeFilter}-${conversationFilter}`}
          restoreStateFrom={lastPosition || undefined}
          scrollerRef={scrollerRef}
          virtuosoActions={virtuosoActionsRef}
        >
          {(index, conversation) => (
            <ConversationsListItem
              conversation={conversation}
              createNewEntityTooltip={createNewEntityTooltip}
              disableLinks={disableLinks}
              index={index}
              key={conversation.conversationId}
              onRefreshContact={onRefreshContact}
              showLogPopover={showLogPopover}
              typeFilter={typeFilter}
              useActionsHandler={useActionsHandler}
              useConversationItemInfo={useConversationItemInfo}
              useItemRender={useItemRender}
            />
          )}
        </VirtualizedList>
      </div>
    </div>
  );
});

ConversationsPage.displayName = 'ConversationsPage';
