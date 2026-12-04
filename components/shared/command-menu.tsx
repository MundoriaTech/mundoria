"use client";

import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { AppModal } from "@/components/shared/app-modal";
import { cn } from "@/lib/utils";

export type CommandItem = { href: string; label: string };
const PUBLIC_ITEMS: CommandItem[] = [
  { href: "/", label: "Home" },
  { href: "/booking/new", label: "Book a clean" },
  { href: "/house-cleaning", label: "House cleaning" },
  { href: "/moving-cleaning", label: "Moving home" },
  { href: "/airbnb-cleaning", label: "Airbnb cleaning" },
  { href: "/workspace-cleaning", label: "Workspace cleaning" },
  { href: "/recovery-cleaning", label: "Recovery cleaning" },
  { href: "/help", label: "Help centre" },
  { href: "/contact", label: "Contact us" },
];
const CommandContext = createContext<{
  open: () => void;
  register: (items: CommandItem[]) => () => void;
} | null>(null);

export function CommandScope({ items }: { items: readonly CommandItem[] }) {
  const context = useContext(CommandContext);
  const key = JSON.stringify(items.map(({ label, href }) => ({ label, href })));
  useEffect(
    () => context?.register(JSON.parse(key) as CommandItem[]),
    [context, key],
  );
  return null;
}

export function CommandMenuTrigger({
  className,
  onBeforeOpen,
  showLabel = false,
}: {
  className?: string;
  onBeforeOpen?: () => void;
  showLabel?: boolean;
}) {
  const context = useContext(CommandContext);
  const [shortcut, setShortcut] = useState("Ctrl K");
  useEffect(() => {
    if (/Mac|iPhone|iPad/.test(navigator.platform)) setShortcut("⌘ K");
  }, []);
  return (
    <button
      aria-label="Find a page"
      aria-keyshortcuts="Meta+k Control+k"
      className={cn(
        "inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-xl px-2 text-[#524096] transition-colors hover:bg-[#eee9f7]",
        className,
      )}
      onClick={() => {
        onBeforeOpen?.();
        context?.open();
      }}
      type="button"
    >
      <Search aria-hidden className="h-5 w-5" />
      {showLabel ? <span>Find a page</span> : null}
      <kbd className="hidden rounded border px-1.5 py-0.5 text-[11px] text-muted-foreground xl:inline">
        {shortcut}
      </kbd>
    </button>
  );
}

export function CommandMenuProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const [scope, setScope] = useState<{
    token: symbol;
    items: CommandItem[];
  } | null>(null);
  const register = useCallback((items: CommandItem[]) => {
    const token = Symbol();
    setScope({ token, items });
    return () =>
      setScope((current) => (current?.token === token ? null : current));
  }, []);
  const show = useCallback(() => {
    setQuery("");
    setIndex(0);
    setOpen(true);
  }, []);
  const context = useMemo(() => ({ open: show, register }), [show, register]);
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (
        event.isComposing ||
        event.altKey ||
        !(event.metaKey || event.ctrlKey) ||
        event.key.toLowerCase() !== "k"
      )
        return;
      if (!open && document.querySelector('[aria-modal="true"]')) return;
      event.preventDefault();
      if (open) setOpen(false);
      else show();
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [open, show]);
  const items = (scope?.items ?? PUBLIC_ITEMS).filter((item) =>
    `${item.label} ${item.href}`
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const active = Math.min(index, Math.max(0, items.length - 1));
  useEffect(() => {
    if (open)
      document
        .getElementById(`${id}-${active}`)
        ?.scrollIntoView({ block: "nearest" });
  }, [active, id, open]);
  function go(item: CommandItem) {
    setOpen(false);
    router.push(item.href);
  }
  return (
    <CommandContext.Provider value={context}>
      {children}
      {open ? (
        <AppModal
          title="Where would you like to go?"
          onClose={() => setOpen(false)}
          className="sm:max-w-xl"
        >
          <label className="sr-only" htmlFor={`${id}-search`}>
            Find a page
          </label>
          <input
            id={`${id}-search`}
            data-autofocus
            role="combobox"
            aria-autocomplete="list"
            aria-expanded="true"
            aria-controls={`${id}-results`}
            aria-activedescendant={items.length ? `${id}-${active}` : undefined}
            autoComplete="off"
            className="mt-4 h-12 w-full rounded-xl border px-3 text-base"
            placeholder="Search pages…"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setIndex(0);
            }}
            onKeyDown={(event) => {
              if (event.isPropagationStopped() || event.nativeEvent.isComposing)
                return;
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                if (items.length)
                  setIndex(
                    (current) =>
                      (current +
                        (event.key === "ArrowDown" ? 1 : -1) +
                        items.length) %
                      items.length,
                  );
              } else if (event.key === "Enter" && items[active]) {
                event.preventDefault();
                go(items[active]);
              }
            }}
          />
          <ul
            id={`${id}-results`}
            role="listbox"
            aria-label="Pages"
            className="mt-3 max-h-[min(45dvh,22rem)] overflow-y-auto overscroll-contain"
          >
            {items.map((item, i) => (
              <li
                role="option"
                aria-selected={active === i}
                id={`${id}-${i}`}
                key={item.href}
              >
                <button
                  tabIndex={-1}
                  type="button"
                  className={cn(
                    "flex min-h-11 w-full items-center rounded-xl px-3 py-3 text-left text-sm",
                    active === i
                      ? "bg-[#efe6ff] text-[#1c133b]"
                      : "hover:bg-muted",
                  )}
                  onMouseDown={(event) => event.preventDefault()}
                  onPointerMove={() => setIndex(i)}
                  onClick={() => go(item)}
                >
                  {item.label}
                </button>
              </li>
            ))}
          </ul>
          {!items.length ? (
            <p
              role="status"
              className="py-6 text-center text-sm text-muted-foreground"
            >
              No matching pages. Try another word.
            </p>
          ) : null}
          <p className="mt-3 hidden border-t pt-3 text-xs text-muted-foreground sm:block">
            <kbd>↑ ↓</kbd> Move · <kbd>Enter</kbd> Open · <kbd>Esc</kbd> Close
          </p>
        </AppModal>
      ) : null}
    </CommandContext.Provider>
  );
}
