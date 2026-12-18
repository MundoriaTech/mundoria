"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useSafeHover } from "@/hooks/use-safe-hover";
import { ChevronDown, Menu, X } from "lucide-react";
import { useEffect, useId, useState } from "react";

import { CrmLink } from "@/components/analytics/crm-link";
import { LandingLogo } from "@/components/marketing/landing/landing-logo";
import {
  LANDING_NAV_PILL_H,
  LANDING_NAV_PILL_RADIUS,
  LANDING_NAV_TOP,
} from "@/components/marketing/landing/nav-metrics";
import { useLandingNavScrollHide } from "@/components/marketing/landing/use-nav-scroll-hide";
import { MarketingMobileMenuSheet } from "@/components/marketing/marketing-mobile-menu";
import { UserAvatar } from "@/components/shared/user-avatar";
import {
  landingCategoryNav,
  landingNavLinks,
} from "@/components/marketing/landing/constants";
import {
  AccountMenu,
  CLEANER_ACCOUNT_MENU,
  CUSTOMER_ACCOUNT_MENU,
  type AccountMenuItem,
} from "@/components/shared/account-menu";
import { dashboardForRole } from "@/lib/auth/redirects";
import type { FaqNavMenu } from "@/lib/seo/site-faqs";
import { appRouteOrSetup, hasSupabasePublicConfig } from "@/lib/supabase/config";
import { cn } from "@/lib/utils";
import { isUserRole, type Profile } from "@/types/auth";

export type { FaqNavMenu };

// Only signed-in visitors see the bell, so its code (and supabase-js) loads on demand.
const NotificationBell = dynamic(
  () =>
    import("@/components/shared/notification-bell").then((module) => ({
      default: module.NotificationBell,
    })),
  { ssr: false },
);

/**
 * supabase-js keeps the session in `sb-<project>-auth-token` cookies (chunked
 * as `.0`, `.1`, … when large). With none present the visitor is signed out,
 * so the navbar can skip downloading and running the auth client entirely.
 */
function hasSupabaseSessionCookie() {
  return document.cookie
    .split(";")
    .some((part) => /^\s*sb-[^=]*-auth-token(\.\d+)?=/.test(part));
}

type MarketingViewer = Pick<
  Profile,
  "id" | "full_name" | "avatar_url" | "role"
> | null;

/**
 * Measured from Frame 105 (1024×92 export):
 * bar ~75px tall, corner radius ~18px (gently curved sides, not stadium),
 * lavender #e8e0f9, CTA pills ~26-36px with clear inset from the bar edges.
 * Mobile uses a shorter pill via --landing-nav-pill-h.
 */

export {
  LANDING_NAV_PILL_H,
  LANDING_NAV_PILL_RADIUS,
  LANDING_NAV_TOP,
} from "@/components/marketing/landing/nav-metrics";

const NAV_LINK_CLASS =
  "whitespace-nowrap text-[12px] font-medium text-[#1c133b] transition hover:text-[#312c79] xl:text-[13px]";

