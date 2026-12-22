import { Module } from '@ringcentral-integration/commons/lib/di';
import { ConversationsUI as BaseConversationsUI } from '@ringcentral-integration/widgets/modules/ConversationsUI';
import messageTypes from '@ringcentral-integration/commons/enums/messageTypes';
import { computed } from '@ringcentral-integration/core';
import { getConversationPhoneNumber } from '../../lib/conversationHelper';
import i18n from '../../components/MainViewPanel/i18n';

@Module({
  name: 'ConversationsUI',
  deps: [
    'SideDrawerUI',
    'ComposeTextUI',
    'ConversationUI',
    'Auth',
    'ThirdPartyService',
    'PhoneNumberFormat',
    'AppFeatures',
    'MessageThreads',
    'Locale',
  ],
})
export class ConversationsUI extends BaseConversationsUI {
  @computed((that: ConversationsUI) => [
    that._deps.conversations.typeFilter,
    that._deps.conversations.hasSharedSmsAccess,
    that._deps.messageStore.personalTextUnreadCounts,
    that._deps.messageStore.sharedTextUnreadCounts,
    that._deps.conversations.hasMessageThreadsPermission,
    that._deps.messageThreads.unreadCounts,
    that._deps.locale.currentLocale,
  ])
  get ownerTabs() {
    if (
      this._deps.conversations.typeFilter !== messageTypes.text ||
      (
        !this._deps.conversations.hasSharedSmsAccess &&
        !this._deps.conversations.hasMessageThreadsPermission
      )
    ) {
      return [];
    }
    const { currentLocale } = this._deps.locale;
    const tabs = [{
      label: i18n.getString('directLabel', currentLocale),
      value: 'Personal',
      unreadCounts: this._deps.messageStore.personalTextUnreadCounts,
    }];
    if (this._deps.conversations.hasSharedSmsAccess) {
      tabs.push({
        label: i18n.getString('callQueueLabel', currentLocale),
        value: 'Shared',
        unreadCounts: this._deps.messageStore.sharedTextUnreadCounts,
      });
    }
    if (this._deps.conversations.hasMessageThreadsPermission) {
      tabs.push({
        label: i18n.getString('sharedLabel', currentLocale),
        value: 'Threads',
        unreadCounts: this._deps.messageThreads.unreadCounts,
      });
    }
    return tabs;
  }

  @computed((that: ConversationsUI) => [
    that._deps.conversations.ownerFilter,
    that._deps.conversations.typeFilter,
    that._deps.conversations.hasSharedVoicemailAccess,
    that._deps.conversationLogger.loggerSourceReady
  ])
  get searchFilterList() {
    const list = this.baseSearchFilterList;
    if (
      this._deps.conversations.typeFilter === messageTypes.voiceMail &&
      this._deps.conversations.hasSharedVoicemailAccess
    ) {
      // Shared voicemail box messages show in All; filter them with Shared
      return [...list, 'Shared'];
    }
    return list;
  }

  get baseSearchFilterList() {
    if (
      this._deps.conversations.ownerFilter === 'Threads' &&
      this._deps.conversations.typeFilter === messageTypes.text
    ) {
      if (this._deps.conversationLogger.loggerSourceReady) {
        return ['All', 'UnLogged', 'Assigned to me', 'Unassigned', 'Assigned to others', 'Unread', 'Resolved'];
      }
      return ['All', 'Assigned to me', 'Unassigned', 'Assigned to others', 'Unread', 'Resolved'];
    }
    if (this._deps.conversationLogger.loggerSourceReady) {
      return ['All', 'UnLogged', 'Unread'];
    }
    return ['All', 'Unread'];
  }

  getUIProps({
    type = 'text',
    ...props
  }) {
    const baseProps = super.getUIProps(props);
    const {
      conversationLogger,
      conversations,
      auth,
      thirdPartyService,
    } = this._deps;
    return {
      ...baseProps,
      typeFilter: messageTypes[type],
      showLogButton: conversationLogger.loggerSourceReady,
      logButtonTitle: conversationLogger.logButtonTitle,
      searchFilter: conversations.searchFilter,
      searchFilterList: this.searchFilterList,
      conversations: conversations.pagingConversations,
      rcAccessToken: auth.accessToken,
      ownerFilter: conversations.ownerFilter,
      ownerTabs: this.ownerTabs,
      additionalActions: thirdPartyService.additionalMessageActions,
      threadBusy: this._deps.messageThreads.busy,
    };
  }

