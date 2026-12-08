// RingCX break timer: `CxWorkingState.maxBreakTime` follows the server's
// max break / max lunch time for the current agent state, like Agent One.

jest.mock('../../src/ringcx/services/CxAgentSession', () => ({
  CxAgentSession: class {},
}));
jest.mock('../../src/ringcx/services/CxAuth', () => ({ CxAuth: class {} }));
jest.mock('../../src/ringcx/services/CxCallDisposition', () => ({
  CxCallDisposition: class {},
}));
jest.mock('../../src/ringcx/services/CxCallMonitor', () => ({
  CxCallMonitor: class {},
}));
jest.mock('../../src/ringcx/services/CxClient', () => ({ CxClient: class {} }));
jest.mock('../../src/ringcx/services/CxPresence', () => ({
  CxPresence: class {},
}));
jest.mock('../../src/ringcx/services/CxSubscription', () => ({
  CxSubscription: class {},
}));

const { storeKey } = require('reactant-module');
const {
  CxWorkingState,
} = require('../../src/ringcx/services/CxWorkingState/CxWorkingState');

const MINUTE = 60 * 1000;

/**
 * Build a working state with a fake store, so `@computed` memoizes as it does
 * in the app: deps are only re-read when the store state changes.
 */
function createWorkingState(settings = {}) {
  let storeState = {};
  const workingState = Object.create(CxWorkingState.prototype);
  Object.assign(workingState, {
    cxAuth: {
      agentSettings: { maxBreakTime: '15', maxLunchTime: '45', ...settings },
    },
    agentState: { agentState: 'AVAILABLE', agentAuxState: 'Available' },
    isPendingDisposition: false,
    [storeKey]: { getState: () => storeState },
  });
  const setAgentState = (agentState, agentAuxState = '') => {
    workingState.agentState = { agentState, agentAuxState };
    storeState = {};
  };
  return { workingState, setAgentState };
}

describe('CxWorkingState.maxBreakTime', () => {
  test('follows the agent state after it was read in another state', () => {
    const { workingState, setAgentState } = createWorkingState();
    expect(workingState.maxBreakTime).toBe(0);

    setAgentState('LUNCH', 'Lunch');
    expect(workingState.maxBreakTime).toBe(45 * MINUTE);

    setAgentState('ON-BREAK', 'Coffee');
    expect(workingState.maxBreakTime).toBe(15 * MINUTE);

    setAgentState('AWAY', 'Away');
    expect(workingState.maxBreakTime).toBe(15 * MINUTE);

    setAgentState('AVAILABLE', 'Available');
    expect(workingState.maxBreakTime).toBe(0);
  });

  test.each([
    ['-1'],
    ['0'],
    [''],
    [undefined],
  ])('has no limit when the max lunch time is %p', (maxLunchTime) => {
    const { workingState, setAgentState } = createWorkingState({
      maxLunchTime,
    });
    setAgentState('LUNCH', 'Lunch');
    expect(workingState.maxBreakTime).toBe(0);
  });

  test('has no limit without agent settings', () => {
    const { workingState, setAgentState } = createWorkingState();
    workingState.cxAuth = {};
    setAgentState('ON-BREAK', 'Coffee');
    expect(workingState.maxBreakTime).toBe(0);
  });
});
