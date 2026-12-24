# Configuring RingCentral Embeddable

Listed below are all supported parameters that can be [configured](setting-params.md) for RingCentral Embeddable. For those parameters that warrant greater explanation a link has been provided to content where you can learn more about using the parameter properly. 

<div id="config-table" markdown>

| Parameter | Default | Description |
|-|-|-|
| `appServer` | *production* | Sets the environment in which Embeddable will run. See [Setting your environment](environment.md). |
| `authorizationCode` | *null* | See [Alternative auth methods](../integration/authorization.md). |
| `authorizationCodeVerifier` | *null* | See [Alternative auth methods](../integration/authorization.md). |
| `clientId` | *null* | Sets the client Id credential of your Embeddable application. Useful in removing the FOR DEMO PURPOSES ONLY banner. See [Using a custom client ID](client-id.md). |
| `clientSecret` | None | *Deprecated*. Sets the client secret of your application when using Authorization code grant type. See [Alternative auth methods](../integration/authorization.md). |
| `defaultCallWith` | `browser` | See [Calling features](call-settings.md). |
| `defaultDirection` | `right` | Allowed values are "left" and "right". See [Embeddable Badge](badge.md). |
| `disableMessages` | False | Disable messages feature.  |
| `disableReadText` | False | Disable SMS and read text feature. |
| `disableCall` | False | Disable call-related features. |
| `disableCallHistory` | False | Disable call history. |
| `disableContacts` | False | Disable contacts feature. |
| `disableMeeting` | False | Disable meeting feature. |
| `disableGlip` | True | 2.x and 3.x only; team messaging is not available in 3.1. Before we start to use Glip API, need to add `Glip` or `Team Messaging` permission to your app in RingCentral Developer website. Also, for testing with a sandbox user, user needs to first login to https://app.devtest.ringcentral.com |
| `disableMinimize` | False | By default, we provide Minimize button at app header to minimize the widget. |
| `disconnectInactiveWebphone` | False | 2.x and 3.x only, not needed since 3.1. See [Working with multiple tabs](multiple-tabs.md). |
| `enableAnalytics` | False | See [Custom analytics](../integration/analytics.md). |
| `enableNoiseReductionSetting` | False | See [Noise reduction](noise-reduction.md). |
| `enablePopup` | False | See [Customize pop-up window](popup-window.md). |
| `enableRingtoneSettings` | False | 2.x and 3.x only. For when call is ringing, app will play default ringtone. But we also support to customize ringtone. By enabled, user can get ringtone settings at settings page. Supported after v1.6.3. Since 3.1, ringtone settings are always in audio settings. |
| `enableSMSTemplate` | False | See [SMS templates](sms-template.md). |
| `jwt` | None | See [Alternative auth methods](../integration/authorization.md). |
| `multipleTabsSupport` | False | 2.x and 3.x only, not needed since 3.1. See [Working with multiple tabs](multiple-tabs.md). |
| `newAdapterUI` | False | See [Embeddable Badge](badge.md). |
| `popupPageUri` | *null* | See [Customize pop-up window](popup-window.md). |
| `prefix` | *null* | See [Customize prefix](prefix.md). |
| `redirectUri` | *null* | See [Customize redirectUri](redirect-uri.md). |
| `showSignUpButton` | False |  |
| `stylesUri` | *null* | 2.x and 3.x only, not supported since 3.1. See [Customize look and feel through CSS](styles.md). |
| `userAgent` | *null* | See [Customize X-User-Agent](user-agent.md). |
| `enableAudioInitPrompt` | *null* | See [Audio](./audio.md). |
| `enableLoadMoreCalls` | *null* | Support to load old call history (more than 7 days). Supported from v2.1.0 |
| `enableSharedMessages` | *null* | See [Shared messages](shared-messages.md). Call queue SMS supported from v2.3.0, shared voicemail supported from v3.0.1. Since 3.1, it shows the **Call queue** tab in messages. The **Shared** tab (message threads) shows without this parameter when the account supports it. |
| `enableSideWidget` | *null* | See [Call widgets](../integration/call-widget.md). Supported from v3.0.0 |
| `enableVoicemailDrop` | *null* | See [Voicemail drop](voicemail-drop.md). Supported from v3.0.0 |
| `enableVoicemailDropAgent` | *null* | Cloud messages from the Voicemail Drop Agent service. See [Voicemail drop](voicemail-drop.md#cloud-messages-experimental). Supported from v3.1.0 |
</div>

