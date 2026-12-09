/**
 * Purpose tags
 *
 * A small fixed vocabulary describing what an expense line item was FOR. They
 * are assigned once per line item (at ingestion, or by the backfill for older
 * receipts) and reused by every signal, so matching a rule against stored
 * receipts never needs a model call per receipt.
 *
 * "other" means the item could not be placed in a more specific bucket.
 */
export const PURPOSE_TAG_HINTS = {
  "home repair": "fixing or maintaining a home: plumbing parts, electrical parts, patching, paint for repairs, contractor repair work",
  "home improvement": "upgrades, remodeling, fixtures, tools, lumber, flooring, landscaping, appliances installed in a home",
  "office supplies": "paper, pens, ink, desk items, shipping supplies for work",
  software: "apps, software licenses, SaaS, cloud and hosting, domain names, digital subscriptions used for work",
  equipment: "computers, phones, cameras, machinery, and other durable gear",
  travel: "flights, trains, tolls, parking away from home, travel booking fees",
  lodging: "hotels, short-term rentals, campsites",
  meals: "restaurants, cafes, takeout, coffee shops, catering",
  transportation: "rideshare, taxi, transit, fuel, parking, car rental",
  vehicle: "car parts, repairs, maintenance, oil, tires, registration, car wash",
  medical: "doctor, dentist, pharmacy, prescriptions, glasses, therapy, medical supplies, health products",
  charity: "donations and charitable gifts",
  education: "tuition, courses, books for study, training, certifications",
  "professional services": "legal, accounting, consulting, design, and contractor fees",
  utilities: "electricity, gas, water, trash, sewer",
  "phone and internet": "mobile plans, home internet, phone bills",
  childcare: "daycare, babysitting, kids' activities, school fees",
  pet: "pet food, vet, grooming, supplies",
  groceries: "food and household consumables from a grocery store",
  clothing: "clothes, shoes, accessories, uniforms",
  entertainment: "movies, streaming, games, events, hobbies",
  "personal care": "haircuts, salon, cosmetics, toiletries, gym memberships",
  gifts: "presents for others, cards, flowers",
  shipping: "postage, couriers, freight",
  insurance: "insurance premiums",
  fees: "bank fees, service charges, interest, memberships, permits, taxes paid",
  other: "does not clearly fit any other tag",
} as const

export type PurposeTag = keyof typeof PURPOSE_TAG_HINTS

export const PURPOSE_TAGS = Object.keys(PURPOSE_TAG_HINTS) as [PurposeTag, ...PurposeTag[]]

export const PURPOSE_TAG_PROMPT_LIST = PURPOSE_TAGS.map((tag) => `- ${tag}: ${PURPOSE_TAG_HINTS[tag]}`).join("\n")

/** The model used for tagging, rule resolution, and the optional "look closer" pass. */
export const PURPOSE_MODEL = "gpt-6-luna"

/** An item with no tags, or only "other", is one the tags could not place. */
export function hasSpecificPurposeTag(tags: readonly string[] | null | undefined): boolean {
  return (tags ?? []).some((tag) => tag && tag !== "other")
}
