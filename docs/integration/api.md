# Embeddable API for controlling and manipulating the UI

Embeddable provides an API that allows developers to control the UI and flow of the application via the embedded CTI. It is based on the [postMessage](https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage) API.

## Active call control

| :fontawesome-solid-tag: |1.x|

Following APIs need to work with [Web phone call event](events.md#web-phone-call-event) to get `callId`.

### Answer a ringing call

```js
document.querySelector("#rc-widget-adapter-frame").contentWindow.postMessage({
  type: 'rc-adapter-control-call',
  callAction: 'answer',
  callId: `call id`
}, '*');
// callId comes from web phone call event

// answer the current ringing call, call id default is current ringing call id.
document.querySelector("#rc-widget-adapter-frame").contentWindow.postMessage({
  type: 'rc-adapter-control-call',
  callAction: 'answer',
}, '*');
```

### Reject a ringing call

```js
document.querySelector("#rc-widget-adapter-frame").contentWindow.postMessage({
  type: 'rc-adapter-control-call',
  callAction: 'reject',
  callId: `call id`
}, '*');
```

### To voicemail a ringing call

```js
document.querySelector("#rc-widget-adapter-frame").contentWindow.postMessage({
  type: 'rc-adapter-control-call',
  callAction: 'toVoicemail',
  callId: `call id`
}, '*');
```

### Forward a ringing call

```js
document.querySelector("#rc-widget-adapter-frame").contentWindow.postMessage({
  type: 'rc-adapter-control-call',
  callAction: 'forward',
  callId: `call id`,
  options: {
    forwardNumber: 'forward_number'
  }
}, '*');
```

### Hangup a call

```js
document.querySelector("#rc-widget-adapter-frame").contentWindow.postMessage({
  type: 'rc-adapter-control-call',
  callAction: 'hangup',
  callId: `call id`
}, '*');

// hangup current active call
document.querySelector("#rc-widget-adapter-frame").contentWindow.postMessage({
  type: 'rc-adapter-control-call',
  callAction: 'hangup',
}, '*');
```

### Hold a call

```js
document.querySelector("#rc-widget-adapter-frame").contentWindow.postMessage({
  type: 'rc-adapter-control-call',
  callAction: 'hold',
  callId: `call id`
}, '*');
```

### Unhold a call

```js
document.querySelector("#rc-widget-adapter-frame").contentWindow.postMessage({
  type: 'rc-adapter-control-call',
  callAction: 'unhold',
  callId: `call id`
}, '*');
```

### Transfer a call

```js
document.querySelector("#rc-widget-adapter-frame").contentWindow.postMessage({
  type: 'rc-adapter-control-call',
  callAction: 'transfer',
  callId: `call id`,
  options: {
    transferNumber: 'transfer_number'
  }
}, '*');
```

### Record a call

```js
document.querySelector("#rc-widget-adapter-frame").contentWindow.postMessage({
  type: 'rc-adapter-control-call',
  callAction: 'startRecord',
  callId: `call id`
}, '*');
```

!!! info "This will only work after the [call has already started](events.md#web-phone-call-event) (Inbound call accepted/Oubound call connected)"

### Stop record a call

```js
document.querySelector("#rc-widget-adapter-frame").contentWindow.postMessage({
  type: 'rc-adapter-control-call',
  callAction: 'stopRecord',
  callId: `call id`
}, '*');
```

### Mute a call

```js
document.querySelector("#rc-widget-adapter-frame").contentWindow.postMessage({
  type: 'rc-adapter-control-call',
  callAction: 'mute',
  callId: `call id`
}, '*');
```

### Unmute a call

```js
document.querySelector("#rc-widget-adapter-frame").contentWindow.postMessage({
  type: 'rc-adapter-control-call',
  callAction: 'unmute',
  callId: `call id`
}, '*');
```

### Send DTMF

<!-- md:version 2.3.0 -->

```js
document.querySelector("#rc-widget-adapter-frame").contentWindow.postMessage({
  type: 'rc-adapter-control-call',
  callAction: 'dtmf',
  callId: `call id`, // optional, current call id by default
  options: {
    dtmf: '101', // DTMF value
  },
}, '*');
```

### Close/open current ringing page

<!-- md:version 2.2.1 -->

```js
document.querySelector("#rc-widget-adapter-frame").contentWindow.postMessage({
  type: 'rc-adapter-control-call',
  callAction: 'toggleRingingDialog',
}, '*');
```

## Pick up a call

<!-- md:version 3.x -->

Pick up a parked call or group call from a monitored extension (park location, group call pickup, or call queue).

!!! info "This requires the HUD (Heads Up Display) feature to be enabled and the target extension to be in the monitored extensions list."

```js
document.querySelector("#rc-widget-adapter-frame").contentWindow.postMessage({
  type: 'rc-adapter-pick-call',
  extensionId: 'extension_id',                // required: extension ID of the park location / group / queue to pick from
  telephonySessionId: 'telephony_session_id', // required: telephony session ID of the call to pick up
}, '*');
```

The `extensionId` is the ID of the park location, group call pickup, or call queue extension. The `telephonySessionId` can be obtained from the [Presence Line Events](https://developers.ringcentral.com/api-reference/Detailed-Presence-Event) notifications.

Errors are reported back via the `rc-control-call-error` message:

```js
window.addEventListener('message', function(e) {
  if (e.data && e.data.type === 'rc-control-call-error') {
    console.error('Pick call error:', e.data.message);
  }
});
```

### Pick any waiting call from a call queue

Presence for a call queue lists only one of the calls waiting in the queue, so the request above can only pick that one call. To pick any waiting call, also pass `partyId`: the ID of the call queue's party in the call's telephony session. You can get it from [telephony session notifications](https://developers.ringcentral.com/api-reference/Extension-Telephony-Sessions-Event) or the Call Control API.

```js
document.querySelector("#rc-widget-adapter-frame").contentWindow.postMessage({
  type: 'rc-adapter-pick-call',
  extensionId: 'call_queue_extension_id',     // required: extension ID of the call queue
  telephonySessionId: 'telephony_session_id', // required: telephony session ID of the waiting call
  partyId: 'call_queue_party_id',             // optional: call queue's party ID in the telephony session
}, '*');
```

`partyId` only applies to call queues, and is only used when presence doesn't list the call. When presence lists the call, the widget uses the presence data. With `partyId`, the call queue doesn't need to be in the monitored extensions list, but the user still needs to be a pickup member of the call queue.

## Embeddable widget

### Show custom alert message

<!-- md:version 1.8.6 -->

```js
const requestId = Date.now().toString();
document.querySelector("#rc-widget-adapter-frame").contentWindow.postMessage({
  type: 'rc-adapter-message-request',
  requestId: requestId,
  path: '/custom-alert-message',
  alertMessage: 'Test info message',
  alertLevel: 'info',
  ttl: 5000 //5000ms => 5s
}, '*');
```

Note: `alertLevel` can be `info`, `warning` or `danger`.

<!-- md:version 2.0.0 -->

```js
const alertId = await RCAdapter.alertMessage({
  message: 'Test info message',
  level: 'info',
  ttl: 5000 //5000ms => 5s, 0 for infinite
});
// Dismiss the alert message
RCAdapter.dismissMessage(alertId); // dismiss the alert message
// Dismiss all alert messages
RCAdapter.dismissMessage();
```

<!-- md:version 2.1.0 -->

Alert with details
```js
const alertId = await RCAdapter.alertMessage({
  message: 'Can not log phone call',
  ttl: 0,
  level: 'danger',
  details: [{
    title: 'Description',
    items: [{
      id: '1',
      type: 'text',
      text: 'This is a longer more descriptive explanation of the problem that can expand over multiple lines.'
    }],
  }, {
    title: 'Error from CRM',
    items: [{
      id: '1',
      type: 'text',
      text: 'OAU-1973 Contact not found'
    }],
  }, {
    title: 'Actions',
    items: [{
      id: '1',
      type: 'link',
      text: 'Need help? Ask out community.',
      href: 'https://community.ringcentral.com'
    }, {
      id: '2',
      type: 'link', // when not href set, it will send a event with [button event](./sms-toolbar-button.md)
      text: 'Resolve logging conflict',
    }]
  }]
})
```
### Minimize/Hide/Remove the widget

Only for Adapter JS way:

Minimize:

```js
RCAdapter.setMinimized(true);
// RCAdapter.setMinimized(false); // maximize
```
> You can also disable `Minimize` feature by following [here](../config/index.md).

Hide:

```js
RCAdapter.setClosed(true);
// RCAdapter.setClosed(false); // Show
```

Remove:

```js
RCAdapter.dispose();
```

### Popup the widget

Only for Adapter JS way and [popup window feature](../config/popup-window.md) enabled:

```js
RCAdapter.popupWindow();  // popup the widget in a standalone window
```

## Login and authorization

### Log out user

```js
document.querySelector("#rc-widget-adapter-frame").contentWindow.postMessage({
  type: 'rc-adapter-logout'
}, '*');
```

### Trigger Login button click

App will open login popup window after getting this command. Follow [here](events.md#login-popup-event) to disable popup window, and receive oauth uri.

```js
document.querySelector("#rc-widget-adapter-frame").contentWindow.postMessage({
  type: 'rc-adapter-login'
}, '*');
```

!!! info "This command only works when user is not logged in"

## Navigation

### Open the dialer and start a call

Find the widget iframe and use `postMessage` to send command and data:

```js
document.querySelector("#rc-widget-adapter-frame").contentWindow.postMessage({
  type: 'rc-adapter-new-call',
  phoneNumber: `phone number`,
  toCall: true,
  callerId: `caller id phone number`, // optional, supported since 3.0.0
}, '*');
```

This feature can be used for `Click to Dial`. If you set `toCall` to ture, it will start the call immediately.

The optional `callerId` sets the outbound caller ID for the call. It must be a number from the `fromNumbers` list in [calling settings](../config/call-settings.md#calling-settings-updated-event), invalid values are ignored.

If you are using Adapter JS way, just you can just call `RCAdapter.clickToCall('phonenumber')`.

[Here](click-to-dial.md) is tutorial to use [RingCentral C2D](https://github.com/ringcentral/ringcentral-c2d) library to quick implement `Click to Dial` feature.

### Navigate to arbitrary path

Navigate to path:

```js
document.querySelector("#rc-widget-adapter-frame").contentWindow.postMessage({
  type: 'rc-adapter-navigate-to',
  path: '/messages', // '/meeting', '/dialer', '//history', '/settings'
}, '*');
```

Navigate back to previous path:

<!-- md:version 2.0.0 -->

```js
document.querySelector("#rc-widget-adapter-frame").contentWindow.postMessage({
  type: 'rc-adapter-navigate-to',
  path: 'goBack',
}, '*');
```

### Go to the SMS tab

```js
document.querySelector("#rc-widget-adapter-frame").contentWindow.postMessage({
  type: 'rc-adapter-new-sms',
  phoneNumber: `phone number`,
}, '*');
```

### Go to SMS conversation for specific phone number

```js
document.querySelector("#rc-widget-adapter-frame").contentWindow.postMessage({
  type: 'rc-adapter-new-sms',
  phoneNumber: `phone number`,
  conversation: true, // will go to conversation page if conversation existed
}, '*');
```

### Go to SMS page with prefilled text

```js
document.querySelector("#rc-widget-adapter-frame").contentWindow.postMessage({
  type: 'rc-adapter-new-sms',
  phoneNumber: `phone number`,
  text: `your text`
  }]
}, '*');
```

If you are using Adapter JS way, just you can just call `RCAdapter.clickToSMS('phonenumber', 'text')`.

### Auto-populate SMS conversation text

```js
document.querySelector("#rc-widget-adapter-frame").contentWindow.postMessage({
  type: 'rc-adapter-auto-populate-conversation',
  text: `your text`
}, '*');
```

!!! info "This only works when user is already on the SMS conversation detail page. It will add the specified text into user's conversation input."

### Go to SMS page with prefilled image/attachment

```js
document.querySelector("#rc-widget-adapter-frame").contentWindow.postMessage({
  type: 'rc-adapter-new-sms',
  phoneNumber: `phone number`,
  attachments: [{
    name: 'test.txt',
    content: 'data:text/plain;base64,SGVsbG8sIFdvcmxkIQ%3D%3D', // base64 encoded data URI
    }], // optional for sending MMS message with attachments
  }]
}, '*');
```

!!! info "This only works when user is already on the SMS conversation detail page. It will add the specified text into user's conversation input."

## Schedule a meeting

!!! info "Your applicaton needs to have the "Meeting" application scope for this to work."

```js
// meeting info
const meetingBody = {
  topic: "Embbnux Ji's Meeting",
  meetingType: "Scheduled",
  password: "",
  schedule: {
    startTime: 1583312400368,
    durationInMinutes: 60,
    timeZone: {
      id: "1"
    }
  },
  allowJoinBeforeHost: false,
  startHostVideo: false,
  startParticipantsVideo: false,
  audioOptions: [
    "Phone",
    "ComputerAudio"
  ]
};

// send a request to schedule meeting
const requestId = Date.now().toString();
document.querySelector("#rc-widget-adapter-frame").contentWindow.postMessage({
  type: 'rc-adapter-message-request',
  requestId: requestId,
  path: '/schedule-meeting',
  body: meetingBody,
}, '*');

// listen response
window.addEventListener('message', function (e) {
  var data = e.data;
  if (data && data.type === 'rc-adapter-message-response') {
    if (data.responseId === requestId) {
      console.log(data.response);
    }
  }
});
```

## Set presence

<!-- md:version 1.8.2 -->

```js
document.querySelector("#rc-widget-adapter-frame").contentWindow.postMessage({
  type: 'rc-adapter-set-presence',
  userStatus: 'Available', // Offline, Busy, Available
  dndStatus: 'TakeAllCalls', // TakeAllCalls, DoNotAcceptAnyCalls, DoNotAcceptDepartmentCalls, TakeDepartmentCallsOnly
}, '*');
```

To get current presence status please refer this [event](events.md#presence-sync-event).

## Update ringtone settings

<!-- md:version 2.0.0 -->

Set ringtone audio

```js
document.querySelector("#rc-widget-adapter-frame").contentWindow.postMessage({
  type: 'rc-adapter-update-ringtone',
  name: 'CoolRingTone', // Ringtone name
  uri: 'https://xxx.wav', // Ringtone URI, support http/https and base64 data URI
}, '*');
```

Set ringtone volume

```js
document.querySelector("#rc-widget-adapter-frame").contentWindow.postMessage({
  type: 'rc-adapter-update-ringtone',
  volume: 0.5, // 0 - 1.0
}, '*');
```

If you are using Adapter JS way, just you can just call `RCAdapter.updateRingtone({ name, uri, volume })`.
