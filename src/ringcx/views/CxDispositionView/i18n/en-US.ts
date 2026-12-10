export default {
  noActiveCall: 'No active call',
  pendingDisposition: 'Pending Disposition',

  // Page titles
  createCallLog: 'Create call log',
  updateCallLog: 'Update call log',
  disposition: 'Disposition',

  // Form
  pleaseSelect: 'Please select',
  summary: 'Summary',
  summaryEdited: 'Summary (edited)',
  summaryPlaceholder: 'Summary will be generated here...',
  summaryLoading: 'Generating call summary...',
  notes: 'Notes',
  enterNotes: 'Enter notes...',
  categories: 'Categories',
  none: 'None',
  editCategories: 'Edit categories',
  selectCategories: 'Select categories',
  noCategories: 'No categories',

  // Validation
  dispositionError: 'Please choose a disposition before submitting.',
  notesRequired: 'Notes are required for this disposition.',
  categoryGroupRequired: 'Select at least one category from the {group} group.',
  categoryGroupsRequired: 'Select at least one category from each required group.',

  // Actions
  submit: 'Submit',
  submitAndHangUp: 'Submit and hang up',
  submitAfterVoicemailDrop: 'You can submit once the voicemail is dropped.',

  // Toast messages
  callDispositionSuccess: 'Call disposition saved successfully.',
  callDispositionFailed: 'Failed to save call disposition.',
  callLogNotFound: 'Call log not found',
  // Lead
  viewLead: 'View lead',

  // Wrap-up: the disposition and the host's call log on one page
  save: 'Save',
  logCall: 'Log call',
  callLog: 'Call log',
  logFormLoading: 'Loading the {host} form',
  noLogForm: 'There is no {host} log form for this call.',
  logFormUnavailable: "Couldn't load the {host} form.",
  logFailed:
    "Couldn't save to {host}. Your input is kept; retry or log it later from history.",
  requiredLogFieldsMissing:
    'Fill in the required {host} fields, or submit without logging this call.',
  submitWithoutLogging: 'Submit without logging',
  retry: 'Retry',
  logLater: 'Log later',
  close: 'Close',
  cancel: 'Cancel',
  useDispositionNotes: 'Use disposition notes',
  savedDisposition: 'RingCX disposition',
  saved: 'Saved',
  saving: 'Saving',
  wrapUpTime: 'Wrap-up time',
  wrapUpSteps: 'Wrap-up steps',
  next: 'Next',
  back: 'Back',
} as const;
