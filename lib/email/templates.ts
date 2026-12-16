import { MUNDORIA_WORDMARK_SRC } from "@/lib/brand";
import { FAQ_LINKS } from "@/lib/seo/faq-links";
import { holdTimingSentence } from "@/lib/customer/payment-status";
import { GOOGLE_REVIEWS_LISTING_URL } from "@/lib/google/place-reviews";

export type EmailTemplateId =
  | "admin.alert"
  | "admin.cleaner_application_submitted"
  | "admin.user_signed_up"
  | "admin.daily_summary"
  | "admin.dispute_created"
  | "admin.geofence_override_requested"
  | "admin.no_show_alert"
  | "admin.payout_failure"
  | "admin.refund_action_required"
  | "auth.account_closed"
  | "auth.admin_invitation"
  | "auth.email_changed"
  | "auth.password_changed"
  | "auth.password_reset"
  | "auth.signup_confirmation"
  | "auth.signup_otp"
  | "auth.welcome"
  | "cleaner.account_update"
  | "cleaner.application_approved"
  | "cleaner.application_needs_info"
  | "cleaner.application_on_hold"
  | "cleaner.application_rejected"
  | "cleaner.application_submitted"
  | "cleaner.job_accepted"
  | "cleaner.job_cancelled"
  | "cleaner.job_offer"
  | "cleaner.message_received"
  | "cleaner.payout_completed"
  | "cleaner.payout_failed"
  | "cleaner.payout_scheduled"
  | "cleaner.rating_hold"
  | "cleaner.stripe_connect_reminder"
  | "cleaner.welcome"
  | "customer.booking_cancelled"
  | "customer.booking_reinstated"
  | "customer.booking_restore_link"
  | "customer.booking_completed"
  | "customer.booking_confirmed"
  | "customer.account_created"
  | "customer.booking_prepared"
  | "customer.booking_requested"
  | "customer.no_cleaner_found"
  | "customer.booking_incomplete"
  | "customer.checklist_confirmation"
  | "customer.checklist_confirmation_reminder"
  | "customer.cleaner_checked_in"
  | "customer.cleaner_checked_out"
  | "customer.cleaner_en_route"
  | "customer.cleaner_matched"
  | "customer.session_confirmed"
  | "customer.dispute_resolved"
  | "customer.dispute_submitted"
  | "customer.message_received"
  | "customer.promo_referral"
  | "customer.rating_request"
  | "customer.payment_capture_failed"
  | "customer.refund_issued"
  | "customer.welcome"
  | "outreach.message"
  | "system.generic";

export interface RenderedEmail {
  html: string;
  preview: string;
  subject: string;
  text: string;
}

type Tone = "admin" | "customer" | "cleaner" | "security" | "warning" | "success";

interface TemplateContext {
  body: string;
  /** Closing line; set from the template's audience. */
  signoff?: string;
  buttonHref?: string;
  buttonLabel?: string;
  cards?: Array<{ label: string; value?: unknown }>;
  intro?: string;
  preview: string;
  /** Contextual FAQ / help links shown after the primary CTA. */
  relatedLinks?: Array<{ href: string; label: string }>;
  subject: string;
  title: string;
  tone?: Tone;
  /** Marketing/outreach mail only: one-click unsubscribe link in the footer. */
  unsubscribeUrl?: string;
}

export function renderEmailTemplate(
  template: EmailTemplateId,
  data: Record<string, unknown> = {},
): RenderedEmail {
  const context = resolveTemplate(template, data);
  context.signoff ??= template.startsWith("cleaner.") || (template.endsWith(".welcome") && string(data.role) === "cleaner")
    ? "Here’s to new opportunities,\nThe Mundoria Team"
    : "Here’s to cleaning you can count on,\nThe Mundoria Team";
  return renderBase(context, data);
}

