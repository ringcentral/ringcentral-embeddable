import { useContainer } from '@ringcentral-integration/next-core';
import { render, screen } from '@testing-library/react';
import React from 'react';

import { VoicemailTranscript } from '../../src/app/views/VoicemailView/VoicemailTranscript';

const VOICEMAIL = {
  id: 1,
  type: 'VoiceMail',
  vmTranscriptionStatus: 'Completed',
  attachments: [
    {
      type: 'AudioTranscription',
      uri: 'https://media.ringcentral.com/transcript/1',
    },
  ],
};

function renderTranscript({ transcription, ...fields } = {}) {
  const messageStore = {
    fetchVoicemailTranscription: jest.fn(async () => {}),
    voicemailTranscriptionMap: transcription ? { 1: transcription } : {},
  };
  useContainer.mockReturnValue(messageStore);
  const voicemail = { ...VOICEMAIL, ...fields };
  const view = render(<VoicemailTranscript voicemail={voicemail} />);
  return {
    messageStore,
    update: (nextFields) =>
      view.rerender(
        <VoicemailTranscript voicemail={{ ...voicemail, ...nextFields }} />,
      ),
  };
}

describe('VoicemailTranscript', () => {
  afterEach(() => useContainer.mockReset());

  test('fetches the transcript once, also when the message updates', () => {
    const { messageStore, update } = renderTranscript();

    update({ readStatus: 'Read' });

    expect(messageStore.fetchVoicemailTranscription).toHaveBeenCalledTimes(1);
    expect(messageStore.fetchVoicemailTranscription).toHaveBeenCalledWith(
      VOICEMAIL,
    );
  });

  test.each([
    [undefined, 'transcriptLoading'],
    [{ status: 'fetching' }, 'transcriptLoading'],
    [{ status: 'failed' }, 'transcriptFailed'],
    [{ status: 'completed', text: 'Hello there' }, 'Hello there'],
  ])('shows %p', (transcription, content) => {
    renderTranscript({ transcription });

    expect(screen.getByTestId('voicemailTranscript')).toHaveTextContent(
      content,
    );
  });

  test('fetches once a transcription in progress completes', () => {
    const { messageStore, update } = renderTranscript({
      vmTranscriptionStatus: 'InProgress',
    });
    expect(screen.getByText('transcriptInProgress')).toBeInTheDocument();
    expect(messageStore.fetchVoicemailTranscription).not.toHaveBeenCalled();

    update({ vmTranscriptionStatus: 'Completed' });

    expect(messageStore.fetchVoicemailTranscription).toHaveBeenCalledTimes(1);
  });

  test.each(['NotAvailable', 'Failed', undefined])(
    'renders nothing when the transcription status is %p',
    (vmTranscriptionStatus) => {
      const { messageStore } = renderTranscript({ vmTranscriptionStatus });

      expect(screen.queryByTestId('voicemailTranscript')).toBeNull();
      expect(messageStore.fetchVoicemailTranscription).not.toHaveBeenCalled();
    },
  );
});
