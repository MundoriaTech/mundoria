"use client";

import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";

import { floatingListPosition } from "@/lib/ui/viewport";
import { FormField } from "@/components/auth/form-field";
import { ActionError } from "@/components/shared/action-error";
import { useFeedback } from "@/components/shared/feedback-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RoundCheckbox } from "@/components/ui/round-checkbox";
import {
  type GeoapifyFeature,
  type GeoapifyAutocompleteResponse,
  type GeoapifyParsedQuery,
  getGeoapifyApiKey,
} from "@/lib/maps/geoapify";
import {
  ADDRESS_NEEDS_STREET_MESSAGE,
  addressHasStreet,
  composeStreetLine,
} from "@/lib/customer/address-completeness";
import { createBrowserClient } from "@/lib/supabase/client";
import type { Address } from "@/types/customer";

export interface AddressFormValues {
  address_line_1: string;
  address_line_2: string;
  city: string;
  is_default: boolean;
  label: string;
  latitude: number | null;
  longitude: number | null;
  num_bathrooms: number;
  num_bedrooms: number;
  num_other_rooms: number;
  postcode: string;
  property_type: "house" | "flat" | "office" | "other";
  special_requirements: string;
}

const emptyAddress: AddressFormValues = {
  address_line_1: "",
  address_line_2: "",
  city: "",
  is_default: false,
  label: "Home",
  latitude: null,
  longitude: null,
  num_bathrooms: 1,
  num_bedrooms: 1,
  num_other_rooms: 0,
  postcode: "",
  property_type: "flat",
  special_requirements: "",
};

