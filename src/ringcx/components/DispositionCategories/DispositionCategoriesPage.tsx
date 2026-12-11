import { PageHeader } from '@ringcentral-integration/next-widgets/components/PageHeader';
import {
  Alert,
  Autocomplete,
  Button,
  Chip,
  type SuggestionListItemData,
} from '@ringcentral/spring-ui';
import type { FunctionComponent } from 'react';
import React, { useMemo, useState } from 'react';

import { getEmptyMandatoryGroups } from '../../lib/dispositionCategories';
import type { CategoryValue } from '../../lib/dispositionCategories';
import type { CxCategoryGroup } from '../../services/CxClient/interfaces';
import { filterByContains } from '../TransferPanel/filterOptions';
import type { DispositionCategoriesPageProps } from './DispositionCategories.interface';

interface CategoryOption extends SuggestionListItemData {
  id: string;
  label: string;
}

interface CategoryGroupPickerProps {
  group: CxCategoryGroup;
  picked: string[];
  error: boolean;
  placeholder?: string;
  noOptionsText?: string;
  onChange: (groupId: string, ids: string[]) => void;
}

/**
 * The picker of one category group, with its picks as removable chips. A
 * single-pick group keeps only the latest pick.
 */
const CategoryGroupPicker: FunctionComponent<CategoryGroupPickerProps> = ({
  group,
  picked,
  error,
  placeholder,
  noOptionsText,
  onChange,
}) => {
  const options = useMemo<CategoryOption[]>(
    () =>
      group.categories.map((category) => ({
        id: category.id,
        label: category.name,
      })),
    [group.categories],
  );
  // The picked options themselves, so the list leaves them out.
  const value = useMemo(
    () => options.filter((option) => picked.includes(option.id)),
    [options, picked],
  );
  return (
    <div data-sign={`categoryGroup-${group.id}`}>
      <Autocomplete
        variant="tags"
        inputVariant="outlined"
        size="medium"
        multiple
        fullWidth
        label={group.name}
        required={group.mandatory}
        error={error}
        options={options}
        value={value}
        onChange={(items: SuggestionListItemData[]) => {
          const ids = items.map((item) => String(item.id));
          onChange(group.id, group.multiple ? ids : ids.slice(-1));
        }}
        filterOptions={filterByContains}
        openOnFocus
        toggleButton
        placeholder={placeholder}
        noOptionsText={noOptionsText}
        renderTags={(selectedItems, getTagProps) =>
          selectedItems.map((item, index) => {
            const { label, ...tagProps } = getTagProps(item, index);
            return (
              <Chip
                {...tagProps}
                key={String(item.id)}
                label={label}
                title={String(label)}
                size="small"
                truncate
                className="max-w-full"
                data-sign="categoryTag"
              />
            );
          })
        }
        inputProps={{ 'data-sign': 'categoryGroupInput' }}
      />
    </div>
  );
};

/**
 * The Categories page: one picker per category group the disposition allows,
 * mandatory groups first. The edits stay a draft until Save, which checks the
 * mandatory groups and stays open while one is empty; Cancel and the back
 * arrow drop them.
 */
export const DispositionCategoriesPage: FunctionComponent<
  DispositionCategoriesPageProps
> = ({
  options,
  value,
  title,
  saveText,
  cancelText,
  placeholder,
  noOptionsText,
  getMandatoryErrorText,
  onSave,
  onCancel,
  'data-sign': dataSign = 'dispositionCategoriesPage',
}) => {
  const [draft, setDraft] = useState<CategoryValue>(value);
  const [checked, setChecked] = useState(false);
  const emptyGroups = getEmptyMandatoryGroups(options, draft);
  const showErrors = checked && emptyGroups.length > 0;

  const onGroupChange = (groupId: string, ids: string[]) => {
    setDraft((current) => {
      const next = { ...current };
      if (ids.length > 0) {
        next[groupId] = ids;
      } else {
        delete next[groupId];
      }
      return next;
    });
  };

  const save = () => {
    if (emptyGroups.length > 0) {
      setChecked(true);
      return;
    }
    onSave(draft);
  };

  return (
    <div
      className="flex min-h-0 flex-1 flex-col bg-neutral-base"
      data-sign={dataSign}
    >
      {/* The back button is titled "Back" by the header. */}
      <PageHeader onBackClick={onCancel}>{title}</PageHeader>
      <div className="flex flex-1 flex-col gap-4 overflow-auto p-4">
        {showErrors ? (
          <Alert severity="error" data-sign="categoriesErrorBar">
            {getMandatoryErrorText(emptyGroups)}
          </Alert>
        ) : null}
        {options.map((group) => (
          <CategoryGroupPicker
            key={group.id}
            group={group}
            picked={draft[group.id] ?? []}
            error={showErrors && emptyGroups.includes(group)}
            placeholder={placeholder}
            noOptionsText={noOptionsText}
            onChange={onGroupChange}
          />
        ))}
      </div>
      <div className="flex flex-shrink-0 gap-2 border-t border-neutral-b4 p-4">
        <Button
          variant="text"
          color="neutral"
          size="large"
          fullWidth
          onClick={onCancel}
          data-sign="categoriesCancel"
        >
          {cancelText}
        </Button>
        <Button
          size="large"
          fullWidth
          onClick={save}
          data-sign="categoriesSave"
        >
          {saveText}
        </Button>
      </div>
    </div>
  );
};
