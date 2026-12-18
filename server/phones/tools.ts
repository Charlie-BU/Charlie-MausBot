// The phone tools the `device` MCP server lists: flat inputs validated against their advertised schema.
import type { ValidateFunction } from "ajv";

import { PHONE_TOOL_NAMES, type PhonePlatform, type PhoneToolName } from "../../shared/phone-apps.ts";
import { compileToolSchema, schemaProblems } from "../mcp-schema-validator.ts";

const ID = { type: "string", minLength: 1, maxLength: 256, description: "An id from an earlier result." };
const TEXT = (maxLength: number, description?: string) => ({ type: "string", maxLength, ...(description ? { description } : {}) });
const DATE = (what: string) => TEXT(64, `${what}, ISO 8601 with offset, e.g. 2026-10-24T12:00:00+05:30.`);
const PHONE = TEXT(100, "Which phone, by name, when more than one is paired. Default: the one used most recently.");
const WEEKDAYS = {
  type: "array",
  maxItems: 7,
  uniqueItems: true,
  description: "Days of the week, e.g. [\"MO\", \"TU\", \"WE\", \"TH\", \"FR\"].",
  items: { type: "string", enum: ["MO", "TU", "WE", "TH", "FR", "SA", "SU"] },
};
const ALERTS = {
  type: "array",
  maxItems: 5,
  description: "Minutes before the event starts to alert (0 = at start time).",
  items: { type: "integer", minimum: 0, maximum: 40320 },
};
const RECURRENCE = {
  type: "object",
  description: "Repeat schedule for the event.",
  properties: {
    frequency: { type: "string", enum: ["daily", "weekly", "monthly", "yearly"] },
    interval: { type: "integer", minimum: 1, maximum: 99, description: "Repeat every N periods (default 1)." },
    daysOfWeek: WEEKDAYS,
    until: DATE("Repeat end"),
    count: { type: "integer", minimum: 1, maximum: 999, description: "Stop after N occurrences." },
  },
  required: ["frequency"],
  additionalProperties: false,
};
const SPAN = {
  type: "string",
  enum: ["this_event", "future_events"],
  description: "For a repeating event: change only this occurrence (default) or this and all future occurrences.",
};
const AVAILABILITY = {
  type: "string",
  enum: ["busy", "free", "tentative", "unavailable"],
  description: "How this event blocks time on the calendar.",
};

interface PhoneTool {
  name: PhoneToolName;
  description: string;
  inputSchema: { type: "object"; properties: Record<string, unknown>; required: string[]; additionalProperties: false };
}

const tool = (name: PhoneToolName, description: string, properties: Record<string, unknown>, required: string[] = []): PhoneTool =>
  ({ name, description, inputSchema: { type: "object", properties: { ...properties, phone: PHONE }, required, additionalProperties: false } });

const EVENT_WRITE_FIELDS = {
  title: TEXT(500, "Event title."),
  start: DATE("Start"),
  end: DATE("End"),
  allDay: { type: "boolean", description: "An all-day event." },
  calendarId: TEXT(256, "Writable calendar id from PHONE_LIST_CALENDARS; default calendar when omitted."),
  calendar: TEXT(200, "Target calendar title when calendarId is unknown."),
  location: TEXT(500, "Where it takes place (empty string clears on update)."),
  notes: TEXT(5000, "Notes (empty string clears on update)."),
  url: TEXT(1000, "Meeting or reference URL (empty string clears on update)."),
  availability: AVAILABILITY,
  alertMinutesBefore: ALERTS,
  recurrence: RECURRENCE,
};

const ALARM_TIME_FIELDS = {
  hour: { type: "integer", minimum: 0, maximum: 23, description: "Hour in 24-hour time (0-23)." },
  minute: { type: "integer", minimum: 0, maximum: 59, description: "Minute (0-59)." },
  title: TEXT(200, "Alarm label shown on the Lock Screen."),
  weekdays: WEEKDAYS,
  snoozeMinutes: { type: "integer", minimum: 0, maximum: 60, description: "Snooze length in minutes (0 disables snooze, default 9)." },
  enabled: { type: "boolean", description: "Whether the alarm is enabled." },
};

