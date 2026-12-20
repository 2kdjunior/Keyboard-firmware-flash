// The 2.10 tools on the page, each in its own module: "What fired and why"
// with the session scorecard (eventlog.mjs, Test keys page), "Tournament mode
// in this profile" (tournprofile.mjs, Game keys page), the USB link card
// (usblink.mjs) and the Windows check (wincheck.mjs, Windows program only;
// both on the Keyboard page). Each finds its place on the page itself and
// works like the 2.08 modules (connect() on a new keyboard, refresh()).
import { createEventLog } from "./eventlog.mjs";
import { createTournProfile } from "./tournprofile.mjs";
import { createUsbLink } from "./usblink.mjs";
import { createWinCheck } from "./wincheck.mjs";

export function createTools210(ctx) {
  return [createEventLog(ctx), createTournProfile(ctx), createUsbLink(ctx), createWinCheck(ctx)];
}
