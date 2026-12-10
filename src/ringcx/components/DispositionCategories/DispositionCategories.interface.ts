import type { CategoryValue } from '../../lib/dispositionCategories';
import type { CxCategoryGroup } from '../../services/CxClient/interfaces';

/**
 * Props for the Categories field of the disposition form.
 */
export interface DispositionCategoriesFieldProps {
  /** The category groups the picked disposition allows. */
  options: CxCategoryGroup[];
  /** The picked categories by group. */
  value: CategoryValue;
  label: string;
  /** Shown when nothing is picked. */
  noneText: string;
  /** Accessible label of the edit button. */
  editLabel: string;
  /** Shown under the field, marking it as invalid. */
  errorText?: string;
  disabled?: boolean;
  /** Opens the Categories page. */
  onEdit: () => void;
  'data-sign'?: string;
}

/**
 * Props for the Categories page, which edits the picked categories.
 */
export interface DispositionCategoriesPageProps {
  /** The category groups the picked disposition allows. */
  options: CxCategoryGroup[];
  /** The saved picks, the page's starting draft. */
  value: CategoryValue;
  title: string;
  saveText: string;
  cancelText: string;
  /** Shown in a group's picker while nothing is typed. */
  placeholder?: string;
  noOptionsText?: string;
  /** The error bar's text for the mandatory groups left empty. */
  getMandatoryErrorText: (emptyGroups: CxCategoryGroup[]) => string;
  /** Saves the draft; the page stays open while mandatory groups are empty. */
  onSave: (value: CategoryValue) => void;
  /** Drops the draft. */
  onCancel: () => void;
  'data-sign'?: string;
}
