import { ConversationsView } from '../../src/app/views/ConversationsView';

const mockBaseHandler = jest.fn(async () => {});

jest.mock('@ringcentral-integration/micro-core/src/app/views', () => ({
  ModalView: class ModalView {},
  SyncTabView: class SyncTabView {},
}));

jest.mock(
  '@ringcentral-integration/micro-message/src/app/views/ConversationsViewSpring/ConversationsTabs.view',
  () => ({ ConversationsTabsView: class ConversationsTabsView {} }),
);

// Not under test here, and its framework page imports pull in untransformed ESM.
jest.mock('../../src/app/views/ConversationsView/ConversationsPage', () => ({
  ConversationsPage: () => null,
}));

jest.mock(
  '@ringcentral-integration/micro-message/src/app/views/ConversationsViewSpring',
  () => ({
    ConversationsViewSpring: class ConversationsViewSpringBase {
      constructor(...dependencies) {
        this._conversations = dependencies[2];
        this._appFeatures = dependencies[4];
        this._modalView = { create: (options) => options, open: jest.fn() };
        this.lastPosition = { 'VoiceMail-Shared': { scrollTop: 10 } };
        this.useConversationItemInfo = jest.fn();
        this.useActionsHandler = () => mockBaseHandler;
      }

      getUIProps() {
        return { conversations: [], lastPosition: null, showNewButton: true };
      }

      getUIFunctions() {
        return {};
      }
    },
  }),
);

const SHARED = {
  conversationId: '100',
  type: 'VoiceMail',
  owner: { extensionId: '9', name: 'Support queue' },
};

function createView() {
  const conversations = {
    deleteConversation: jest.fn(async () => {}),
    getConversationFilter: (tab) => (tab === 'VoiceMail' ? 'Shared' : 'All'),
    getFilteredConversations: () => [SHARED],
    hasSharedVoicemailAccess: true,
    olderConversationsLoading: {},
    updateConversationFilter: jest.fn(async () => {}),
  };
  const dependencies = Array(25).fill(undefined);
  dependencies[2] = conversations;
  dependencies[4] = { canSendFax: true };
  dependencies[18] = { loggingMap: {}, ready: true };
  dependencies[19] = { messageLoggerRegistered: false };
  return { conversations, view: new ConversationsView(...dependencies) };
}

describe('ConversationsView shared voicemail', () => {
  beforeEach(() => mockBaseHandler.mockClear());

  test('shows the shared list and its own scroll position', () => {
    const { view } = createView();

    expect(view.getUIProps({ typeFilter: 'VoiceMail' })).toEqual(
      expect.objectContaining({
        conversationFilter: 'Shared',
        conversations: [SHARED],
        hasSharedFilter: true,
        lastPosition: { scrollTop: 10 },
      }),
    );
    expect(view.getUIProps({ typeFilter: 'Text' }).hasSharedFilter).toBe(false);
  });

  test('changes the filter of the current tab', () => {
    const { conversations, view } = createView();

    view.getUIFunctions({ typeFilter: 'VoiceMail' }).onFilterChange('Shared');

    expect(conversations.updateConversationFilter).toHaveBeenCalledWith(
      'VoiceMail',
      'Shared',
    );
  });

  test('warns about the other recipients before deleting', async () => {
    const { conversations, view } = createView();

    await view.useActionsHandler(SHARED, {}, 'list')('delete');

    expect(mockBaseHandler).not.toHaveBeenCalled();
    expect(conversations.deleteConversation).not.toHaveBeenCalled();
    const [modal, params] = view._modalView.open.mock.calls[0];
    expect(params).toEqual({ conversationId: '100' });

    await modal.props(params).onConfirm();
    expect(conversations.deleteConversation).toHaveBeenCalledWith('100');
  });

  test('keeps the regular dialog for personal voicemails and other actions', async () => {
    const { view } = createView();
    const personal = { ...SHARED, owner: undefined };

    await view.useActionsHandler(personal, {}, 'list')('delete');
    await view.useActionsHandler(SHARED, {}, 'list')('mark');

    expect(mockBaseHandler).toHaveBeenCalledTimes(2);
    expect(view._modalView.open).not.toHaveBeenCalled();
  });
});
