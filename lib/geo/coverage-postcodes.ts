/**
 * Postcode districts outside Birmingham that cleaners can pick as working
 * areas. Birmingham's districts live in lib/seo/marketing.ts because they
 * also drive the Birmingham SEO pages; these cities have no pages yet.
 */
export type CoverageDistrict = { city: string; name: string; prefix: string };

const district = (city: string, prefix: string, name: string): CoverageDistrict => ({
  city,
  name,
  prefix,
});

export const COVENTRY_POSTCODES: readonly CoverageDistrict[] = [
  district("Coventry", "CV1", "City Centre"),
  district("Coventry", "CV2", "Wyken, Walsgrave & Stoke"),
  district("Coventry", "CV3", "Cheylesmore, Whitley & Binley"),
  district("Coventry", "CV4", "Canley & Tile Hill"),
  district("Coventry", "CV5", "Allesley, Coundon & Earlsdon"),
  district("Coventry", "CV6", "Foleshill, Radford & Holbrooks"),
  district("Coventry", "CV7", "Keresley & Meriden"),
  district("Coventry", "CV8", "Kenilworth"),
];

export const NOTTINGHAM_POSTCODES: readonly CoverageDistrict[] = [
  district("Nottingham", "NG1", "City Centre"),
  district("Nottingham", "NG2", "West Bridgford & The Meadows"),
  district("Nottingham", "NG3", "Sneinton, St Ann's & Mapperley"),
  district("Nottingham", "NG4", "Carlton & Gedling"),
  district("Nottingham", "NG5", "Arnold & Sherwood"),
  district("Nottingham", "NG6", "Bulwell"),
  district("Nottingham", "NG7", "Lenton, Radford & Hyson Green"),
  district("Nottingham", "NG8", "Wollaton & Aspley"),
  district("Nottingham", "NG9", "Beeston & Stapleford"),
  district("Nottingham", "NG10", "Long Eaton"),
  district("Nottingham", "NG11", "Clifton & Ruddington"),
  district("Nottingham", "NG12", "Radcliffe on Trent & Cotgrave"),
  district("Nottingham", "NG14", "Calverton & Burton Joyce"),
  district("Nottingham", "NG15", "Hucknall"),
  district("Nottingham", "NG16", "Eastwood & Kimberley"),
];

export const WOLVERHAMPTON_POSTCODES: readonly CoverageDistrict[] = [
  district("Wolverhampton", "WV1", "City Centre"),
  district("Wolverhampton", "WV2", "Blakenhall & Ettingshall"),
  district("Wolverhampton", "WV3", "Merridale & Penn Fields"),
  district("Wolverhampton", "WV4", "Penn"),
  district("Wolverhampton", "WV5", "Wombourne"),
  district("Wolverhampton", "WV6", "Tettenhall"),
  district("Wolverhampton", "WV7", "Albrighton"),
  district("Wolverhampton", "WV8", "Codsall"),
  district("Wolverhampton", "WV9", "Pendeford"),
  district("Wolverhampton", "WV10", "Bushbury & Fordhouses"),
  district("Wolverhampton", "WV11", "Wednesfield"),
  district("Wolverhampton", "WV12", "Willenhall North"),
  district("Wolverhampton", "WV13", "Willenhall"),
  district("Wolverhampton", "WV14", "Bilston"),
];

/** Picker order after Birmingham. */
export const CITY_COVERAGE_POSTCODES: readonly CoverageDistrict[] = [
  ...COVENTRY_POSTCODES,
  ...NOTTINGHAM_POSTCODES,
  ...WOLVERHAMPTON_POSTCODES,
];
