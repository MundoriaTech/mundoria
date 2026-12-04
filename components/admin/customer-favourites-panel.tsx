import Link from "next/link";

export type FavouriteCleanerRow = {
  cleanerId: string;
  fullName: string;
  since: string;
};

export function CustomerFavouritesPanel({
  favourites,
}: {
  favourites: FavouriteCleanerRow[];
}) {
  return (
    <section className="rounded-xl border bg-card p-4 sm:p-5">
      <h2 className="font-semibold">Favourite cleaners</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Cleaners this customer has marked as favourites
      </p>
      {favourites.length ? (
        <ul className="mt-4 divide-y text-sm">
          {favourites.map((row) => (
            <li className="flex items-center justify-between gap-3 py-2.5" key={row.cleanerId}>
              <Link
                className="font-medium text-[#524096] hover:underline"
                href={`/admin/cleaners/${row.cleanerId}`}
              >
                {row.fullName}
              </Link>
              <span className="text-xs text-muted-foreground">
                Since{" "}
                {new Date(row.since).toLocaleDateString("en-GB", {
                  day: "numeric",
                  month: "short",
                  timeZone: "Europe/London",
                  year: "numeric",
                })}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 text-sm text-muted-foreground">No favourites yet.</p>
      )}
    </section>
  );
}
