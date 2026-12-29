# Voicemail Drop (Beta)

<!-- md:version 3.0.0 -->

Voicemail Drop allows users to automatically leave a pre-recorded message when an outbound call reaches voicemail.

On RingEX calls, users don’t have to wait for the voicemail recording to finish — they can immediately start the next call instead. Voicemail drop also works on [RingCX calls](#voicemail-drop-on-ringcx-calls-experimental), where the agent stays on the call until the message ends.

## Enable Voicemail Drop

To enable Voicemail Drop, you need to set `enableVoicemailDrop` and `enableSideWidget` flag into the widget's URI.

=== "Javascript"

    ```js
    <script>
      (function() {
        var rcs = document.createElement("script");
        rcs.src = "https://apps.ringcentral.com/integration/ringcentral-embeddable/3.x/adapter.js?enableSideWidget=1&enableVoicemailDrop=1";
        var rcs0 = document.getElementsByTagName("script")[0];
        rcs0.parentNode.insertBefore(rcs, rcs0);
      })();
    </script>
    ```

=== "iframe"

    ```html
    <iframe width="300" height="500" id="rc-widget" allow="microphone" 
      src="https://apps.ringcentral.com/integration/ringcentral-embeddable/3.x/app.html?enableSideWidget=1&enableVoicemailDrop=1">
    </iframe>
    ```

After enabled, user can get voicemail drop settings in "Settings > Advanced -> Voicemail drop" page.

![voicemail drop settings](../assets/voicemail-drop-setting.png)

After pre-recorded messages added, user will get voicemail drop button in call actions. User can select one of the pre-recorded messages to leave.

![voicemail drop](../assets/voicemail-drop.png)

The message plays automatically when the voicemail greeting ends. If no greeting end is detected within 45 seconds, the message is not dropped and the call ends.

## Pre-recorded messages from your service

<!-- md:version 3.0.0 -->

Besides the messages users upload in the widget, your service can provide shared pre-recorded messages. Pass `voicemailDropFilesPath` when you [register your service](../integration/index.md):

```js
document.querySelector("#rc-widget-adapter-frame").contentWindow.postMessage({
  type: 'rc-adapter-register-third-party-service',
  service: {
    name: 'TestService',
    voicemailDropFilesPath: '/voicemailDropFiles',
  }
}, '*');
```

The widget sends a request to this path to get the message list. Respond with an array of messages in `data`:

```js
// Function to response message to widget
function responseMessage(request, response) {
  document.querySelector("#rc-widget-adapter-frame").contentWindow.postMessage({
    type: 'rc-post-message-response',
    responseId: request.requestId,
    response,
  }, '*');
}

window.addEventListener('message', function (e) {
  var data = e.data;
  if (data && data.type === 'rc-post-message-request') {
    const request = data;
    if (request.path === '/voicemailDropFiles') {
      responseMessage(request, {
        data: [
          {
            id: 'my-service-intro', // required, unique and stable
            label: 'Intro message', // required, shown in the message list
            uri: 'https://example.com/voicemail/intro.mp3', // required, audio file URI
          },
        ],
      });
    }
  }
});
```

| Field | Required | Description |
| --- | --- | --- |
| `id` | Yes | Unique and stable message ID. The widget finds the selected message by this ID when it drops the message. Use a prefix, such as your service name, so it doesn't collide with messages users upload. |
| `label` | Yes | Name shown in the message list. |
| `uri` | Yes | Audio file URI: an `https://` URL, or a `data:audio/mpeg;` or `data:audio/wav;` data URI. The widget downloads the file in the browser, so a URL on another domain must allow cross-origin (CORS) requests from the widget. |

Messages without a valid `uri` or a `label` are ignored. If `data` is not an array, the widget logs an error and shows no messages from your service.

The widget requests the list when the user opens the voicemail drop settings page or the voicemail drop message list on a call. The messages are listed after the user's own messages, marked as "Provided by an external service". Users can play them but can't edit or delete them in the widget.

## Cloud messages (Experimental)

<!-- md:version 3.1.0 -->

With `enableVoicemailDropAgent=1`, the widget also offers the account's **cloud messages**: messages an account admin records once for everyone in the Voicemail Drop Agent service. The admin manages them in the service's admin portal, not in the widget.

=== "Javascript"

    ```js
    <script>
      (function() {
        var rcs = document.createElement("script");
        rcs.src = "https://apps.ringcentral.com/integration/ringcentral-embeddable/3.x/adapter.js?enableSideWidget=1&enableVoicemailDropAgent=1";
        var rcs0 = document.getElementsByTagName("script")[0];
        rcs0.parentNode.insertBefore(rcs, rcs0);
      })();
    </script>
    ```

=== "iframe"

    ```html
    <iframe width="300" height="500" id="rc-widget" allow="microphone"
      src="https://apps.ringcentral.com/integration/ringcentral-embeddable/3.x/app.html?enableSideWidget=1&enableVoicemailDropAgent=1">
    </iframe>
    ```

### Turn cloud messages on or off at run time

If your app decides per account, for example from a setting the admin turns on in your own admin console, load the widget without `enableVoicemailDropAgent` and send `voicemailDropAgent` once the user is signed in:

```js
document.querySelector("#rc-widget-adapter-frame").contentWindow.postMessage({
  type: 'rc-adapter-update-features-flags',
  voicemailDropAgent: true, // false turns cloud messages off again
}, '*');
```

When it is turned on, the widget loads the account's cloud messages. When it is turned off, it drops the list and hides cloud messages; local messages are not affected.

!!! warning "Each message replaces the earlier ones"
    `rc-adapter-update-features-flags` doesn't merge: every message replaces the flags set by the one before it. If you also use it for other flags, such as `text` or `meetings`, send them all in the same message.

How a cloud message is dropped:

- The user picks a cloud message on an outbound call. The widget checks that the service can take the call, then transfers the call to the message. The user's call ends at once, and they can start the next call.
- The service waits for the voicemail greeting to end and leaves the message. The widget says the message is being delivered; it doesn't report the result.
- If the service can't take the call right now, the widget doesn't transfer it: the user stays on the call and sees that voicemail drop is unavailable.

Limits:

- RingEX calls on the widget's own phone (browser calling), and outbound [RingCX calls](#voicemail-drop-on-ringcx-calls-experimental) (experimental). On a RingCX call the widget cold-transfers the call to the message's RingEX extension, so the agent is off the call at once and goes on to disposition. This needs `enableRingCX=1`, and the RingCX account linked to the user's RingEX account.
- The widget loads the list with the user's RingCentral access token and keeps it in memory only. On an account where the admin has not set up the service, the drop button is hidden and the settings page says so.
- The "Silence before sending" setting applies to local messages only. For cloud messages, the account admin sets it in the service.

### Turn local messages on or off at run time

Send `voicemailDrop` in the same way, for example when an account admin doesn't want users to drop messages of their own. It overrides `enableVoicemailDrop`:

```js
document.querySelector("#rc-widget-adapter-frame").contentWindow.postMessage({
  type: 'rc-adapter-update-features-flags',
  voicemailDrop: false, // true turns local messages on
  voicemailDropAgent: true, // send both: each message replaces the earlier ones
}, '*');
```

When it is off, the widget hides local messages but keeps them, so they are back when it is turned on again. Cloud messages are not affected.

### Cloud and local messages together

Set both `enableVoicemailDrop=1` and `enableVoicemailDropAgent=1` to offer both. The settings page and the message list on a call show one list, cloud messages first, each tagged **Cloud** or **Local**. The tag tells the user what happens: a cloud message takes the call over, a local message plays from the widget.

## RingEX and RingCX calls

| | RingEX call | RingCX call |
| --- | --- | --- |
| Status | Beta | Experimental |
| Calls | Outbound | Outbound |
| After **Drop** | The widget goes to the dialer. The call keeps playing the message in the background. | The agent stays on the call page, which shows the drop's progress. |
| Next call | Can be started right away. | Can be started once the message ends and the call is dispositioned. RingCX keeps the agent engaged on the call until then. |
| Talk to the caller during the drop | No | Yes, with **Take over** |
| When the message ends | The call hangs up. | The call hangs up, and the agent finishes the disposition. |

## Voicemail drop on RingCX calls (Experimental)

<!-- md:version 3.1.0 -->

Voicemail drop on [RingCX](../integration/ringcx.md) calls needs `enableRingCX=1` as well, and the agent's voice connection must be the integrated softphone. The message plays on the agent's own line, so the agent stays on the call while it plays:

- The agent's microphone is muted during the drop, but the agent still hears the call, including the greeting and beep.
- The call page shows the progress: an elapsed timer while waiting for the greeting to end, then a bar with the played and total time of the message.
- Mute, keypad, hold, transfer and recording are disabled during the drop. **End call** stays available.
- If a person answers, **Take over** stops the message and gives the call back to the agent, with the microphone as it was before the drop.
- When the drop starts, the disposition opens in the side panel if the call needs one, so the agent can fill it in while the message plays.
- For campaigns that hang up on disposition, **Submit and hang up** is disabled until the message ends.
- When the message ends, the call hangs up. The agent submits the disposition and can then take the next call.

## Voicemail drop event

The widget sends `rc-call-drop-voicemail-notify` each time a drop's status changes. `call.voicemailDropStatus` is one of:

| Status | Meaning |
| --- | --- |
| `webphone-voicemail-drop-waitingForGreetingEnd` | Waiting for the voicemail greeting to end. |
| `webphone-voicemail-drop-sending` | The message is playing. |
| `webphone-voicemail-drop-finished` | The message was dropped. |
| `webphone-voicemail-drop-greetingDetectionFailed` | No greeting end was detected, so the message was not dropped. |
| `webphone-voicemail-drop-terminated` | The call ended before the message finished. |
| `webphone-voicemail-drop-cancelled` | The drop was stopped: the agent took over or the RingCX call ended during the drop. RingCX calls only. |

For a RingEX call, `call` is the webphone session. For a RingCX call, `call` is the RingCX call: `call.source` is `'ringcx'` and `call.id` is the RingCX call `uii`. The RingEX line that carries the RingCX audio is not reported.

```js
window.addEventListener('message', (e) => {
  const data = e.data;
  if (data && data.type === 'rc-call-drop-voicemail-notify') {
    console.log(data.call.source, data.call.id, data.call.voicemailDropStatus);
  }
});
```

## Online demo

[Voicemail drop online demo](https://apps.ringcentral.com/integration/ringcentral-embeddable/3.x/index.html){ .md-button .md-button--primary }