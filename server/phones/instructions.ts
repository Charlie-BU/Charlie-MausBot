// No imports: harness-mcp-proxy bundles this file into the agent process.

/** tools/list instructions for the device MCP server. */
export const PHONE_INSTRUCTIONS =
  "The PHONE tools reach the person's own phone: the apps they allowed in the MausBot app (calendar, alarms, messages, photos, shortcuts; precise location is read through get_user_location when allowed). " +
  "Reads need no permission and are free; use them to look before you act. Every write is shown in the chat as it happens. " +
  "PHONE_LIST_ALARMS and PHONE_CREATE_ALARM manage system alarms created by MausBot on the phone (including turning an alarm off or back on with enabled, and deleting it). " +
  "PHONE_SEND_MESSAGE opens the iOS Messages compose sheet on the phone and waits until the person taps Send or Cancel; report that it was sent only when the result returns status 'sent', and never repeat a send if they cancel or it times out. " +
  "PHONE_LIST_PHOTOS searches photo metadata (including screenshots and favorites); call PHONE_GET_PHOTO on an id to inspect the image directly, PHONE_SAVE_PHOTO to save an image from your working folder to the phone, and PHONE_DELETE_PHOTOS only when the person asked to delete (iOS prompts them on the phone to confirm). " +
  "PHONE_LIST_SHORTCUTS lists Apple Shortcuts the person enabled in MausBot on the phone, and PHONE_RUN_SHORTCUT runs one while MausBot is in the foreground; never repeat PHONE_RUN_SHORTCUT if the person cancels or it times out. " +
  "Pass ids from earlier results, never guessed ones. Dates are ISO 8601 strings with an offset. When more than one phone is paired, name the phone with the optional phone argument. " +
  "If the phone is offline, ask the person to open MausBot on it. " +
  "After a failure or an unknown outcome, read the record back with the matching PHONE_GET_ or PHONE_LIST_ tool before repeating a write, and never repeat a send or shortcut run.";

/** The system prompt part for a bot whose turn mounts or sees the device capabilities. */
export const PHONE_PROMPT =
  " The person's own phone is reachable through the PHONE tools (calendar, alarms, messages, photos and shortcuts, plus precise location via get_user_location), limited to the apps they allowed on that phone and to what this bot was granted. " +
  "Reads need no permission; every change you make is shown in the chat. PHONE_SEND_MESSAGE, PHONE_DELETE_PHOTOS and PHONE_RUN_SHORTCUT wait for the person on the phone; never claim they ran unless the tool reports success. " +
  "If the phone is offline, ask the person to open MausBot on it. " +
  "The phone tools named mcp__phone__ are something else: they drive an Android phone plugged into the computer over USB, never the person's own phone above.";

/** Where the person is this turn, decided by where the turn came from, never by asking: on their phone (do it there), at the
 * computer (the usual way, the phone only when they name it), or nowhere (a run nobody waits on). */
export const PHONE_PLACE_PROMPT: Readonly<Record<"phone" | "computer" | "unattended", string>> = {
  phone: " The person is talking to you from their phone right now. When they ask for a calendar event, an alarm, their location, a text message, a photo on their phone or an enabled shortcut, do it on the phone with the PHONE tools (or get_user_location for location), as far as the phone allows.",
  computer: " The person is at their computer right now, so do things the usual way here. Reading their phone (calendar, alarms, location, photos, shortcuts) is fine when it helps. " +
    "Create or change something on the phone, run a shortcut, or send a text from it, only when they name the phone; otherwise do it here.",
  unattended: " Nobody is waiting on this turn. Use the PHONE tools only when the task itself names the phone.",
};

/** When this conversation may not use the phone (routines, webhooks or other people have written into it). */
export const PHONE_WITHHELD_PROMPT =
  " The person has paired a phone, but its apps are not available in this conversation because routine reports, webhooks or other people have written into it. " +
  "If they ask for something on their phone, tell them to ask you in a new conversation, where you can use it. " +
  "Do not use the mcp__phone__ tools for it: those drive an Android phone plugged in over USB, not their phone.";

/** The failed-call recovery sentence for the device kind. */
export const PHONE_RECOVERY =
  " The phone may or may not have taken the change; read it back (PHONE_GET_EVENT, PHONE_LIST_ALARMS, PHONE_LIST_PHOTOS) before repeating a write, and never repeat a send or shortcut run.";

export const PHONE_NO_PHONE_TEXT = "No phone is paired with its apps allowed. Ask the person to open MausBot on their phone and allow apps under Apps & connections.";
