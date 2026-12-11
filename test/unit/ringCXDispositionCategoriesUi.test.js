// The Categories field of the RingCX disposition form and the Categories page
// that edits it, alone and on the wrap-up page.

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { DispositionCategoriesPage } from '../../src/ringcx/components/DispositionCategories';
import { DispositionForm } from '../../src/ringcx/components/DispositionForm';
import { WrapUpPanel } from '../../src/ringcx/views/CxDispositionView/WrapUpPanel';

// The shared Spring UI mock has no form fields, chips or pickers. The picker
// here offers one button per option not picked yet, and the chips of the
// picks, as `renderTags` draws them.
jest.mock('@ringcentral/spring-ui', () => {
  const ReactActual = jest.requireActual('react');
  const h = ReactActual.createElement;
  return {
    ...jest.requireActual('@ringcentral/spring-ui'),
    Select: ({ children }) => h('div', null, children),
    Option: ({ children }) => h('div', null, children),
    Textarea: ({ 'data-sign': dataSign }) => h('textarea', { 'data-sign': dataSign }),
    Chip: ({ label, onDelete, 'data-sign': dataSign }) =>
      h(
        'span',
        { 'data-sign': dataSign },
        label,
        onDelete
          ? h('button', { type: 'button', 'aria-label': `Remove ${label}`, onClick: onDelete })
          : null,
      ),
    Autocomplete: ({ label, required, error, options, value, onChange, renderTags }) =>
      h(
        'div',
        { 'data-label': label, 'data-required': String(!!required), 'data-error': String(!!error) },
        renderTags(value, (item, index) => ({
          label: item.label,
          index,
          onDelete: () => onChange(value.filter((picked) => picked !== item)),
        })),
        options
          .filter((option) => !value.includes(option))
          .map((option) =>
            h(
              'button',
              { key: option.id, type: 'button', onClick: () => onChange([...value, option]) },
              `Pick ${option.label}`,
            ),
          ),
      ),
  };
});

jest.mock('@ringcentral-integration/next-widgets/components/PageHeader', () => ({
  PageHeader: ({ children, onBackClick }) => (
    <header>
      <button type="button" data-sign="backButton" onClick={onBackClick}>
        Back
      </button>
      <h1>{children}</h1>
    </header>
  ),
}));

jest.mock('../../src/ringcx/components/CallInfoHeader', () => ({
  CallInfoHeader: () => null,
}));

jest.mock('../../src/ringcx/views/CxDispositionView/i18n', () => ({
  __esModule: true,
  default: {},
}));

jest.mock('../../src/app/views/LogCallView/i18n', () => ({
  __esModule: true,
  default: {},
}));

const OPTIONS = [
  {
    id: 'g-alerts',
    name: 'Alerts',
    mandatory: true,
    multiple: true,
    categories: [
      { id: 'c1', name: 'Fraud' },
      { id: 'c2', name: 'Profanity' },
    ],
  },
  {
    id: 'g-skill',
    name: 'Skill',
    mandatory: false,
    multiple: false,
    categories: [
      { id: 'c3', name: 'Spanish' },
      { id: 'c4', name: 'French' },
    ],
  },
];

const bySign = (sign) => document.querySelector(`[data-sign="${sign}"]`);
const allBySign = (sign) =>
  [...document.querySelectorAll(`[data-sign="${sign}"]`)].map((node) =>
    node.firstChild.textContent,
  );

function renderForm(overrides = {}) {
  const props = {
    dispositionPickList: [{ dispositionId: 'd1', disposition: 'testing categories' }],
    dispositionData: { dispositionId: 'd1', notes: '' },
    validated: { dispositionId: true, notes: true },
    required: { notes: false },
    onFieldChange: jest.fn(),
    categoryOptions: OPTIONS,
    categoryValue: {},
    onEditCategories: jest.fn(),
    categoriesErrorText: 'Select at least one category from the Alerts group.',
    ...overrides,
  };
  render(<DispositionForm {...props} />);
  return props;
}

