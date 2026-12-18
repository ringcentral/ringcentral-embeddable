# Shared messages

<!-- md:version 2.3.0 -->

Shared messages are messages that users receive for someone else: SMS sent to a call queue, and voicemails left in a shared voicemail box. Pass `enableSharedMessages=1` to turn them on:

=== "Javascript"

    ```js
    <script>
      (function() {
        var rcs = document.createElement("script");
        rcs.src = "https://apps.ringcentral.com/integration/ringcentral-embeddable/latest/adapter.js?enableSharedMessages=1";
        var rcs0 = document.getElementsByTagName("script")[0];
        rcs0.parentNode.insertBefore(rcs, rcs0);
      })();
    </script>
    ```

=== "iframe"

    ```html
    <iframe width="300" height="500" id="rc-widget" allow="microphone" src="https://apps.ringcentral.com/integration/ringcentral-embeddable/latest/app.html?enableSharedMessages=1">
    </iframe>
    ```

## Call queue SMS

<!-- md:version 2.3.0 -->

Users who are SMS recipients of a call queue can view and reply to the queue's text messages in the widget. Follow [this article](https://support.ringcentral.com/article-v2/managing-a-shared-sms-inbox.html?brand=RingCentral&product=RingEX&language=en_US) to set up a shared SMS inbox.

!!! warning "Moving to shared message threads"
    RingCentral is migrating call queue SMS to shared message threads. When the `MessageThreads` feature is enabled for the user's extension, shared message threads show in the **Shared** tab of the Text page, and they don't need `enableSharedMessages`. Call queue SMS is kept for backward compatibility with accounts that haven't migrated yet, and shows in the **Call queue** tab.

## Shared voicemail

<!-- md:version 3.0.1 -->

Users who are co-recipients of a shared voicemail box, such as the voicemail box of a call queue or another user, can see and manage its voicemails in the widget.

**Requirements:**

* `enableSharedMessages=1`
* The `Voicemail` and `SharedVoicemail` features are enabled for the user's extension.
* The user is added as a co-recipient of the voicemail box in the RingCentral Admin Portal.

**In the Voicemail tab:**

* Shared voicemails are listed together with the user's own voicemails, and each one shows the name of the voicemail box it belongs to.
* Once the user has a shared voicemail, a **Shared** filter is added next to the search box to show shared voicemails only.
* New shared voicemails, read status changes and deletions show up in real time.
* Read status is shared: when one co-recipient reads a voicemail, it is read for everyone in the box. The Voicemail badge counts unread personal and shared voicemails.
* Co-recipients can delete a shared voicemail. It is deleted for everyone in the box, and the widget asks for confirmation before deleting it.

**For developers:** shared voicemails come in the [message events](../integration/events.md#message-event) with an `owner` field:

```js
{
  type: 'VoiceMail',
  // ...
  owner: {
    extensionId: '12345678', // extension id of the voicemail box
    name: 'Support queue',
  },
}
```

Personal voicemails have no `owner` field.
