import { Chip, IconButton } from '@ringcentral/spring-ui';
import { EditMd } from '@ringcentral/spring-icon';
import clsx from 'clsx';
import type { FunctionComponent } from 'react';
import React from 'react';

import { getCategoryRefs, fromCategoryValue } from '../../lib/dispositionCategories';
import type { DispositionCategoriesFieldProps } from './DispositionCategories.interface';

/**
 * The Categories field of the disposition form: the picked categories as
 * chips, with a pencil that opens the Categories page. Marked required when a
 * group is mandatory.
 */
export const DispositionCategoriesField: FunctionComponent<
  DispositionCategoriesFieldProps
> = ({
  options,
  value,
  label,
  noneText,
  editLabel,
  errorText,
  disabled = false,
  onEdit,
  'data-sign': dataSign = 'categoriesField',
}) => {
  const required = options.some((group) => group.mandatory);
  const picked = getCategoryRefs(fromCategoryValue(value), options);
  return (
    <div data-sign={dataSign}>
      <div className="mb-1 typography-descriptor text-neutral-b1">
        {required ? `${label} *` : label}
      </div>
      {/* The whole row opens the page on a click; the pencil is the control
          for the keyboard and screen readers, so the row is no button. */}
      <div
        className={clsx(
          'flex items-start gap-2 rounded-lg border py-1 pl-3 pr-1',
          errorText ? 'border-danger' : 'border-neutral-b4',
          disabled ? 'opacity-50' : 'cursor-pointer',
        )}
        onClick={disabled ? undefined : onEdit}
        data-sign="categoriesFieldValue"
      >
        <div className="flex min-w-0 flex-1 flex-wrap gap-1 py-1">
          {picked.length > 0 ? (
            picked.map((category) => (
              <Chip
                key={category.id}
                label={category.name}
                title={`${category.groupName}: ${category.name}`}
                size="small"
                truncate
                className="max-w-full"
                data-sign="categoryChip"
              />
            ))
          ) : (
            <span className="typography-mainText text-neutral-b2">
              {noneText}
            </span>
          )}
        </div>
        <IconButton
          symbol={EditMd}
          size="small"
          variant="icon"
          disabled={disabled}
          aria-label={editLabel}
          onClick={(event) => {
            event.stopPropagation();
            onEdit();
          }}
          data-sign="editCategories"
        />
      </div>
      {errorText ? (
        <div
          className="mt-1 typography-descriptor text-danger-f"
          data-sign="categoriesError"
        >
          {errorText}
        </div>
      ) : null}
    </div>
  );
};
