import { useLocale } from '@ringcentral-integration/micro-core/src/app/hooks';
import {
  SearchInputToggle,
  SingleFilter,
} from '@ringcentral-integration/micro-message/src/app/components';
import baseI18n from '@ringcentral-integration/micro-message/src/app/views/ConversationsViewSpring/ConversationsPage/i18n';
import React, { type ChangeEvent, type FC, useMemo, useState } from 'react';

import type { ConversationFilter } from '../../services/Conversations';

import i18n from './i18n';

interface SharedVoicemailFilterProps {
  filter: ConversationFilter;
  onFilterChange: (filter: ConversationFilter) => void;
  onSearchInputChange: (event: ChangeEvent<HTMLInputElement>) => void;
  searchInput: string;
}

/**
 * The upstream voicemail filter line, plus a `Shared` option in its menu.
 */
export const SharedVoicemailFilter: FC<SharedVoicemailFilterProps> = ({
  filter,
  onFilterChange,
  onSearchInputChange,
  searchInput,
}) => {
  const [searchExpanded, setSearchExpanded] = useState(false);
  const { t: baseT } = useLocale(baseI18n);
  const { t } = useLocale(i18n);
  const filters = useMemo(
    () => [
      { label: baseT('all'), value: 'All' satisfies ConversationFilter },
      { label: baseT('unread'), value: 'Unread' satisfies ConversationFilter },
      { label: t('shared'), value: 'Shared' satisfies ConversationFilter },
    ],
    [baseT, t],
  );

  return (
    <div className="flex px-3 py-1 items-center gap-2">
      <div className="flex-auto">
        <SearchInputToggle
          data-sign="conversationSearch"
          expanded={searchExpanded}
          onExpandedChange={setSearchExpanded}
          onSearchInputChange={onSearchInputChange}
          placeholder={baseT('searchAll')}
          searchInput={searchInput}
        />
      </div>
      <div className="flex-none" data-sign="conversationFilter">
        <SingleFilter
          data={filters}
          MenuProps={{ onClose: () => setSearchExpanded(false) }}
          onSelect={(value) => onFilterChange(value as ConversationFilter)}
          value={filter}
          visibleCount={searchExpanded ? 1 : 2}
        />
      </div>
    </div>
  );
};
