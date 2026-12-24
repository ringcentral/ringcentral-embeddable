import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { ConversationsListItem } from '../../src/app/views/ConversationsView/ConversationsListItem';
import { SharedVoicemailFilter } from '../../src/app/views/ConversationsView/SharedVoicemailFilter';

jest.mock('@ringcentral-integration/micro-core/src/app/hooks', () => ({
  useLocale: () => ({
    t: (key, values) => (values ? `${key} ${values.ownerName}` : key),
  }),
}));

jest.mock(
  '@ringcentral-integration/micro-message/src/app/components',
  () => {
    const React = require('react');
    return {
      SearchInputToggle: ({ onExpandedChange }) => (
        <button data-sign="search" onClick={() => onExpandedChange(true)} />
      ),
      SingleFilter: ({ data, onSelect, value, visibleCount }) => (
        <div data-sign="filter" data-value={value} data-visible={visibleCount}>
          {data.map((item) => (
            <button key={item.value} onClick={() => onSelect(item.value)}>
              {item.label}
            </button>
          ))}
        </div>
      ),
    };
  },
);

jest.mock(
  '@ringcentral-integration/micro-message/src/app/views/ConversationsViewSpring/ConversationsPage/i18n',
  () => ({ __esModule: true, default: {} }),
);

jest.mock(
  '@ringcentral-integration/micro-message/src/app/views/MessageThreadsView/useThreadInfoDisplay',
  () => ({ useThreadInfoDisplay: () => ({ ThreadStatus: () => null }) }),
);

jest.mock(
  '../../src/app/views/ConversationsView/useAdditionalMessageButtons',
  () => ({ useAdditionalMessageButtons: () => [] }),
);

jest.mock(
  '../../src/app/views/ConversationsView/useConversationActionButtons',
  () => ({ useConversationActionButtons: () => null }),
);

describe('SharedVoicemailFilter', () => {
  test('offers All, Unread and Shared', () => {
    const onFilterChange = jest.fn();
    render(
      <SharedVoicemailFilter
        filter="All"
        onFilterChange={onFilterChange}
        onSearchInputChange={jest.fn()}
        searchInput=""
      />,
    );

    expect(screen.getByText('all')).toBeInTheDocument();
    expect(screen.getByText('unread')).toBeInTheDocument();
    fireEvent.click(screen.getByText('shared'));
    expect(onFilterChange).toHaveBeenCalledWith('Shared');

    expect(screen.getByTestId('filter')).toHaveAttribute('data-visible', '2');
    fireEvent.click(screen.getByTestId('search'));
    expect(screen.getByTestId('filter')).toHaveAttribute('data-visible', '1');
  });
});

describe('ConversationsListItem shared voicemail', () => {
  function renderItem(conversation) {
    const info = {
      Avatar: () => null,
      DisplayName: () => <span>Alice</span>,
      Unread: () => null,
      creationTime: 'Today',
      displayDescription: '0:12',
    };
    render(
      <ConversationsListItem
        conversation={conversation}
        index={0}
        typeFilter="VoiceMail"
        useActionsHandler={() => jest.fn()}
        useConversationItemInfo={() => ({ actions: [], info })}
      />,
    );
  }

  test('names the voicemail box', () => {
    renderItem({
      type: 'VoiceMail',
      owner: { extensionId: '9', name: 'Support queue' },
    });

    expect(screen.getByTestId('sharedVoicemailOwner')).toHaveTextContent(
      'sharedBy Support queue',
    );
    expect(screen.getByText(/0:12/)).toBeInTheDocument();
  });

  test.each([
    ['personal voicemails', { type: 'VoiceMail' }],
    ['call queue SMS', { type: 'SMS', owner: { name: 'Support queue' } }],
  ])('has no box name on %s', (_, conversation) => {
    renderItem(conversation);

    expect(screen.queryByTestId('sharedVoicemailOwner')).toBeNull();
  });
});