function resolveTemplate(
  template: EmailTemplateId,
  data: Record<string, unknown>,
): TemplateContext {
  const firstName = string(data.firstName) || firstNameFrom(string(data.fullName));
  const hello = firstName ? `Hello ${firstName},` : "Hello,";
  const role = string(data.role);
  const appUrl = string(data.appUrl) || process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
  const dashboardUrl =
    string(data.dashboardUrl) ||
    `${appUrl}${role === "cleaner" ? "/cleaner/dashboard" : role === "admin" ? "/admin/dashboard" : "/dashboard"}`;

  switch (template) {
    case "auth.welcome":
    case "customer.welcome":
    case "cleaner.welcome":
      return role === "cleaner"
        ? {
            body: [
              "We’re happy to have you join our growing community of independent cleaning professionals.",
              "Once you’re approved, you’ll receive job offers that match your services, working areas and availability. You choose the ones that suit you, manage them from your dashboard, message customers through Mundoria, and track your earnings and payouts.",
              "To finish your onboarding, please complete these steps.",
              [
                "• Complete your profile and add a photo.",
                "• Provide photo ID, proof of your right to work and a DBS check.",
                "• Add your National Insurance number or upload proof of your UTR.",
                "• Choose the services you offer.",
                "• Set your working areas and availability.",
                "• Attend a 30-minute onboarding call with our team.",
                "• Connect Stripe for your payouts.",
              ].join("\n"),
              "Our team then reviews everything.",
              "Questions at any point? Reach us at hello@mundoria.co.uk or call 0121 798 9039.",
            ].join("\n\n"),
            buttonHref: string(data.actionUrl) || dashboardUrl,
            buttonLabel: string(data.actionLabel) || "Complete my cleaner profile",
            intro: firstName ? `Hello ${firstName}, welcome to Mundoria!` : "Hello, welcome to Mundoria!",
            preview: "Let’s get you set up and ready for cleaning opportunities.",
            subject: `Welcome to Mundoria${firstName ? `, ${firstName}` : ""}!`,
            title: "Welcome to Mundoria",
            tone: "cleaner",
          }
        : {
            body: [
              "We created Mundoria because finding someone reliable to help with cleaning shouldn’t be another thing to worry about.",
              "Here’s what you can do with your account.",
              [
                "• Book a clean and manage your bookings from your dashboard.",
                "• Follow updates on each visit.",
                "• Message your cleaner.",
                "• Reach our team whenever you need help.",
              ].join("\n"),
              "And you’re not left to figure everything out on your own. There’s a real team behind Mundoria, ready to help.",
            ].join("\n\n"),
            buttonHref: string(data.actionUrl) || dashboardUrl,
            buttonLabel: string(data.actionLabel) || "Visit my dashboard",
            intro: firstName ? `Hello ${firstName}, welcome to Mundoria!` : "Hello, welcome to Mundoria!",
            preview: "Your account is ready.",
            subject: "You’re officially on Mundoria!",
            title: "Your account is ready",
            tone: "customer",
          };
    case "auth.signup_confirmation":
      return {
        body: [
          "It’s lovely to have you with us. Before you get started, please confirm your email address.",
          "Confirming helps keep your account secure and makes sure you receive important updates about your account and bookings.",
          "If you didn’t create a Mundoria account, you can safely ignore this email.",
        ].join("\n\n"),
        buttonHref: string(data.confirmUrl),
        buttonLabel: "Confirm my email",
        intro: firstName ? `Hello ${firstName}, welcome to Mundoria!` : "Hello, welcome to Mundoria!",
        preview: "One quick step and you’re ready to get started.",
        subject: "Confirm your Mundoria account",
        title: "Confirm your email",
        tone: "security",
      };
    case "auth.signup_otp": {
      const otpCode = string(data.otpCode) || "------";
      return {
        body: "Enter this code on the Mundoria signup screen to finish creating your cleaner account. It expires in 15 minutes. If you did not try to sign up, you can ignore this email.",
        cards: [{ label: "Verification code", value: otpCode }],
        intro: firstName ? `Hello ${firstName},` : "Hello,",
        preview: `Your Mundoria code is ${otpCode}`,
        subject: `${otpCode} is your Mundoria verification code`,
        title: "Your verification code",
        tone: "security",
      };
    }
    case "auth.password_reset":
      return {
        body:
          "We received a request to reset your Mundoria password. Use the link below to choose a new one. If you did not ask for this, you can ignore this email. Your password will stay the same.",
        buttonHref: string(data.resetUrl),
        buttonLabel: "Reset my password",
        intro: firstName ? `Hello ${firstName},` : "Hello,",
        preview: "Reset your Mundoria password.",
        subject: "Reset your Mundoria password",
        title: "Reset your password",
        tone: "security",
      };
    case "auth.password_changed":
      return {
        body:
          "Your Mundoria password was changed successfully. If this was you, no further action is needed. If you did not make this change, contact support immediately.",
        buttonHref: `${appUrl}/login`,
        buttonLabel: "Sign in",
        intro: firstName ? `Hi ${firstName},` : "Hi there,",
        preview: "Your Mundoria password was changed.",
        subject: "Your Mundoria password was changed",
        title: "Password changed",
        tone: "security",
      };
    case "auth.email_changed": {
      if (string(data.status) === "confirm") {
        return {
          body: "Confirm this is the new email address for your Mundoria account. The link works once and expires in 24 hours. Until you confirm, your current email stays active.",
          buttonHref: string(data.confirmUrl),
          buttonLabel: "Confirm new email",
          cards: [
            { label: "Current email", value: data.previousEmail },
            { label: "New email", value: data.newEmail },
          ],
          intro: firstName ? `Hi ${firstName},` : "Hi there,",
          preview: "Confirm the new email for your Mundoria account.",
          subject: "Confirm your new Mundoria email",
          title: "Confirm your new email",
          tone: "security",
        };
      }
      const pending = string(data.status) === "requested";
      return {
        body: pending
          ? "Someone requested to change the email on your Mundoria account. We sent a confirmation link to the new address. Your current email stays active until that link is used. If you did not request this, contact support immediately and ignore any confirmation emails."
          : "The email address on your Mundoria account was changed. If you did not request this, contact support immediately.",
        buttonHref: pending ? undefined : `${appUrl}/login`,
        buttonLabel: pending ? undefined : "Sign in",
        cards: [
          { label: "Previous email", value: data.previousEmail },
          { label: pending ? "Requested email" : "New email", value: data.newEmail },
        ],
        preview: pending
          ? "Email change requested on your Mundoria account."
          : "Your Mundoria email address was changed.",
        relatedLinks: [
          { href: FAQ_LINKS.changeEmail, label: "How to change your email" },
        ],
        subject: pending
          ? "Email change requested on your Mundoria account"
          : "Your Mundoria email address was changed",
        title: pending ? "Email change requested" : "Email address changed",
        tone: "security",
      };
    }
    case "auth.account_closed":
      return {
        body:
          "Your Mundoria account has been closed. We are sorry to see you go. If this was a mistake, contact support and we will help you review your options.",
        cards: [
          { label: "Closed account", value: data.email },
          { label: "Closed on", value: data.closedAt },
        ],
        preview: "Your Mundoria account has been closed.",
        subject: "Your Mundoria account has been closed",
        title: "Account closed",
        tone: "security",
      };
    case "auth.admin_invitation":
      return {
        body:
          `${string(data.invitedBy) || "A Mundoria admin"} invited you to join the Mundoria admin panel. This invitation is private, expires soon, and should not be forwarded.`,
        buttonHref: string(data.actionUrl),
        buttonLabel: "Accept admin invitation",
        cards: [
          { label: "Invited email", value: data.email },
          ...(string(data.rolesLabel)
            ? [{ label: "Your role", value: data.rolesLabel }]
            : []),
          { label: "Expires", value: data.expiresAt },
        ],
        intro: firstName ? `Hi ${firstName},` : "Hi there,",
        preview: "You have been invited to administer Mundoria.",
        subject: "Your Mundoria admin invitation",
        title: "Admin invitation",
        tone: "security",
      };
    case "customer.account_created":
      return {
        body: data.serviceName
          ? `We've set up your Mundoria account and prepared your ${string(data.serviceName).toLowerCase()} for ${string(data.scheduledDate)} at ${string(data.scheduledTime)}. Set your password, then check the details and add your card to confirm the booking. Nothing is charged until your cleaner is confirmed.`
          : "We've set up your Mundoria account. Set your password to book cleans, see your visits and manage everything in one place. If you didn't ask us to set this up, you can ignore this email.",
        buttonHref: string(data.setPasswordUrl),
        buttonLabel: "Set your password",
        cards: data.serviceName ? bookingCards(data) : [],
        intro: firstName
          ? `Hi ${firstName}, your Mundoria account is ready.`
          : "Your Mundoria account is ready.",
        preview: "Set your password to get started.",
        subject: "Your Mundoria account is ready",
        title: "Welcome to Mundoria",
        tone: "customer",
      };
    case "customer.booking_prepared":
      return {
        body: `We've prepared your ${string(data.serviceName).toLowerCase()} for ${string(data.scheduledDate)} at ${string(data.scheduledTime)}. Check the details and add your card to confirm. Nothing is charged until your cleaner is confirmed.`,
        buttonHref: string(data.bookingUrl),
        buttonLabel: "Check and confirm",
        cards: bookingCards(data),
        intro: firstName
          ? `Hi ${firstName}, your booking is ready to confirm.`
          : "Your booking is ready to confirm.",
        preview: "Check and confirm your Mundoria booking.",
        subject: "Your Mundoria booking is ready to confirm",
        title: "Booking ready to confirm",
        tone: "customer",
      };
    // Legacy callers use booking_confirmed when the request is received.
    // Only session_confirmed (cleaner acceptance) confirms the actual visit.
    case "customer.booking_confirmed":
    case "customer.booking_requested":
      return {
        body: [
          "Your booking is in, and we’re now matching you with a suitable cleaner for your service and area.",
          "As soon as a cleaner accepts, we’ll email you their details and your visit is confirmed. You don’t need to do anything in the meantime.",
          `Nothing has been charged. Your card is saved: ${holdTimingSentence(Number(data.holdOpenHours) || undefined).replace(/^We’ll/, "we’ll")} If no cleaner can take it, we’ll cancel at no charge and let you know before your visit.`,
          "Questions? Reach us at hello@mundoria.co.uk or call 0121 798 9039.",
        ].join("\n\n"),
        buttonHref: string(data.bookingUrl),
        buttonLabel: "View my booking",
        cards: bookingCards(data),
        intro: firstName ? `Hello ${firstName}, thank you for booking with Mundoria.` : "Thank you for booking with Mundoria.",
        preview: "Your booking is in. We’re matching your cleaner.",
        relatedLinks: [
          {
            href: publicEmailAssetUrl(FAQ_LINKS.whenCharged),
            label: "When will I be charged?",
          },
          {
            href: publicEmailAssetUrl(FAQ_LINKS.cancellationFee),
            label: "Cancellation fees",
          },
        ],
        subject: "We’ve got your Mundoria booking",
        title: "Booking received",
        tone: "customer",
      };
    case "customer.no_cleaner_found":
      return {
        body:
          "We’re sorry. No cleaner was available for this visit, so we’ve cancelled it. You have not been charged. Pick another time and we’ll find you a cleaner.",
        buttonHref: string(data.bookingUrl),
        buttonLabel: "Choose another time",
        cards: bookingCards(data),
        intro: firstName
          ? `Hi ${firstName}, we couldn’t find a cleaner for this visit.`
          : "We couldn’t find a cleaner for this visit.",
        preview: "No cleaner was available. You have not been charged.",
        subject: "We couldn’t find a cleaner for your visit",
        title: "No cleaner available",
        tone: "customer",
      };
    case "customer.booking_incomplete":
      return {
        body: [
          "Looks like you got part-way through booking your clean but didn’t quite finish. No worries, we know days get busy.",
          "Your booking details are still saved, so you can pick up exactly where you left off. Nothing has been charged.",
          "If something held you back or you have a question about the service, just reply to this email and we’ll help.",
        ].join("\n\n"),
        buttonHref: string(data.resumeUrl) || string(data.bookingUrl),
        buttonLabel: "Finish my booking",
        cards: bookingCards(data),
        intro: hello,
        preview: "Your booking details are still saved.",
        subject: "Your Mundoria booking is waiting",
        title: "Still want this clean?",
        tone: "customer",
        unsubscribeUrl: string(data.unsubscribeUrl) || undefined,
      };
    case "customer.cleaner_matched":
      return {
        body: [
          "Your booking is safely with us, and we’re finding a suitable cleaner for your appointment.",
          "Matching isn’t just about who’s free: we look at the service you need and the area where the clean is.",
          "We’ll email you as soon as a cleaner is confirmed. You don’t need to do anything right now. Questions? Reach us at hello@mundoria.co.uk or call 0121 798 9039.",
        ].join("\n\n"),
        buttonHref: string(data.bookingUrl),
        buttonLabel: "View booking status",
        cards: bookingCards(data, data.confirmBy
          ? [{ label: "Confirm by", value: data.confirmBy }]
          : []),
        intro: hello,
        preview: "Your booking is in. We’re looking for a suitable cleaner.",
        subject: "We’re working on your cleaner match",
        title: "Finding your cleaner",
        tone: "customer",
      };
    case "customer.session_confirmed":
      return {
        body: [
          `${string(data.cleanerName) || "Your cleaner"} has accepted your booking, so your visit is confirmed.`,
          "We’ve attached a calendar invite so it’s in your diary. You can message your cleaner and follow updates from your booking page.",
          `${holdTimingSentence(Number(data.holdOpenHours) || undefined).replace(", once a cleaner is confirmed,", "")} If you have any questions before your clean, reach us at hello@mundoria.co.uk or call 0121 798 9039.`,
        ].join("\n\n"),
        buttonHref: string(data.bookingUrl),
        buttonLabel: "View booking details",
        cards: bookingCards(data, [
          { label: "Cleaner", value: data.cleanerName },
        ]),
        intro: firstName ? `Hello ${firstName}, we’ve found your cleaner!` : "We’ve found your cleaner!",
        preview: "Here’s who’s coming to help.",
        subject: "We’ve found your cleaner!",
        title: "Your cleaner is confirmed",
        tone: "customer",
      };
    case "customer.cleaner_en_route":
      return {
        body: "Your cleaner is on the way. You can follow updates from the booking detail page.",
        buttonHref: string(data.bookingUrl),
        buttonLabel: "Track booking",
        cards: bookingCards(data, [{ label: "Cleaner", value: data.cleanerName }]),
        preview: "Your cleaner is on the way.",
        subject: "Your cleaner is on the way",
        title: "Cleaner en route",
        tone: "customer",
      };
    case "customer.cleaner_checked_in":
      return {
        body: "Your cleaner has checked in at the job address and the cleaning is now in progress.",
        buttonHref: string(data.bookingUrl),
        buttonLabel: "View booking",
        cards: bookingCards(data),
        preview: "Your cleaner has checked in.",
        subject: "Your cleaner has checked in",
        title: "Cleaner checked in",
        tone: "customer",
      };
    case "customer.cleaner_checked_out":
    case "customer.checklist_confirmation":
      return {
        body:
          "Your cleaner has marked the job complete. Please review the completion checklist. It is pre-filled as complete, so only change items that were not done.",
        buttonHref: string(data.bookingUrl),
        buttonLabel: "Confirm checklist",
        cards: bookingCards(data),
        preview: "Confirm your completed cleaning checklist.",
        subject: "Please confirm your cleaning checklist",
        title: "Confirm job completion",
        tone: "warning",
      };
    case "customer.checklist_confirmation_reminder":
      return {
        body: `How did your clean go? Please confirm the checklist, or tell us if anything wasn't done. Your card will be charged ${
          string(data.chargeLabel) || "soon"
        }, so let us know before then if something needs putting right.`,
        buttonHref: string(data.bookingUrl),
        buttonLabel: "Confirm or report a problem",
        cards: bookingCards(data, [{ label: "Card charged", value: data.chargeLabel }]),
        preview: "Please confirm your clean, or tell us if anything wasn't done.",
        subject: "Reminder: please confirm your clean",
        title: "How did your clean go?",
        tone: "warning",
      };
    case "customer.booking_completed":
      return {
        body: [
          "One less thing on your to-do list! Your clean has been completed and your payment has been taken.",
          "We hope your space feels a little fresher and more comfortable. Your receipt and booking details are on your booking page.",
          "Thank you for choosing Mundoria.",
        ].join("\n\n"),
        buttonHref: string(data.bookingUrl),
        buttonLabel: "View my booking",
        cards: bookingCards(data, [{ label: "Amount charged", value: data.amount }]),
        intro: hello,
        preview: "Your Mundoria clean has been completed.",
        subject: "That’s a clean taken care of!",
        title: "Clean complete",
        tone: "success",
      };
    case "customer.rating_request":
      return {
        body: [
          "We hope you’re enjoying your freshly cleaned space!",
          "How did everything go? Was the clean what you expected, and is there anything we could have done better? It only takes a minute, and it helps us keep every clean one you can count on.",
          "If you have a moment, a review on Google helps other people find a cleaner they can trust.",
        ].join("\n\n"),
        buttonHref: string(data.bookingUrl),
        buttonLabel: "Share your feedback",
        cards: bookingCards(data),
        intro: hello,
        preview: "Your feedback helps us make Mundoria better.",
        relatedLinks: [{ href: `${GOOGLE_REVIEWS_LISTING_URL}/review`, label: "Leave a Google review" }],
        subject: "How did your cleaning go?",
        title: "How did it go?",
        tone: "customer",
      };
    case "customer.payment_capture_failed":
      return {
        body: [
          "Thanks for booking with Mundoria — your clean went ahead as planned.",
          `We weren’t able to take the payment of ${string(data.amount) || "the visit charge"} from the card on file. Please use the secure link below to update your card or pay so we can close this visit out.`,
          "We’ll also try the card on file again automatically over the next couple of days. Questions? Reach us at hello@mundoria.co.uk or call 0121 798 9039.",
        ].join("\n\n"),
        buttonHref: string(data.paymentUrl) || string(data.bookingUrl),
        buttonLabel: string(data.paymentUrl)?.includes("checkout.stripe.com")
          ? "Pay for this clean"
          : "Update my card",
        cards: bookingCards(data, [
          { label: "Amount due", value: data.amount },
        ]),
        intro: hello,
        preview: "We couldn’t take payment for your clean. Please update your card.",
        relatedLinks: [
          {
            href: publicEmailAssetUrl(FAQ_LINKS.whenCharged),
            label: "When will I be charged?",
          },
        ],
        subject: "Action needed: pay for your Mundoria clean",
        title: "Payment didn’t go through",
        tone: "warning",
      };
    case "customer.booking_cancelled":
      return {
        body: [
          "We’re writing to confirm that your Mundoria booking has been cancelled. We’ve taken it out of your calendar too.",
          string(data.reason) || "Any payment taken for this booking will be refunded where it applies.",
          string(data.restoreUrl)
            ? "Your booking can still go ahead: update your card using the button below and we’ll restore it straight away, as long as there’s still time before the visit."
            : "Plans change, and we’d be happy to help you arrange another clean. If you have questions about the cancellation, reach us at hello@mundoria.co.uk or call 0121 798 9039.",
        ].join("\n\n"),
        buttonHref: string(data.restoreUrl) || string(data.bookingUrl),
        buttonLabel: string(data.restoreUrl) ? "Update card and restore booking" : "View booking",
        cards: bookingCards(data),
        intro: hello,
        preview: "Your booking has been cancelled. Here’s what you need to know.",
        relatedLinks: [
          {
            href: publicEmailAssetUrl(FAQ_LINKS.refundOnCancel),
            label: "Refunds after cancellation",
          },
          {
            href: publicEmailAssetUrl(FAQ_LINKS.cancellationFee),
            label: "Cancellation fees",
          },
        ],
        subject: "An update on your Mundoria booking",
        title: "Booking cancelled",
        tone: "warning",
      };
    case "customer.booking_restore_link":
      return {
        body: [
          `We couldn't take payment for your clean on ${string(data.scheduledDate)} at ${string(data.scheduledTime)}, so it was cancelled. Nothing was charged.`,
          "It can still go ahead. Use the button below to choose a card (or add a new one) and approve the payment. Your booking is restored as soon as the payment is held, and it's only taken the day after your clean.",
          "If you'd rather not, there's nothing you need to do. Questions? Reach us at hello@mundoria.co.uk or call 0121 798 9039.",
        ].join("\n\n"),
        buttonHref: string(data.restoreUrl),
        buttonLabel: "Update card and restore booking",
        cards: bookingCards(data),
        intro: hello,
        preview: "Your booking can still go ahead.",
        subject: "Your Mundoria booking can still go ahead",
        title: "Restore your booking",
        tone: "warning",
      };
    case "customer.booking_reinstated":
      return {
        body: [
          `Good news — we've put your ${string(data.serviceName).toLowerCase() || "clean"} back on for ${string(data.scheduledDate)} at ${string(data.scheduledTime)}.${
            Number(data.visitsCount) > 1
              ? ` We've also reinstated ${Number(data.visitsCount) - 1} later visit${Number(data.visitsCount) > 2 ? "s" : ""} in your series.`
              : ""
          }`,
          string(data.cleanerName)
            ? `We've offered the visit to ${string(data.cleanerName)} and will email you again as soon as they confirm.`
            : "We're now finding you a cleaner and will email you as soon as one is confirmed. You don't need to do anything in the meantime.",
          data.paymentHeld
            ? "Your payment is now held on your card. It's taken the day after your clean, and released if the visit doesn't go ahead."
            : "Nothing has been charged. Your saved card works as before: the hold is placed about 24 hours before your visit, once a cleaner is confirmed.",
          "If this no longer suits you, you can cancel again from your booking page, or reach us at hello@mundoria.co.uk or call 0121 798 9039.",
        ].join("\n\n"),
        buttonHref: string(data.bookingUrl),
        buttonLabel: "View my booking",
        cards: bookingCards(data),
        intro: hello,
        preview: "Your Mundoria booking is back on.",
        subject: "Your Mundoria booking is back on",
        title: "Booking reinstated",
        tone: "success",
      };
    case "customer.refund_issued":
      return {
        body: "A refund has been issued for your booking. Your bank may take a few working days to show it.",
        cards: bookingCards(data, [{ label: "Refund amount", value: data.amount }]),
        preview: "A Mundoria refund has been issued.",
        subject: "Your Mundoria refund has been issued",
        title: "Refund issued",
        tone: "success",
      };
    case "customer.dispute_submitted":
      return {
        body: "We have received your dispute and our team will review the details, evidence, and booking history.",
        buttonHref: string(data.bookingUrl),
        buttonLabel: "View dispute",
        cards: disputeCards(data),
        preview: "Your Mundoria dispute has been submitted.",
        subject: "We received your Mundoria dispute",
        title: "Dispute submitted",
        tone: "warning",
      };
    case "customer.dispute_resolved":
      return {
        body: string(data.resolution) || "Your dispute has been reviewed and marked as resolved.",
        buttonHref: string(data.bookingUrl),
        buttonLabel: "View booking",
        cards: disputeCards(data),
        preview: "Your Mundoria dispute has been resolved.",
        subject: "Your Mundoria dispute has been resolved",
        title: "Dispute resolved",
        tone: "success",
      };
    case "customer.message_received":
    case "cleaner.message_received":
      return {
        body: `${string(data.senderName) || "Someone"} sent you a message about your booking.`,
        buttonHref: string(data.messageUrl),
        buttonLabel: "Open messages",
        cards: bookingCards(data),
        preview: "You have a new Mundoria message.",
        subject: "New Mundoria message",
        title: "New message",
        tone: template.startsWith("cleaner.") ? "cleaner" : "customer",
      };
    case "customer.promo_referral":
      return {
        body: string(data.message) || "You have a Mundoria promo or referral reward ready to use.",
        buttonHref: string(data.actionUrl) || `${appUrl}/booking/new`,
        buttonLabel: "Book a cleaner",
        cards: [
          { label: "Code", value: data.code },
          { label: "Value", value: data.value },
          { label: "Expires", value: data.expiresAt },
        ],
        preview: "Your Mundoria promo is ready.",
        subject: "Your Mundoria promo is ready",
        title: "Promo ready",
        tone: "customer",
        unsubscribeUrl: string(data.unsubscribeUrl) || undefined,
      };
    case "cleaner.application_submitted":
      return {
        body: [
          "Great news! We’ve received your cleaner application. Thank you for taking the time to complete your profile and documents.",
          "Our team will now review your documents and details, and we’ll talk on your onboarding call. If we need anything else, we’ll tell you exactly what.",
          "Once you’re approved and your Stripe payouts are connected, you’ll start receiving job offers that match your services, working areas and availability. You can follow your application from your dashboard.",
        ].join("\n\n"),
        buttonHref: `${appUrl}/cleaner/dashboard`,
        buttonLabel: "View my dashboard",
        cards: [
          { label: "Application reference", value: data.applicationReference },
          { label: "Onboarding call", value: data.interviewWhen },
          { label: "Payout preference", value: data.payoutPreference },
          { label: "Working areas", value: data.workingAreas },
        ],
        intro: hello,
        preview: "Your details are in. Here’s what happens next.",
        subject: "We’ve received your Mundoria application!",
        title: "Application received",
        tone: "cleaner",
      };
    case "cleaner.application_approved":
      return {
        body: [
          "Congratulations, your Mundoria cleaner profile has been approved!",
          "From now on you’ll receive job offers that match your services, working areas and availability. Accept the ones that suit you before they expire, then manage them from your dashboard. Make sure your Stripe payouts are connected so we can pay you.",
          "You’re an independent professional, so you choose the jobs you take. Keep your documents and availability up to date so the offers keep coming.",
        ].join("\n\n"),
        buttonHref: `${appUrl}/cleaner/jobs`,
        buttonLabel: "See my job offers",
        cards: [
          { label: "Certification score", value: data.certificationScore },
        ],
        intro: hello,
        preview: "You’re ready to start receiving cleaning jobs.",
        subject: "You’re approved!",
        title: "You’re approved",
        tone: "success",
      };
    case "cleaner.account_update":
      return {
        body: string(data.body) || "There’s an update on your Mundoria cleaner account.",
        buttonHref: `${appUrl}/cleaner/dashboard`,
        buttonLabel: "Open Mundoria",
        cards: [{ label: "Note from Mundoria", value: data.reason }],
        preview: string(data.title) || "An update on your Mundoria cleaner account.",
        subject: `Mundoria: ${string(data.title) || "account update"}`,
        title: string(data.title) || "Account update",
        tone: "warning",
      };
    case "cleaner.application_needs_info":
      return {
        body: [
          "We need a little more from you. What we need is below.",
          "You can reply or upload what's needed from your Mundoria profile. Once you do, we'll pick it up straight away.",
        ].join("\n\n"),
        buttonHref: `${appUrl}/cleaner/profile`,
        buttonLabel: "Reply or upload",
        cards: [{ label: "What we need", value: data.reason }],
        intro: hello,
        preview: "Mundoria needs a little more information from you.",
        subject: "Action required: more information needed",
        title: "Action required",
        tone: "warning",
      };
    case "cleaner.application_on_hold":
      return data.live
        ? {
            body: [
              "We've paused your Mundoria account from new jobs for now. The reason is below.",
              "We'll be in touch about any jobs you've already accepted. Once this is sorted, we'll put you back on live jobs.",
              "If you have questions, reach us at hello@mundoria.co.uk or call 0121 798 9039.",
            ].join("\n\n"),
            buttonHref: `${appUrl}/cleaner/profile`,
            buttonLabel: "Open my profile",
            cards: [{ label: "Note from Mundoria", value: data.reason }],
            intro: hello,
            preview: "Your account is paused from new jobs for now.",
            subject: "Your Mundoria account is paused from new jobs",
            title: "Paused from live jobs",
            tone: "warning",
          }
        : {
            body: [
              "Thank you for applying to clean with Mundoria. We've put your application on hold for now. This isn't a final decision.",
              "The note below explains why. Once it's sorted, we'll carry on with your review.",
              "If you have questions, reach us at hello@mundoria.co.uk or call 0121 798 9039.",
            ].join("\n\n"),
            buttonHref: `${appUrl}/cleaner/profile`,
            buttonLabel: "View my application",
            cards: [{ label: "Note from Mundoria", value: data.reason }],
            intro: hello,
            preview: "Your application is on hold for now. Here's why.",
            subject: "Your Mundoria application is on hold",
            title: "Application on hold",
            tone: "warning",
          };
    case "cleaner.application_rejected":
      return {
        body: [
          "Thank you for your interest in cleaning with Mundoria and for completing your application.",
          "Our team has reviewed your information and documents, and unfortunately we can’t approve your application at this time. The reason is below.",
          "We know this may be disappointing. If you have questions about the decision, reach us at hello@mundoria.co.uk or call 0121 798 9039.",
        ].join("\n\n"),
        buttonHref: `${appUrl}/cleaner/profile`,
        buttonLabel: "View my application",
        cards: [{ label: "Reason", value: data.reason }],
        intro: hello,
        preview: "We’ve reviewed your application and have an update to share.",
        subject: "An update on your Mundoria cleaner application",
        title: "Application not approved",
        tone: "warning",
      };
    case "cleaner.job_offer":
      return {
        body: [
          "A cleaning job matches your services, working areas and availability.",
          "Please read the details and accept or decline before the offer expires. If you don’t respond in time, it goes to another cleaner.",
          "Once you accept, you’ll see the full address and the customer’s instructions.",
        ].join("\n\n"),
        buttonHref: string(data.jobUrl),
        buttonLabel: "View and accept",
        // Cleaners don't see earnings on job offers yet, so no earnings
        // card here (or in the data the senders pass).
        cards: bookingCards(data, [
          { label: "Respond by", value: data.respondBy },
        ]),
        intro: hello,
        preview: "A cleaning job matches your services and area.",
        subject: "New Mundoria job offer: please accept or decline",
        title: "You have a new job offer",
        tone: "cleaner",
      };
    case "cleaner.job_accepted":
      return {
        body: [
          "Thanks for accepting. This job is now yours, and we’ve attached a calendar invite.",
          "Before the visit, please check the following.",
          "• The address and access notes\n• The customer’s instructions\n• The supplies and equipment you’ll need",
          "On the day, update your status in the app when you’re on your way, when you arrive and when you finish.",
          "If something needs attention, contact the Mundoria team.",
        ].join("\n\n"),
        buttonHref: string(data.jobUrl),
        buttonLabel: "View job details",
        cards: bookingCards(data),
        intro: hello,
        preview: "The details to keep handy.",
        subject: "Your Mundoria job is confirmed",
        title: "Job confirmed",
        tone: "cleaner",
      };
    case "cleaner.job_cancelled":
      return {
        body: [
          "We’re letting you know as soon as possible that this Mundoria job has been cancelled. We’ve taken it out of your calendar.",
          string(data.reason) || "If the cancellation affects your earnings, it will show in your account.",
          "If you have questions about this cancellation, reach us at hello@mundoria.co.uk or call 0121 798 9039.",
        ].join("\n\n"),
        buttonHref: string(data.jobUrl),
        buttonLabel: "Visit my dashboard",
        cards: bookingCards(data),
        intro: hello,
        preview: "Here are the details and what happens next.",
        subject: "Your Mundoria job has been cancelled",
        title: "Job cancelled",
        tone: "warning",
      };
    case "cleaner.rating_hold":
      return {
        body:
          "A low customer rating is on hold for 48 hours. You can dispute it if the issue is inaccurate or needs review.",
        buttonHref: `${appUrl}/cleaner/performance`,
        buttonLabel: "Review rating",
        cards: [
          { label: "Mood", value: data.mood },
          { label: "Dispute deadline", value: data.disputeDeadline },
        ],
        preview: "A rating is on hold for review.",
        subject: "A Mundoria rating is on hold",
        title: "Rating hold opened",
        tone: "warning",
      };
    case "cleaner.payout_scheduled":
    case "cleaner.payout_completed":
    case "cleaner.payout_failed":
      return payoutTemplate(template, data, appUrl);
    case "cleaner.stripe_connect_reminder":
      return {
        body:
          "Set up payouts in Mundoria so we can send earnings after completed jobs. Your bank details go straight to Stripe.",
        buttonHref: string(data.connectUrl) || `${appUrl}/cleaner/dashboard`,
        buttonLabel: "Set up payouts",
        preview: "Set up payouts to get paid.",
        subject: "Set up Mundoria payouts",
        title: "Set up payouts",
        tone: "warning",
      };
    case "admin.cleaner_application_submitted":
      return {
        body: `${string(data.cleanerName) || "Someone"} has applied to clean with Mundoria and booked a 30-minute onboarding call. Please look at their documents before the call so you know if anything is missing (photo ID, right to work, DBS and tax reference).`,
        buttonHref: string(data.cleanerUrl) || `${appUrl}/admin/cleaners`,
        buttonLabel: "Open their application",
        cards: [
          { label: "Name", value: data.cleanerName },
          { label: "Email", value: data.cleanerEmail },
          { label: "Onboarding call", value: data.interviewWhen },
          { label: "Years of experience", value: data.yearsExperience },
          { label: "Application reference", value: data.applicationReference },
        ],
        intro: "Hi team,",
        preview: "A cleaner has applied and booked an onboarding call.",
        subject: `New cleaner application${data.cleanerName ? `: ${data.cleanerName}` : ""}`,
        title: "A cleaner has applied",
        tone: "admin",
      };
    case "admin.user_signed_up": {
      const roleLabel =
        string(data.role) === "cleaner" ? "cleaner" : "customer";
      return {
        body:
          roleLabel === "cleaner"
            ? `${string(data.userName) || "Someone"} just created a cleaner account. They still need to finish onboarding (documents and an interview) before they can take jobs. Open their profile if you want to follow progress.`
            : `${string(data.userName) || "Someone"} just created a customer account. No action is needed unless you want to say hello or they get in touch. Open their profile if you need their details.`,
        buttonHref: string(data.profileUrl) || `${appUrl}/admin/customers`,
        buttonLabel:
          roleLabel === "cleaner" ? "Open their cleaner profile" : "Open their customer profile",
        cards: [
          { label: "Name", value: data.userName },
          { label: "Email", value: data.userEmail },
          { label: "Account type", value: roleLabel === "cleaner" ? "Cleaner" : "Customer" },
        ],
        intro: "Hi team,",
        preview:
          roleLabel === "cleaner"
            ? "A new cleaner account was created."
            : "A new customer account was created.",
        subject:
          roleLabel === "cleaner"
            ? `New cleaner: ${string(data.userName) || string(data.userEmail) || "signup"}`
            : `New customer: ${string(data.userName) || string(data.userEmail) || "signup"}`,
        title:
          roleLabel === "cleaner"
            ? "A new cleaner signed up"
            : "A new customer signed up",
        tone: "admin",
      };
    }
    case "admin.dispute_created":
    case "admin.no_show_alert":
    case "admin.payout_failure":
    case "admin.refund_action_required":
    case "admin.geofence_override_requested":
    case "admin.daily_summary":
    case "admin.alert":
      return {
        body:
          string(data.body) ||
          "Something on Mundoria needs a look from the team. Open the link below for the full picture.",
        buttonHref: string(data.actionUrl) || `${appUrl}/admin/dashboard`,
        buttonLabel: string(data.actionLabel) || "Open in Mundoria",
        cards: adminCards(data),
        intro: string(data.intro) || "Hi team,",
        preview: string(data.preview) || string(data.title) || "Mundoria team update",
        subject: string(data.subject) || string(data.title) || "Mundoria team update",
        title: string(data.title) || "Mundoria team update",
        tone: "admin",
      };
    case "outreach.message":
      // Lead follow-ups (lib/outreach). Body may hold several paragraphs
      // separated by blank lines; the footer carries the unsubscribe link.
      return {
        body: string(data.body),
        buttonHref: string(data.actionUrl) || undefined,
        buttonLabel: string(data.actionLabel) || "Book your clean",
        intro: firstName ? `Hi ${firstName},` : "Hi there,",
        preview: string(data.preview) || string(data.body).slice(0, 110),
        subject: string(data.subject) || "A quick note from Mundoria",
        title: string(data.subject) || "A quick note from Mundoria",
        tone: string(data.audience) === "cleaner" ? "cleaner" : "customer",
        signoff: string(data.audience) === "cleaner" ? "Here’s to new opportunities,\nThe Mundoria Team" : undefined,
        unsubscribeUrl: string(data.unsubscribeUrl) || undefined,
      };
    case "system.generic":
    default:
      return {
        body: string(data.body) || "You have a new Mundoria notification.",
        buttonHref: string(data.actionUrl),
        buttonLabel: string(data.actionLabel) || "Open Mundoria",
        cards: Object.entries(data)
          .filter(
            ([key]) =>
              !["body", "actionUrl", "actionLabel", "appUrl", "preview", "securityNote", "subject", "title", "tone"].includes(
                key,
              ),
          )
          .map(([label, value]) => ({ label: humanize(label), value })),
        preview: string(data.preview) || string(data.subject) || "Mundoria notification.",
        subject: string(data.subject) || "Mundoria notification",
        title: string(data.title) || string(data.subject) || "Mundoria notification",
        // Callers can pass tone: "admin" for ops mail; default stays customer-facing.
        tone: string(data.tone) === "admin" ? "admin" : "customer",
      };
  }
}

