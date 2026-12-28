import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { watch } from '@ringcentral-integration/next-core';

import { VoicemailDropSettingsView } from '../../src/app/views/VoicemailDropSettingsView/VoicemailDropSettings.view';
import { VoicemailDropSettingsLink } from '../../src/app/views/VoicemailDropSettingsView/VoicemailDropSettingsLink';
import { VoicemailDropSettingsPanel } from '../../src/app/views/VoicemailDropSettingsView/VoicemailDropSettingsPanel';
import { VoicemailDropView } from '../../src/app/views/VoicemailDropView/VoicemailDrop.view';
import { VoicemailDropPanel } from '../../src/app/views/VoicemailDropView/VoicemailDropPanel';

jest.mock('../../src/app/views/VoicemailDropSettingsView/VoicemailDropSettingsPanel', () => ({
  VoicemailDropSettingsPanel: jest.fn(() => null),
}));

jest.mock('../../src/app/views/VoicemailDropView/VoicemailDropPanel', () => ({
  VoicemailDropPanel: jest.fn(() => null),
}));

jest.mock('../../src/app/views/VoicemailDropView/i18n', () => ({
  __esModule: true,
  default: {},
  t: jest.fn((key) =>
    key === 'voicemailDrop' ? 'Localized voicemail drop' : key,
  ),
}));

jest.mock('../../src/app/views/SideWidgetView', () => ({
  SideWidgetView: class SideWidgetView {},
}));

jest.mock('@ringcentral-integration/next-widgets/components', () => ({
  LinkLine: ({ children, ...props }) => <button type="button" {...props}>{children}</button>,
}));

function renderViewModule(view) {
  const Component = () => view.component();
  return render(<Component />);
}

describe('VoicemailDropSettingsView', () => {
  beforeEach(() => {
    VoicemailDropSettingsPanel.mockClear();
  });

  test('connects service state and settings actions', async () => {
    const voicemailDrop = {
      voicemailMessages: [{ id: 'local' }],
      externalVoicemailDropFiles: [{ id: 'external' }],
      noBeepSilenceDuration: 4,
      deleteVoicemailMessage: jest.fn(async () => {}),
      fetchExternalVoicemailDropFiles: jest.fn(async () => {}),
      addVoicemailMessage: jest.fn(async () => {}),
      setNoBeepSilenceDuration: jest.fn(async () => {}),
    };
    voicemailDrop.hasLocalVoicemailDropPermission = true;
    voicemailDrop.hasVoicemailDropAgentPermission = true;
    const router = { push: jest.fn() };
    const thirdParty = { serviceName: 'Acme CRM' };
    const voicemailDropAgent = {
      targets: [{ messageId: 'cloud', label: 'Cloud', extensionNumber: '8001' }],
      listStatus: 'available',
      fetchTargetsIfStale: jest.fn(async () => {}),
      fetchTargets: jest.fn(async () => {}),
    };
    const view = new VoicemailDropSettingsView(
      voicemailDrop,
      router,
      thirdParty,
      voicemailDropAgent,
    );

    renderViewModule(view);

    const props = VoicemailDropSettingsPanel.mock.calls[0][0];
    expect(props.messages).toEqual([{ id: 'local' }]);
    expect(props.messages).not.toBe(voicemailDrop.voicemailMessages);
    expect(props.externalMessages).toEqual([{ id: 'external' }]);
    expect(props.noBeepSilenceDuration).toBe(4);
    expect(props.externalServiceName).toBe('Acme CRM');
    expect(props.localEnabled).toBe(true);
    expect(props.agentEnabled).toBe(true);
    expect(props.agentTargets).toEqual(voicemailDropAgent.targets);
    expect(props.agentTargets).not.toBe(voicemailDropAgent.targets);
    expect(props.agentStatus).toBe('available');
    await props.onLoadAgent();
    await props.onRefreshAgent();
    expect(voicemailDropAgent.fetchTargetsIfStale).toHaveBeenCalledTimes(1);
    expect(voicemailDropAgent.fetchTargets).toHaveBeenCalledTimes(1);
    props.onBack();
    props.onDelete({ id: 'local' });
    await props.onLoad();
    props.onSave({ id: 'new' });
    props.onSilenceDurationChange(6);

    expect(router.push).toHaveBeenCalledWith('/settings');
    expect(voicemailDrop.deleteVoicemailMessage).toHaveBeenCalledWith({ id: 'local' });
    expect(voicemailDrop.fetchExternalVoicemailDropFiles).toHaveBeenCalled();
    expect(voicemailDrop.addVoicemailMessage).toHaveBeenCalledWith({ id: 'new' });
    expect(voicemailDrop.setNoBeepSilenceDuration).toHaveBeenCalledWith(6);
  });
});

