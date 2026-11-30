import {
  messageIsTextMessage,
} from '@ringcentral-integration/commons/lib/messageHelper';

export function findExistedConversation(conversations, phoneNumber) {
  return conversations.find((conversation) => {
    if (!conversation.to || conversation.to.length > 1) {
      return false;
    }
    if (!messageIsTextMessage(conversation)) {
      return false;
    }
    if (conversation.direction === 'Inbound') {
      return conversation.from && (
        conversation.from.phoneNumber === phoneNumber ||
        conversation.from.extensionNumber === phoneNumber
      );
    }
    return conversation.to.find(
      number => (
        number.phoneNumber === phoneNumber ||
        number.extensionNumber === phoneNumber
      )
    );
  });
}

/**
 * Returns the remote party's number of a conversation.
 * Anonymous or blocked callers (e.g. an anonymous voicemail) have no `from`,
 * so this returns null instead of throwing.
 */
export function getConversationPhoneNumber(conversation) {
  if (conversation.direction === 'Inbound') {
    const from = conversation.from;
    return from?.phoneNumber || from?.extensionNumber || null;
  }
  const to = conversation.to?.[0];
  return to?.phoneNumber || to?.extensionNumber || null;
}
