import { ukDateTime } from "@/lib/admin/format";
import { createAdminClient } from "@/lib/supabase/admin";

type PhotoRow = {
  area_label: string | null;
  created_at: string;
  id: string;
  photo_url: string;
};

type OverrideRow = {
  created_at: string;
  event_type: string;
  id: string;
  reason: string | null;
  reviewed_at: string | null;
  status: string;
};

type LocationEvent = {
  created_at: string;
  distance_meters: number | null;
  event_type: string;
  id: string;
  is_verified: boolean | null;
};

async function signedPhotoUrls(paths: string[]) {
  if (!paths.length) return new Map<string, string>();
  const admin = createAdminClient();
  const entries = await Promise.all(
    paths.map(async (path) => {
      const { data } = await admin.storage
        .from("booking-photos")
        .createSignedUrl(path, 60 * 30);
      return [path, data?.signedUrl ?? null] as const;
    }),
  );
  return new Map(
    entries.filter((entry): entry is readonly [string, string] => Boolean(entry[1])),
  );
}

export async function BookingEvidenceSection({
  bookingId,
  checkin,
  checkout,
}: {
  bookingId: string;
  checkin: {
    arrivedAt: string | null;
    overrideRequested: boolean;
    verified: boolean | null;
  };
  checkout: {
    actualEnd: string | null;
    overrideRequested: boolean;
  };
}) {
  const admin = createAdminClient();
  const [{ data: photos }, { data: overrides }, { data: events }] =
    await Promise.all([
      admin
        .from("booking_photos")
        .select("id,photo_url,area_label,created_at")
        .eq("booking_id", bookingId)
        .order("created_at", { ascending: false }),
      admin
        .from("location_override_requests")
        .select("id,event_type,status,reason,created_at,reviewed_at")
        .eq("booking_id", bookingId)
        .order("created_at", { ascending: false }),
      admin
        .from("booking_location_events")
        .select("id,event_type,distance_meters,is_verified,created_at")
        .eq("booking_id", bookingId)
        .order("created_at", { ascending: false })
        .limit(20),
    ]);

  const photoRows = (photos ?? []) as PhotoRow[];
  const signed = await signedPhotoUrls(photoRows.map((row) => row.photo_url));
  const overrideRows = (overrides ?? []) as OverrideRow[];
  const eventRows = (events ?? []) as LocationEvent[];

  const hasAnything =
    photoRows.length ||
    overrideRows.length ||
    eventRows.length ||
    checkin.arrivedAt ||
    checkout.actualEnd ||
    checkin.overrideRequested ||
    checkout.overrideRequested;

  if (!hasAnything) return null;

  return (
    <section className="rounded-xl border bg-card p-4 sm:p-5">
      <h2 className="font-semibold">Evidence</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Check-in and check-out, location overrides, and completion photos
      </p>

      <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Arrival
          </dt>
          <dd className="mt-0.5">
            {checkin.arrivedAt
              ? `${ukDateTime(checkin.arrivedAt)}${checkin.verified ? " · verified" : ""}`
              : checkin.overrideRequested
                ? "Override requested"
                : "—"}
          </dd>
        </div>
        <div>
          <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Finish
          </dt>
          <dd className="mt-0.5">
            {checkout.actualEnd
              ? ukDateTime(checkout.actualEnd)
              : checkout.overrideRequested
                ? "Override requested"
                : "—"}
          </dd>
        </div>
      </dl>

      {overrideRows.length ? (
        <div className="mt-4 space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Location overrides
          </p>
          {overrideRows.map((row) => (
            <p className="rounded-lg border border-dashed px-3 py-2 text-sm" key={row.id}>
              <span className="font-medium capitalize">{row.event_type}</span>
              {" · "}
              {row.status}
              {" · "}
              {ukDateTime(row.created_at)}
              {row.reason ? ` — ${row.reason}` : ""}
            </p>
          ))}
        </div>
      ) : null}

      {eventRows.length ? (
        <div className="mt-4 space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Location events
          </p>
          {eventRows.map((row) => (
            <p className="text-sm text-muted-foreground" key={row.id}>
              <span className="font-medium capitalize text-foreground">
                {row.event_type}
              </span>
              {" · "}
              {ukDateTime(row.created_at)}
              {row.distance_meters != null
                ? ` · ${Math.round(Number(row.distance_meters))}m`
                : ""}
              {row.is_verified === false ? " · outside geofence" : ""}
              {row.is_verified === true ? " · inside geofence" : ""}
            </p>
          ))}
        </div>
      ) : null}

      {photoRows.length ? (
        <div className="mt-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Photos
          </p>
          <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {photoRows.map((row) => {
              const url = signed.get(row.photo_url);
              return (
                <figure className="overflow-hidden rounded-lg border bg-muted/30" key={row.id}>
                  {url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      alt={row.area_label || "Booking photo"}
                      className="aspect-[4/3] w-full object-cover"
                      src={url}
                    />
                  ) : (
                    <div className="flex aspect-[4/3] items-center justify-center text-xs text-muted-foreground">
                      Photo unavailable
                    </div>
                  )}
                  <figcaption className="px-2 py-1.5 text-xs text-muted-foreground">
                    {row.area_label || "Photo"} · {ukDateTime(row.created_at)}
                  </figcaption>
                </figure>
              );
            })}
          </div>
        </div>
      ) : null}
    </section>
  );
}
