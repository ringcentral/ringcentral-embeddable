// RingCX disposition categories: the pure helpers behind the Categories field,
// the Categories page and the `agent_update_categories` patch.

import {
  createCategoriesPatch,
  findMissingCategoryIds,
  fromCategoryValue,
  getCategoryOptions,
  getCategoryRefs,
  getEmptyMandatoryGroups,
  parseCategoryIds,
  toCategoryValue,
} from '../../src/ringcx/lib/dispositionCategories';

const GROUPS = [
  {
    id: 'g-optional',
    name: 'Alerts',
    mandatory: false,
    multiple: true,
    categories: [
      { id: 'c1', name: 'Profanity' },
      { id: 'c2', name: 'Fraud' },
    ],
  },
  {
    id: 'g-required-b',
    name: 'Billing',
    mandatory: true,
    multiple: false,
    categories: [
      { id: 'c3', name: 'Refund' },
      { id: 'c4', name: 'Upgrade' },
    ],
  },
  {
    id: 'g-required-a',
    name: 'Analytics',
    mandatory: true,
    multiple: true,
    categories: [{ id: 'c5', name: 'VIP' }],
  },
  {
    id: 'g-empty',
    name: 'Empty',
    mandatory: true,
    multiple: true,
    categories: [],
  },
];

describe('parseCategoryIds', () => {
  test('splits a comma-joined list and drops empty items', () => {
    expect(parseCategoryIds('c1, c2,,c3,')).toEqual(['c1', 'c2', 'c3']);
  });

  test('gives no ids for an empty value', () => {
    expect(parseCategoryIds('')).toEqual([]);
    expect(parseCategoryIds(undefined)).toEqual([]);
    expect(parseCategoryIds(null)).toEqual([]);
  });
});

describe('getCategoryOptions', () => {
  test('keeps only the groups and categories the disposition allows', () => {
    const options = getCategoryOptions('c2,c3', GROUPS);

    expect(options.map((group) => group.id)).toEqual([
      'g-required-b',
      'g-optional',
    ]);
    expect(options[1].categories).toEqual([{ id: 'c2', name: 'Fraud' }]);
  });

  test('sorts mandatory groups first, then by name', () => {
    const options = getCategoryOptions('c1,c3,c5', GROUPS);

    expect(options.map((group) => group.name)).toEqual([
      'Analytics',
      'Billing',
      'Alerts',
    ]);
  });

  test('gives no options for a disposition without categories', () => {
    expect(getCategoryOptions('', GROUPS)).toEqual([]);
    expect(getCategoryOptions(undefined, GROUPS)).toEqual([]);
  });

  test('does not change the loaded groups', () => {
    getCategoryOptions('c2', GROUPS);

    expect(GROUPS[0].categories).toHaveLength(2);
  });
});

describe('findMissingCategoryIds', () => {
  test('finds the ids no loaded group holds', () => {
    expect(findMissingCategoryIds('c1,c9', GROUPS)).toEqual(['c9']);
    expect(findMissingCategoryIds('c1', [])).toEqual(['c1']);
    expect(findMissingCategoryIds('c1,c5', GROUPS)).toEqual([]);
  });
});

describe('category value', () => {
  test('round trips through the groups, leaving out ids outside the options', () => {
    const options = getCategoryOptions('c1,c2,c3', GROUPS);
    const value = toCategoryValue('c2,c3,c5,c1', options);

    expect(value).toEqual({ 'g-required-b': ['c3'], 'g-optional': ['c1', 'c2'] });
    expect(fromCategoryValue(value)).toBe('c3,c1,c2');
    expect(toCategoryValue(fromCategoryValue(value), options)).toEqual(value);
  });

  test('is empty with nothing picked', () => {
    expect(toCategoryValue('', GROUPS)).toEqual({});
    expect(fromCategoryValue({})).toBe('');
    expect(fromCategoryValue(undefined)).toBe('');
  });
});

describe('getEmptyMandatoryGroups', () => {
  const options = getCategoryOptions('c1,c3,c5', GROUPS);

  test('finds the mandatory groups with nothing picked', () => {
    expect(
      getEmptyMandatoryGroups(options, { 'g-required-a': ['c5'] }).map(
        (group) => group.name,
      ),
    ).toEqual(['Billing']);
    expect(getEmptyMandatoryGroups(options, { 'g-required-b': [] })).toHaveLength(2);
  });

  test('passes when every mandatory group has a pick', () => {
    expect(
      getEmptyMandatoryGroups(options, {
        'g-required-a': ['c5'],
        'g-required-b': ['c3'],
      }),
    ).toEqual([]);
  });
});

describe('createCategoriesPatch', () => {
  test('adds and removes against the preassigned categories', () => {
    expect(JSON.parse(createCategoriesPatch('c1,c3', 'c3,c5'))).toEqual([
      { categoryId: 'c1', change: 'ADD' },
      { categoryId: 'c5', change: 'REMOVE' },
    ]);
  });

  test('is an empty list when nothing changed', () => {
    expect(createCategoriesPatch('c1,c3', 'c3,c1')).toBe('[]');
    expect(createCategoriesPatch('', '')).toBe('[]');
  });
});

describe('getCategoryRefs', () => {
  test('names the picked categories with their groups, in the groups order', () => {
    expect(getCategoryRefs('c5,c1,c9', GROUPS)).toEqual([
      { id: 'c1', name: 'Profanity', groupId: 'g-optional', groupName: 'Alerts' },
      { id: 'c5', name: 'VIP', groupId: 'g-required-a', groupName: 'Analytics' },
    ]);
    expect(getCategoryRefs('', GROUPS)).toEqual([]);
  });
});