const tools: PhoneTool[] = [
  tool("PHONE_LIST_CALENDARS", "List all calendars on the phone with their ids, titles, sources and whether they are writable. Read only.", {}),
  tool("PHONE_LIST_EVENTS", "List calendar events on the phone between two times, optionally filtered by calendar or search text. Read only.", {
    from: DATE("Range start"),
    to: DATE("Range end"),
    calendarId: TEXT(256, "Calendar id from PHONE_LIST_CALENDARS."),
    calendar: TEXT(200, "Calendar title."),
    query: TEXT(200, "Match text in title, location or notes."),
    limit: { type: "integer", minimum: 1, maximum: 200, description: "Maximum events to return (default 100)." },
  }, ["from", "to"]),
  tool("PHONE_GET_EVENT", "Read one calendar event by id, including notes, alerts, repeat rule and read-only attendees. Read only.", {
    id: ID,
    occurrenceStart: DATE("Start of a specific occurrence for a repeating event"),
  }, ["id"]),
  tool("PHONE_FIND_FREE_TIME", "Find free gaps of at least the given length in the phone's calendar between two times. Read only.", {
    from: DATE("Range start"),
    to: DATE("Range end"),
    minutes: { type: "integer", minimum: 5, maximum: 1440, description: "Shortest gap wanted, in minutes." },
    calendarIds: { type: "array", maxItems: 20, description: "Calendar ids to check; omit for all calendars.", items: { type: "string", minLength: 1, maxLength: 256 } },
    ignoreAllDay: { type: "boolean", description: "Ignore all-day events when computing free time (default true)." },
  }, ["from", "to", "minutes"]),
  tool("PHONE_CREATE_EVENT", "Add an event to a writable calendar on the phone. Check conflicts with PHONE_LIST_EVENTS first.", EVENT_WRITE_FIELDS, ["title", "start", "end"]),
  tool("PHONE_UPDATE_EVENT", "Change an existing calendar event; only the fields given change.", {
    id: ID,
    occurrenceStart: DATE("Start of the occurrence to edit for a repeating event"),
    span: SPAN,
    ...EVENT_WRITE_FIELDS,
    clearRecurrence: { type: "boolean", description: "True to remove a repeating rule." },
  }, ["id"]),
  tool("PHONE_DELETE_EVENT", "Delete a calendar event by id.", {
    id: ID,
    occurrenceStart: DATE("Start of the occurrence to delete for a repeating event"),
    span: SPAN,
  }, ["id"]),
  tool("PHONE_LIST_ALARMS", "List MausBot alarms on the phone with their ids, times, repeat days and enabled or ringing state. Read only.", {
    onlyEnabled: { type: "boolean", description: "True to return only enabled alarms." },
  }),
  tool("PHONE_GET_ALARM", "Read one alarm on the phone by id. Read only.", { id: ID }, ["id"]),
  tool("PHONE_CREATE_ALARM", "Create a system alarm on the phone (one-time or repeating on weekdays).", ALARM_TIME_FIELDS, ["hour", "minute"]),
  tool("PHONE_UPDATE_ALARM", "Change an alarm's time, label, repeat days, snooze, or turn it on/off without deleting it.", {
    id: ID,
    ...ALARM_TIME_FIELDS,
    stopAlerting: { type: "boolean", description: "True to stop an alarm that is currently ringing or snoozing." },
  }, ["id"]),
  tool("PHONE_DELETE_ALARM", "Delete an alarm on the phone by id.", { id: ID }, ["id"]),
  tool("PHONE_SEND_MESSAGE", "Open the iOS Messages compose sheet on the phone and wait for the person to tap Send or Cancel. Pass phone numbers or iMessage emails in to or recipients; omit both if only a name is known so the person picks the contact in the sheet.", {
    to: TEXT(200, "Single recipient phone number or iMessage email."),
    recipients: {
      type: "array",
      minItems: 1,
      maxItems: 20,
      description: "Recipient phone numbers or iMessage emails.",
      items: { type: "string", minLength: 1, maxLength: 200 },
    },
    text: { type: "string", minLength: 1, maxLength: 4000, description: "Message body." },
  }, ["text"]),
];

/** Catalog in PHONE_TOOL_NAMES order. */
export const PHONE_TOOLS: ReadonlyArray<PhoneTool> = PHONE_TOOL_NAMES.map((name) => tools.find((t) => t.name === name)!);

let validators: Map<string, ValidateFunction> | undefined;

export function phoneToolCallProblem(name: unknown, args: unknown): string | null {
  validators ??= new Map(PHONE_TOOLS.map((entry) => [entry.name, compileToolSchema(entry.inputSchema as Record<string, unknown>, { allErrors: true })]));
  const validate = typeof name === "string" ? validators.get(name) : undefined;
  if (!validate) return `Unknown phone tool. Use one of ${PHONE_TOOL_NAMES.join(", ")}.`;
  if (!args || typeof args !== "object" || Array.isArray(args) || !validate(args)) {
    return `Tool arguments do not match the advertised input schema: ${schemaProblems(validate.errors).join("; ") || "use its required fields and types"}.`;
  }
  return null;
}

export interface PhoneToolResult {
  content: Array<{ type: "text"; text: string }>;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
}

export function phoneErrorResult(message: string, extra: Record<string, unknown> = {}): PhoneToolResult {
  return { content: [{ type: "text", text: message }], structuredContent: { error: message, ...extra }, isError: true };
}

export function phoneOkResult(result: unknown, phone: { name: string; platform: PhonePlatform }): PhoneToolResult {
  // The phone last, so no key in the phone's answer can relabel where it ran.
  const body = result && typeof result === "object" && !Array.isArray(result) ? { ...(result as object), phone } : { phone, result };
  return { content: [{ type: "text", text: JSON.stringify(body) }], structuredContent: body as Record<string, unknown> };
}
