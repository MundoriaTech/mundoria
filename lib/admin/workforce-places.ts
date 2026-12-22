/**
 * Reference places for the workforce coverage report: towns and Birmingham
 * neighbourhoods within about 50 miles of Birmingham, with the postcode
 * districts that make them up (from postcodes.io, December 2026).
 */
export type WorkforcePlace = { districts: string[]; lat: number; lng: number; name: string };

export const BIRMINGHAM_CENTRE = { lat: 52.4862, lng: -1.8904 };
export const RECRUITMENT_RADIUS_MILES = 50;

export const WORKFORCE_PLACES: WorkforcePlace[] = [
  { districts: ["B3", "B1", "B4", "B2", "B5", "B19", "B18", "B15", "B16", "B12", "B7", "B6", "B9", "B10"], lat: 52.4797, lng: -1.9027, name: "Birmingham city centre" },
  { districts: ["B23", "B24", "B42", "B43", "B44", "B20", "B6"], lat: 52.53, lng: -1.87, name: "North Birmingham (Erdington, Kingstanding, Perry Barr)" },
  { districts: ["B8", "B9", "B25", "B26", "B33", "B34", "B35", "B36", "B37"], lat: 52.49, lng: -1.79, name: "East Birmingham (Yardley, Hodge Hill, Castle Bromwich)" },
  { districts: ["B29", "B30", "B31", "B38", "B45"], lat: 52.415, lng: -1.95, name: "South Birmingham (Selly Oak, Northfield, Kings Norton)" },
  { districts: ["B11", "B12", "B13", "B14", "B27", "B28"], lat: 52.44, lng: -1.86, name: "Moseley / Hall Green / Sparkhill" },
  { districts: ["B15", "B16", "B17", "B32"], lat: 52.46, lng: -1.96, name: "Edgbaston / Harborne / Quinton" },
  { districts: ["B72", "B73", "B75", "B74", "B76"], lat: 52.564, lng: -1.825, name: "Sutton Coldfield" },
  { districts: ["B91", "B92", "B90"], lat: 52.4128, lng: -1.7781, name: "Solihull" },
  { districts: ["B70", "B71", "B69", "B66", "B21", "B67"], lat: 52.5187, lng: -1.9945, name: "West Bromwich" },
  { districts: ["B69", "B68", "B67", "B70", "B65", "B66"], lat: 52.498, lng: -2.011, name: "Oldbury / Smethwick" },
  { districts: ["DY1", "DY2", "DY4", "B69", "DY3"], lat: 52.5123, lng: -2.0811, name: "Dudley" },
  { districts: ["WS1", "WS2", "WS5", "WS4", "WS3", "WS10"], lat: 52.5862, lng: -1.9829, name: "Walsall" },
  { districts: ["WV1", "WV2", "WV3", "WV4", "WV10", "WV6"], lat: 52.5862, lng: -2.1288, name: "Wolverhampton" },
  { districts: ["B63", "B62", "B64", "B32", "B65"], lat: 52.4497, lng: -2.0503, name: "Halesowen" },
  { districts: ["DY8", "DY9", "DY5"], lat: 52.456, lng: -2.147, name: "Stourbridge" },
  { districts: ["B60", "B61"], lat: 52.335, lng: -2.061, name: "Bromsgrove" },
  { districts: ["B97", "B98"], lat: 52.306, lng: -1.945, name: "Redditch" },
  { districts: ["WS13", "WS14"], lat: 52.6816, lng: -1.8317, name: "Lichfield" },
  { districts: ["B79", "B77", "B78"], lat: 52.6337, lng: -1.695, name: "Tamworth" },
  { districts: ["WS11", "WS12", "WS6"], lat: 52.691, lng: -2.03, name: "Cannock" },
  { districts: ["CV1", "CV5", "CV6", "CV3", "CV4"], lat: 52.4068, lng: -1.5197, name: "Coventry" },
  { districts: ["CV11", "CV10"], lat: 52.523, lng: -1.468, name: "Nuneaton" },
  { districts: ["CV8"], lat: 52.342, lng: -1.58, name: "Kenilworth" },
  { districts: ["CV31", "CV32", "CV34"], lat: 52.285, lng: -1.536, name: "Leamington Spa / Warwick" },
  { districts: ["CV23", "CV21", "CV22"], lat: 52.3708, lng: -1.265, name: "Rugby" },
  { districts: ["CV37"], lat: 52.1917, lng: -1.7083, name: "Stratford-upon-Avon" },
  { districts: ["DY11", "DY10"], lat: 52.388, lng: -2.249, name: "Kidderminster" },
  { districts: ["WR1", "WR2", "WR5", "WR4", "WR3"], lat: 52.192, lng: -2.22, name: "Worcester" },
  { districts: ["TF3", "TF4", "TF2"], lat: 52.6766, lng: -2.4469, name: "Telford" },
  { districts: ["ST16", "ST17", "ST18"], lat: 52.807, lng: -2.117, name: "Stafford" },
  { districts: ["DE14", "DE15", "DE13"], lat: 52.802, lng: -1.637, name: "Burton upon Trent" },
  { districts: ["LE10"], lat: 52.541, lng: -1.373, name: "Hinckley" },
  { districts: ["LE1", "LE3", "LE4", "LE2", "LE5"], lat: 52.6369, lng: -1.1398, name: "Leicester" },
  { districts: ["DE1", "DE22", "DE23", "DE21"], lat: 52.9225, lng: -1.4746, name: "Derby" },
  { districts: ["ST4", "ST1"], lat: 53.0027, lng: -2.1794, name: "Stoke-on-Trent" },
  { districts: ["SY3", "SY2", "SY1"], lat: 52.7073, lng: -2.7553, name: "Shrewsbury" },
  { districts: ["WR11"], lat: 52.092, lng: -1.947, name: "Evesham" },
  { districts: ["OX16", "OX17"], lat: 52.0629, lng: -1.3398, name: "Banbury" },
  { districts: ["GL50", "GL51", "GL53", "GL52"], lat: 51.8994, lng: -2.0783, name: "Cheltenham" },
  { districts: ["NN1", "NN5", "NN2", "NN4", "NN7"], lat: 52.2405, lng: -0.9027, name: "Northampton" },
];