  getUIFunctions(
    options,
  ) {
    const {
      conversationLogger,
      contactMatcher,
      conversations,
      composeTextUI,
      appFeatures,
      messageStore,
      sideDrawerUI,
      thirdPartyService,
      regionSettings,
      accountInfo,
      extensionInfo,
      phoneNumberFormat,
      messageThreads,
    } = this._deps;
    return {
      ...super.getUIFunctions(options),
      onLogConversation: async ({ redirect = true, ...options }) => {
        await conversationLogger.logConversation({
          ...options,
          redirect,
          triggerType: 'manual'
        });
      },
      onRefreshContact: ({ phoneNumber }) => {
        contactMatcher.setManualRefreshNumber(phoneNumber);
        contactMatcher.forceMatchNumber({ phoneNumber })
      },
      onSearchFilterChange: (value) => {
        conversations.updateSearchFilter(value);
      },
      onSearchInputChange: (value) => {
        conversations.updateSearchInput(value);
      },
      openMessageDetails: (id) => {
        const conversation = conversations.allConversations.find((c) => c.id === id);
        let contact = null;
        if (conversation) {
          const phoneNumber = getConversationPhoneNumber(conversation);
          contact = { phoneNumber };
        }
        sideDrawerUI.gotoMessageDetails({
          id,
          type: conversation && conversation.type,
        }, contact);
      },
      goToComposeText: () => {
        composeTextUI.gotoComposeText();
      },
      showConversationDetail: (conversationId) => {
        const conversation = conversations.allConversations.find((c) => c.conversationId === conversationId);
        let contact = null;
        let type = 'conversation';
        if (conversation) {
          const phoneNumber = getConversationPhoneNumber(conversation);
          contact = { phoneNumber };
          type = 'conversation';
        } else {
          const messageThread = conversations.formattedMessageThreads.find((mt) => mt.id === conversationId);
          if (messageThread) {
            contact = { phoneNumber: messageThread.guestParty?.phoneNumber ?? '' };
            type = 'thread';
          }
        }
        sideDrawerUI.gotoConversation(conversationId, contact, type);
      },
      onClickToSms: appFeatures.hasComposeTextPermission
        ? (contact, isDummyContact = false) => {
            composeTextUI.gotoComposeText(contact, isDummyContact);
            // for track
            messageStore.onClickToSMS();
          }
        : undefined,
      onOwnerFilterChange: (filter) => {
        conversations.updateOwnerFilter(filter);
      },
      onClickAdditionalAction: (buttonId, conversation) => {
        thirdPartyService.onClickAdditionalButton(buttonId, conversation);
      },
      formatPhone: (phoneNumber: string) =>
        phoneNumberFormat.format({
          phoneNumber,
          areaCode: regionSettings.areaCode,
          countryCode: regionSettings.countryCode,
          maxExtensionLength: accountInfo.maxExtensionNumberLength,
          isMultipleSiteEnabled: extensionInfo.isMultipleSiteEnabled,
          siteCode: extensionInfo.site?.code,
        }),
      onAssignThread: async (conversation, assignee) => {
        const threadId = conversation.id || conversation.conversationId;
        // For unassign, assignee is null
        if (assignee === null && !conversation.assignee) {
          return;
        }
        await messageThreads.assign(threadId, assignee);
      },
      onResolveThread: async (conversation) => {
        const threadId = conversation.id || conversation.conversationId;
        if (conversation.status === 'Open') {
          await messageThreads.resolve(threadId);
        }
      },
      getSMSRecipients: (conversation) => {
        return messageThreads.getSMSRecipients(conversation.owner);
      },
      markMessage: (conversationId) => {
        if (this._deps.conversations.ownerFilter === 'Threads') {
          messageThreads.markAsUnread(conversationId);
          return;
        }
        this._deps.messageStore.unreadMessage(conversationId);
      },
    }
  }
}
