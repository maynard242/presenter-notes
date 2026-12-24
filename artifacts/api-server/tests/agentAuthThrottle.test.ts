import { afterEach, describe, expect, it } from "vitest";
import {
  AGENT_AUTH_THROTTLE,
  agentAuthThrottleSize,
  clearFailedAgentAuth,
  failedAgentAuthRetryAfter,
  recordFailedAgentAuth,
  resetAgentAuthThrottle,
  setAgentAuthThrottleClock,
} from "../src/lib/agentAuthThrottle";

afterEach(() => {
  resetAgentAuthThrottle();
});

describe("failed agent authentication throttle", () => {
  it("locks a client after a burst of failures and recovers after the window", () => {
    let current = 1_000_000;
    setAgentAuthThrottleClock(() => current);
    const client = "203.0.113.10";

    for (let i = 0; i < AGENT_AUTH_THROTTLE.maxFailures; i += 1) {
      expect(failedAgentAuthRetryAfter(client)).toBeNull();
      recordFailedAgentAuth(client);
    }

    expect(failedAgentAuthRetryAfter(client)).toBe(60);

    current += AGENT_AUTH_THROTTLE.windowMs;
    expect(failedAgentAuthRetryAfter(client)).toBeNull();
    recordFailedAgentAuth(client);
    expect(failedAgentAuthRetryAfter(client)).toBeNull();
  });

  it("clears the failure budget after a successful authentication", () => {
    const client = "203.0.113.11";
    for (let i = 0; i < AGENT_AUTH_THROTTLE.maxFailures; i += 1) recordFailedAgentAuth(client);
    expect(failedAgentAuthRetryAfter(client)).toBeGreaterThan(0);
    clearFailedAgentAuth(client);
    expect(failedAgentAuthRetryAfter(client)).toBeNull();
  });

  it("caps tracked clients so the in-memory map cannot grow without bound", () => {
    for (let i = 0; i < AGENT_AUTH_THROTTLE.maxClients + 25; i += 1) {
      recordFailedAgentAuth(`client-${i}`);
    }
    expect(agentAuthThrottleSize()).toBe(AGENT_AUTH_THROTTLE.maxClients);
  });
});