export function LandingNavbar({
  accountMenuItems,
  customerHref,
  decoration,
  faqNav,
  headerExtra,
  loginHref: loginHrefProp,
  quoteHref,
  viewer: initialViewer = null,
}: {
  accountMenuItems?: AccountMenuItem[];
  customerHref: string;
  decoration?: React.ReactNode;
  /** When set, centre nav shows FAQ category dropdowns instead of service menus. */
  faqNav?: FaqNavMenu[];
  headerExtra?: React.ReactNode;
  loginHref?: string;
  quoteHref?: string;
  viewer?: MarketingViewer;
}) {
  const configured = hasSupabasePublicConfig();
  const loginHref = loginHrefProp ?? appRouteOrSetup("/login");
  const [viewer, setViewer] = useState<MarketingViewer>(initialViewer);
  const accountHref = viewer ? dashboardForRole(viewer.role) : loginHref;
  const isFaqNav = Boolean(faqNav?.length);
  const showForCleanersCta = !isFaqNav && viewer?.role !== "cleaner";
  const [mobileOpen, setMobileOpen] = useState(false);
  const hidden = useLandingNavScrollHide(mobileOpen, { hideOnMobile: Boolean(quoteHref) });

  useEffect(() => {
    setViewer(initialViewer);
  }, [initialViewer]);

  useEffect(() => {
    if (!configured) return;

    let cancelled = false;

    async function loadViewer() {
      if (!hasSupabaseSessionCookie()) return;
      try {
        const { createBrowserClient } = await import("@/lib/supabase/client");
        const supabase = createBrowserClient();
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) {
          if (!cancelled) setViewer(null);
          return;
        }

        const { data: profile } = await supabase
          .from("profiles")
          .select("id,full_name,avatar_url,role")
          .eq("id", user.id)
          .maybeSingle();

        if (cancelled) return;

        if (profile && isUserRole(profile.role)) {
          setViewer(
            profile as Pick<Profile, "id" | "full_name" | "avatar_url" | "role">,
          );
          return;
        }

        setViewer(null);
      } catch {
        if (!cancelled) setViewer(null);
      }
    }

    void loadViewer();
    return () => {
      cancelled = true;
    };
  }, [configured]);

  return (
    <header
      className={cn(
        "pointer-events-none sticky top-0 z-50 bg-transparent px-4 sm:px-8 lg:px-14 xl:px-20",
        "transition-transform duration-300 ease-out motion-reduce:transition-none",
        hidden && "-translate-y-[calc(100%+0.75rem)]",
      )}
      style={{ paddingTop: LANDING_NAV_TOP }}
    >
      <div
        className={cn(
          "pointer-events-auto relative mx-auto flex w-full -translate-y-0.5 items-center justify-between gap-3 shadow-[0_18px_48px_rgba(28,19,59,0.28)] sm:gap-6",
          quoteHref ? "max-w-[1184px] gap-2 sm:gap-2" : "max-w-[1040px]",
          quoteHref && viewer && "max-lg:flex-wrap max-lg:gap-y-1 max-lg:[--landing-nav-pill-h:6.5rem]",
          hidden && "pointer-events-none",
        )}
        style={{
          backgroundColor: quoteHref ? "#f4eefb" : "#e8e0f9",
          borderRadius: LANDING_NAV_PILL_RADIUS,
          height: LANDING_NAV_PILL_H,
          paddingLeft: "1.25rem",
          paddingRight: "0.75rem",
          paddingTop: "0.5rem",
          paddingBottom: "0.5rem",
        }}
      >
        {decoration}
        <LandingLogo
          className={quoteHref ? "h-[18px] min-[360px]:h-[22px] min-[400px]:h-7 sm:h-8" : "h-6 w-auto shrink-0 min-[380px]:h-7 sm:h-8"}
          href="/"
          priority
        />

        {!quoteHref && (
          <nav
            aria-label={isFaqNav ? "FAQ categories" : "Primary navigation"}
            className="hidden min-w-0 flex-1 items-center justify-center gap-1 lg:flex xl:gap-2"
          >
            {isFaqNav
              ? faqNav!.map((menu) => (
                  <FaqNavDropdown key={menu.id} menu={menu} />
                ))
              : landingCategoryNav.map((menu) => (
                  <CategoryNavDropdown
                    customerHref={customerHref}
                    key={menu.label}
                    menu={menu}
                  />
                ))}
            {!isFaqNav
              ? landingNavLinks.map(([label, href]) =>
                  href.startsWith("mailto:") ? (
                    <a
                      className={cn(NAV_LINK_CLASS, "px-2 py-1")}
                      href={href}
                      key={label}
                    >
                      {label}
                    </a>
                  ) : (
                    <Link
                      className={cn(NAV_LINK_CLASS, "px-2 py-1")}
                      href={href}
                      key={label}
                    >
                      {label}
                    </Link>
                  ),
                )
              : null}
          </nav>
        )}

        <div className={cn(
          "hidden shrink-0 items-center gap-2 lg:flex",
          quoteHref && "ml-auto flex empty:hidden",
        )}>
          {headerExtra}
          {viewer ? <NotificationBell userId={viewer.id} /> : null}
          {viewer ? (
            <AccountMenu
              items={
                accountMenuItems ??
                (viewer.role === "cleaner"
                  ? CLEANER_ACCOUNT_MENU
                  : CUSTOMER_ACCOUNT_MENU)
              }
              profile={viewer}
            />
          ) : null}
          {!quoteHref && showForCleanersCta ? (
            <Link
              className="inline-flex h-9 items-center justify-center rounded-full bg-[#1c133b] px-4 text-[12px] font-semibold text-white transition hover:bg-[#1c133b]/90"
              href="/for-cleaners"
            >
              For cleaners
            </Link>
          ) : null}
          {!viewer && !quoteHref ? (
            <Link
              className="inline-flex h-9 items-center justify-center rounded-full bg-[#c79c66] px-4 text-[12px] font-semibold text-[#1c133b] transition hover:bg-[#c79c66]/90"
              href={loginHref}
            >
              Log in
            </Link>
          ) : null}
        </div>

        {quoteHref ? (
          <div className={cn(
            "flex shrink-0 items-center gap-2 whitespace-nowrap text-[11px] min-[360px]:text-xs sm:text-sm",
            viewer && "max-lg:w-full max-lg:justify-end",
          )}>
            <Link className="inline-flex h-10 items-center font-medium text-[#1c133b] hover:text-[#312c79] sm:px-3 lg:text-xs xl:text-[13px]" href="/help">
              Need help?
            </Link>
            <Link className="inline-flex h-10 items-center justify-center rounded-full bg-[#1c133b] px-2.5 font-semibold text-white hover:bg-[#382552] min-[360px]:px-3 sm:px-6" href={quoteHref}>
              Book a clean
            </Link>
          </div>
        ) : (
          <MobileNav
            accountHref={accountHref}
            customerHref={customerHref}
            faqNav={faqNav}
            loginHref={loginHref}
            mobileOpen={mobileOpen}
            onMobileOpenChange={setMobileOpen}
            showForCleanersCta={showForCleanersCta}
            viewer={viewer}
          />
        )}
      </div>
    </header>
  );
}

