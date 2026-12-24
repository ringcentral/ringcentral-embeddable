import { Conversations } from '../../src/app/services/Conversations';

jest.mock('@ringcentral-integration/micro-message/src/app/services', () => ({
  ...jest.requireActual(
    '@ringcentral-integration/micro-message/src/app/services',
  ),
  Conversations: class BaseConversations {},
  buildConversationId: (toNumbers, fromNumber) =>
    [...toNumbers, fromNumber].sort().join('-'),
  getUniqueNumbers: (conversations) =>
    conversations.flatMap(({ from }) => (from ? [from.phoneNumber] : [])),
}));

const SMS = {
  id: 1,
  conversationId: 'c-1',
  from: { phoneNumber: '+1' },
  to: [{ phoneNumber: '+2' }],
};
const NO_SENDER = { id: 2, conversationId: 'c-2', to: [{ phoneNumber: '+2' }] };
const MALFORMED = {
  id: 3,
  conversationId: 'c-3',
  from: { phoneNumber: '+3' },
  to: [null],
};

function createConversations(allConversations) {
  const conversations = new Conversations();
  conversations.allConversations = allConversations;
  conversations.logger = { error: jest.fn() };
  return conversations;
}

test('lists a message without a sender and logs no error', () => {
  const conversations = createConversations([SMS, NO_SENDER]);

  const info = conversations.allConversationsInfo;

  expect([...info.map]).toEqual([
    ['c-1', SMS],
    ['c-2', NO_SENDER],
  ]);
  expect([...info.uniqueConversationMap]).toEqual([['+1-+2', SMS]]);
  expect(info.uniqueNumbers).toEqual(['+1']);
  expect(conversations.logger.error).not.toHaveBeenCalled();
});

test('still reports other malformed messages without breaking the list', () => {
  const conversations = createConversations([MALFORMED, SMS]);

  const info = conversations.allConversationsInfo;

  expect([...info.map.keys()]).toEqual(['c-3', 'c-1']);
  expect([...info.uniqueConversationMap.values()]).toEqual([SMS]);
  expect(conversations.logger.error).toHaveBeenCalledTimes(1);
});
