import type { CxCategoryGroup } from '../services/CxClient/interfaces';

/**
 * Picked categories by group: `{ [groupId]: categoryId[] }`.
 */
export type CategoryValue = Record<string, string[]>;

/**
 * A picked category with its group, as the host receives it.
 */
export interface CategoryRef {
  id: string;
  name: string;
  groupId: string;
  groupName: string;
}

/**
 * One entry of the `agent_update_categories` patch.
 */
interface CategoryPatchEntry {
  categoryId: string;
  change: 'ADD' | 'REMOVE';
}

/**
 * Splits a comma-joined id list, as RingCX sends `disposition_categories` and
 * `segment_context.category_ids`, dropping empty items.
 */
export function parseCategoryIds(ids?: string | readonly string[] | null): string[] {
  if (!ids) {
    return [];
  }
  const list = typeof ids === 'string' ? ids.split(',') : ids;
  return list.map((id) => String(id).trim()).filter(Boolean);
}

/**
 * The groups and categories a disposition allows: only the groups holding one
 * of its ids, with only those categories, mandatory groups first, then by
 * name, as Agent One's `getCategoryOptionsByIds`.
 */
export function getCategoryOptions(
  dispositionCategoryIds: string | readonly string[] | null | undefined,
  groups: readonly CxCategoryGroup[],
): CxCategoryGroup[] {
  const ids = new Set(parseCategoryIds(dispositionCategoryIds));
  if (ids.size === 0) {
    return [];
  }
  return groups
    .map((group) => ({
      ...group,
      categories: (group.categories ?? []).filter((category) =>
        ids.has(category.id),
      ),
    }))
    .filter((group) => group.categories.length > 0)
    .sort(
      (a, b) =>
        Number(!!b.mandatory) - Number(!!a.mandatory) ||
        a.name.localeCompare(b.name),
    );
}

/**
 * The ids a disposition allows that no loaded group holds: the loaded groups
 * are out of date.
 */
export function findMissingCategoryIds(
  dispositionCategoryIds: string | readonly string[] | null | undefined,
  groups: readonly CxCategoryGroup[],
): string[] {
  const known = new Set(
    groups.flatMap((group) => (group.categories ?? []).map((item) => item.id)),
  );
  return parseCategoryIds(dispositionCategoryIds).filter((id) => !known.has(id));
}

/**
 * Groups comma-joined category ids by the options' groups. Ids outside the
 * options are left out.
 */
export function toCategoryValue(
  ids: string | readonly string[] | null | undefined,
  options: readonly CxCategoryGroup[],
): CategoryValue {
  const picked = new Set(parseCategoryIds(ids));
  return options.reduce<CategoryValue>((value, group) => {
    const groupIds = group.categories
      .filter((category) => picked.has(category.id))
      .map((category) => category.id);
    if (groupIds.length > 0) {
      value[group.id] = groupIds;
    }
    return value;
  }, {});
}

/**
 * Joins a value back into comma-joined category ids.
 */
export function fromCategoryValue(value: CategoryValue | null | undefined): string {
  if (!value) {
    return '';
  }
  return Object.values(value).flat().filter(Boolean).join(',');
}

/**
 * The mandatory groups with nothing picked.
 */
export function getEmptyMandatoryGroups(
  options: readonly CxCategoryGroup[],
  value: CategoryValue | null | undefined,
): CxCategoryGroup[] {
  return options.filter(
    (group) => group.mandatory && (value?.[group.id]?.length ?? 0) === 0,
  );
}

/**
 * The `agent_update_categories` patch: the categories added to and removed
 * from the preassigned ones, as a JSON string. `[]` when nothing changed, as
 * Agent One's `createCategoriesPatch`.
 */
export function createCategoriesPatch(
  current: string | null | undefined,
  initial: string | null | undefined,
): string {
  const currentIds = parseCategoryIds(current);
  const initialIds = parseCategoryIds(initial);
  const initialSet = new Set(initialIds);
  const currentSet = new Set(currentIds);
  const added: CategoryPatchEntry[] = currentIds
    .filter((id) => !initialSet.has(id))
    .map((categoryId) => ({ categoryId, change: 'ADD' }));
  const removed: CategoryPatchEntry[] = initialIds
    .filter((id) => !currentSet.has(id))
    .map((categoryId) => ({ categoryId, change: 'REMOVE' }));
  return JSON.stringify([...added, ...removed]);
}

/**
 * The picked categories with their names and groups, in the groups' order.
 * Ids no loaded group holds are left out.
 */
export function getCategoryRefs(
  ids: string | readonly string[] | null | undefined,
  groups: readonly CxCategoryGroup[],
): CategoryRef[] {
  const picked = new Set(parseCategoryIds(ids));
  if (picked.size === 0) {
    return [];
  }
  return groups.flatMap((group) =>
    (group.categories ?? [])
      .filter((category) => picked.has(category.id))
      .map((category) => ({
        id: category.id,
        name: category.name,
        groupId: group.id,
        groupName: group.name,
      })),
  );
}
