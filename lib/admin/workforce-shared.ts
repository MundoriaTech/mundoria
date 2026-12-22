/** Workforce report constants safe to use in the browser. */

export const WORKFORCE_GROUPS = ["Approved and ready", "Submitted, checks in progress", "Application not submitted"] as const;
export type WorkforceGroup = (typeof WORKFORCE_GROUPS)[number];

export const CONTACT_OUTCOMES = {
  left_message: "Left a message",
  no_answer: "No answer",
  not_interested: "Not interested",
  other: "Other",
  reached: "Spoke to them",
  will_finish: "Will finish their application",
} as const;
export type ContactOutcome = keyof typeof CONTACT_OUTCOMES;