function payoutTemplate(template: EmailTemplateId, data: Record<string, unknown>, appUrl: string): TemplateContext {
  const failed = template === "cleaner.payout_failed";
  const completed = template === "cleaner.payout_completed";
  const firstName = string(data.firstName);
  return {
    body: failed
      ? "We couldn’t send your payout. Please check your Stripe Express account details, or contact the Mundoria team and we’ll help."
      : completed
        ? [
            "Your Mundoria payout has been sent to your Stripe account.",
            "Stripe then pays it to your bank on its own schedule. Newer accounts usually wait about 7 days, and your bank may take a day or two more. You can follow it in your Stripe dashboard.",
            "Thank you for the work you do on Mundoria.",
          ].join("\n\n")
        : "We’ve started your payout for this period. It goes through Stripe, and we’ll email you again once it’s been sent.",
    buttonHref: `${appUrl}/cleaner/earnings`,
    buttonLabel: failed ? "Check my payout details" : "View my payouts",
    cards: [
      { label: "Amount", value: data.amount },
      { label: "Period", value: data.period },
      { label: "Stripe transfer", value: data.transferId },
    ],
    intro: firstName ? `Hello ${firstName},` : "Hello,",
    preview: failed ? "Your payout didn’t go through." : completed ? "Here are the details." : "We’ve started your payout.",
    subject: failed
      ? "Your Mundoria payout didn’t go through"
      : completed
        ? "Your Mundoria payout has been sent"
        : "Your Mundoria payout is being processed",
    title: failed ? "Payout failed" : completed ? "Payout sent" : "Payout processing",
    tone: failed ? "warning" : "success",
  };
}