export function AddressManager({
  initialAddresses,
  userId,
}: {
  initialAddresses: Address[];
  userId: string;
}) {
  const { toast, error: showError, success } = useFeedback();
  const router = useRouter();
  const removing = useRef(new Set<string>());
  const [addresses, setAddresses] = useState(initialAddresses);
  const [editing, setEditing] = useState<Address | null>(null);
  const [showForm, setShowForm] = useState(false);

  function handleSaved(address: Address) {
    const wasEdit = Boolean(editing);
    setAddresses((current) => {
      const next = address.is_default
        ? current.map((item) => ({ ...item, is_default: false }))
        : current;
      const exists = next.some((item) => item.id === address.id);
      return exists
        ? next.map((item) => (item.id === address.id ? address : item))
        : [address, ...next];
    });
    setEditing(null);
    setShowForm(false);
    success({
      kind: wasEdit ? "updated" : "saved",
      title: wasEdit ? "Address updated" : "Address saved",
      note: wasEdit
        ? "Your booking details will use the latest version."
        : "Ready whenever you book your next clean.",
    });
  }

  async function removeAddress(address: Address) {
    if (removing.current.has(address.id)) return;
    removing.current.add(address.id);
    const index = addresses.findIndex((item) => item.id === address.id);
    const restoreList = () => setAddresses((current) => {
      if (current.some((item) => item.id === address.id)) return current;
      const next = [...current];
      next.splice(Math.max(0, index), 0, address);
      return next;
    });
    setAddresses((current) => current.filter((item) => item.id !== address.id));
    const archivedAt = new Date().toISOString();
    try {
      const { data, error } = await createBrowserClient().from("addresses")
        .update({ archived_at: archivedAt }).eq("id", address.id).eq("customer_id", userId)
        .is("archived_at", null).select("id").maybeSingle();
      if (error || !data) throw error ?? new Error("This address has already changed. Refresh and try again.");
      toast({ title: "Address removed", note: "Your existing bookings keep this address.", onUndo: async () => {
        const { data: restored, error: undoError } = await createBrowserClient().from("addresses")
          .update({ archived_at: null }).eq("id", address.id).eq("customer_id", userId)
          .eq("archived_at", archivedAt).select("*").maybeSingle();
        if (undoError || !restored) throw undoError ?? new Error("Address changed since removal.");
        setAddresses((current) => current.some((item) => item.id === address.id) ? current : [...current, restored as Address]);
        router.refresh();
      } });
    } catch (error) {
      restoreList();
      showError({ title: "Couldn’t remove this address", description: error instanceof Error ? error.message : "Please try again." });
    } finally {
      removing.current.delete(address.id);
    }
  }

  return (
    <div className="space-y-5 pb-4">
      <div className="flex flex-col gap-4 rounded-[18px] bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
        <p className="m-0 max-w-md text-sm leading-6 text-[#5F5F66]">
          Keep a home, office or family address ready for the next booking.
        </p>
        <button
          className="inline-flex h-11 shrink-0 items-center justify-center rounded-full bg-[#524096] px-5 text-sm font-semibold text-white transition hover:bg-[#43357f]"
          onClick={() => {
            setEditing(null);
            setShowForm(true);
          }}
          type="button"
        >
          <Plus className="mr-2 h-4 w-4" />
          Add address
        </button>
      </div>

      {showForm || editing ? (
        <div className="rounded-[1.75rem] border border-[#e6e0f2] bg-white p-5 shadow-[0_16px_40px_rgba(28,19,59,0.06)] sm:p-6">
          <div className="mb-5 flex items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-[#8a6533]">
                {editing ? "Edit" : "New"}
              </p>
              <h2 className="mt-1 text-xl font-semibold tracking-[-0.03em] text-[#1c133b]">
                {editing ? (editing.label ?? "Address") : "Add a place"}
              </h2>
            </div>
            <button
              aria-label="Close address form"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full text-[#5c5670] transition hover:bg-[#f7f3ff] hover:text-[#1c133b]"
              onClick={() => {
                setEditing(null);
                setShowForm(false);
              }}
              type="button"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <AddressForm
            address={editing}
            onSaved={handleSaved}
            userId={userId}
          />
        </div>
      ) : null}

      {addresses.length ? (
        <div className="grid gap-4 md:grid-cols-2">
          {addresses.map((address) => (
            <article
              className="flex flex-col overflow-hidden rounded-[1.75rem] border border-[#e6e0f2] bg-white shadow-[0_16px_40px_rgba(28,19,59,0.06)]"
              key={address.id}
            >
              <div className="flex items-start justify-between gap-3 px-5 pt-5 sm:px-6">
                <div className="min-w-0">
                  <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-[#8a6533]">
                    {address.is_default ? "Default" : "Saved place"}
                  </p>
                  <h2 className="mt-1 text-xl font-semibold tracking-[-0.03em] text-[#1c133b]">
                    {address.label ?? "Address"}
                  </h2>
                  <p className="mt-1 text-sm leading-6 text-[#5c5670]">
                    {address.address_line_1}
                    {address.address_line_2 ? `, ${address.address_line_2}` : ""}
                    <br />
                    {address.city}, {address.postcode}
                  </p>
                </div>
                <div className="flex shrink-0">
                  <button
                    aria-label="Edit address"
                    className="inline-flex h-9 w-9 items-center justify-center rounded-full text-[#312c79] transition hover:bg-[#f7f3ff]"
                    onClick={() => {
                      setEditing(address);
                      setShowForm(false);
                    }}
                    type="button"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    aria-label="Delete address"
                    className="inline-flex h-9 w-9 items-center justify-center rounded-full text-[#9a3412] transition hover:bg-[#fff4ee]"
                    onClick={() => void removeAddress(address)}
                    type="button"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <dl className="mt-5 grid grid-cols-3 gap-px border-t border-[#efe6ff] bg-[#efe6ff]">
                <AddressFact label="Type" value={propertyLabel(address.property_type)} />
                <AddressFact label="Beds" value={String(address.num_bedrooms ?? 0)} />
                <AddressFact label="Baths" value={String(address.num_bathrooms ?? 0)} />
              </dl>
              {(address.num_other_rooms ?? 0) > 0 || address.special_requirements ? (
                <p className="px-5 py-4 text-sm leading-6 text-[#5c5670] sm:px-6">
                  {(address.num_other_rooms ?? 0) > 0
                    ? `${address.num_other_rooms} other room${address.num_other_rooms === 1 ? "" : "s"}.`
                    : ""}
                  {address.special_requirements
                    ? `${(address.num_other_rooms ?? 0) > 0 ? " " : ""}${address.special_requirements}`
                    : ""}
                </p>
              ) : null}
            </article>
          ))}
        </div>
      ) : (
        <div className="rounded-[1.75rem] bg-[#f3efe6] px-6 py-12 text-center shadow-[0_12px_28px_rgba(28,19,59,0.05)]">
          <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-[#8a6533]">
            Places
          </p>
          <h2 className="mt-2 text-xl font-semibold tracking-[-0.03em] text-[#1c133b]">
            No saved addresses
          </h2>
          <p className="mx-auto mt-2 max-w-sm text-sm font-light leading-6 text-[#3d3a48]">
            Add a home or office and it will be ready the next time you book.
          </p>
        </div>
      )}
    </div>
  );
}

function AddressFact({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-white px-4 py-3.5 sm:px-5">
      <dt className="text-[10px] font-medium uppercase tracking-[0.16em] text-[#823fb2]">
        {label}
      </dt>
      <dd className="mt-1 text-sm font-semibold tracking-tight text-[#1c133b]">
        {value}
      </dd>
    </div>
  );
}

function propertyLabel(type: Address["property_type"]) {
  if (type === "house") return "House";
  if (type === "flat") return "Flat";
  if (type === "office") return "Office";
  if (type === "other") return "Other";
  return "Property";
}

function addressFormValuesFromAddress(
  address: Address,
  localOnly: boolean,
): AddressFormValues {
  const searchLine = [address.address_line_1, address.city, address.postcode]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(", ");
  return {
    address_line_1: searchLine || address.address_line_1,
    address_line_2: address.address_line_2 ?? "",
    city: address.city,
    is_default: address.is_default,
    label: localOnly ? "" : (address.label ?? "Home"),
    latitude: address.latitude,
    longitude: address.longitude,
    num_bathrooms: address.num_bathrooms ?? 1,
    num_bedrooms: address.num_bedrooms ?? 1,
    num_other_rooms: address.num_other_rooms ?? 0,
    postcode: address.postcode,
    property_type: address.property_type ?? "flat",
    special_requirements: address.special_requirements ?? "",
  };
}

export function AddressForm({
  address,
  bare = false,
  compact = false,
  localOnly = false,
  onClearSelection,
  onSaved,
}: {
  address?: Address | null;
  /** Address field only, for the named-cleaner arrival screen. */
  bare?: boolean;
  compact?: boolean;
  /** Collect address in-memory (no sign-in / API). Used in guest booking. */
  localOnly?: boolean;
  /** Fired when the user edits the search field away from a loaded saved address. */
  onClearSelection?: () => void;
  onSaved: (address: Address) => void;
  /** @deprecated Ownership comes from the authenticated session via /api/addresses */
  userId?: string;
}) {
  const [values, setValues] = useState<AddressFormValues>(() =>
    address
      ? addressFormValuesFromAddress(address, localOnly)
      : localOnly
        ? { ...emptyAddress, label: "" }
        : emptyAddress,
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // UK address search often returns only a postcode or a street. Then we
  // ask for the house/flat number and street so the cleaner can find it.
  // `auto`: the customer typed the number, so we use it without asking.
  const [detail, setDetail] = useState({
    auto: false,
    house: "",
    needed: false,
    street: "",
  });
  const loadedAddressId = address?.id ?? null;
  const syncedAddressIdRef = useRef<string | null>(address?.id ?? null);
  const mapsKey = getGeoapifyApiKey();

  useEffect(() => {
    const nextId = address?.id ?? null;
    if (!address || nextId === syncedAddressIdRef.current) return;
    syncedAddressIdRef.current = nextId;
    setValues(addressFormValuesFromAddress(address, localOnly));
    setError(null);
  }, [address, localOnly]);

  function update<K extends keyof AddressFormValues>(
    key: K,
    value: AddressFormValues[K],
  ) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  function applySelectedPlace(place: GeoapifyFeature, typed?: GeoapifyParsedQuery | null) {
    const properties = place.properties;
    setDetail(houseDetailFor(place, typed));

    setValues((current) => ({
      ...current,
      address_line_1:
        properties.formatted ||
        properties.address_line1 ||
        properties.street ||
        current.address_line_1,
      address_line_2: properties.address_line2 || current.address_line_2,
      city: properties.city || properties.address_line2 || current.city,
      latitude: properties.lat ?? null,
      longitude: properties.lon ?? null,
      postcode: properties.postcode ?? current.postcode,
    }));
  }

  /** Line 1/2 to save, with the house number and street when we asked. */
  function finalLines(current: AddressFormValues) {
    if (!detail.needed) {
      return {
        line1: current.address_line_1.trim(),
        line2: current.address_line_2.trim() || null,
      };
    }
    return {
      line1: [
        composeStreetLine(detail.house, detail.street),
        current.city.trim(),
        current.postcode.trim().toUpperCase(),
      ]
        .filter(Boolean)
        .join(", "),
      line2: null,
    };
  }

  function missingDetail() {
    if (!detail.needed) return null;
    if (!detail.house.trim()) return "Add your house or flat number (or house name).";
    if (detail.street.trim().length < 2) return "Add your street name.";
    return null;
  }

  function saveGuestAddress(current: AddressFormValues) {
    const { line1, line2 } = finalLines(current);
    const now = new Date().toISOString();
    onSaved({
      address_line_1: line1,
      address_line_2: line2,
      city: current.city.trim(),
      created_at: now,
      customer_id: "",
      id: `guest-${crypto.randomUUID()}`,
      is_default: false,
      label: current.label.trim() || null,
      latitude: current.latitude,
      longitude: current.longitude,
      num_bathrooms: current.num_bathrooms,
      num_bedrooms: current.num_bedrooms,
      num_other_rooms: current.num_other_rooms,
      postcode: current.postcode.trim().toUpperCase(),
      property_type: current.property_type,
      special_requirements: current.special_requirements.trim() || null,
      updated_at: now,
    });
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    if (!values.address_line_1.trim()) {
      setError("Start typing and pick an address from the suggestions.");
      return;
    }

    if (!values.city.trim() || !values.postcode.trim()) {
      setError("Pick an address from the suggestions so we can fill city and postcode.");
      return;
    }

    const missing = missingDetail();
    if (missing) {
      setError(missing);
      return;
    }
    const lines = finalLines(values);
    if (
      !addressHasStreet({
        address_line_1: lines.line1,
        city: values.city,
        postcode: values.postcode,
      })
    ) {
      setError(ADDRESS_NEEDS_STREET_MESSAGE);
      return;
    }

    if (localOnly) {
      saveGuestAddress(values);
      return;
    }

    setSaving(true);

    const payload = {
      address_line_1: lines.line1,
      address_line_2: lines.line2,
      city: values.city.trim(),
      id: address?.id,
      is_default: values.is_default,
      label: values.label.trim() || null,
      latitude: values.latitude,
      longitude: values.longitude,
      num_bathrooms: values.num_bathrooms,
      num_bedrooms: values.num_bedrooms,
      num_other_rooms: values.num_other_rooms,
      postcode: values.postcode.trim().toUpperCase(),
      property_type: values.property_type,
      special_requirements: values.special_requirements.trim() || null,
    };

    try {
      const response = await fetch("/api/addresses", {
        body: JSON.stringify(payload),
        headers: { "Content-Type": "application/json" },
        method: address ? "PATCH" : "POST",
      });
      const result = (await response.json()) as {
        address?: Address;
        error?: string;
      };

      setSaving(false);

      if (!response.ok || !result.address) {
        setError(result.error ?? "Could not save address.");
        return;
      }

      onSaved(result.address);
    } catch {
      setSaving(false);
      setError("Could not save address. Check your connection and try again.");
    }
  }

  const addressFieldId = useId();
  const addressLabel = compact
    ? "Search address"
    : "Enter your address here";
  const showAccountExtras = !compact && !localOnly;

  return (
    <form className="space-y-4" onSubmit={submit}>
      {error ? (
        <ActionError message={error} title={localOnly ? "Check your address" : "Couldn’t save this address"} />
      ) : null}

      {/* Asked first: a guest's address is saved as soon as they pick it. */}
      {!bare ? (
        <PropertyTypeField
          onChange={(type) => update("property_type", type)}
          value={values.property_type}
        />
      ) : null}
      <div className="space-y-2">
        {mapsKey ? (
          <AddressAutocompleteInput
            apiKey={mapsKey}
            id={addressFieldId}
            label={addressLabel}
            onPlaceSelected={(place, typed) => {
              if (loadedAddressId && onClearSelection) {
                syncedAddressIdRef.current = null;
                onClearSelection();
              }
              applySelectedPlace(place, typed);
              if (localOnly && compact) {
                const properties = place.properties;
                const city =
                  properties.city || properties.address_line2 || values.city;
                const postcode = properties.postcode ?? values.postcode;
                if (!city.trim() || !postcode.trim()) {
                  setError(
                    "Pick a suggestion that includes city and postcode.",
                  );
                  return;
                }
                setError(null);
                const house = houseDetailFor(place, typed);
                // No house number anywhere: wait for the customer to add it
                // ("Use this address" below).
                if (house.needed && !house.auto) return;
                const now = new Date().toISOString();
                onSaved({
                  address_line_1: house.auto
                    ? [
                        composeStreetLine(house.house, house.street),
                        city.trim(),
                        postcode.trim().toUpperCase(),
                      ].join(", ")
                    : (
                        properties.formatted ||
                        properties.address_line1 ||
                        properties.street ||
                        values.address_line_1
                      ).trim(),
                  address_line_2: house.auto ? null : properties.address_line2 || null,
                  city: city.trim(),
                  created_at: now,
                  customer_id: "",
                  id: `guest-${crypto.randomUUID()}`,
                  is_default: false,
                  label: values.label.trim() || null,
                  latitude: properties.lat ?? null,
                  longitude: properties.lon ?? null,
                  num_bathrooms: values.num_bathrooms,
                  num_bedrooms: values.num_bedrooms,
                  num_other_rooms: values.num_other_rooms,
                  postcode: postcode.trim().toUpperCase(),
                  property_type: values.property_type,
                  special_requirements:
                    values.special_requirements.trim() || null,
                  updated_at: now,
                });
              }
            }}
            value={values.address_line_1}
            onQueryChange={(next) => {
              update("address_line_1", next);
              setError(null);
              setDetail({ auto: false, house: "", needed: false, street: "" });
              if (loadedAddressId && onClearSelection) {
                syncedAddressIdRef.current = null;
                onClearSelection();
              }
            }}
          />
        ) : (
          <>
            <FormField htmlFor={addressFieldId} label={addressLabel} plain>
              <Input
                id={addressFieldId}
                onChange={(event) => {
                  update("address_line_1", event.target.value);
                  if (loadedAddressId && onClearSelection) {
                    syncedAddressIdRef.current = null;
                    onClearSelection();
                  }
                }}
                placeholder=" "
                required
                value={values.address_line_1}
              />
            </FormField>
            {!bare ? (
              <p className="text-xs text-amber-700">
                Address search isn’t configured. Add{" "}
                <code className="font-mono">NEXT_PUBLIC_GEOAPIFY_API_KEY</code>{" "}
                and restart the dev server.
              </p>
            ) : null}
          </>
        )}
        {!bare && values.city && values.postcode ? (
          <p className="text-xs text-muted-foreground">
            {values.city} · {values.postcode.toUpperCase()}
          </p>
        ) : null}
      </div>

      {detail.needed && !detail.auto ? (
        <div className="space-y-4">
          <FormField htmlFor={`${addressFieldId}-house`} label="House or flat number / name" plain>
            <Input
              autoComplete="address-line1"
              id={`${addressFieldId}-house`}
              onChange={(event) =>
                setDetail((current) => ({ ...current, house: event.target.value }))
              }
              placeholder=" "
              required
              value={detail.house}
            />
          </FormField>
          <FormField htmlFor={`${addressFieldId}-street`} label="Street" plain>
            <Input
              autoComplete="address-line2"
              id={`${addressFieldId}-street`}
              onChange={(event) =>
                setDetail((current) => ({ ...current, street: event.target.value }))
              }
              placeholder=" "
              required
              value={detail.street}
            />
          </FormField>
          <p className="-mt-2 text-xs text-muted-foreground">
            Add your house or flat number and street so your cleaner can find
            you.
          </p>
          {localOnly && compact ? (
            <Button
              className="h-11 rounded-full bg-[#c79c66] px-5 font-semibold text-[#1c133b] hover:bg-[#b8894e]"
              onClick={() => {
                const missing = missingDetail();
                if (missing) {
                  setError(missing);
                  return;
                }
                setError(null);
                saveGuestAddress(values);
              }}
              type="button"
            >
              <Check className="mr-2 h-4 w-4" />
              Use this address
            </Button>
          ) : null}
        </div>
      ) : null}

      {/* Tags + saving to account only apply when signed in. */}
      {!bare && !localOnly ? (
        <AddressTagField
          onChange={(label) => update("label", label)}
          value={values.label}
        />
      ) : null}

      {showAccountExtras ? (
        <>
      <label className="flex items-center gap-3 text-sm text-[#1c133b]">
        <RoundCheckbox
          checked={values.is_default}
          onChange={(event) => update("is_default", event.target.checked)}
        />
        Make this my default address
      </label>
          <Button
            className="h-11 rounded-full border border-[#1c133b] bg-white px-5 font-semibold text-[#1c133b] hover:bg-[#f8f5ff]"
            disabled={saving}
            type="submit"
            variant="outline"
          >
            {saving ? (
              "Saving…"
            ) : (
              <>
                <Check className="mr-2 h-4 w-4" />
                Save address
              </>
            )}
          </Button>
        </>
      ) : null}

      {!compact && localOnly ? (
        <Button
          className="h-11 rounded-full bg-[#c79c66] px-5 font-semibold text-[#1c133b] hover:bg-[#b8894e]"
          disabled={saving}
          type="submit"
        >
          <Check className="mr-2 h-4 w-4" />
          Continue with this address
        </Button>
      ) : null}

      {!localOnly && compact ? (
        <Button
          className="h-11 rounded-full border border-[#1c133b] bg-white px-5 font-semibold text-[#1c133b] hover:bg-[#f8f5ff]"
          disabled={saving}
          type="submit"
          variant="outline"
        >
          {saving ? (
            "Saving…"
          ) : (
            <>
              <Check className="mr-2 h-4 w-4" />
              Save address
            </>
          )}
        </Button>
      ) : null}
    </form>
  );
}

function titleCase(value: string) {
  return value.replace(/\b([a-z])/g, (letter) => letter.toUpperCase());
}

/**
 * Whether we still need a house number. A suggestion with a number is
 * complete. Without one, use the number the customer typed (Geoapify parses
 * it even when its suggestion is street- or postcode-level).
 */
function houseDetailFor(
  place: GeoapifyFeature,
  typed?: GeoapifyParsedQuery | null,
) {
  const properties = place.properties;
  if (properties.housenumber) {
    return { auto: false, house: "", needed: false, street: "" };
  }
  const house = typed?.housenumber?.trim().toUpperCase() ?? "";
  const street =
    properties.street?.trim() ||
    (typed?.street ? titleCase(typed.street.trim()) : "");
  return { auto: Boolean(house && street), house, needed: true, street };
}

export function AddressAutocompleteInput({
  apiKey, id, label, onPlaceSelected, onQueryChange, value,
}: {
  apiKey: string; id: string; label: string;
  onPlaceSelected: (place: GeoapifyFeature, typed?: GeoapifyParsedQuery | null) => void;
  onQueryChange: (value: string) => void; value: string;
}) {
  const [suggestions, setSuggestions] = useState<GeoapifyFeature[]>([]);
  const parsedQueryRef = useRef<GeoapifyParsedQuery | null>(null);
  // Only typing starts a search. A formatted selection must not search again.
  const [query, setQuery] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [active, setActive] = useState(-1);
  const [menuBox, setMenuBox] = useState<ReturnType<typeof floatingListPosition> | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLUListElement>(null);
  const menuPointer = useRef(false);
  const pointerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const listId = `${id}-suggestions`;

  useEffect(() => {
    if (!focused || query === null || query.trim().length < 3) {
      setSuggestions([]); setOpen(false); setLoading(false); setFetchError(null);
      return;
    }
    const controller = new AbortController();
    setLoading(true); setOpen(true); setFetchError(null); setSuggestions([]); setActive(-1);
    const timer = setTimeout(async () => {
      try {
        const url = new URL("https://api.geoapify.com/v1/geocode/autocomplete");
        url.searchParams.set("apiKey", apiKey);
        url.searchParams.set("filter", "countrycode:gb");
        url.searchParams.set("format", "geojson");
        url.searchParams.set("limit", "6");
        url.searchParams.set("text", query);
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) throw new Error("Address search is unavailable. Please try again.");
        const data = (await response.json()) as GeoapifyAutocompleteResponse;
        if (controller.signal.aborted) return;
        parsedQueryRef.current = data.query?.parsed ?? null;
        setSuggestions(data.features ?? []);
      } catch (error) {
        if (!controller.signal.aborted) setFetchError(error instanceof Error ? error.message : "Couldn’t reach address search.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 250);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [apiKey, query, focused]);

  const syncRaf = useRef<number | null>(null);
  const syncMenuBox = useCallback(() => {
    // Coalesce keyboard / scroll churn into one layout read per frame so the
    // list does not jitter while the visual viewport is animating.
    if (syncRaf.current != null) return;
    syncRaf.current = window.requestAnimationFrame(() => {
      syncRaf.current = null;
      const node = rootRef.current;
      if (!node) return;
      const viewport = window.visualViewport;
      setMenuBox(
        floatingListPosition(node.getBoundingClientRect(), {
          height: viewport?.height ?? window.innerHeight,
          width: viewport?.width ?? window.innerWidth,
          top: viewport?.offsetTop ?? 0,
          left: viewport?.offsetLeft ?? 0,
        }),
      );
    });
  }, []);

  function keepFieldVisible() {
    // Instant scroll — smooth scrolling re-fires layout on every frame and
    // made the under-field list look like it was sliding around.
    inputRef.current?.scrollIntoView({ block: "start", behavior: "auto" });
  }

  useLayoutEffect(() => {
    if (!open) {
      setMenuBox(null);
      return;
    }
    keepFieldVisible();
    syncMenuBox();
    const viewport = window.visualViewport;
    const resize = new ResizeObserver(syncMenuBox);
    if (rootRef.current) resize.observe(rootRef.current);
    function onScroll(event: Event) {
      const target = event.target;
      // Scrolling inside the suggestion list must not re-anchor the popup.
      if (target instanceof Node && menuRef.current?.contains(target)) return;
      syncMenuBox();
    }
    window.addEventListener("resize", syncMenuBox);
    window.addEventListener("scroll", onScroll, true);
    viewport?.addEventListener("resize", syncMenuBox);
    viewport?.addEventListener("scroll", syncMenuBox);
    return () => {
      if (syncRaf.current != null) {
        window.cancelAnimationFrame(syncRaf.current);
        syncRaf.current = null;
      }
      resize.disconnect();
      window.removeEventListener("resize", syncMenuBox);
      window.removeEventListener("scroll", onScroll, true);
      viewport?.removeEventListener("resize", syncMenuBox);
      viewport?.removeEventListener("scroll", syncMenuBox);
    };
  }, [open, syncMenuBox]);

  useEffect(() => {
    function outside(event: PointerEvent) {
      const target = event.target as Node;
      menuPointer.current = Boolean(menuRef.current?.contains(target));
      if (!rootRef.current?.contains(target) && !menuPointer.current) {
        setOpen(false); setFocused(false);
      }
    }
    function released() {
      pointerTimer.current = setTimeout(() => { menuPointer.current = false; }, 0);
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("pointerup", released);
    document.addEventListener("pointercancel", released);
    return () => {
      if (pointerTimer.current) clearTimeout(pointerTimer.current);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("pointerup", released);
      document.removeEventListener("pointercancel", released);
    };
  }, []);

  useEffect(() => {
    if (active >= 0) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active, listId]);

  function select(place: GeoapifyFeature) {
    const typed = parsedQueryRef.current;
    setQuery(null); setOpen(false); setSuggestions([]); setActive(-1); setFocused(false);
    onQueryChange(place.properties.formatted || place.properties.address_line1 || value);
    onPlaceSelected(place, typed);
    inputRef.current?.blur();
  }
  const showMenu = Boolean(open && menuBox);
  return <div className="relative" ref={rootRef}>
    <FormField htmlFor={id} label={label} plain>
      <Input autoComplete="off" autoCapitalize="words" spellCheck={false} id={id} ref={inputRef} required value={value} placeholder=" "
        role="combobox" aria-autocomplete="list" aria-expanded={Boolean(showMenu)} aria-controls={listId}
        aria-activedescendant={showMenu && active >= 0 ? `${listId}-${active}` : undefined}
        onFocus={() => {
          setFocused(true);
          keepFieldVisible();
        }}
        onBlur={(event) => {
          if (menuPointer.current || menuRef.current?.contains(event.relatedTarget as Node)) return;
          setFocused(false); setOpen(false);
        }}
        onChange={(event) => {
          setQuery(event.target.value);
          setFocused(true);
          onQueryChange(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Escape") { setOpen(false); event.preventDefault(); event.stopPropagation(); }
          if (event.key === "Tab") { setOpen(false); return; }
          if ((event.key === "ArrowDown" || event.key === "ArrowUp") && suggestions.length) {
            event.preventDefault(); setOpen(true);
            setActive((index) => index < 0 ? (event.key === "ArrowDown" ? 0 : suggestions.length - 1) : (index + (event.key === "ArrowDown" ? 1 : -1) + suggestions.length) % suggestions.length);
          }
          if (event.key === "Enter" && query !== null) {
            event.preventDefault();
            if (suggestions[active]) select(suggestions[active]);
            else if (suggestions.length === 1) select(suggestions[0]);
            else setOpen(true);
          }
        }}
      />
    </FormField>
    {showMenu && menuBox ? createPortal(<ul id={listId} aria-label="Address suggestions" aria-busy={loading} role="listbox" ref={menuRef}
      className="fixed z-[220] overflow-y-auto overscroll-contain rounded-xl border border-[#d9ccef] bg-white p-1 shadow-[0_16px_40px_rgba(28,19,59,0.18)]"
      style={{ left: menuBox.left, top: menuBox.top, width: menuBox.width, maxHeight: menuBox.maxHeight }}>
      {loading ? <li role="presentation" className="space-y-2 px-3 py-3"><span className="sr-only" role="status">Searching addresses…</span><div aria-hidden className="h-4 w-4/5 animate-pulse rounded bg-muted" /><div aria-hidden className="h-3 w-1/2 animate-pulse rounded bg-muted" /></li> : null}
      {fetchError && !loading ? <li role="presentation" className="px-3 py-3 text-sm text-amber-800">{fetchError}</li> : null}
      {!loading && !fetchError && !suggestions.length ? <li role="presentation" className="px-3 py-3 text-sm text-muted-foreground">No addresses found. Try your postcode and street.</li> : null}
      {suggestions.map((suggestion, index) => {
        const primary = suggestion.properties.formatted || suggestion.properties.address_line1 || "Address";
        return <li id={`${listId}-${index}`} role="option" aria-selected={active === index} key={`${suggestion.properties.lat}-${suggestion.properties.lon}-${primary}`}>
          <button type="button" tabIndex={-1} className={`block min-h-11 w-full touch-pan-y rounded-lg px-3 py-2.5 text-left text-sm transition-colors hover:bg-[#efe6ff] ${active === index ? "bg-[#efe6ff]" : ""}`}
            onMouseDown={(event) => event.preventDefault()} onClick={() => select(suggestion)}>
            <span className="break-words font-medium text-[#1c133b]">{primary}</span>
            <span className="mt-0.5 block text-xs text-muted-foreground">{[suggestion.properties.city, suggestion.properties.postcode].filter(Boolean).join(" · ")}</span>
          </button>
        </li>;
      })}
    </ul>, document.body) : null}
  </div>;
}

const PROPERTY_TYPES = [
  { label: "House", value: "house" },
  { label: "Flat", value: "flat" },
  { label: "Office", value: "office" },
  { label: "Other", value: "other" },
] as const;

/** Lets the customer say what the property is (it used to be saved as "flat" without asking). */
function PropertyTypeField({
  onChange,
  value,
}: {
  onChange: (type: AddressFormValues["property_type"]) => void;
  value: AddressFormValues["property_type"];
}) {
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">Property type</p>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Property type">
        {PROPERTY_TYPES.map((type) => (
          <button
            aria-checked={value === type.value}
            className={`rounded-full border px-3 py-1.5 text-sm font-semibold transition ${
              value === type.value
                ? "border-[#1c133b] bg-[#1c133b] text-white"
                : "border-transparent bg-[#efe9df] text-[#5a5470] hover:bg-[#e8e0d0]"
            }`}
            key={type.value}
            onClick={() => onChange(type.value)}
            role="radio"
            type="button"
          >
            {type.label}
          </button>
        ))}
      </div>
    </div>
  );
}

const ADDRESS_TAGS = ["Home", "Work"] as const;

function AddressTagField({
  onChange,
  value,
}: {
  onChange: (label: string) => void;
  value: string;
}) {
  const fieldId = useId();
  const preset = ADDRESS_TAGS.includes(value as (typeof ADDRESS_TAGS)[number]);
  const [custom, setCustom] = useState(!preset && value.length > 0);

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">Address tag</p>
      <div className="flex flex-wrap gap-2">
        {ADDRESS_TAGS.map((tag) => (
          <button
            className={`rounded-full border px-3 py-1.5 text-sm font-semibold transition ${
              value === tag
                ? "border-[#1c133b] bg-[#1c133b] text-white"
                : "border-transparent bg-[#efe9df] text-[#5a5470] hover:bg-[#e8e0d0]"
            }`}
            key={tag}
            onClick={() => {
              setCustom(false);
              onChange(tag);
            }}
            type="button"
          >
            {tag}
          </button>
        ))}
        <button
          aria-label="Add custom tag"
          className={`inline-flex items-center justify-center rounded-full border px-3 py-1.5 text-sm font-semibold transition ${
            custom
              ? "border-[#1c133b] bg-[#1c133b] text-white"
              : "border-transparent bg-[#efe9df] text-[#5a5470] hover:bg-[#e8e0d0]"
          }`}
          onClick={() => {
            setCustom(true);
            if (preset) onChange("");
          }}
          type="button"
        >
          <Plus aria-hidden className="h-4 w-4" strokeWidth={2.5} />
        </button>
      </div>
      {custom ? (
        <FormField htmlFor={fieldId} label="Custom tag" plain>
          <Input
            id={fieldId}
            onChange={(event) => onChange(event.target.value)}
            placeholder=" "
            value={value}
          />
        </FormField>
      ) : null}
    </div>
  );
}