describe('the Categories field', () => {
  test('shows only when the disposition allows categories', () => {
    renderForm({ categoryOptions: [] });

    expect(bySign('categoriesField')).toBeNull();
  });

  test('is left out of a form that cannot edit categories', () => {
    renderForm({ onEditCategories: undefined });

    expect(bySign('categoriesField')).toBeNull();
  });

  test('shows None and is required with a mandatory group', () => {
    renderForm();

    expect(screen.getByText('Categories *')).toBeTruthy();
    expect(screen.getByText('None')).toBeTruthy();
    expect(bySign('categoriesError')).toBeNull();
  });

  test('shows the picks as chips and opens the page from the pencil', () => {
    const { onEditCategories } = renderForm({
      categoryValue: { 'g-alerts': ['c2'], 'g-skill': ['c3'] },
    });

    expect(allBySign('categoryChip')).toEqual(['Profanity', 'Spanish']);
    fireEvent.click(bySign('editCategories'));
    expect(onEditCategories).toHaveBeenCalledTimes(1);
  });

  test('shows the mandatory error once the disposition was checked', () => {
    renderForm({ validated: { dispositionId: true, notes: true, categories: false } });

    expect(bySign('categoriesError').textContent).toBe(
      'Select at least one category from the Alerts group.',
    );
  });
});

function renderPage(overrides = {}) {
  const props = {
    options: OPTIONS,
    value: {},
    title: 'Categories',
    saveText: 'Save',
    cancelText: 'Cancel',
    getMandatoryErrorText: (groups) => `Fill ${groups.map((group) => group.name).join(', ')}`,
    onSave: jest.fn(),
    onCancel: jest.fn(),
    ...overrides,
  };
  render(<DispositionCategoriesPage {...props} />);
  return props;
}

describe('the Categories page', () => {
  test('has one picker per group, required for a mandatory one', () => {
    renderPage();

    const pickers = [...document.querySelectorAll('[data-label]')];
    expect(pickers.map((node) => node.getAttribute('data-label'))).toEqual([
      'Alerts',
      'Skill',
    ]);
    expect(pickers.map((node) => node.getAttribute('data-required'))).toEqual([
      'true',
      'false',
    ]);
  });

  test('stays open with an error while a mandatory group is empty', () => {
    const { onSave } = renderPage();

    fireEvent.click(bySign('categoriesSave'));

    expect(onSave).not.toHaveBeenCalled();
    expect(bySign('categoriesErrorBar').textContent).toBe('Fill Alerts');
    expect(document.querySelector('[data-label="Alerts"]').getAttribute('data-error')).toBe(
      'true',
    );

    fireEvent.click(screen.getByText('Pick Fraud'));
    expect(bySign('categoriesErrorBar')).toBeNull();
  });

  test('saves the picks, keeping only the latest of a single-pick group', () => {
    const { onSave } = renderPage();

    fireEvent.click(screen.getByText('Pick Fraud'));
    fireEvent.click(screen.getByText('Pick Profanity'));
    fireEvent.click(screen.getByText('Pick Spanish'));
    fireEvent.click(screen.getByText('Pick French'));
    fireEvent.click(bySign('categoriesSave'));

    expect(onSave).toHaveBeenCalledWith({
      'g-alerts': ['c1', 'c2'],
      'g-skill': ['c4'],
    });
  });

  test('removes a pick with its chip', () => {
    const { onSave } = renderPage({
      value: { 'g-alerts': ['c1'], 'g-skill': ['c3'] },
    });

    fireEvent.click(screen.getByLabelText('Remove Spanish'));
    fireEvent.click(bySign('categoriesSave'));

    expect(onSave).toHaveBeenCalledWith({ 'g-alerts': ['c1'] });
  });

  test.each(['categoriesCancel', 'backButton'])('drops the edits with %s', (sign) => {
    const { onCancel, onSave } = renderPage({ value: { 'g-alerts': ['c1'] } });

    fireEvent.click(screen.getByText('Pick Profanity'));
    fireEvent.click(bySign(sign));

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();
  });
});

