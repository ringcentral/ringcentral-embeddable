import {
  AppFeatures,
  track,
} from '@ringcentral-integration/micro-auth/src/app/services';
import { AppHeaderNav } from '@ringcentral-integration/micro-core/src/app/components';
import { useLocale } from '@ringcentral-integration/micro-core/src/app/hooks';
import {
  SyncTabProps,
  SyncTabView,
} from '@ringcentral-integration/micro-core/src/app/views';
import { MessageStore } from '@ringcentral-integration/micro-message/src/app/services';
import { ConversationsViewSpring } from '@ringcentral-integration/micro-message/src/app/views/ConversationsViewSpring';
import { CallHistory } from '@ringcentral-integration/micro-phone/src/app/services';
import { CallsListViewSpring } from '@ringcentral-integration/micro-phone/src/app/views/CallsListViewSpring';
import { DialerView } from '@ringcentral-integration/micro-phone/src/app/views/DialerView';
import {
  DialerPadView as DialerPadViewBase,
} from '@ringcentral-integration/micro-phone/src/app/views/DialerPadView';
import type {
  DialerPadViewOptions,
} from '@ringcentral-integration/micro-phone/src/app/views/DialerPadView/DialerPad.view.interface';
import {
  autobind,
  computed,
  injectable,
  optional,
  Root,
  RouterPlugin,
  useConnector,
} from '@ringcentral-integration/next-core';
import { CollapseLeftMd, CollapseRightMd, Hudmd } from '@ringcentral/spring-icon';
import { Badge, IconButton } from '@ringcentral/spring-ui';
import React from 'react';

import { embeddableTrackEvents } from '../../services/Analytics/embeddableTrackEvents';
import { CallHUDView } from '../CallHUDView';
import { SideWidgetView } from '../SideWidgetView';

import i18n from './i18n';

@injectable({
  name: 'DialerPadView',
})
export class DialerPadView extends DialerPadViewBase {
  constructor(
    protected _router: RouterPlugin,
    protected _appFeatures: AppFeatures,
    protected _messageStore: MessageStore,
    protected _callHistory: CallHistory,
    protected _syncTabView: SyncTabView,
    protected _callsListView: CallsListViewSpring,
    protected _dialerView: DialerView,
    protected _conversationsView: ConversationsViewSpring,
    protected _root: Root,
    protected _callHUDView: CallHUDView,
    protected _sideWidgetView: SideWidgetView,
    @optional('DialerPadViewOptions')
    protected _dialerPadViewOptions?: DialerPadViewOptions,
  ) {
    super(
      _router,
      _appFeatures,
      _messageStore,
      _callHistory,
      _syncTabView,
      _callsListView,
      _dialerView,
      _conversationsView,
      _dialerPadViewOptions,
    );
  }

  private toggleExpanded = () => {
    if (this._root.expanded) {
      this._trackSideDrawerToggle(false);
      void this._root.setExpanded(false);
      return;
    }
    this._trackSideDrawerToggle(true);
    void this._sideWidgetView.expand();
  };

  @track((_that: DialerPadView, extended: boolean) => [
    extended
      ? embeddableTrackEvents.openSideDrawer
      : embeddableTrackEvents.closeSideDrawer,
  ])
  private _trackSideDrawerToggle(_extended: boolean): void {}

  private toggleCallHUD = () => {
    void this._callHUDView.toggleCallHUD();
  };

  /**
   * Renders an `AppHeaderNav` with the expand/collapse icon button.
   *
   * The nav state in `AppContext` is single-slot: the last `AppHeaderNav`
   * whose effect runs wins. Rendering this as the last sibling inside each
   * tab panel guarantees its `useLayoutEffect` runs after any
   * `AppHeaderNav` mounted by the tab's own content, so the expand button
   * stays visible when the user switches tabs.
   */
  @autobind
  private ExpandHeader() {
    const { t } = useLocale(i18n);
    const expanded = useConnector(() => this._root.expanded);
    const hasHUDPermission = useConnector(
      () => (this._appFeatures as any).hasHUDPermission,
    );
    const showCallHUD = useConnector(() => this._callHUDView.showCallHUD);
    const waitingCallsCount = useConnector(
      () => this._callHUDView.waitingCallsCount,
    );

    return (
      <AppHeaderNav title={t('phone')}>
        {hasHUDPermission && (
          <Badge
            count={waitingCallsCount}
            max={99}
            color="danger"
            overlap="circular"
            // Covers part of the button, so clicks have to pass through.
            classes={{ content: 'pointer-events-none' }}
            data-sign="callHUDBadge"
          >
            <IconButton
              variant="icon"
              color={showCallHUD ? 'primary' : 'secondary'}
              size="medium"
              symbol={Hudmd}
              data-sign="toggleCallHUD"
              TooltipProps={{ title: t('callHUD') }}
              onClick={this.toggleCallHUD}
            />
          </Badge>
        )}
        {/*
          Like the legacy side drawer toggle, only shown with `enableSideWidget`,
          which also means the host can resize the window, so a popup window
          too narrow for the expanded column grows to fit it.
        */}
        {this._sideWidgetView.enabled && (
          <IconButton
            variant="icon"
            color="secondary"
            size="medium"
            symbol={expanded ? CollapseLeftMd : CollapseRightMd}
            data-sign="toggleExpanded"
            data-expanded={expanded ? 'unfolded' : 'folded'}
            TooltipProps={{
              title: expanded ? t('collapse') : t('expand'),
            }}
            onClick={this.toggleExpanded}
          />
        )}
      </AppHeaderNav>
    );
  }

  @computed
  override get tabs(): SyncTabProps['tabs'] {
    return super.tabs.map((tab) => ({
      ...tab,
      component: (
        <>
          {tab.component}
          <this.ExpandHeader />
        </>
      ),
    }));
  }

  override component(
    props: DialerPadViewOptions,
  ): React.ReactElement | null {
    const component = super.component(props);
    if (!React.isValidElement<SyncTabProps>(component)) {
      return component;
    }
    return (
      <div
        className="flex h-full min-h-0 flex-col overflow-hidden"
        data-sign="dialerPadView"
      >
        {React.cloneElement(component, {
          className: undefined,
          variant: 'moreMenu',
        })}
      </div>
    );
  }
}
