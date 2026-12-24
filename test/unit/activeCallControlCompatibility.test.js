const mockBaseHandleSubscription = jest.fn();
const mockBaseForward = jest.fn(async () => true);
const mockBaseStartRecord = jest.fn(async () => true);
const mockBaseStopRecord = jest.fn(async () => true);
const { EventEmitter } = require("events");

jest.mock(
  "@ringcentral-integration/micro-phone/src/app/services/ActiveCallControl",
  () => ({
    ActiveCallControl: class ActiveCallControl {
      _handleSubscription(message) {
        mockBaseHandleSubscription(message);
      }

      async forward(...args) {
        return mockBaseForward(...args);
      }

      async startRecord(...args) {
        return mockBaseStartRecord(...args);
      }

      async stopRecord(...args) {
        return mockBaseStopRecord(...args);
      }
    },
    normalizeToActiveCallControlSession: jest.fn((session) => session),
    CONFERENCE_ORIGIN_TYPE: "Conference",
    checkIfConferenceCall: (session) =>
      session?.origin?.type === "Conference",
    isConnectedCall: (session) =>
      !["Gone", "Disconnected"].includes(session.party?.status?.code),
  })
);
jest.mock("@ringcentral-integration/micro-core/src/app/views", () => ({
  ModalView: class ModalView {},
}));
jest.mock(
  "@ringcentral-integration/micro-phone/src/app/services/ActiveCallControl/i18n",
  () => ({
    t: (key) =>
      key === "pauseRecordError"
        ? "Sorry, we weren't able to stop recording the call. Try again later."
        : key,
  })
);

const {
  normalizeToActiveCallControlSession,
} = require("@ringcentral-integration/micro-phone/src/app/services/ActiveCallControl");
const {
  ActiveCallControl,
} = require("../../src/app/services/ActiveCallControl/ActiveCallControl");