function categoryBookHref(customerHref: string, category: string) {
  if (!customerHref.startsWith("/booking")) return customerHref;
  return `/booking/new?category=${category}`;
}

function FaqNavDropdown({ menu }: { menu: FaqNavMenu }) {
  const [open, setOpen] = useState(false);
  const hover = useSafeHover(() => setOpen(false));
  const menuId = useId();
  const sections = menu.items.filter((item) => item.kind === "section");
  const questions = menu.items.filter((item) => item.kind === "question");


  const openMenu = () => {
    hover.cancel();
    setOpen(true);
  };

  const scheduleClose = hover.leave;

  return (
    <div
      className="relative"
      onMouseEnter={openMenu}
      onMouseLeave={scheduleClose}
      onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
      onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); setOpen(false); } }}
    >
      <Link
        aria-controls={menuId}
        aria-expanded={open}
        aria-haspopup="true"
        className={cn(
          NAV_LINK_CLASS,
          "inline-flex items-center gap-0.5 rounded-full px-1.5 py-1.5 xl:gap-1 xl:px-2.5",
          open && "bg-white/55 text-[#312c79]",
        )}
        href={menu.href}
        onFocus={openMenu}
      >
        <span>{menu.label}</span>
        <ChevronDown
          aria-hidden
          className={cn(
            "size-3.5 shrink-0 opacity-70 transition-transform duration-200",
            open && "rotate-180",
          )}
        />
      </Link>

      <div
        aria-hidden={!open}
        className={cn(
          "absolute left-1/2 top-full z-[60] w-[min(22rem,calc(100vw-2rem))] -translate-x-1/2 pt-3 transition duration-200",
          open
            ? "pointer-events-auto visible translate-y-0 opacity-100"
            : "pointer-events-none invisible -translate-y-1 opacity-0",
        )}
        id={menuId}
        onMouseEnter={openMenu}
        onMouseLeave={scheduleClose}
        role="menu"
      >
        <div className="overflow-hidden rounded-2xl border border-[#1c133b]/08 bg-white shadow-[0_24px_60px_rgba(28,19,59,0.18)]">
          <div className="border-b border-[#1c133b]/06 bg-[#f8f4ff] px-4 py-3">
            <p className="text-[13px] font-semibold text-[#1c133b]">
              {menu.label}
            </p>
            <p className="mt-1 text-[12px] leading-5 text-[#5a5470]">
              {menu.description}
            </p>
          </div>
          <div className="max-h-[min(22rem,55vh)] overflow-y-auto p-2">
            <p className="px-3 pb-1 pt-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-[#823fb2]">
              Topics
            </p>
            <ul>
              {sections.map((item) => (
                <li key={item.href}>
                  <Link
                    className="block rounded-xl px-3 py-2.5 text-[13px] font-semibold leading-snug text-[#1c133b] transition hover:bg-[#f6f0ff] hover:text-[#312c79]"
                    href={item.href}
                    onClick={() => setOpen(false)}
                    role="menuitem"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
            {questions.length ? (
              <>
                <p className="mt-2 px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-[#823fb2]">
                  Popular questions
                </p>
                <ul>
                  {questions.map((item) => (
                    <li key={item.href}>
                      <Link
                        className="block rounded-xl px-3 py-2 text-[12px] font-medium leading-snug text-[#5a5470] transition hover:bg-[#f6f0ff] hover:text-[#312c79]"
                        href={item.href}
                        onClick={() => setOpen(false)}
                        role="menuitem"
                      >
                        {item.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </div>
          <div className="border-t border-[#1c133b]/06 p-2">
            <Link
              className="flex items-center justify-between rounded-xl px-3 py-2.5 text-[13px] font-semibold text-[#6a45b8] transition hover:bg-[#f6f0ff]"
              href={menu.href}
              onClick={() => setOpen(false)}
              role="menuitem"
            >
              <span>
                {menu.questionCount > 0
                  ? `Browse ${menu.questionCount} answers`
                  : `View ${menu.label}`}
              </span>
              <ChevronDown
                aria-hidden
                className="size-3.5 -rotate-90 opacity-70"
              />
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

function CategoryNavDropdown({
  customerHref,
  menu,
}: {
  customerHref: string;
  menu: (typeof landingCategoryNav)[number];
}) {
  const [open, setOpen] = useState(false);
  const hover = useSafeHover(() => setOpen(false));
  const menuId = useId();


  const openMenu = () => {
    hover.cancel();
    setOpen(true);
  };

  const scheduleClose = hover.leave;

  return (
    <div
      className="relative"
      onMouseEnter={openMenu}
      onMouseLeave={scheduleClose}
      onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
      onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); setOpen(false); } }}
    >
      <Link
        aria-controls={menuId}
        aria-expanded={open}
        aria-haspopup="true"
        className={cn(
          NAV_LINK_CLASS,
          "inline-flex items-center gap-1 rounded-full px-2.5 py-1.5",
          open && "bg-white/55 text-[#312c79]",
        )}
        href={menu.href}
        onFocus={openMenu}
      >
        {menu.label}
        <ChevronDown
          aria-hidden
          className={cn(
            "size-3.5 opacity-70 transition-transform duration-200",
            open && "rotate-180",
          )}
        />
      </Link>

      <div
        aria-hidden={!open}
        className={cn(
          "absolute left-1/2 top-full z-[60] w-[min(34rem,calc(100vw-2rem))] -translate-x-1/2 pt-3 transition duration-200",
          open
            ? "pointer-events-auto visible translate-y-0 opacity-100"
            : "pointer-events-none invisible -translate-y-1 opacity-0",
        )}
        id={menuId}
        onMouseEnter={openMenu}
        onMouseLeave={scheduleClose}
        role="menu"
      >
        <div className="overflow-hidden rounded-2xl border border-[#1c133b]/08 bg-white shadow-[0_24px_60px_rgba(28,19,59,0.18)]">
          <div className="grid sm:grid-cols-[1.15fr_0.85fr]">
            <div className="p-4 sm:p-5">
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#823fb2]">
                Services
              </p>
              <ul className="mt-3 grid gap-1">
                {menu.items.map((item) => (
                  <li key={item.href}>
                    <Link
                      className="group flex flex-col rounded-xl px-3 py-2.5 transition hover:bg-[#f6f0ff]"
                      href={item.href}
                      onClick={() => setOpen(false)}
                      role="menuitem"
                    >
                      <span className="text-[13px] font-semibold text-[#1c133b] group-hover:text-[#312c79]">
                        {item.label}
                      </span>
                      <span className="text-[12px] font-normal text-[#1c133b]/60">
                        {item.description}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex flex-col border-t border-[#1c133b]/06 bg-[#f8f4ff] p-4 sm:border-l sm:border-t-0 sm:p-5">
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#823fb2]">
                {menu.label}
              </p>
              <p className="mt-2 text-[15px] font-semibold leading-snug text-[#1c133b]">
                {menu.description}
              </p>
              <ul className="mt-4 space-y-2.5">
                {menu.notes.map((note) => (
                  <li
                    className="flex gap-2 text-[13px] leading-5 text-[#1c133b]/80"
                    key={note}
                  >
                    <span
                      aria-hidden
                      className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#823fb2]"
                    />
                    <span>{note}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-auto flex flex-col gap-2 border-t border-[#e4d8f5] pt-4">
                <CrmLink
                  className="inline-flex h-10 items-center justify-center rounded-full bg-[#312c79] px-3 text-center text-[13px] font-semibold text-white transition hover:bg-[#241f5c]"
                  crmEvent="booking_cta_click"
                  crmPayload={{
                    action: menu.bookLabel,
                    service: menu.bookCategory,
                  }}
                  href={categoryBookHref(customerHref, menu.bookCategory)}
                  onClick={() => setOpen(false)}
                  role="menuitem"
                >
                  {menu.bookLabel}
                </CrmLink>
                <Link
                  className="inline-flex h-10 items-center justify-center rounded-full bg-white px-3 text-center text-[13px] font-semibold text-[#312c79] transition hover:bg-[#f3efe6]"
                  href={menu.href}
                  onClick={() => setOpen(false)}
                  role="menuitem"
                >
                  {menu.pageLabel}
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function MobileNav({
  customerHref,
  faqNav,
  loginHref,
  accountHref,
  viewer,
  mobileOpen,
  onMobileOpenChange,
  showForCleanersCta,
}: {
  customerHref: string;
  faqNav?: FaqNavMenu[];
  loginHref: string;
  accountHref: string;
  viewer: Pick<Profile, "id" | "full_name" | "avatar_url" | "role"> | null;
  mobileOpen: boolean;
  onMobileOpenChange: (open: boolean) => void;
  showForCleanersCta: boolean;
}) {
  return (
    <div className="flex items-center gap-1.5 lg:hidden">
      {viewer ? <NotificationBell userId={viewer.id} /> : null}
      {viewer ? (
        <Link
          aria-label={`Open account for ${viewer.full_name}`}
          className="shrink-0"
          href={accountHref}
        >
          <UserAvatar
            name={viewer.full_name}
            preview={false}
            seed={viewer.id}
            size="sm"
            url={viewer.avatar_url}
          />
        </Link>
      ) : null}
      {!viewer ? (
        <Link
          className="inline-flex h-9 shrink-0 items-center justify-center whitespace-nowrap rounded-full bg-[#c79c66] px-2.5 text-[11px] font-semibold text-[#1c133b] transition hover:bg-[#c79c66]/90 touch-manipulation min-[380px]:px-3.5 min-[380px]:text-[12px]"
          href={loginHref}
        >
          Log in
        </Link>
      ) : null}
      <button
        aria-expanded={mobileOpen}
        aria-label={mobileOpen ? "Close menu" : "Open menu"}
        className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-white/70 text-[#1c133b] touch-manipulation"
        onClick={() => onMobileOpenChange(!mobileOpen)}
        type="button"
      >
        {mobileOpen ? (
          <X className="size-4" strokeWidth={2.25} />
        ) : (
          <Menu className="size-4" strokeWidth={2.25} />
        )}
      </button>

      <MarketingMobileMenuSheet
        accountHref={accountHref}
        customerHref={customerHref}
        faqNav={faqNav}
        loginHref={loginHref}
        mobileOpen={mobileOpen}
        onClose={() => onMobileOpenChange(false)}
        showForCleanersCta={showForCleanersCta}
        variant={faqNav?.length ? "faq" : "marketing"}
        viewerDashboard={Boolean(viewer)}
      />
    </div>
  );
}
