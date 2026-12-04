// Scripted raw agent output, in the shape of Claude's stream-json lines.

const line = (value: object): string => JSON.stringify(value);
const init = (sessionId: string) => line({ type: "system", subtype: "init", session_id: sessionId });

export const finishedOutput = (sessionId = "agent-1"): string[] => [
  init(sessionId),
  line({ type: "result", subtype: "success", is_error: false, session_id: sessionId }),
];

export const cutOutput = (sessionId = "agent-1"): string[] => [init(sessionId)];

export const rateLimitEvent = (status: "allowed" | "rejected", rateLimitType: string, utilization: number): string =>
  line({
    type: "rate_limit_event",
    rate_limit_info: { status, rateLimitType: "five_hour", unifiedWindows: { [rateLimitType]: { utilization } } },
  });

export const usageLimitOutput = (sessionId = "agent-1"): string[] => [
  init(sessionId),
  rateLimitEvent("rejected", "five_hour", 1),
  line({ type: "result", subtype: "success", is_error: true, api_error: "usage_limit_reached", session_id: sessionId }),
];
