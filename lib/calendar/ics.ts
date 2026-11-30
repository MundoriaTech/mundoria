/**
 * Minimal iCalendar (RFC 5545) invites. Sent as an email attachment with
 * METHOD:REQUEST (add or update) or METHOD:CANCEL (remove). The same UID and
 * a higher SEQUENCE make calendars update the existing event, not add a new one.
 */
export type CalendarInvite = {
  attendeeEmail: string;
  attendeeName?: string | null;
  description: string;
  end: Date;
  location?: string | null;
  method: "REQUEST" | "CANCEL";
  organizerEmail: string;
  organizerName: string;
  start: Date;
  summary: string;
  uid: string;
  url?: string | null;
};

/** Increases over time, so each new send replaces the previous version. */
export function calendarSequence(now = Date.now()) {
  return Math.floor((now - Date.UTC(2026, 0, 1)) / 1000);
}

function stamp(date: Date) {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function escapeText(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** Lines over 75 octets are folded: CRLF then a space. */
function fold(line: string) {
  const out: string[] = [];
  let rest = line;
  while (Buffer.byteLength(rest, "utf8") > 75) {
    let cut = 74;
    while (Buffer.byteLength(rest.slice(0, cut), "utf8") > 74) cut -= 1;
    out.push(rest.slice(0, cut));
    rest = ` ${rest.slice(cut)}`;
  }
  out.push(rest);
  return out.join("\r\n");
}

export function buildIcs(invite: CalendarInvite, sequence = calendarSequence()) {
  const attendee = invite.attendeeName
    ? `ATTENDEE;CN=${escapeText(invite.attendeeName)};ROLE=REQ-PARTICIPANT;PARTSTAT=ACCEPTED;RSVP=FALSE:mailto:${invite.attendeeEmail}`
    : `ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=ACCEPTED;RSVP=FALSE:mailto:${invite.attendeeEmail}`;
  const lines = [
    "BEGIN:VCALENDAR",
    "PRODID:-//Mundoria//Bookings//EN",
    "VERSION:2.0",
    "CALSCALE:GREGORIAN",
    `METHOD:${invite.method}`,
    "BEGIN:VEVENT",
    `UID:${invite.uid}`,
    `SEQUENCE:${sequence}`,
    `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(invite.start)}`,
    `DTEND:${stamp(invite.end)}`,
    `SUMMARY:${escapeText(invite.summary)}`,
    `DESCRIPTION:${escapeText(invite.description)}`,
    ...(invite.location ? [`LOCATION:${escapeText(invite.location)}`] : []),
    ...(invite.url ? [`URL:${invite.url}`] : []),
    `ORGANIZER;CN=${escapeText(invite.organizerName)}:mailto:${invite.organizerEmail}`,
    attendee,
    `STATUS:${invite.method === "CANCEL" ? "CANCELLED" : "CONFIRMED"}`,
    "TRANSP:OPAQUE",
    ...(invite.method === "REQUEST"
      ? ["BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Reminder", "TRIGGER:-PT1H", "END:VALARM"]
      : []),
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return `${lines.map(fold).join("\r\n")}\r\n`;
}