describe("ActiveCallControl compatibility routing", () => {
  function createControl() {
    return new ActiveCallControl(...Array.from({ length: 23 }, () => ({})));
  }

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("conference host", () => {
    const CONFERENCE_ID = "s-conference";
    const HOST_PARTY_ID = "p-host";

    function createConferenceSession() {
      return {
        id: CONFERENCE_ID,
        data: { sessionId: "0" },
        origin: { type: "Conference" },
        party: {
          id: HOST_PARTY_ID,
          direction: "Outbound",
          conferenceRole: "Host",
          status: { code: "Answered" },
        },
        removeParty: jest.fn(async () => {}),
      };
    }

    function createMergedLeg(id, partyId) {
      return {
        id,
        data: { sessionId: `${id}-session` },
        origin: { type: "Call" },
        party: {
          id: `${id}-1`,
          direction: "Outbound",
          to: { phoneNumber: "+16579991394" },
          status: {
            code: "Gone",
            reason: "Conference",
            peerId: { partyId, sessionId: CONFERENCE_ID },
          },
        },
      };
    }

    function createHostControl(sessions) {
      const control = createControl();
      control._rcCallControl = { sessions };
      control.currentDeviceCallsMap = { [CONFERENCE_ID]: "wp-conference" };
      control.setCallControlBusyTimestamp = jest.fn();
      control.clearCallControlBusyTimestamp = jest.fn();
      control._hangupWithWebphone = jest.fn(async () => {});
      control._hangUpErrorHandle = jest.fn(async () => {});
      return control;
    }

    test("detects a conference that the host joined with the web phone", async () => {
      const conference = createConferenceSession();
      const control = createHostControl([conference]);

      await expect(control.checkIfConferenceCall(CONFERENCE_ID)).resolves.toBe(
        true
      );
    });

    test("does not treat a normal or unknown call as a conference", async () => {
      const call = { ...createConferenceSession(), id: "s-call" };
      call.origin = { type: "Call" };
      const control = createHostControl([call]);

      await expect(control.checkIfConferenceCall("s-call")).resolves.toBe(
        false
      );
      await expect(control.checkIfConferenceCall("s-missing")).resolves.toBe(
        false
      );
    });

    test("leaves the conference without ending it for the others", async () => {
      const conference = createConferenceSession();
      const control = createHostControl([conference]);

      await control.endCall(CONFERENCE_ID, true);

      expect(conference.removeParty).toHaveBeenCalledWith(HOST_PARTY_ID, {
        keepConferenceAlive: true,
      });
      expect(control._hangupWithWebphone).not.toHaveBeenCalled();
      expect(control.clearCallControlBusyTimestamp).toHaveBeenCalled();
    });

    test("ends the conference for everyone through the web phone", async () => {
      const conference = createConferenceSession();
      const control = createHostControl([conference]);

      await control.endCall(CONFERENCE_ID, false);

      expect(conference.removeParty).not.toHaveBeenCalled();
      expect(control._hangupWithWebphone).toHaveBeenCalledWith("wp-conference");
    });

    test("reports a failure to leave the conference", async () => {
      const conference = createConferenceSession();
      const error = new Error("remove party failed");
      conference.removeParty.mockRejectedValueOnce(error);
      const control = createHostControl([conference]);

      await control.endCall(CONFERENCE_ID, true);

      expect(control._hangUpErrorHandle).toHaveBeenCalledWith(error);
      expect(control.clearCallControlBusyTimestamp).toHaveBeenCalled();
    });

    test("builds conference participants from legs that reference it by sessionId", async () => {
      const conference = createConferenceSession();
      const leg = createMergedLeg("s-leg", "p-participant");
      const merging = { ...createConferenceSession(), id: "s-merging" };
      const control = createHostControl([conference, leg, merging]);
      control._extensionInfo = { info: undefined };
      control._numberValidate = { getPartyExtensionNumber: jest.fn() };
      control._preinsertCall = { checkParticipantStillExist: () => true };
      control.skipConferenceCall = false;
      control._mergingConferenceSessionIds = new Set(["s-merging"]);
      control._updateActiveSessions = jest.fn();

      await control.updateActiveSessions();

      const [conferenceCall] = normalizeToActiveCallControlSession.mock.calls;
      expect(conferenceCall[0]).toBe(conference);
      expect(conferenceCall[1].map((item) => item.telephonySessionId)).toEqual(
        [CONFERENCE_ID, "s-leg"]
      );
      expect(control._updateActiveSessions).toHaveBeenCalledWith([
        expect.objectContaining({ id: CONFERENCE_ID }),
      ]);
    });
  });

  describe("unhold with the SharedWorker webphone", () => {
    function createWithSessions(sessions, unhold = jest.fn(async () => {})) {
      const control = createControl();
      control._webphone = { sessions, unhold };
      return { control, unhold };
    }

    test("unholds a held session using replicated state", async () => {
      // The base class reads `originalSessions[id].localHold`, which no longer
      // exists now the runtime lives in the worker; without this override the
      // call stays held forever with no error.
      const { control, unhold } = createWithSessions([
        { id: "wp-1", isOnHold: true },
      ]);
      // Supplied by the real base class; the mock here does not define it.
      const errorHandler = jest.fn();
      control.unholdErrorHandle = errorHandler;

      await expect(control._unholdWithWebphone("wp-1")).resolves.toBe(true);
      expect(unhold).toHaveBeenCalledWith("wp-1", errorHandler);
    });

    test("does nothing when the session is not held", async () => {
      const { control, unhold } = createWithSessions([
        { id: "wp-1", isOnHold: false },
      ]);

      await expect(control._unholdWithWebphone("wp-1")).resolves.toBe(false);
      expect(unhold).not.toHaveBeenCalled();
    });

    test("does nothing for an unknown session id", async () => {
      const { control, unhold } = createWithSessions([
        { id: "other", isOnHold: true },
      ]);

      await expect(control._unholdWithWebphone("wp-1")).resolves.toBe(false);
      expect(unhold).not.toHaveBeenCalled();
    });
  });

  describe("conference leg acceptance", () => {
    function createForConference(sessions) {
      const control = createControl();
      const handlers = {};
      control._webphone = {
        sessions,
        onCallStart: jest.fn((handler) => {
          handlers.start = handler;
          return () => delete handlers.start;
        }),
        onCallEnd: jest.fn((handler) => {
          handlers.end = handler;
          return () => delete handlers.end;
        }),
      };
      return { control, handlers };
    }

    test("throws when the session is not present", async () => {
      const { control } = createForConference([]);
      await expect(
        control._waitForWebphoneSessionAccepted("wp-1")
      ).rejects.toThrow("conferencing session not found");
    });

    test("resolves when the leg is answered", async () => {
      const { control, handlers } = createForConference([{ id: "wp-1" }]);
      const pending = control._waitForWebphoneSessionAccepted("wp-1");
      handlers.start({ id: "wp-1" });
      await expect(pending).resolves.toBe("wp-1");
    });

    test("ignores events for other sessions", async () => {
      jest.useFakeTimers();
      const { control, handlers } = createForConference([{ id: "wp-1" }]);
      const pending = control._waitForWebphoneSessionAccepted("wp-1");
      handlers.start({ id: "other" });
      handlers.end({ id: "other" });
      jest.advanceTimersByTime(5000);
      await expect(pending).rejects.toThrow("conferencing timeout");
      jest.useRealTimers();
    });

    test("rejects when the leg ends first", async () => {
      const { control, handlers } = createForConference([{ id: "wp-1" }]);
      const pending = control._waitForWebphoneSessionAccepted("wp-1");
      handlers.end({ id: "wp-1" });
      await expect(pending).rejects.toThrow("conferencing failed");
    });

    test("rejects on timeout", async () => {
      jest.useFakeTimers();
      const { control } = createForConference([{ id: "wp-1" }]);
      const pending = control._waitForWebphoneSessionAccepted("wp-1");
      jest.advanceTimersByTime(5000);
      await expect(pending).rejects.toThrow("conferencing timeout");
      jest.useRealTimers();
    });
  });

  test("publishes raw telephony session updates through final disconnect", () => {
    const control = createControl();
    const session = new EventEmitter();
    session.data = { id: "telephony-session", status: "Answered" };
    session.party = { status: { code: "Answered" } };
    control._onTelephonySessionCreated(session);

    expect(control.telephonySessionUpdate).toEqual({
      sequence: 1,
      session: { id: "telephony-session", status: "Answered" },
    });
    session.data.status = "Disconnected";
    session.party.status = { code: "Disconnected", reason: "HangUp" };
    session.emit("status");
    expect(control.telephonySessionUpdate).toEqual({
      sequence: 2,
      session: { id: "telephony-session", status: "Disconnected" },
    });
    expect(session.listenerCount("status")).toBe(0);
    expect(session.listenerCount("muted")).toBe(0);
    expect(session.listenerCount("recordings")).toBe(0);
  });

  test("identifies only sessions supplied by RingCentral Call Control", () => {
    const control = {
      data: {
        sessions: [
          { id: "telephony-session" },
          { id: "other", telephonySessionId: "normalized-session" },
        ],
      },
    };

    expect(
      ActiveCallControl.prototype.hasTelephonySession.call(
        control,
        "telephony-session"
      )
    ).toBe(true);
    expect(
      ActiveCallControl.prototype.hasTelephonySession.call(
        control,
        "normalized-session"
      )
    ).toBe(true);
    expect(
      ActiveCallControl.prototype.hasTelephonySession.call(control, "fallback")
    ).toBe(false);
  });

  test("reloads a presence call after its local Webphone session ends", async () => {
    const fetchData = jest.fn(async () => {});
    const control = {
      data: { sessions: [] },
      _presence: {
        calls: [{ telephonySessionId: "telephony-session" }],
      },
      _webphone: { sessions: [] },
      _isCxRcExtExBridgePresenceCall: jest.fn(() => false),
      fetchData,
    };

    await ActiveCallControl.prototype._recoverMissingPresenceCalls.call(
      control
    );

    expect(fetchData).toHaveBeenCalledTimes(1);
  });

  describe("RingCX agent legs", () => {
    const cxAgentLegSession = {
      id: "s-cx-agent-leg",
      telephonySessionId: "s-cx-agent-leg",
      party: {
        direction: "Outbound",
        meta: [{ category: "System", values: [{ id: "rcx-ids" }] }],
      },
    };
    const exSession = {
      id: "s-ex-call",
      telephonySessionId: "s-ex-call",
      party: { direction: "Outbound" },
    };

    test("hides a RingCX agent leg without a directory dial hint", () => {
      const control = {
        data: { sessions: [cxAgentLegSession, exSession] },
        _ringCX: { exBridgeHints: [] },
        _presence: { calls: [] },
      };

      expect(
        ActiveCallControl.prototype._listMatchingCxExBridgeTelephonySessionIds.call(
          control
        )
      ).toEqual(["s-cx-agent-leg"]);
    });

    test("hides a RingCX agent leg next to directory dial hint matches", () => {
      const control = {
        data: { sessions: [cxAgentLegSession, exSession] },
        _ringCX: {
          exBridgeHints: [
            { extensionId: "2651623027", name: "", mainNumber: "" },
          ],
        },
        _presence: {
          calls: [
            {
              telephonySessionId: "s-directory-dial",
              direction: "Outbound",
              to: { extensionId: "2651623027" },
            },
          ],
        },
      };

      expect(
        ActiveCallControl.prototype._listMatchingCxExBridgeTelephonySessionIds.call(
          control
        )
      ).toEqual(["s-cx-agent-leg", "s-directory-dial"]);
    });

    test("hides RingCX agent legs when RingCX is not injected", () => {
      const control = {
        data: { sessions: [cxAgentLegSession] },
        _presence: { calls: [] },
      };

      expect(
        ActiveCallControl.prototype._listMatchingCxExBridgeTelephonySessionIds.call(
          control
        )
      ).toEqual(["s-cx-agent-leg"]);
    });
  });

  test("does not reload a presence call represented by Webphone", async () => {
    const fetchData = jest.fn(async () => {});
    const control = {
      data: { sessions: [] },
      _presence: {
        calls: [{ telephonySessionId: "telephony-session" }],
      },
      _webphone: {
        sessions: [
          { partyData: { sessionId: "telephony-session" } },
        ],
      },
      fetchData,
    };

    await ActiveCallControl.prototype._recoverMissingPresenceCalls.call(
      control
    );

    expect(fetchData).not.toHaveBeenCalled();
  });

  test.each([
    ["startRecord", mockBaseStartRecord],
    ["stopRecord", mockBaseStopRecord],
  ])(
    "routes real telephony %s through the base service",
    async (method, base) => {
      const control = {
        hasTelephonySession: jest.fn(() => true),
      };

      await ActiveCallControl.prototype[method].call(
        control,
        "telephony-session"
      );

      expect(base).toHaveBeenCalledWith("telephony-session");
    }
  );

  test("reports successful telephony stop recording to Adapter", async () => {
    const control = createControl();
    control.stopRecord = jest.fn(async () => {});

    await expect(
      control.stopRecordForAdapter("telephony-session")
    ).resolves.toBe(true);
  });

  test.each([
    [
      Object.assign(new Error("disabled"), { response: { status: 403 } }),
      'Sorry, stopping recording is not supported for this call. Please contact your account administrator to enable "Allow mute in auto recording".',
    ],
    [
      new Error("failed"),
      "Sorry, we weren't able to stop recording the call. Try again later.",
    ],
  ])(
    "reports readable telephony stop-recording failures to Adapter",
    async (error, expectedMessage) => {
      const control = createControl();
      const danger = jest.fn();
      control._toast = { danger };
      control.stopRecord = jest.fn(async () => {
        await control.stopRecordErrorHandle(error);
      });

      await expect(
        control.stopRecordForAdapter("telephony-session")
      ).resolves.toBe(false);

      expect(danger).toHaveBeenCalledWith({ message: expectedMessage });
      expect(danger).not.toHaveBeenCalledWith({ message: "recordError" });
      expect(danger).not.toHaveBeenCalledWith({
        message: "stopRecordDisabled",
      });
    }
  );

  test.each([
    ["startRecord", "startRecord", mockBaseStartRecord],
    ["stopRecord", "stopRecordWithWebphone", mockBaseStopRecord],
  ])(
    "routes fallback %s through Webphone",
    async (method, webphoneMethod, base) => {
      const record = jest.fn(async () => {});
      const control = {
        hasTelephonySession: jest.fn(() => false),
        getWebphoneSessionId: jest.fn(() => "webphone-session"),
        setCallControlBusyTimestamp: jest.fn(),
        clearCallControlBusyTimestamp: jest.fn(),
        [webphoneMethod]: record,
        _webphone: { startRecord: record },
      };

      await ActiveCallControl.prototype[method].call(
        control,
        "telephony-session"
      );

      expect(record).toHaveBeenCalledWith("webphone-session");
      expect(base).not.toHaveBeenCalled();
    }
  );

  test("forwards calls without party data through Webphone", async () => {
    const forward = jest.fn(async () => true);
    const control = {
      getWebphoneSessionId: jest.fn(() => "webphone-session"),
      _webphone: {
        sessions: [{ id: "webphone-session", partyData: null }],
        forward,
      },
    };

    await ActiveCallControl.prototype.forward.call(
      control,
      "+16505550111",
      "telephony-session"
    );

    expect(forward).toHaveBeenCalledWith("webphone-session", "+16505550111");
  });

  test.each([
    ["12345", { extensionNumber: "12345" }],
    ["+16505550111", { phoneNumber: "+16505550111" }],
  ])(
    "forwards party calls with the legacy request body for %s",
    async (forwardNumber, requestBody) => {
      const post = jest.fn(async () => {});
      const setForwardFlag = jest.fn(async () => true);
      const control = {
        getWebphoneSessionId: jest.fn(() => "webphone-session"),
        setCallControlBusyTimestamp: jest.fn(),
        clearCallControlBusyTimestamp: jest.fn(),
        logger: { error: jest.fn() },
        _webphone: {
          sessions: [
            {
              id: "webphone-session",
              partyData: {
                sessionId: "telephony-session",
                partyId: "party-id",
              },
            },
          ],
        },
        _webphoneV2: { setForwardFlag },
        _brand: { brandConfig: { allowRegionSettings: true } },
        _regionSettings: { areaCode: "650", countryCode: "US" },
        _accountInfo: { maxExtensionNumberLength: 6 },
        _client: { service: { platform: () => ({ post }) } },
        _toast: { warning: jest.fn() },
      };

      await ActiveCallControl.prototype.forward.call(
        control,
        forwardNumber,
        "telephony-session"
      );

      expect(setForwardFlag).toHaveBeenCalledWith("webphone-session");
      expect(post).toHaveBeenCalledWith(
        "/restapi/v1.0/account/~/telephony/sessions/telephony-session/parties/party-id/forward",
        requestBody
      );
      expect(setForwardFlag.mock.invocationCallOrder[0]).toBeLessThan(
        post.mock.invocationCallOrder[0]
      );
    }
  );

  describe("calls picked up on this device after their ring was hidden", () => {
    function createPickupControl({
      mark,
      callStatus = "webphone-session-connected",
      cancelled = false,
      portManager = {},
    }) {
      const control = createControl();
      control.logger = { log: jest.fn() };
      control._portManager = portManager;
      control._webphone = {
        sessions: [
          { id: "wp-1", callStatus, partyData: { sessionId: "s-1" } },
          { id: "wp-2", callStatus, partyData: null },
        ],
      };
      control._preinsertCall = {
        preinsertStatusMap: mark ? { "s-1": mark } : {},
        isCancelledPreinsertSession: () => cancelled,
        removePreinsert: jest.fn(async () => {}),
      };
      return control;
    }

    test.each(["end", "ignore"])("clears the %s mark", (mark) => {
      const control = createPickupControl({ mark });

      control._restoreCallsPickedUpHere();

      expect(control._preinsertCall.removePreinsert).toHaveBeenCalledTimes(1);
      expect(control._preinsertCall.removePreinsert).toHaveBeenCalledWith(
        "s-1"
      );
    });

    test("keeps the end mark that hanging up sets on a connected call", () => {
      const control = createPickupControl({});
      control._restoreCallsPickedUpHere();

      control._preinsertCall.preinsertStatusMap = { "s-1": "end" };
      control._restoreCallsPickedUpHere();
      control._restoreCallsPickedUpHere();

      expect(control._preinsertCall.removePreinsert).not.toHaveBeenCalled();
    });

    test("keeps the end mark when a picked-up call is hung up", () => {
      const control = createPickupControl({ mark: "end" });
      control._restoreCallsPickedUpHere();
      control._preinsertCall.preinsertStatusMap = {};
      control._restoreCallsPickedUpHere();

      control._preinsertCall.preinsertStatusMap = { "s-1": "end" };
      control._restoreCallsPickedUpHere();

      expect(control._preinsertCall.removePreinsert).toHaveBeenCalledTimes(1);
    });

    test("clears the end mark when the same call is picked up again", () => {
      const control = createPickupControl({});
      control._restoreCallsPickedUpHere();
      control._webphone.sessions[0].id = "wp-3";
      control._preinsertCall.preinsertStatusMap = { "s-1": "end" };

      control._restoreCallsPickedUpHere();

      expect(control._preinsertCall.removePreinsert).toHaveBeenCalledTimes(1);
    });

    test.each([
      ["the call is still ringing", { mark: "ignore", callStatus: "webphone-session-connecting" }],
      ["the user cancelled the call", { mark: "end", cancelled: true }],
      ["the mark is for a conference merge", { mark: "bringInParty" }],
      ["the call is not marked", {}],
      ["running on a client port", { mark: "end", portManager: { shared: true, isServer: false } }],
    ])("changes nothing when %s", (_name, options) => {
      const control = createPickupControl(options);

      control._restoreCallsPickedUpHere();

      expect(control._preinsertCall.removePreinsert).not.toHaveBeenCalled();
    });
  });

  describe("queue calls loaded without a sessionId", () => {
    const EVENT = "/restapi/v1.0/account/1/extension/2/telephony/sessions";

    function createQueueCallControl(sessionData = {}) {
      const session = { id: "s-queue", data: { ...sessionData } };
      const control = createControl();
      control._rcCallControl = { sessions: [session] };
      return { control, session };
    }

    test("takes the sessionId from the event before publishing it", () => {
      const { control, session } = createQueueCallControl();
      let publishedId;
      mockBaseHandleSubscription.mockImplementationOnce(() => {
        publishedId = session.data.sessionId;
      });
      const message = {
        event: EVENT,
        body: { telephonySessionId: "s-queue", sessionId: "123" },
      };

      control._handleSubscription(message);

      expect(publishedId).toBe("123");
      expect(mockBaseHandleSubscription).toHaveBeenCalledWith(message);
    });

    test("leaves known ids, other calls and other events alone", () => {
      const known = createQueueCallControl({ sessionId: "known" });
      known.control._handleSubscription({
        event: EVENT,
        body: { telephonySessionId: "s-queue", sessionId: "123" },
      });
      expect(known.session.data.sessionId).toBe("known");

      const missing = createQueueCallControl();
      [
        undefined,
        { event: EVENT },
        { event: EVENT, body: { telephonySessionId: "s-other", sessionId: "1" } },
        {
          event: `${EVENT}/ring`,
          body: { telephonySessionId: "s-queue", sessionId: "1" },
        },
      ].forEach((message) => missing.control._handleSubscription(message));
      expect(missing.session.data.sessionId).toBeUndefined();
    });

    test("keeps a picked-up call listed when its server session has no sessionId", () => {
      const control = createControl();
      control._webphone = {
        cxOffhookTelephonySessionIds: [],
        sessions: [
          {
            id: "wp-1",
            callStatus: "webphone-session-connected",
            partyData: { sessionId: "s-queue", partyId: "p-4" },
          },
        ],
      };
      control._presence = { calls: [] };
      control._ringCX = undefined;
      control._numberValidate = { getPartyExtensionNumber: jest.fn() };
      normalizeToActiveCallControlSession.mockImplementationOnce((session) => ({
        ...session,
        telephonySessionId: session.id,
      }));
      const party = { status: { code: "Answered" } };
      control.data = {
        sessions: [
          { id: "s-queue", telephonySessionId: "s-queue", party },
          { id: "s-elsewhere", telephonySessionId: "s-elsewhere", party },
          { id: "s-3", telephonySessionId: "s-3", sessionId: "3", party },
        ],
      };

      expect(
        control.sessions.map(({ id, sessionId }) => [id, sessionId])
      ).toEqual([
        ["s-queue", "s-queue"],
        ["s-elsewhere", undefined],
        ["s-3", "3"],
      ]);
    });
  });

  describe("ringing call actions with the web phone", () => {
    function createRingingControl(webphoneSession = {}) {
      return {
        getWebphoneSessionId: jest.fn(() => "webphone-session"),
        getSession: jest.fn(() => ({ party: { id: "party-id" } })),
        setCallControlBusyTimestamp: jest.fn(),
        clearCallControlBusyTimestamp: jest.fn(),
        onCallIgnoreFunc: jest.fn(),
        _webphone: {
          sessions: [{ id: "webphone-session", ...webphoneSession }],
          reject: jest.fn(async () => {}),
          toVoiceMail: jest.fn(async () => {}),
        },
      };
    }

    test("sends a normal call to voicemail", async () => {
      const control = createRingingControl();

      await ActiveCallControl.prototype.reject.call(
        control,
        "telephony-session"
      );

      expect(control._webphone.toVoiceMail).toHaveBeenCalledWith(
        "webphone-session"
      );
      expect(control._webphone.reject).not.toHaveBeenCalled();
      expect(control.clearCallControlBusyTimestamp).toHaveBeenCalled();
    });

    test("ignores a queue call instead of sending it to voicemail", async () => {
      const control = createRingingControl({ callQueueName: "Sales - " });

      await ActiveCallControl.prototype.reject.call(
        control,
        "telephony-session"
      );

      expect(control._webphone.reject).toHaveBeenCalledWith(
        "webphone-session"
      );
      expect(control._webphone.toVoiceMail).not.toHaveBeenCalled();
      expect(control.clearCallControlBusyTimestamp).toHaveBeenCalled();
    });

    test("ignores a call on this device through the web phone", async () => {
      const control = createRingingControl();

      await ActiveCallControl.prototype.ignore.call(
        control,
        "telephony-session"
      );

      expect(control._webphone.reject).toHaveBeenCalledWith(
        "webphone-session"
      );
      expect(control._webphone.toVoiceMail).not.toHaveBeenCalled();
      expect(control.onCallIgnoreFunc).toHaveBeenCalledWith("party-id");
    });
  });
});