describe('VoicemailDropSettingsLink', () => {
  test('renders only with permission and forwards clicks', () => {
    const onClick = jest.fn();
    const voicemailDrop = { hasVoicemailDropPermission: false };
    const { rerender } = render(
      <VoicemailDropSettingsLink voicemailDrop={voicemailDrop} onClick={onClick} />,
    );
    expect(screen.queryByText('voicemailDrop')).toBeNull();

    voicemailDrop.hasVoicemailDropPermission = true;
    rerender(<VoicemailDropSettingsLink voicemailDrop={voicemailDrop} onClick={onClick} />);
    fireEvent.click(screen.getByTestId('voicemailDropSettings'));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe('VoicemailDropView', () => {
  beforeEach(() => {
    VoicemailDropPanel.mockClear();
    watch.mockClear();
  });

  const localItem = { key: 'local:message', source: 'local', id: 'message', label: 'Greeting' };
  const agentItem = { key: 'agent:cloud', source: 'agent', id: 'cloud', label: 'Cloud' };
  const target = { messageId: 'cloud', label: 'Cloud', extensionNumber: '8001' };

  function createView(overrides = {}) {
    let contentConfig;
    const handle = { id: 'voicemail' };
    const dependencies = {
      sideWidgetView: {
        createContent: jest.fn((config) => {
          contentConfig = config;
          return handle;
        }),
        openContent: jest.fn(),
        closeContent: jest.fn(),
      },
      voicemailDrop: {
        hasVoicemailDropPermission: true,
        hasLocalVoicemailDropPermission: true,
        hasVoicemailDropAgentPermission: true,
        dropItems: [agentItem, localItem],
        agentDropItems: [agentItem],
        cxAgentDropItems: [agentItem],
        localDropItems: [localItem],
        fetchExternalVoicemailDropFiles: jest.fn(async () => {}),
      },
      webphone: {
        sessions: [{ id: 'session' }],
        dropVoicemailMessage: jest.fn(async () => true),
        transfer: jest.fn(async () => {}),
      },
      router: { push: jest.fn() },
      portManager: { shared: false, isServer: false },
      voicemailDropAgent: {
        listStatus: 'available',
        fetchTargetsIfStale: jest.fn(async () => {}),
        getFreshTarget: jest.fn(async () => target),
        getAnnouncementExtensionNumber: jest.fn(async () => '9001'),
        checkReadiness: jest.fn(async () => true),
      },
      toast: { success: jest.fn(), info: jest.fn() },
      voicemailDropAgentCall: { start: jest.fn(async () => true) },
      ...overrides,
    };
    const view = new VoicemailDropView(
      dependencies.sideWidgetView,
      dependencies.voicemailDrop,
      dependencies.webphone,
      dependencies.router,
      dependencies.portManager,
      dependencies.voicemailDropAgent,
      dependencies.toast,
      dependencies.voicemailDropAgentCall,
    );
    return {
      dependencies,
      getContentConfig: () => contentConfig,
      handle,
      view,
    };
  }

  test('opens only with permission and closes its side-widget tab', async () => {
    const { dependencies, getContentConfig, handle, view } = createView();
    expect(getContentConfig()).toEqual(
      expect.objectContaining({
        id: 'voicemail-drop',
        name: 'Localized voicemail drop',
      }),
    );
    expect(getContentConfig().getName()).toBe('Localized voicemail drop');
    await view.open('session');
    expect(view.currentSessionId).toBe('session');
    expect(dependencies.sideWidgetView.openContent).toHaveBeenCalledWith(handle);
    await view.close();
    expect(dependencies.sideWidgetView.closeContent).toHaveBeenCalledWith(handle, undefined);

    const disabled = createView({
      voicemailDrop: {
        hasVoicemailDropPermission: false,
        hasLocalVoicemailDropPermission: false,
        hasVoicemailDropAgentPermission: false,
        dropItems: [],
        agentDropItems: [],
        localDropItems: [],
        fetchExternalVoicemailDropFiles: jest.fn(),
      },
    });
    await disabled.view.open('session');
    expect(disabled.view.currentSessionId).toBeNull();
    expect(disabled.dependencies.sideWidgetView.openContent).not.toHaveBeenCalled();
  });

  test('drops a local message and navigates only after success', async () => {
    const { dependencies, handle, view } = createView();
    await expect(view._dropMessage(localItem)).resolves.toBe('dropFailed');
    view.open('session');
    await expect(view._dropMessage(localItem)).resolves.toBeNull();
    expect(dependencies.webphone.dropVoicemailMessage).toHaveBeenCalledWith(
      'session',
      'message',
    );
    expect(dependencies.sideWidgetView.closeContent).toHaveBeenCalledWith(handle, undefined);
    expect(dependencies.router.push).toHaveBeenCalledWith('/dialer');

    dependencies.webphone.dropVoicemailMessage.mockResolvedValueOnce(false);
    dependencies.sideWidgetView.closeContent.mockClear();
    dependencies.router.push.mockClear();
    await expect(view._dropMessage(localItem)).resolves.toBe('dropFailed');
    expect(dependencies.sideWidgetView.closeContent).not.toHaveBeenCalled();
    expect(dependencies.router.push).not.toHaveBeenCalled();
    expect(dependencies.webphone.transfer).not.toHaveBeenCalled();
    expect(dependencies.voicemailDropAgent.checkReadiness).not.toHaveBeenCalled();
  });

  test('transfers a cloud message to its extension after a readiness check', async () => {
    const { dependencies, handle, view } = createView();
    const order = [];
    dependencies.voicemailDropAgent.checkReadiness.mockImplementation(async () => {
      order.push('readiness');
      return true;
    });
    dependencies.webphone.transfer.mockImplementation(async () => {
      order.push('transfer');
    });
    view.open('session');

    await expect(view._dropMessage(agentItem)).resolves.toBeNull();

    expect(dependencies.voicemailDropAgent.getFreshTarget).toHaveBeenCalledWith('cloud');
    expect(order).toEqual(['readiness', 'transfer']);
    expect(dependencies.webphone.transfer).toHaveBeenCalledWith('8001', 'session');
    expect(dependencies.webphone.dropVoicemailMessage).not.toHaveBeenCalled();
    expect(dependencies.toast.success).toHaveBeenCalledWith({ message: 'agentDropStarted' });
    expect(dependencies.sideWidgetView.closeContent).toHaveBeenCalledWith(handle, undefined);
    expect(dependencies.router.push).toHaveBeenCalledWith('/dialer');
  });

  describe('a message without cloud detection on a RingEX call (CM10)', () => {
    const clientOnly = { messageId: 'cloud', label: 'Cloud', announcementExtensionNumber: '9001' };

    test('waits for the greeting here, and frees the rep for the next call', async () => {
      const { dependencies, handle, view } = createView();
      dependencies.voicemailDropAgent.getFreshTarget.mockResolvedValue(clientOnly);
      view.open('session');

      await expect(view._dropMessage(agentItem)).resolves.toBeNull();

      expect(dependencies.voicemailDropAgentCall.start).toHaveBeenCalledWith('session', '9001');
      expect(dependencies.voicemailDropAgent.checkReadiness).not.toHaveBeenCalled();
      expect(dependencies.webphone.transfer).not.toHaveBeenCalled();
      expect(dependencies.sideWidgetView.closeContent).toHaveBeenCalledWith(handle, undefined);
      expect(dependencies.router.push).toHaveBeenCalledWith('/dialer');
    });

    test('keeps the picker open when the wait does not start or the message is gone', async () => {
      const { dependencies, view } = createView();
      dependencies.voicemailDropAgent.getFreshTarget.mockResolvedValue(clientOnly);
      view.open('session');

      dependencies.voicemailDropAgentCall.start.mockResolvedValueOnce(false);
      await expect(view._dropMessage(agentItem)).resolves.toBe('dropFailed');

      dependencies.voicemailDropAgent.getAnnouncementExtensionNumber.mockResolvedValueOnce(null);
      await expect(view._dropMessage(agentItem)).resolves.toBe('agentMessageUnavailable');
      expect(dependencies.sideWidgetView.closeContent).not.toHaveBeenCalled();
    });
  });

  describe('when the media agent is not ready', () => {
    async function openNotReady(announcement = '9001') {
      const context = createView();
      const { voicemailDropAgent } = context.dependencies;
      voicemailDropAgent.checkReadiness.mockResolvedValue(false);
      voicemailDropAgent.getAnnouncementExtensionNumber.mockResolvedValue(announcement);
      voicemailDropAgent.getFreshTarget.mockResolvedValue(
        announcement ? { ...target, announcementExtensionNumber: announcement } : target,
      );
      await context.view.open('session');
      return context;
    }

    test('C6: listens for the greeting here instead, and says so', async () => {
      const { dependencies, handle, view } = await openNotReady();

      await expect(view._dropMessage(agentItem)).resolves.toBeNull();

      expect(dependencies.voicemailDropAgent.checkReadiness).toHaveBeenCalledWith({
        hasFallback: true,
      });
      expect(dependencies.voicemailDropAgentCall.start).toHaveBeenCalledWith('session', '9001');
      // Never to the service, which cannot take it.
      expect(dependencies.webphone.transfer).not.toHaveBeenCalled();
      expect(dependencies.toast.info).toHaveBeenCalledWith({ message: 'agentBusyDetectingHere' });
      expect(dependencies.toast.success).not.toHaveBeenCalled();
      expect(dependencies.sideWidgetView.closeContent).toHaveBeenCalledWith(handle, undefined);
      expect(dependencies.router.push.mock.calls).toEqual([['/dialer']]);
    });

    test('leaves the rep on the call when listening does not start', async () => {
      const { dependencies, view } = await openNotReady();
      dependencies.voicemailDropAgentCall.start.mockResolvedValue(false);

      await expect(view._dropMessage(agentItem)).resolves.toBe('agentNotReady');

      expect(dependencies.toast.info).not.toHaveBeenCalled();
      expect(dependencies.sideWidgetView.closeContent).not.toHaveBeenCalled();
      expect(dependencies.router.push).not.toHaveBeenCalled();
    });

    test('drops nothing when the message has no announcement extension', async () => {
      const { dependencies, view } = await openNotReady(null);

      await expect(view._dropMessage(agentItem)).resolves.toBe('agentMessageUnavailable');

      expect(dependencies.voicemailDropAgent.checkReadiness).toHaveBeenCalledWith({
        hasFallback: false,
      });
      expect(dependencies.voicemailDropAgentCall.start).not.toHaveBeenCalled();
      expect(dependencies.webphone.transfer).not.toHaveBeenCalled();
    });
  });

  test('does not transfer to a message the fresh list no longer has', async () => {
    const { dependencies, view } = createView();
    dependencies.voicemailDropAgent.getFreshTarget.mockResolvedValue(null);
    view.open('session');

    await expect(view._dropMessage(agentItem)).resolves.toBe('agentMessageUnavailable');

    expect(dependencies.voicemailDropAgent.checkReadiness).not.toHaveBeenCalled();
    expect(dependencies.webphone.transfer).not.toHaveBeenCalled();
  });

  test('keeps the rep on the call when the transfer fails', async () => {
    const { dependencies, view } = createView();
    dependencies.webphone.transfer.mockRejectedValue(new Error('refused'));
    view.open('session');

    await expect(view._dropMessage(agentItem)).resolves.toBe('dropFailed');

    expect(dependencies.toast.success).not.toHaveBeenCalled();
    expect(dependencies.router.push).not.toHaveBeenCalled();
  });

  test('drops on a RingCX call only with local messages, through the CX handler', async () => {
    const { dependencies, view } = createView();
    const handler = jest.fn(async () => true);
    view.setCxDropHandler(handler);
    await view.openForCxCall('cx-call');

    await expect(view._dropMessage(localItem)).resolves.toBeNull();
    expect(handler).toHaveBeenCalledWith('cx-call', 'message');
    await view._loadMessages();
    expect(dependencies.voicemailDropAgent.fetchTargetsIfStale).not.toHaveBeenCalled();

    const cloudOnly = createView({
      voicemailDrop: {
        ...dependencies.voicemailDrop,
        hasLocalVoicemailDropPermission: false,
      },
    });
    await cloudOnly.view.openForCxCall('cx-call');
    expect(cloudOnly.view.currentCxCallId).toBeNull();
    expect(cloudOnly.dependencies.sideWidgetView.openContent).not.toHaveBeenCalled();
  });

  test('does not report a cloud load failure as an external-file failure', async () => {
    const { dependencies, view } = createView();
    dependencies.voicemailDropAgent.fetchTargetsIfStale.mockRejectedValue(
      new Error('transport timed out'),
    );
    view.open('session');

    await expect(view._loadMessages()).resolves.toBeUndefined();
  });

  test('loads external messages and clears session state on tab close', async () => {
    const { dependencies, getContentConfig, view } = createView();
    view.open('session');
    await view._loadMessages();
    expect(dependencies.voicemailDrop.fetchExternalVoicemailDropFiles).toHaveBeenCalled();
    expect(dependencies.voicemailDropAgent.fetchTargetsIfStale).toHaveBeenCalled();
    getContentConfig().onClose();
    expect(view.currentSessionId).toBeNull();
  });

  test('renders picker props and stable callbacks in side-widget content', async () => {
    const { dependencies, getContentConfig, handle, view } = createView();
    view.open('session');
    const SideWidgetContent = getContentConfig().view;
    render(<SideWidgetContent showCloseButton={false} />);
    const props = VoicemailDropPanel.mock.calls[0][0];
    expect(props.items).toEqual([agentItem, localItem]);
    expect(props.forCxCall).toBe(false);
    expect(props.showSourceTag).toBe(true);
    expect(props.agentLoadFailed).toBe(false);
    expect(props.canCreateMessages).toBe(true);
    expect(props.showCloseButton).toBe(false);
    props.onClose();
    await props.onLoad();
    await props.onDrop(localItem);
    expect(dependencies.sideWidgetView.closeContent).toHaveBeenCalledWith(handle, undefined);
    expect(dependencies.voicemailDrop.fetchExternalVoicemailDropFiles).toHaveBeenCalled();
    expect(dependencies.webphone.dropVoicemailMessage).toHaveBeenCalledWith(
      'session',
      'message',
    );
    expect(view.component()).toBeNull();
  });

  test('tags sources only with both on, and lists local messages only for RingCX', async () => {
    const cloudOnly = createView({
      voicemailDrop: {
        hasVoicemailDropPermission: true,
        hasLocalVoicemailDropPermission: false,
        hasVoicemailDropAgentPermission: true,
        dropItems: [agentItem],
        agentDropItems: [agentItem],
        localDropItems: [],
        fetchExternalVoicemailDropFiles: jest.fn(async () => {}),
      },
    });
    cloudOnly.dependencies.voicemailDropAgent.listStatus = 'failed';
    cloudOnly.view.open('session');
    const CloudContent = cloudOnly.getContentConfig().view;
    render(<CloudContent showCloseButton />);
    expect(VoicemailDropPanel.mock.calls.at(-1)[0]).toEqual(
      expect.objectContaining({
        items: [agentItem],
        showSourceTag: false,
        agentLoadFailed: true,
        canCreateMessages: false,
      }),
    );

    const both = createView();
    await both.view.openForCxCall('cx-call');
    const CxContent = both.getContentConfig().view;
    render(<CxContent showCloseButton />);
    expect(VoicemailDropPanel.mock.calls.at(-1)[0]).toEqual(
      expect.objectContaining({
        items: [localItem],
        forCxCall: true,
        showSourceTag: false,
        agentLoadFailed: false,
      }),
    );
  });

  describe('cloud messages on a RingCX call', () => {
    const bothSources = { includeLocal: true, includeAgent: true };

    test('lists the sources the RingCX chunk reports, tagged', async () => {
      const { dependencies, getContentConfig, view } = createView();
      await view.openForCxCall('cx-call', bothSources);
      const Content = getContentConfig().view;
      render(<Content showCloseButton />);
      expect(VoicemailDropPanel.mock.calls.at(-1)[0]).toEqual(
        expect.objectContaining({
          items: [agentItem, localItem],
          forCxCall: true,
          showSourceTag: true,
        }),
      );
      await view._loadMessages();
      expect(dependencies.voicemailDropAgent.fetchTargetsIfStale).toHaveBeenCalled();

      await view.openForCxCall('cx-call', { includeLocal: false, includeAgent: true });
      render(<Content showCloseButton />);
      expect(VoicemailDropPanel.mock.calls.at(-1)[0]).toEqual(
        expect.objectContaining({ items: [agentItem], showSourceTag: false }),
      );
    });

    test('offers cloud messages only when the flag is on', async () => {
      const { dependencies, view } = createView({
        voicemailDrop: {
          hasVoicemailDropPermission: false,
          hasLocalVoicemailDropPermission: false,
          hasVoicemailDropAgentPermission: false,
          dropItems: [],
          agentDropItems: [],
          cxAgentDropItems: [],
          localDropItems: [],
          fetchExternalVoicemailDropFiles: jest.fn(async () => {}),
        },
      });
      await view.openForCxCall('cx-call', bothSources);
      expect(view.currentCxCallId).toBeNull();
      expect(dependencies.sideWidgetView.openContent).not.toHaveBeenCalled();
    });

    test('lists only cloud messages a RingCX call can drop', async () => {
      const { dependencies, getContentConfig, view } = createView();
      dependencies.voicemailDrop.cxAgentDropItems = [];
      await view.openForCxCall('cx-call', bothSources);
      const Content = getContentConfig().view;
      render(<Content showCloseButton />);
      expect(VoicemailDropPanel.mock.calls.at(-1)[0].items).toEqual([localItem]);
    });

    test('hands the announcement to the RingCX chunk, without a readiness check', async () => {
      const { dependencies, handle, view } = createView();
      const drop = jest.fn(async () => true);
      view.setCxAgentDropHandler(drop);
      await view.openForCxCall('cx-call', bothSources);

      await expect(view._dropMessage(agentItem)).resolves.toBeNull();

      expect(dependencies.voicemailDropAgent.getAnnouncementExtensionNumber).toHaveBeenCalledWith('cloud');
      expect(drop).toHaveBeenCalledWith('cx-call', '9001');
      // The media agent takes no part in this path.
      expect(dependencies.voicemailDropAgent.checkReadiness).not.toHaveBeenCalled();
      expect(dependencies.webphone.transfer).not.toHaveBeenCalled();
      // The message is not on its way yet; the call page shows the wait.
      expect(dependencies.toast.success).not.toHaveBeenCalled();
      expect(dependencies.sideWidgetView.closeContent).toHaveBeenCalledWith(handle, undefined);
      expect(dependencies.router.push).not.toHaveBeenCalled();
    });

    describe('C9: when the service can hear RingCX calls', () => {
      const onSip = {
        messageId: 'cloud',
        label: 'Cloud',
        ringCxExtensionNumber: '8001',
        announcementExtensionNumber: '9001',
      };
      async function openOnSip(drop = jest.fn(async () => true)) {
        const context = createView();
        context.dependencies.voicemailDropAgent.getFreshTarget.mockResolvedValue(onSip);
        context.view.setCxAgentDropHandler(drop);
        await context.view.openForCxCall('cx-call', bothSources);
        return { ...context, drop };
      }

      test('transfers at once to the service, after its readiness check', async () => {
        const { dependencies, drop, handle, view } = await openOnSip();

        await expect(view._dropMessage(agentItem)).resolves.toBeNull();

        expect(dependencies.voicemailDropAgent.checkReadiness).toHaveBeenCalledTimes(1);
        expect(drop.mock.calls).toEqual([['cx-call', '8001', { transferNow: true }]]);
        expect(dependencies.toast.success).toHaveBeenCalledTimes(1);
        expect(dependencies.sideWidgetView.closeContent).toHaveBeenCalledWith(handle, undefined);
        // The agent stays on the CX call page for the disposition.
        expect(dependencies.router.push).not.toHaveBeenCalled();
      });

      test('C6: listens for the greeting here when the service is not ready', async () => {
        const { dependencies, drop, view } = await openOnSip();
        dependencies.voicemailDropAgent.checkReadiness.mockResolvedValue(false);

        await expect(view._dropMessage(agentItem)).resolves.toBeNull();

        // To the announcement, after the greeting; never to the service.
        expect(drop.mock.calls).toEqual([['cx-call', '9001']]);
        expect(dependencies.toast.info).toHaveBeenCalledWith({ message: 'agentBusyDetectingHereCx' });
        expect(dependencies.toast.success).not.toHaveBeenCalled();
        expect(dependencies.router.push).not.toHaveBeenCalled();
      });

      test('says the service is not ready when listening does not start either', async () => {
        const { dependencies, view } = await openOnSip(jest.fn(async () => false));
        dependencies.voicemailDropAgent.checkReadiness.mockResolvedValue(false);

        await expect(view._dropMessage(agentItem)).resolves.toBe('agentNotReady');

        expect(dependencies.toast.info).not.toHaveBeenCalled();
      });

      test('keeps the picker open when RingCX refuses the transfer', async () => {
        const { dependencies, view } = await openOnSip(jest.fn(async () => false));

        await expect(view._dropMessage(agentItem)).resolves.toBe('dropFailed');

        expect(dependencies.sideWidgetView.closeContent).not.toHaveBeenCalled();
        expect(dependencies.toast.success).not.toHaveBeenCalled();
      });
    });

    test('does not start when the message has no announcement extension now', async () => {
      const { dependencies, view } = createView();
      const drop = jest.fn(async () => true);
      view.setCxAgentDropHandler(drop);
      dependencies.voicemailDropAgent.getAnnouncementExtensionNumber.mockResolvedValue(null);
      await view.openForCxCall('cx-call', bothSources);

      await expect(view._dropMessage(agentItem)).resolves.toBe('agentMessageUnavailable');

      expect(drop).not.toHaveBeenCalled();
    });

    test.each([
      ['the wait does not start', jest.fn(async () => false)],
      ['the drop throws', jest.fn(async () => { throw new Error('refused'); })],
      ['no RingCX chunk handles it', null],
    ])('keeps the picker open when %s', async (_name, drop) => {
      const { dependencies, view } = createView();
      view.setCxAgentDropHandler(drop);
      await view.openForCxCall('cx-call', bothSources);

      await expect(view._dropMessage(agentItem)).resolves.toBe('dropFailed');

      expect(dependencies.sideWidgetView.closeContent).not.toHaveBeenCalled();
    });

    test('still plays a local message on the CX voice channel', async () => {
      const { dependencies, view } = createView();
      const dropLocal = jest.fn(async () => true);
      const dropCloud = jest.fn(async () => true);
      view.setCxDropHandler(dropLocal);
      view.setCxAgentDropHandler(dropCloud);
      await view.openForCxCall('cx-call', bothSources);

      await expect(view._dropMessage(localItem)).resolves.toBeNull();

      expect(dropLocal).toHaveBeenCalledWith('cx-call', 'message');
      expect(dropCloud).not.toHaveBeenCalled();
      expect(dependencies.voicemailDropAgent.checkReadiness).not.toHaveBeenCalled();
    });
  });

  test('watches the active session even when the picker is not mounted', () => {
    const { dependencies, handle, view } = createView();
    view.onInit();
    const stopWatching = watch.mock.results.at(-1).value;
    view.open('session');
    dependencies.webphone.sessions = [];
    const selector = watch.mock.calls.at(-1)[1];
    const watcher = watch.mock.calls.at(-1)[2];

    watcher(selector());

    expect(dependencies.sideWidgetView.closeContent).toHaveBeenCalledWith(handle, {
      collapseWhenLast: true,
    });
    view.onReset();
    expect(stopWatching).toHaveBeenCalledTimes(1);
  });

  test('leaves the call watcher to the server port, which owns the tab', () => {
    const { view } = createView({
      portManager: { shared: true, isServer: false },
    });

    view.onInit();

    expect(watch).not.toHaveBeenCalled();
  });

  test('watches the call on the server port', () => {
    const { view } = createView({
      portManager: { shared: true, isServer: true },
    });

    view.onInit();

    expect(watch).toHaveBeenCalledTimes(1);
  });

  test('clears its session and content tab when the module resets', () => {
    const { dependencies, handle, view } = createView();
    view.onInit();
    const stopWatching = watch.mock.results.at(-1).value;
    view.open('session');
    dependencies.sideWidgetView.closeContent.mockClear();

    view.onReset();

    expect(stopWatching).toHaveBeenCalledTimes(1);
    expect(dependencies.sideWidgetView.closeContent).toHaveBeenCalledWith(handle, {
      collapseWhenLast: true,
    });
    expect(view.currentSessionId).toBeNull();
  });
});
