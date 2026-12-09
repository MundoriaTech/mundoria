"use client";

import { BookingEmailLog, type EmailLogEntry } from "@/components/admin/booking-email-log";
import { ListPager, usePagedList } from "@/components/admin/list-pager";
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
  who = "customer",
}: {
  emails: EmailLogEntry[];
  notifications: NotificationRow[];
  who?: "customer" | "cleaner";
}) {
  const paged = usePagedList(notifications, 10);
  return (
    <div className="space-y-4">
      <BookingEmailLog
        description={`Email, SMS and push sent to this ${who}, and whether delivery succeeded.`}
        entries={emails}
      />
      <section className="rounded-xl border bg-card p-4 sm:p-5">
        <h2 className="font-semibold">Notifications</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          In-app notification history for this {who}
        </p>
        {notifications.length ? (
          <ul className="mt-4 divide-y text-sm">
            {paged.rows.map((row) => (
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
        <ListPager {...paged} />
      </section>
    </div>
  );
}