function renderBase(context: TemplateContext, data: Record<string, unknown>): RenderedEmail {
  const cards = (context.cards ?? []).filter(
    (card) =>
      card.value !== undefined &&
      card.value !== null &&
      String(card.value).trim() !== "",
  );
  const logoUrl = publicEmailAssetUrl(MUNDORIA_WORDMARK_SRC);
  const appUrl =
    string(data.appUrl) || process.env.NEXT_PUBLIC_APP_URL || PRODUCTION_SITE_URL;
  const supportEmail = resolveSupportEmail();
  const isAdmin = context.tone === "admin";
  const hasIntro = Boolean(context.intro?.trim());
  const titleBlock = `<h1 class="email-title" style="margin:0 0 16px;font-family:Georgia,'Times New Roman',serif;font-size:24px;line-height:1.3;font-weight:500;letter-spacing:-0.02em;color:#1c133b;">${escapeHtml(context.title)}</h1>`;
  const introBlock = hasIntro
    ? `<p class="email-intro" style="margin:0 0 16px;font-size:18px;line-height:1.55;font-weight:600;color:#1c133b;">${escapeHtml(context.intro!)}</p>`
    : "";
  // Admin briefings keep a greeting and a clear heading. Customer mail uses one or the other.
  const lead = isAdmin
    ? `${introBlock}${titleBlock}`
    : hasIntro
      ? introBlock
      : titleBlock;
  const signoff = isAdmin
    ? `<p class="email-signoff" style="margin:28px 0 0;font-size:16px;line-height:1.6;color:#1c133b;">Thank you,<br>the Mundoria desk</p>`
    : `<p class="email-signoff" style="margin:28px 0 0;font-size:16px;line-height:1.6;color:#1c133b;">${escapeHtml(
        context.signoff ?? "Here’s to cleaning you can count on,\nThe Mundoria Team",
      ).replace(/\n/g, "<br>")}</p>`;
  const footerPrimary = isAdmin
    ? `<p style="margin:0 0 14px;">This note is for the Mundoria team. Please don’t forward it to customers. You can also find it in the <a href="${escapeAttribute(appUrl)}/admin/dashboard" style="color:#b8894e;font-weight:600;text-decoration:underline;">admin home</a>.</p>`
    : `<p style="margin:0 0 14px;">Questions? Write to us at <a href="mailto:${escapeAttribute(supportEmail)}" style="color:#b8894e;font-weight:600;text-decoration:underline;">${escapeHtml(supportEmail)}</a> or visit <a href="${escapeAttribute(appUrl)}" style="color:#b8894e;font-weight:600;text-decoration:underline;">mundoria.co.uk</a>.</p>`;
  const footerSocial = isAdmin ? "" : renderSocialLinks();
  const footerLegal = isAdmin
    ? `<p class="email-legal" style="margin:16px 0 0;color:#9a94a8;font-size:11px;">Mundoria · admin notification</p>`
    : `<p class="email-legal" style="margin:16px 0 0;color:#9a94a8;font-size:11px;">Mundoria · trusted cleaning, clearly managed</p>${
        context.unsubscribeUrl
          ? `<p class="email-legal" style="margin:8px 0 0;color:#9a94a8;font-size:11px;">Don’t want these emails? <a href="${escapeAttribute(context.unsubscribeUrl)}" style="color:#9a94a8;text-decoration:underline;">Unsubscribe</a>.</p>`
          : ""
      }`;

  const html = `<!doctype html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="light dark">
    <meta name="supported-color-schemes" content="light dark">
    <title>${escapeHtml(context.subject)}</title>
    <style>
      :root { color-scheme: light dark; supported-color-schemes: light dark; }
      @media (prefers-color-scheme: dark) {
        .email-page, .email-page > tbody > tr > td { background-color: #141226 !important; }
        .email-shell { background-color: #141226 !important; }
        .email-logo { background-color: transparent !important; }
        .email-title, .email-intro, .email-row-value, .email-signoff { color: #f7f5fb !important; }
        .email-copy, .email-meta, .email-detail-line { color: #d9d3ea !important; }
        .email-row-label { color: #a89fc0 !important; }
        .email-cta, .email-cta a, .email-help a, .email-social a { color: #e0b87a !important; }
        .email-footer, .email-legal { color: #a89fc0 !important; }
        .email-note { color: #c4bdd8 !important; }
      }
      [data-ogsc] .email-title, [data-ogsc] .email-intro, [data-ogsc] .email-row-value, [data-ogsc] .email-signoff { color: #f7f5fb !important; }
      [data-ogsc] .email-copy, [data-ogsc] .email-meta, [data-ogsc] .email-footer, [data-ogsc] .email-legal, [data-ogsc] .email-row-label, [data-ogsc] .email-detail-line { color: #d9d3ea !important; }
      [data-ogsc] .email-cta, [data-ogsc] .email-cta a, [data-ogsc] .email-help a, [data-ogsc] .email-social a { color: #e0b87a !important; }
      [data-ogsb] .email-page, [data-ogsb].email-page, [data-ogsb] .email-shell { background-color: #141226 !important; }
    </style>
  </head>
  <body class="email-page" style="margin:0;padding:0;background:#ffffff;font-family:Arial,Helvetica,sans-serif;color:#1c133b;">
    <div style="display:none;overflow:hidden;line-height:1px;opacity:0;max-height:0;max-width:0;">${escapeHtml(context.preview)}</div>
    <table role="presentation" class="email-page" width="100%" cellspacing="0" cellpadding="0" bgcolor="#ffffff" style="background:#ffffff;">
      <tr>
        <td align="center" style="padding:0;">
          <table role="presentation" class="email-shell" width="100%" cellspacing="0" cellpadding="0" bgcolor="#ffffff" style="max-width:560px;table-layout:fixed;background:#ffffff;">
            <tr>
              <td align="center" style="padding:40px 28px 24px;">
                <img class="email-logo" alt="Mundoria" height="40" src="${escapeAttribute(logoUrl)}" style="display:block;border:0;outline:none;text-decoration:none;height:40px;width:198px;" width="198" />
              </td>
            </tr>
            <tr>
              <td style="padding:4px 28px 0;text-align:left;word-wrap:break-word;overflow-wrap:anywhere;">
                ${lead}
                ${renderEmailCopy(context.body)}
                ${cards.length ? renderCards(cards) : ""}
                ${
                  context.buttonHref
                    ? renderButton(
                        context.buttonHref,
                        context.buttonLabel ?? "Open Mundoria",
                        context.tone === "security",
                      )
                    : ""
                }
                ${renderRelatedLinks(context.relatedLinks)}
                ${renderSecurityNote(data)}
                ${signoff}
              </td>
            </tr>
            <tr>
              <td class="email-footer" align="center" style="padding:36px 28px 40px;color:#8a8498;font-size:12px;line-height:1.7;text-align:center;">
                ${footerPrimary}
                ${footerSocial}
                ${footerLegal}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return {
    html,
    preview: context.preview,
    subject: context.subject,
    text: renderText(context, cards, supportEmail, appUrl, string(data.securityNote)),
  };
}

// Keep authored line breaks in both formats. Only line-leading markers create
// lists, so punctuation in ordinary sentences, dates and prices stays intact.
function renderEmailCopy(body: string, detail = false) {
  const blocks: { tag: "p" | "ul" | "ol"; lines: string[]; start?: number }[] = [];
  let current: (typeof blocks)[number] | undefined;
  for (const raw of body.split(/\r\n?|\n/)) {
    const line = raw.trim();
    if (!line) {
      current = undefined;
      continue;
    }
    const marker = /^(?:[•*-]|(\d{1,3})[.)])\s+(.+)$/.exec(line);
    const number = marker?.[1] ? Number(marker[1]) : undefined;
    const tag = !marker ? "p" : number === undefined ? "ul" : "ol";
    if (
      !current ||
      current.tag !== tag ||
      (number !== undefined && number !== (current.start ?? 1) + current.lines.length)
    ) {
      current = { tag, lines: [], start: number };
      blocks.push(current);
    }
    current.lines.push(marker ? marker[2] : line);
  }

  const typography = detail
    ? "font-size:15px;line-height:1.5;color:#1c133b;"
    : "font-size:16px;line-height:1.6;color:#4a4460;";
  return blocks.map(({ tag, lines, start }, index) => {
    const margin = index ? "14px" : "0";
    if (tag === "p") {
      const copy = lines.map((line) => {
        const field = /^([A-Za-z][A-Za-z ’'-]{0,34}:)\s+(.+)$/.exec(line);
        return field ? `<strong>${escapeHtml(field[1])}</strong> ${escapeHtml(field[2])}` : escapeHtml(line);
      }).join("<br>");
      return `<p class="email-copy" style="margin:${margin} 0 0;${typography}">${copy}</p>`;
    }
    const numbering = start !== undefined && start !== 1 ? ` start="${start}"` : "";
    const items = lines.map((line, i) =>
      `<li style="margin:0 0 ${i === lines.length - 1 ? 0 : 8}px;padding-left:4px;">${escapeHtml(line)}</li>`,
    ).join("");
    return `<${tag}${numbering} class="email-copy" style="margin:${margin} 0 0 24px;padding:0;list-style-position:outside;${typography}">${items}</${tag}>`;
  }).join("");
}

function renderCardValue(value: string) {
  if (/[\r\n]/.test(value)) {
    return `<div style="margin-top:4px;">${renderEmailCopy(value, true)}</div>`;
  }
  return `<span class="email-row-value" style="color:#1c133b;font-weight:600;"> ${escapeHtml(value)}</span>`;
}

function renderCards(cards: Array<{ label: string; value?: unknown }>) {
  // Soft detail list, spacing only, no boxed rows or heavy rules.
  return `<table role="presentation" class="email-details" width="100%" cellspacing="0" cellpadding="0" style="margin-top:22px;table-layout:fixed;">
    ${cards
      .map(
        (card) => `<tr>
          <td class="email-detail-line" style="padding:0 0 10px;font-size:15px;line-height:1.5;color:#4a4460;">
            <span class="email-row-label" style="color:#8a8498;">${escapeHtml(card.label)}:</span>
            ${renderCardValue(formatValue(card.value))}
          </td>
        </tr>`,
      )
      .join("")}
  </table>`;
}

function renderSocialLinks() {
  // Match site footer order and default profiles (circular navy icons).
  const links = [
    {
      href:
        process.env.NEXT_PUBLIC_FACEBOOK_URL?.trim() ||
        "https://www.facebook.com/people/Mundoria/61593293454130/",
      icon: "/images/social/facebook.svg",
      label: "Facebook",
    },
    {
      href:
        process.env.NEXT_PUBLIC_INSTAGRAM_URL?.trim() ||
        "https://www.instagram.com/mundoria.uk",
      icon: "/images/social/instagram.svg",
      label: "Instagram",
    },
    {
      href:
        process.env.NEXT_PUBLIC_TIKTOK_URL?.trim() ||
        "https://www.tiktok.com/@mundoriauk",
      icon: "/images/social/tiktok.svg",
      label: "TikTok",
    },
    {
      href:
        process.env.NEXT_PUBLIC_LINKEDIN_URL?.trim() ||
        "https://www.linkedin.com/company/mundoria",
      icon: "/images/social/linkedin.svg",
      label: "LinkedIn",
    },
  ];

  const cells = links
    .map((link) => {
      const src = publicEmailAssetUrl(link.icon);
      return `<td style="padding:0 6px;">
        <a href="${escapeAttribute(link.href)}" style="text-decoration:none;" title="${escapeAttribute(link.label)}">
          <img alt="${escapeAttribute(link.label)}" height="36" src="${escapeAttribute(src)}" style="display:block;border:0;height:36px;width:36px;" width="36" />
        </a>
      </td>`;
    })
    .join("");

  return `<table role="presentation" class="email-social" cellspacing="0" cellpadding="0" style="margin:0 auto 8px;">
    <tr>
      <td style="padding:0 10px 0 0;font-size:13px;font-weight:700;color:#1c133b;vertical-align:middle;">Follow us</td>
      ${cells}
    </tr>
  </table>`;
}

/** Never surface retired CleanScape addresses in customer mail. */
function resolveSupportEmail() {
  const raw = process.env.SUPPORT_EMAIL?.trim() || "hello@mundoria.co.uk";
  if (/cleanscape/i.test(raw)) return "hello@mundoria.co.uk";
  return raw;
}

/** Warm text CTA, open letter style, not a boxed button. */
function renderButton(href: string, label: string, showExpiry = false) {
  return `<p class="email-cta" style="margin:26px 0 0;font-size:16px;line-height:1.5;">
    <a class="email-cta" href="${escapeAttribute(href)}" style="color:#b8894e;font-weight:700;text-decoration:underline;">${escapeHtml(label)}</a>
  </p>${
    showExpiry
      ? `<p class="email-meta" style="margin:10px 0 0;font-size:13px;line-height:1.5;color:#8a8498;">This link stays active for 2 days.</p>`
      : ""
  }`;
}

function renderSecurityNote(data: Record<string, unknown>) {
  if (!data.securityNote) return "";
  return `<p class="email-note" style="margin:18px 0 0;font-size:13px;line-height:1.55;color:#6b6588;">${escapeHtml(String(data.securityNote)).replace(/\r\n?|\n/g, "<br>")}</p>`;
}

function renderRelatedLinks(
  links?: Array<{ href: string; label: string }>,
) {
  if (!links?.length) return "";
  const items = links
    .map(
      (link) =>
        `<a href="${escapeAttribute(link.href)}" style="color:#b8894e;font-weight:600;text-decoration:underline;">${escapeHtml(link.label)}</a>`,
    )
    .join("<br>");
  return `<p class="email-help" style="margin:16px 0 0;font-size:13px;line-height:1.55;color:#6b6588;">More detail<br>${items}</p>`;
}

function renderText(
  context: TemplateContext,
  cards: Array<{ label: string; value?: unknown }>,
  supportEmail: string,
  appUrl: string,
  securityNote: string,
) {
  const isAdmin = context.tone === "admin";
  return [
    "Mundoria",
    context.intro,
    isAdmin || !context.intro ? context.title : "",
    context.body.replace(/\r\n?/g, "\n"),
    ...cards.map((card) => {
      const value = formatValue(card.value);
      return `${card.label}:${/[\r\n]/.test(value) ? "\n" : " "}${value}`;
    }),
    context.buttonHref
      ? `${context.buttonLabel ?? "Open Mundoria"}: ${context.buttonHref}`
      : "",
    context.buttonHref && context.tone === "security"
      ? "This link stays active for 2 days."
      : "",
    ...(context.relatedLinks ?? []).map(
      (link) => `${link.label}: ${link.href}`,
    ),
    securityNote,
    isAdmin
      ? "Thank you, the Mundoria desk"
      : (context.signoff ?? "Here’s to cleaning you can count on,\nThe Mundoria Team"),
    context.unsubscribeUrl ? `Unsubscribe: ${context.unsubscribeUrl}` : "",
    isAdmin
      ? `This note is for the Mundoria team. Please don’t forward it to customers. Admin home: ${appUrl}/admin/dashboard`
      : `Questions? ${supportEmail}`,
    isAdmin ? "" : "Follow us: Facebook, Instagram, TikTok, LinkedIn",
    isAdmin
      ? "Mundoria · admin notification"
      : "Mundoria · trusted cleaning, clearly managed",
  ]
    .filter(Boolean)
    .join("\n\n");
}

function bookingCards(
  data: Record<string, unknown>,
  extra: Array<{ label: string; value?: unknown }> = [],
) {
  return [
    { label: "Service", value: data.serviceName ?? data.serviceType },
    { label: "Date", value: data.scheduledDate ?? data.date },
    { label: "Time", value: data.scheduledTime ?? data.time },
    { label: "Address", value: data.address },
    { label: "Amount", value: data.amount },
    { label: "Booking ID", value: data.bookingId },
    ...extra,
  ];
}

function disputeCards(data: Record<string, unknown>) {
  return [
    { label: "Booking ID", value: data.bookingId },
    { label: "Issue", value: data.categoryPath ?? data.type },
    { label: "Status", value: data.status },
  ];
}

function adminCards(data: Record<string, unknown>) {
  if (Array.isArray(data.cards)) {
    return data.cards as Array<{ label: string; value?: unknown }>;
  }
  return [
    { label: "Name", value: data.customerName ?? data.cleanerName ?? data.userName ?? data.name },
    { label: "Customer", value: data.customerName },
    { label: "Cleaner", value: data.cleanerName },
    { label: "Email", value: data.email ?? data.userEmail ?? data.cleanerEmail },
    { label: "Phone", value: data.phone },
    { label: "When", value: data.scheduledDate ?? data.when },
    { label: "Time", value: data.scheduledTime ?? data.time },
    { label: "Amount", value: data.amount },
  ];
}

function firstNameFrom(value: string) {
  return value.trim().split(/\s+/)[0] ?? "";
}

function humanize(value: string) {
  return value
    .replace(/[_-]/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatValue(value: unknown) {
  if (Array.isArray(value)) return value.join(", ");
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return String(value ?? "");
}

function string(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

const PRODUCTION_SITE_URL = "https://www.mundoria.co.uk";

function publicEmailAssetUrl(path: string) {
  const configured = (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "");
  const host = configured.replace(/^https?:\/\//, "").split("/")[0] ?? "";
  const hostname = host.split(":")[0]?.toLowerCase() ?? "";
  const isRetired =
    hostname === "cleanscapeuk.com" ||
    hostname === "www.cleanscapeuk.com" ||
    hostname === "mundoria.com" ||
    hostname === "www.mundoria.com";
  const isPublic =
    configured.startsWith("https://") &&
    !hostname.startsWith("localhost") &&
    !hostname.startsWith("127.0.0.1") &&
    !isRetired;
  const origin = !isPublic
    ? PRODUCTION_SITE_URL
    : hostname === "mundoria.co.uk"
      ? PRODUCTION_SITE_URL
      : configured;
  return `${origin}${path.startsWith("/") ? path : `/${path}`}`;
}

export function escapeHtml(value: string) {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;",
      })[character] ?? character,
  );
}

function escapeAttribute(value: string) {
  return escapeHtml(value).replace(/`/g, "&#096;");
}
