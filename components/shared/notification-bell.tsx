"use client";

import { Bell, CheckCheck, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import { useDialogFocus } from "@/hooks/use-dialog-focus";
import { useSwipeDismiss } from "@/hooks/use-swipe-dismiss";
import { EmptyState } from "@/components/shared/empty-state";
import { useFeedback } from "@/components/shared/feedback-provider";
import { Button } from "@/components/ui/button";
import { createBrowserClient } from "@/lib/supabase/client";
import { notificationCache, cachedNotifications } from "@/lib/ui/notification-cache";
import { cn } from "@/lib/utils";
import type { Notification } from "@/types/customer";

/**
 * One-off updates shown as a pop-up once, then dismissed, instead of sitting
 * in the notification list.
 */
const POPUP_TYPES = new Set(["cleaner_changed", "booking_updated"]);

export function NotificationBell(props: { initialNotifications?: Notification[]; userId: string }) {
  return <UserNotificationBell key={props.userId} {...props} />;
}

function UserNotificationBell({
  initialNotifications,
  userId,
}: {
  initialNotifications?: Notification[];
  userId: string;
}) {
  const [notifications, setNotifications] = useState(
    initialNotifications ?? cachedNotifications(userId) ?? [],
  );
  const pathname = usePathname();
  const [loading, setLoading] = useState(!initialNotifications && !cachedNotifications(userId));
  const { toast, error: showError } = useFeedback();
  const revision = useRef(0);
  const cleared = useRef(false);
  const pendingReads = useRef(new Set<string>());
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [panelStyle, setPanelStyle] = useState<CSSProperties>({});
  const [isDesktop, setIsDesktop] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  useDialogFocus(panelRef, open && mounted, () => setOpen(false));
  const swipe = useSwipeDismiss(panelRef, () => setOpen(false), isDesktop);
  const listed = useMemo(
    () => notifications.filter((notification) => !POPUP_TYPES.has(notification.type)),
    [notifications],
  );
  const popups = useMemo(
    () =>
      notifications.filter(
        (notification) => POPUP_TYPES.has(notification.type) && !notification.is_read,
      ),
    [notifications],
  );
  const unreadCount = useMemo(
    () => listed.filter((notification) => !notification.is_read).length,
    [listed],
  );

  async function dismissPopups() {
    await updateRead(popups.filter((item) => !item.is_read).map((item) => item.id));
  }

  async function updateRead(ids: string[]) {
    const targets = ids.filter((id) => !pendingReads.current.has(id));
    if (!targets.length) return;
    targets.forEach((id) => pendingReads.current.add(id));
    revision.current++;
    setNotifications((current) => current.map((item) => targets.includes(item.id) ? { ...item, is_read: true } : item));
    try {
      const { error } = await createBrowserClient().from("notifications").update({ is_read: true }).eq("user_id", userId).in("id", targets);
      if (cleared.current) return;
      if (error) throw error;
      toast({ title: targets.length === 1 ? "Notification marked as read" : "Notifications marked as read", onUndo: async () => {
        revision.current++;
        const { error: undoError } = await createBrowserClient().from("notifications").update({ is_read: false }).eq("user_id", userId).in("id", targets);
        if (undoError) throw undoError;
        revision.current++;
        setNotifications((current) => current.map((item) => targets.includes(item.id) ? { ...item, is_read: false } : item));
        const cached = notificationCache.get(userId);
        if (cached) notificationCache.set(userId, { at: Date.now(), items: cached.items.map((item) => targets.includes(item.id) ? { ...item, is_read: false } : item) });
      } });
    } catch {
      if (cleared.current) return;
      setNotifications((current) => current.map((item) => targets.includes(item.id) ? { ...item, is_read: false } : item));
      showError({ title: "Couldn’t update notifications", description: "Your unread notifications have been restored. Please try again." });
    } finally {
      revision.current++;
      targets.forEach((id) => pendingReads.current.delete(id));
    }
  }

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    let disposed = false;
    let fetching = false;
    const cached = initialNotifications ?? cachedNotifications(userId);
    setNotifications(cached ?? []);
    setLoading(!cached);
    async function refresh() {
      if (disposed || cleared.current || fetching || document.visibilityState === "hidden") return;
      fetching = true;
      const version = revision.current;
      try {
        const { data, error } = await createBrowserClient().from("notifications").select("*").eq("user_id", userId).order("created_at", { ascending: false }).limit(10);
        if (!disposed && !error && version === revision.current) setNotifications((data as Notification[] | null) ?? []);
      } catch {
        // Keep the cached list when offline; focus/online will retry.
      } finally { fetching = false; if (!disposed) setLoading(false); }
    }
    void refresh();
    const focus = () => { void refresh(); };
    const clear = () => { cleared.current = true; revision.current++; notificationCache.clear(); setNotifications([]); setOpen(false); };
    window.addEventListener("focus", focus);
    window.addEventListener("online", focus);
    window.addEventListener("mundoria:personal-data-cleared", clear);
    return () => {
      disposed = true;
      window.removeEventListener("focus", focus);
      window.removeEventListener("online", focus);
      window.removeEventListener("mundoria:personal-data-cleared", clear);
    };
  }, [initialNotifications, userId]);

  useEffect(() => {
    if (loading || cleared.current) return;
    notificationCache.set(userId, { at: Date.now(), items: notifications });
    if (notificationCache.size > 5) notificationCache.delete(notificationCache.keys().next().value!);
  }, [notifications, userId, loading]);

  useEffect(() => {
    const supabase = createBrowserClient();
    const channelName = `notifications-${userId}`;

    // Avoid colliding with a leftover channel (Strict Mode remount / duplicate mounts).
    for (const existing of supabase.getChannels()) {
      if (
        existing.topic === channelName ||
        existing.topic === `realtime:${channelName}`
      ) {
        void supabase.removeChannel(existing);
      }
    }

    const channel = supabase
      .channel(channelName)
      .on(
        "postgres_changes",
        {
          event: "*",
          filter: `user_id=eq.${userId}`,
          schema: "public",
          table: "notifications",
        },
        (payload) => {
          if (cleared.current) return;
          revision.current++;
          if (payload.eventType === "INSERT") {
            setNotifications((current) =>
              [payload.new as Notification, ...current].slice(0, 10),
            );
          } else if (payload.eventType === "UPDATE") {
            setNotifications((current) =>
              current.map((notification) =>
                notification.id === payload.new.id
                  ? (payload.new as Notification)
                  : notification,
              ),
            );
          } else if (payload.eventType === "DELETE") {
            setNotifications((current) =>
              current.filter(
                (notification) => notification.id !== payload.old.id,
              ),
            );
          }
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [userId]);

  useEffect(() => {
    if (!open) return;

    function layoutPanel() {
      const desktop = window.matchMedia("(min-width: 640px)").matches;
      setIsDesktop(desktop);
      const rect = triggerRef.current?.getBoundingClientRect();

      if (desktop && rect) {
        setPanelStyle({
          top: rect.bottom + 8,
          right: Math.max(8, window.innerWidth - rect.right),
          left: "auto",
          bottom: "auto",
          width: "min(22rem, calc(100vw - 1rem))",
          maxHeight: "min(24rem, 70vh)",
        });
        return;
      }

      setPanelStyle({
        top: "auto",
        right: 0,
        left: 0,
        bottom: "calc(100dvh - var(--visible-height, 100dvh) - var(--visible-top, 0px))",
        width: "100%",
        maxHeight: "min(calc(var(--visible-height, 100dvh) - 1rem), 40rem)",
      });
    }

    function onPointerDown(event: MouseEvent | TouchEvent) {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target)) return;
      if (panelRef.current?.contains(target)) return;
      setOpen(false);
    }

    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }

    layoutPanel();
    window.addEventListener("resize", layoutPanel);
    window.addEventListener("scroll", layoutPanel, true);
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    document.addEventListener("keydown", onKey);


    return () => {
      window.removeEventListener("resize", layoutPanel);
      window.removeEventListener("scroll", layoutPanel, true);
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function markRead(notification: Notification) {
    if (!notification.is_read) await updateRead([notification.id]);
  }

  async function markAllRead() {
    await updateRead(listed.filter((item) => !item.is_read).map((item) => item.id));
  }

  function notificationHref(notification: Notification) {
    const bookingId =
      typeof notification.data.booking_id === "string"
        ? notification.data.booking_id
        : null;
    if (typeof notification.data.href === "string") return notification.data.href;
    if (!bookingId) return null;
    if (pathname.startsWith("/admin")) return `/admin/booking/${bookingId}`;
    if (pathname.startsWith("/cleaner")) return `/cleaner/job/${bookingId}`;
    return `/booking/${bookingId}`;
  }

  let list: ReactNode;
  if (loading) {
    list = (
      <div className="space-y-3 p-4" role="status" aria-label="Loading notifications" aria-busy="true">
        {[0, 1, 2].map((key) => <div aria-hidden className="h-16 animate-pulse rounded-xl bg-muted" key={key} />)}
      </div>
    );
  } else if (listed.length) {
    list = listed.map((notification) => {
      const href = notificationHref(notification);
      const content = (
        <div
          className={cn(
            "border-b border-border px-4 py-3.5 last:border-0",
            !notification.is_read && "bg-primary/10",
          )}
        >
          <p className="text-sm font-medium text-foreground">
            {notification.title}
          </p>
          <p className="mt-1 break-words text-xs leading-5 text-muted-foreground">
            {notification.body}
          </p>
          <time className="mt-2 block text-[10px] text-muted-foreground">
            {new Date(notification.created_at).toLocaleString("en-GB", {
              dateStyle: "medium",
              timeStyle: "short",
            })}
          </time>
        </div>
      );
      return href ? (
        <Link
          className="block min-h-11"
          href={href}
          key={notification.id}
          onClick={() => {
            void markRead(notification);
            setOpen(false);
          }}
        >
          {content}
        </Link>
      ) : (
        <button
          className="block min-h-11 w-full text-left"
          key={notification.id}
          onClick={() => void markRead(notification)}
          type="button"
        >
          {content}
        </button>
      );
    });
  } else {
    list = (
      <EmptyState
        className="m-4 border-0 p-5"
        message="You’re all caught up."
        title="No notifications"
      />
    );
  }

  const panel =
    open && mounted
      ? createPortal(
          <>
            <button
              aria-label="Close notifications"
              className="fixed inset-0 z-[110] bg-slate-950/45"
              onClick={() => setOpen(false)}
              type="button"
            />
            <div
              aria-label="Notifications"
              className={cn(
                "fixed z-[120] flex flex-col overflow-hidden border border-border bg-background shadow-2xl",
                isDesktop
                  ? "rounded-xl"
                  : "rounded-t-2xl pb-[env(safe-area-inset-bottom)]",
              )}
              ref={panelRef}
              role="dialog"
              aria-modal="true"
              tabIndex={-1}
              style={{ ...panelStyle, ...swipe.style }}
            >
              {!isDesktop ? (
                <button type="button" aria-label="Drag down or activate to close notifications" className="flex h-11 shrink-0 touch-none items-center justify-center" {...swipe.handleProps}>
                  <span aria-hidden className="h-1 w-10 rounded-full bg-muted-foreground/30" />
                </button>
              ) : null}
              <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-4 py-3">
                <p className="font-semibold text-foreground">Notifications</p>
                <div className="flex items-center gap-1">
                  {unreadCount ? (
                    <button
                      className="inline-flex min-h-11 items-center gap-1 rounded-md px-2 text-xs font-medium text-primary"
                      onClick={() => void markAllRead()}
                      type="button"
                    >
                      <CheckCheck className="h-3.5 w-3.5" />
                      Mark all read
                    </button>
                  ) : null}
                  {!isDesktop ? (
                    <button
                      aria-label="Close"
                      className="inline-flex h-11 w-11 items-center justify-center rounded-md text-muted-foreground hover:bg-muted"
                      onClick={() => setOpen(false)}
                      type="button"
                    >
                      <X className="h-5 w-5" />
                    </button>
                  ) : null}
                </div>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                {list}
              </div>
            </div>
          </>,
          document.body,
        )
      : null;

  return (
    <>
      <Button
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="Notifications"
        className="relative h-11 w-11"
        onClick={() => setOpen((value) => !value)}
        ref={triggerRef}
        size="icon"
        type="button"
        variant="ghost"
      >
        <Bell className="h-5 w-5" />
        {unreadCount > 0 ? (
          <span className="absolute right-0 top-0 flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold text-white">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        ) : null}
      </Button>
      {panel}
      {mounted && popups[0]
        ? createPortal(
            <div
              aria-live="polite"
              className="fixed inset-x-4 bottom-4 z-[60] mx-auto max-w-md rounded-2xl border border-border bg-background p-4 shadow-xl sm:inset-x-auto sm:right-6 sm:mx-0"
              role="status"
            >
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-foreground">{popups[0].title}</p>
                  <p className="mt-1 text-sm leading-6 text-muted-foreground">{popups[0].body}</p>
                </div>
                <button
                  aria-label="Dismiss"
                  className="rounded-full p-1 text-muted-foreground hover:bg-muted"
                  onClick={() => void dismissPopups()}
                  type="button"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-3 flex justify-end">
                <Button onClick={() => void dismissPopups()} size="sm" type="button">
                  Got it
                </Button>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
