import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { VoicemailDropPanel } from '../../src/app/views/VoicemailDropView/VoicemailDropPanel';

function localItem(id, label) {
  return { key: `local:${id}`, source: 'local', id, label };
}

function agentItem(id, label) {
  return { key: `agent:${id}`, source: 'agent', id, label };
}

function createProps(overrides = {}) {
  return {
    items: [],
    onClose: jest.fn(),
    onDrop: jest.fn(async () => null),
    onLoad: jest.fn(async () => {}),
    showCloseButton: true,
    ...overrides,
  };
}

describe('VoicemailDropPanel', () => {
  test('shows loading, loads messages, and closes from the header', async () => {
    let resolveLoad;
    const props = createProps({
      onLoad: jest.fn(() => new Promise((resolve) => {
        resolveLoad = resolve;
      })),
    });
    render(<VoicemailDropPanel {...props} />);

    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    expect(screen.getByText('pickerInfo')).toBeInTheDocument();
    expect(screen.getByTestId('voicemailDropHeader')).toHaveAttribute(
      'variant',
      'detached',
    );
    expect(screen.getByTestId('voicemailDropHeaderCenter')).toContainElement(
      screen.getByText('voicemailDrop'),
    );
    fireEvent.click(screen.getByRole('button', { name: 'close' }));
    expect(props.onClose).toHaveBeenCalledTimes(1);
    resolveLoad();
    await waitFor(() => expect(screen.queryByRole('progressbar')).toBeNull());
    expect(screen.getByText('noMessages')).toBeInTheDocument();
    expect(screen.getByText('noMessagesDescription')).toBeInTheDocument();
  });

  test('shows a load error when external messages fail', async () => {
    const props = createProps({
      onLoad: jest.fn(async () => {
        throw new Error('load failed');
      }),
    });
    render(<VoicemailDropPanel {...props} />);
    expect(await screen.findByText('loadFailed')).toBeInTheDocument();
    expect(screen.getByText('noMessages')).toBeInTheDocument();
  });

  test('hides the page close button when the picker is hosted in tabs', () => {
    const props = createProps({ showCloseButton: false });
    render(<VoicemailDropPanel {...props} />);
    expect(screen.queryByRole('button', { name: 'close' })).toBeNull();
  });

  test('renders messages even while external loading is pending', () => {
    const props = createProps({
      items: [localItem('one', 'First'), localItem('two', 'Second')],
      onLoad: jest.fn(() => new Promise(() => {})),
    });
    render(<VoicemailDropPanel {...props} />);
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.getByRole('list', { name: 'prerecordedMessages' })).toBeInTheDocument();
    expect(screen.getByText('First')).toBeInTheDocument();
    expect(screen.getByText('Second')).toBeInTheDocument();
  });

  test('drops a selected message successfully', async () => {
    const props = createProps({ items: [localItem('one', 'First')] });
    render(<VoicemailDropPanel {...props} />);
    fireEvent.click(screen.getByTestId('voicemailDrop-one'));
    await waitFor(() =>
      expect(props.onDrop).toHaveBeenCalledWith(localItem('one', 'First')),
    );
    expect(screen.queryByText('dropFailed')).toBeNull();
    expect(screen.getByTestId('voicemailDrop-one')).not.toBeDisabled();
  });

  test.each([
    ['reports a failure', jest.fn(async () => 'dropFailed')],
    ['rejects', jest.fn(async () => { throw new Error('drop failed'); })],
  ])('shows a drop error when the action %s', async (_label, onDrop) => {
    const props = createProps({ items: [localItem('one', 'First')], onDrop });
    render(<VoicemailDropPanel {...props} />);
    fireEvent.click(screen.getByTestId('voicemailDrop-one'));
    expect(await screen.findByText('dropFailed')).toBeInTheDocument();
    expect(screen.getByTestId('voicemailDrop-one')).not.toBeDisabled();
  });

  test('disables every drop action while one message is pending', async () => {
    let resolveDrop;
    const props = createProps({
      items: [localItem('one', 'First'), localItem('two', 'Second')],
      onDrop: jest.fn(() => new Promise((resolve) => {
        resolveDrop = resolve;
      })),
    });
    render(<VoicemailDropPanel {...props} />);
    fireEvent.click(screen.getByTestId('voicemailDrop-one'));
    expect(screen.getByTestId('voicemailDrop-one')).toBeDisabled();
    expect(screen.getByTestId('voicemailDrop-two')).toBeDisabled();
    resolveDrop(null);
    await waitFor(() => expect(screen.getByTestId('voicemailDrop-one')).not.toBeDisabled());
  });

  test('ignores late loading and drop results after unmount', async () => {
    let rejectLoad;
    let resolveDrop;
    const props = createProps({
      items: [localItem('one', 'First')],
      onLoad: jest.fn(() => new Promise((_resolve, reject) => {
        rejectLoad = reject;
      })),
      onDrop: jest.fn(() => new Promise((resolve) => {
        resolveDrop = resolve;
      })),
    });
    const { unmount } = render(<VoicemailDropPanel {...props} />);
    fireEvent.click(screen.getByTestId('voicemailDrop-one'));
    unmount();
    rejectLoad(new Error('late load'));
    resolveDrop('dropFailed');
    await Promise.resolve();
    await Promise.resolve();
  });

  test('tags each message Cloud or Local only when both sources are offered', () => {
    const items = [agentItem('a1', 'Cloud one'), localItem('l1', 'Local one')];
    const { rerender } = render(<VoicemailDropPanel {...createProps({ items })} />);
    expect(screen.queryByTestId('voicemailDropSource-agent')).toBeNull();
    expect(screen.queryByTestId('voicemailDropSource-local')).toBeNull();

    rerender(<VoicemailDropPanel {...createProps({ items, showSourceTag: true })} />);
    expect(screen.getByTestId('voicemailDropSource-agent')).toHaveTextContent('cloudSource');
    expect(screen.getByTestId('voicemailDropSource-local')).toHaveTextContent('localSource');
  });

  test('gives cloud messages their own drop sign and passes the whole item', async () => {
    const props = createProps({
      items: [agentItem('one', 'Cloud'), localItem('one', 'Local')],
    });
    render(<VoicemailDropPanel {...props} />);
    fireEvent.click(screen.getByTestId('voicemailDrop-agent-one'));
    await waitFor(() =>
      expect(props.onDrop).toHaveBeenCalledWith(agentItem('one', 'Cloud')),
    );
    expect(screen.getByTestId('voicemailDrop-one')).toBeInTheDocument();
  });

  test.each(['agentNotReady', 'agentMessageUnavailable'])(
    'shows %s when a cloud drop does not transfer',
    async (failure) => {
      const props = createProps({
        items: [agentItem('one', 'Cloud')],
        onDrop: jest.fn(async () => failure),
      });
      render(<VoicemailDropPanel {...props} />);
      fireEvent.click(screen.getByTestId('voicemailDrop-agent-one'));
      expect(await screen.findByText(failure)).toBeInTheDocument();
      expect(screen.getByTestId('voicemailDrop-agent-one')).not.toBeDisabled();
    },
  );

  test('warns when cloud messages fail to load and still lists local ones', () => {
    render(
      <VoicemailDropPanel
        {...createProps({
          items: [localItem('one', 'Local')],
          agentLoadFailed: true,
        })}
      />,
    );
    expect(screen.getByText('agentLoadFailed')).toBeInTheDocument();
    expect(screen.getByText('Local')).toBeInTheDocument();
  });

  test('points to the admin when the rep cannot create messages', async () => {
    render(<VoicemailDropPanel {...createProps({ canCreateMessages: false })} />);
    expect(await screen.findByText('noCloudMessagesDescription')).toBeInTheDocument();
    expect(screen.queryByText('noMessagesDescription')).toBeNull();
  });
});
