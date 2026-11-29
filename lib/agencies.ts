import type { Mission } from "@/lib/mission";

/** How each kind of flight is described: in a banner, in a sentence, and why the app thinks so. */
export const MISSIONS: Record<Mission, { short: string; line: string; why: string }> = {
  larvicide: {
    short: "treating water for larvae",
    line: "Probably treating water for larvae",
    why: "A helicopter in daylight puts larvicide on standing water, where mosquito larvae live.",
  },
  adulticide: {
    short: "spraying for adult mosquitoes",
    line: "Probably spraying for adult mosquitoes",
    why: "After sunset, aircraft lay a fine mist over a wide area while adult mosquitoes are flying.",
  },
  unclear: {
    short: "",
    line: "Purpose not clear",
    why: "A fixed-wing aircraft in daylight may be in transit, training or surveying.",
  },
};

/**
 * What each agency says about its own aerial work, read from its own pages on 2026-11-28.
 * Each sentence is shown as written here. Where an agency does not name a product, the app
 * says nothing rather than guess. No agency publishes which product is on which flight; the
 * notice page is where the real answer for today is.
 */
export type Agency = {
  /** Where the agency posts what it is treating, and where. */
  notice?: { label: string; href: string };
  /** Shown when the flight looks like a daytime larvicide run. */
  larvicide?: string;
  /** Shown when the flight looks like a night spray for adult mosquitoes. */
  adulticide?: string;
};

const AGENCIES: Readonly<Record<string, Agency>> = {
  "Sarasota County Mosquito Management": {
    notice: { label: "Sarasota County's planned mission map", href: "https://sarasotamv.net/PublicMap/" },
    adulticide:
      "Sarasota County's contractor sprays from a twin-engine airplane after dark, at about 300 ft. Older county notices name naled (Dibrom); the county's page has tonight's mission.",
  },
  "Manatee County Mosquito Control": {
    notice: { label: "Manatee County's spray schedule", href: "https://www.manateemosquito.com/complaints/" },
    larvicide:
      "Manatee County says its daytime helicopters typically drop Bti granules (VectoBac, Summit Bti), and sometimes methoprene (Altosid) or spinosad (Natular).",
    adulticide: "Manatee County lists Dibrom (naled), Fyfanon (malathion) and Imperium for spraying from the air at night.",
  },
  "Hillsborough County Mosquito Management": {
    notice: {
      label: "Hillsborough County's treatment map",
      href: "https://hillsborough.maps.arcgis.com/apps/instant/basic/index.html?appid=7c3ad3cb043640ada0963dcd44daf468",
    },
    larvicide:
      "Hillsborough County says helicopters flying low in the daytime are treating for larvae: granules over marshes (Altosid, FourStar Bti, Natular, VectoBac, VectoMax) and liquid Bti over neighbourhoods.",
    adulticide: "Hillsborough County says it sprays Dibrom (naled) after sunset and before sunrise, from helicopters at about 150 ft.",
  },
  "Charlotte County Mosquito Control": {
    notice: {
      label: "Charlotte County's treatment page",
      href: "https://www.charlottecountyfl.gov/departments/public-works/mosquito-aquatic-weed/mosquito-aquatic-weed-treatment.stml",
    },
    adulticide: "Charlotte County lists Dibrom (naled) as its only product sprayed from the air, after sunset.",
  },
  "Lee County Mosquito Control": {
    notice: { label: "Lee County's treatment map", href: "https://leecountymcdfl.gov/treatment-area" },
    larvicide: "Lee County says its daytime aircraft do not treat directly over residential areas. It does not name the products.",
    adulticide: "Lee County sprays from helicopters and airplanes between sunset and 2 a.m. It does not name the products.",
  },
  "Pinellas County Mosquito Control": {
    notice: { label: "Pinellas County's treatment map", href: "https://experience.arcgis.com/experience/cad2b31586ac441c95d639f5e7983e78" },
    larvicide: "Pinellas County says its helicopter drops granules only: Bti or Bs, spinosad or methoprene.",
    adulticide: "Pinellas County says it does not spray for adult mosquitoes from the air, so a night flight is something else.",
  },
  "Pasco County Mosquito Control": {
    notice: { label: "Pasco County's daily treatments", href: "https://pascomosquito.org/daily-treatments" },
    larvicide: "Pasco County says its daytime helicopters drop granules over wetlands, and spray a liquid that is usually water and Bti over neighbourhoods.",
    adulticide: "Pasco County sprays from helicopters after sunset, in grid-like passes. It does not name the product.",
  },
  "Collier Mosquito Control": {
    notice: { label: "Collier's treatment map", href: "https://cmcd.org/map/" },
    larvicide: "Collier lists Bti, Bs, spinosad and growth regulators (VectoBac, VectoLex, VectoMax, Natular), as liquid or granules.",
    adulticide: "Collier lists Dibrom (naled), Duet HD and Merus, sprayed from about 300 ft, mostly after dark.",
  },
};

/** For the tests: every name here must be a name the watch list can produce. */
export const AGENCY_NAMES = Object.keys(AGENCIES);

export function agencyOf(owner: string): Agency | undefined {
  return Object.hasOwn(AGENCIES, owner) ? AGENCIES[owner] : undefined;
}
