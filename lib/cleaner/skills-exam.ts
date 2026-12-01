/**
 * The quiz cleaners take during onboarding. This file has no answers: it's
 * shown in the browser. Marking happens on the server (skills-exam-key.ts).
 */
export const SKILLS_EXAM_PASS_SCORE = 9;
/** Failed checks in a row before the quiz locks. */
export const SKILLS_EXAM_MAX_FAILS = 3;
export const SKILLS_EXAM_LOCK_HOURS = 24;

/** Where to re-read for each topic. */
export const SKILLS_EXAM_TOPIC_HELP: Record<string, string> = {
  "Caring for surfaces": "Cleaning skills: delicate surfaces need gentle tools and suitable products.",
  "Chemical safety": "How Mundoria works: the point about bleach and product warnings.",
  "Cleaning order": "Cleaning skills: the order you work in a room and a home.",
  "Customer cancellations": "How Mundoria works: what to do when a visit changes at the door.",
  "Emergencies and cancelling": "How Mundoria works: you do the visit yourself, and tell Mundoria early if you can't.",
  "Payments and bookings on Mundoria": "How Mundoria works: keep payment and future bookings on Mundoria.",
  "Reporting damage": "How Mundoria works: the point about damage.",
  "Responding to job offers": "How Mundoria works: offers and the respond-by time.",
  "Running over time": "How Mundoria works: agreeing priorities and extra time.",
  "Starting a visit": "How Mundoria works: agreeing priorities before you start.",
};

export type SkillsExamAnswer = number | number[];

export type SkillsExamQuestion = {
  id: string;
  prompt: string;
  options: string[];
  /** Several options are right; the cleaner ticks all of them. */
  multi?: boolean;
  selectLabel?: string;
  /** What the question covers, shown when it's answered wrongly. */
  topic: string;
};

export const TRAINING_PAGES = [
  {
    id: "intro",
    title: "How Mundoria works",
  },
  {
    id: "situations",
    title: "What would you do?",
  },
  {
    id: "skills",
    title: "Cleaning skills",
  },
  {
    id: "charter",
    title: "The Mundoria Pro charter",
  },
] as const;

export const CHARTER_AGREEMENTS = [
  "I will honour appointments I have accepted, except in a real emergency, and I will not send someone else in my place.",
  "I will follow the booking brief and work to a high standard, using suitable products and equipment.",
  "I will keep payment and future bookings on Mundoria, and I will not arrange them privately with the customer.",
] as const;

export const SKILLS_EXAM_QUESTIONS: SkillsExamQuestion[] = [
  {
    id: "cancel",
    topic: "Customer cancellations",
    prompt:
      "A customer cancels a few minutes before the start, as you arrive. What should you do?",
    options: [
      "Insist they keep the appointment",
      "Report the customer for inappropriate behaviour",
      "Message Mundoria in the app and follow what it says about the cancellation",
      "Ask them to pay you in cash for the journey",
    ],
  },
  {
    id: "emergency",
    topic: "Emergencies and cancelling",
    prompt:
      "You have an emergency and cannot make an appointment you already accepted. What should you do?",
    options: [
      "Cancel it in the app as early as you can, and tell Mundoria",
      "Wait until the start time and see if you can still get there",
      "Ask a friend to do the clean for you",
      "Message only the customer and sort it privately",
    ],
  },
  {
    id: "arrival",
    topic: "Starting a visit",
    prompt: "What is the first thing you do at the home?",
    options: [
      "Start cleaning straight away",
      "Introduce yourself, agree what matters most, then start",
      "Ask for a drink and check your messages before you begin",
    ],
  },
  {
    id: "overtime",
    topic: "Running over time",
    prompt: "A deep clean will not finish in the booked time. What should you do?",
    options: [
      "Leave without saying what is left",
      "Tell the customer what is left and add extra time only if they agree",
      "Keep working, then add the extra hours afterwards without asking",
    ],
  },
  {
    id: "damage",
    topic: "Reporting damage",
    prompt:
      "You notice damage, or something gets damaged during the visit. What should you do?",
    options: [
      "Offer a private cash refund",
      "Tell Mundoria in the app as soon as you can",
      "Wait to see if the customer complains",
    ],
  },
  {
    id: "offer",
    topic: "Responding to job offers",
    prompt: "An offer appears in the Mundoria Pro app. What do you do?",
    options: [
      "Accept or decline it before the respond-by time",
      "Leave it until after the appointment time",
      "Message the customer off the app to negotiate a different price",
      "Accept it even if you already know you cannot attend",
    ],
  },
  {
    id: "order",
    topic: "Cleaning order",
    prompt: "Which steps are right when you clean a house?",
    selectLabel: "Select both answers.",
    options: [
      "Start from the highest surfaces and work down",
      "Start from the floor and move up",
      "Clean the dirtiest spots first",
      "Begin with the cleaner areas, then the dirtier ones",
    ],
    multi: true,
  },
  {
    id: "bedroom",
    topic: "Cleaning order",
    prompt: "A sensible order in a bedroom is:",
    options: [
      "Clear, then dust, then hoover and mop",
      "Dust, then hoover and mop, then clear",
      "Hoover and mop, then clear, then dust",
    ],
  },
  {
    id: "bleach",
    topic: "Chemical safety",
    prompt: "Should you use bleach without the customer’s permission?",
    options: ["Yes", "No"],
  },
  {
    id: "hazard",
    topic: "Chemical safety",
    prompt: "A warning triangle on a cleaning product means it is:",
    options: [
      "Organic",
      "Expensive",
      "Dangerous",
      "Something that must be kept in the fridge",
    ],
  },
  {
    id: "hob",
    topic: "Caring for surfaces",
    prompt: "How do you clean a glass induction hob?",
    options: [
      "Soft sponge and a suitable cleaner",
      "Hard brush and bleach",
      "Metal scrubber",
    ],
  },
  {
    id: "offplatform",
    topic: "Payments and bookings on Mundoria",
    prompt: "A customer asks to pay you directly and book you privately next time. What do you do?",
    options: [
      "Agree, if the price is the same",
      "Explain that payment and future bookings stay on Mundoria",
      "Take cash this once and tell Mundoria afterwards",
    ],
  },
];

const SITUATION_IDS = ["cancel", "emergency", "arrival", "overtime", "damage", "offer"];
const SKILL_IDS = ["order", "bedroom", "bleach", "hazard", "hob", "offplatform"];

/** Topics behind the given question ids, without repeats. */
export function topicsForQuestions(ids: string[]) {
  return Array.from(
    new Set(
      ids
        .map((id) => SKILLS_EXAM_QUESTIONS.find((question) => question.id === id)?.topic)
        .filter((topic): topic is string => Boolean(topic)),
    ),
  );
}

export function questionsForPage(pageId: (typeof TRAINING_PAGES)[number]["id"]) {
  const ids = pageId === "situations" ? SITUATION_IDS : pageId === "skills" ? SKILL_IDS : [];
  return ids
    .map((id) => SKILLS_EXAM_QUESTIONS.find((question) => question.id === id))
    .filter((question): question is SkillsExamQuestion => Boolean(question));
}

export function answerIsComplete(
  question: SkillsExamQuestion,
  answer: SkillsExamAnswer | undefined,
) {
  if (answer === undefined) return false;
  if (question.multi) {
    return Array.isArray(answer) && answer.length > 0;
  }
  return typeof answer === "number";
}
