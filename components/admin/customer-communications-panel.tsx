import { BookingEmailLog, type EmailLogEntry } from "@/components/admin/booking-email-log";
import { ukDateTime } from "@/lib/admin/format";

export type NotificationRow = {
  body: string | null;
  createdAt: string;
  id: string;
  title: string | null;
  type: string | null;
};

export function CustomerCommunicationsPanel({
  emails,
  notifications,
}: {
  emails: EmailLogEntry[];
  notifications: NotificationRow[];
}) {
  return (
    <div className="space-y-4">
      <BookingEmailLog entries={emails} />
      <section className="rounded-xl border bg-card p-4 sm:p-5">
        <h2 className="font-semibold">Notifications</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          In-app and push notifications sent to this customer
        </p>
        {notifications.length ? (
          <ul className="mt-4 divide-y text-sm">
            {notifications.map((row) => (
              <li className="py-2.5" key={row.id}>
                <p className="font-medium">
                  {row.title || (row.type ? row.type.replaceAll("_", " ") : "Notification")}
                </p>
                {row.body ? (
                  <p className="mt-0.5 text-muted-foreground">{row.body}</p>
                ) : null}
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {ukDateTime(row.createdAt)}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-4 text-sm text-muted-foreground">No notifications recorded.</p>
        )}
      </section>
    </div>
  );
}