function panelProps(overrides = {}) {
  return {
    callId: 'uii-1$session-1',
    basicInfo: null,
    isInbound: false,
    callEnded: true,
    showSubmitStep: true,
    isDisposed: false,
    saveStatus: 'submit',
    submitEndsCall: false,
    submitBlockedByVoicemailDrop: false,
    dispositionPickList: [{ dispositionId: 'd1', disposition: 'testing categories' }],
    dispositionData: { dispositionId: 'd1', notes: '', summary: '' },
    categoryOptions: OPTIONS,
    categoryValue: {},
    validated: { dispositionId: true, notes: true },
    required: { notes: false },
    showSummary: false,
    summary: '',
    isSummaryFinal: false,
    isSummaryLoading: false,
    isSummaryEdited: false,
    wrapUp: {
      logMode: 'none',
      entry: null,
      hostName: 'TestService',
      logCall: null,
      logButtonTitle: null,
      logCallPageOwnerId: null,
      wrapUpStartTime: null,
    },
    onUpdateCallLog: jest.fn(),
    onUpdateSummary: jest.fn(),
    onUpdateCategories: jest.fn(),
    onSubmit: jest.fn(),
    onLogLater: jest.fn(),
    onValidateDisposition: jest.fn(async () => true),
    onPrepareLogForm: jest.fn(),
    onLoadLogCall: jest.fn(),
    onLogFormChange: jest.fn(),
    onLogFormButtonClick: jest.fn(),
    ...overrides,
  };
}

describe('categories on the wrap-up page', () => {
  test('Submit waits for the mandatory groups', () => {
    const { rerender } = render(<WrapUpPanel {...panelProps()} />);

    expect(bySign('submitButton').disabled).toBe(true);

    rerender(<WrapUpPanel {...panelProps({ categoryValue: { 'g-alerts': ['c1'] } })} />);
    expect(bySign('submitButton').disabled).toBe(false);
  });

  test('the page covers the panel, saves, and goes back to the form', () => {
    const props = panelProps();
    render(<WrapUpPanel {...props} />);

    fireEvent.click(bySign('editCategories'));
    expect(bySign('dispositionCategoriesPage')).toBeTruthy();
    expect(bySign('submitButton')).toBeNull();

    fireEvent.click(screen.getByText('Pick Fraud'));
    fireEvent.click(bySign('categoriesSave'));

    expect(props.onUpdateCategories).toHaveBeenCalledWith({ 'g-alerts': ['c1'] });
    expect(bySign('dispositionCategoriesPage')).toBeNull();
    expect(bySign('dispositionForm')).toBeTruthy();
  });

  test('Cancel keeps the saved categories', () => {
    const props = panelProps({ categoryValue: { 'g-alerts': ['c1'] } });
    render(<WrapUpPanel {...props} />);

    fireEvent.click(bySign('editCategories'));
    fireEvent.click(screen.getByLabelText('Remove Fraud'));
    fireEvent.click(bySign('categoriesCancel'));

    expect(props.onUpdateCategories).not.toHaveBeenCalled();
    expect(allBySign('categoryChip')).toEqual(['Fraud']);
  });

  test('the recap lists the categories of a saved disposition', () => {
    render(
      <WrapUpPanel
        {...panelProps({
          isDisposed: true,
          categoryValue: { 'g-alerts': ['c2'], 'g-skill': ['c4'] },
          wrapUp: {
            ...panelProps().wrapUp,
            logMode: 'prepare',
            entry: { hasDispositionStep: true, formStatus: 'loading', logStatus: 'pending' },
          },
        })}
      />,
    );

    expect(bySign('dispositionRecapCategories').textContent).toBe('ProfanityFrench');
  });
});
