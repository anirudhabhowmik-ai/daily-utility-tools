"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import ToolShell from "../ToolShell";

/* -------------------------------------------------------------------------- */
/*  Types                                                                     */
/* -------------------------------------------------------------------------- */

type PlaceKind = "capital" | "city" | "zone";

type Place = {
  id: string;
  name: string;
  country: string;
  code: string;
  timezone: string;
  kind: PlaceKind;
  rank: number;
  nName: string;
  nCountry: string;
  nAlt: string;
  nCountryAlias: string;
  nTz: string;
};

type Parts = { y: number; mo: number; d: number; h: number; mi: number; s: number };

type SortMode = "added" | "name" | "time" | "favorites";

type IconName =
  | "search"
  | "star"
  | "close"
  | "copy"
  | "sun"
  | "moon"
  | "plus"
  | "check"
  | "globe"
  | "clock";

/* -------------------------------------------------------------------------- */
/*  Data                                                                      */
/* -------------------------------------------------------------------------- */

// [ISO country code, capital, IANA time zone]
const COUNTRIES: Array<[string, string, string]> = [
  ["AF", "Kabul", "Asia/Kabul"],
  ["AL", "Tirana", "Europe/Tirane"],
  ["DZ", "Algiers", "Africa/Algiers"],
  ["AD", "Andorra la Vella", "Europe/Andorra"],
  ["AO", "Luanda", "Africa/Luanda"],
  ["AG", "Saint John's", "America/Antigua"],
  ["AR", "Buenos Aires", "America/Argentina/Buenos_Aires"],
  ["AM", "Yerevan", "Asia/Yerevan"],
  ["AU", "Canberra", "Australia/Sydney"],
  ["AT", "Vienna", "Europe/Vienna"],
  ["AZ", "Baku", "Asia/Baku"],
  ["BS", "Nassau", "America/Nassau"],
  ["BH", "Manama", "Asia/Bahrain"],
  ["BD", "Dhaka", "Asia/Dhaka"],
  ["BB", "Bridgetown", "America/Barbados"],
  ["BY", "Minsk", "Europe/Minsk"],
  ["BE", "Brussels", "Europe/Brussels"],
  ["BZ", "Belmopan", "America/Belize"],
  ["BJ", "Porto-Novo", "Africa/Porto-Novo"],
  ["BT", "Thimphu", "Asia/Thimphu"],
  ["BO", "La Paz", "America/La_Paz"],
  ["BA", "Sarajevo", "Europe/Sarajevo"],
  ["BW", "Gaborone", "Africa/Gaborone"],
  ["BR", "Brasília", "America/Sao_Paulo"],
  ["BN", "Bandar Seri Begawan", "Asia/Brunei"],
  ["BG", "Sofia", "Europe/Sofia"],
  ["BF", "Ouagadougou", "Africa/Ouagadougou"],
  ["BI", "Gitega", "Africa/Bujumbura"],
  ["CV", "Praia", "Atlantic/Cape_Verde"],
  ["KH", "Phnom Penh", "Asia/Phnom_Penh"],
  ["CM", "Yaoundé", "Africa/Douala"],
  ["CA", "Ottawa", "America/Toronto"],
  ["CF", "Bangui", "Africa/Bangui"],
  ["TD", "N'Djamena", "Africa/Ndjamena"],
  ["CL", "Santiago", "America/Santiago"],
  ["CN", "Beijing", "Asia/Shanghai"],
  ["CO", "Bogotá", "America/Bogota"],
  ["KM", "Moroni", "Indian/Comoro"],
  ["CG", "Brazzaville", "Africa/Brazzaville"],
  ["CD", "Kinshasa", "Africa/Kinshasa"],
  ["CR", "San José", "America/Costa_Rica"],
  ["CI", "Yamoussoukro", "Africa/Abidjan"],
  ["HR", "Zagreb", "Europe/Zagreb"],
  ["CU", "Havana", "America/Havana"],
  ["CY", "Nicosia", "Asia/Nicosia"],
  ["CZ", "Prague", "Europe/Prague"],
  ["DK", "Copenhagen", "Europe/Copenhagen"],
  ["DJ", "Djibouti", "Africa/Djibouti"],
  ["DM", "Roseau", "America/Dominica"],
  ["DO", "Santo Domingo", "America/Santo_Domingo"],
  ["EC", "Quito", "America/Guayaquil"],
  ["EG", "Cairo", "Africa/Cairo"],
  ["SV", "San Salvador", "America/El_Salvador"],
  ["GQ", "Malabo", "Africa/Malabo"],
  ["ER", "Asmara", "Africa/Asmara"],
  ["EE", "Tallinn", "Europe/Tallinn"],
  ["SZ", "Mbabane", "Africa/Mbabane"],
  ["ET", "Addis Ababa", "Africa/Addis_Ababa"],
  ["FJ", "Suva", "Pacific/Fiji"],
  ["FI", "Helsinki", "Europe/Helsinki"],
  ["FR", "Paris", "Europe/Paris"],
  ["GA", "Libreville", "Africa/Libreville"],
  ["GM", "Banjul", "Africa/Banjul"],
  ["GE", "Tbilisi", "Asia/Tbilisi"],
  ["DE", "Berlin", "Europe/Berlin"],
  ["GH", "Accra", "Africa/Accra"],
  ["GR", "Athens", "Europe/Athens"],
  ["GD", "St. George's", "America/Grenada"],
  ["GT", "Guatemala City", "America/Guatemala"],
  ["GN", "Conakry", "Africa/Conakry"],
  ["GW", "Bissau", "Africa/Bissau"],
  ["GY", "Georgetown", "America/Guyana"],
  ["HT", "Port-au-Prince", "America/Port-au-Prince"],
  ["HN", "Tegucigalpa", "America/Tegucigalpa"],
  ["HU", "Budapest", "Europe/Budapest"],
  ["IS", "Reykjavik", "Atlantic/Reykjavik"],
  ["IN", "New Delhi", "Asia/Kolkata"],
  ["ID", "Jakarta", "Asia/Jakarta"],
  ["IR", "Tehran", "Asia/Tehran"],
  ["IQ", "Baghdad", "Asia/Baghdad"],
  ["IE", "Dublin", "Europe/Dublin"],
  ["IL", "Jerusalem", "Asia/Jerusalem"],
  ["IT", "Rome", "Europe/Rome"],
  ["JM", "Kingston", "America/Jamaica"],
  ["JP", "Tokyo", "Asia/Tokyo"],
  ["JO", "Amman", "Asia/Amman"],
  ["KZ", "Astana", "Asia/Almaty"],
  ["KE", "Nairobi", "Africa/Nairobi"],
  ["KI", "Tarawa", "Pacific/Tarawa"],
  ["KW", "Kuwait City", "Asia/Kuwait"],
  ["KG", "Bishkek", "Asia/Bishkek"],
  ["LA", "Vientiane", "Asia/Vientiane"],
  ["LV", "Riga", "Europe/Riga"],
  ["LB", "Beirut", "Asia/Beirut"],
  ["LS", "Maseru", "Africa/Maseru"],
  ["LR", "Monrovia", "Africa/Monrovia"],
  ["LY", "Tripoli", "Africa/Tripoli"],
  ["LI", "Vaduz", "Europe/Vaduz"],
  ["LT", "Vilnius", "Europe/Vilnius"],
  ["LU", "Luxembourg", "Europe/Luxembourg"],
  ["MG", "Antananarivo", "Indian/Antananarivo"],
  ["MW", "Lilongwe", "Africa/Blantyre"],
  ["MY", "Kuala Lumpur", "Asia/Kuala_Lumpur"],
  ["MV", "Malé", "Indian/Maldives"],
  ["ML", "Bamako", "Africa/Bamako"],
  ["MT", "Valletta", "Europe/Malta"],
  ["MH", "Majuro", "Pacific/Majuro"],
  ["MR", "Nouakchott", "Africa/Nouakchott"],
  ["MU", "Port Louis", "Indian/Mauritius"],
  ["MX", "Mexico City", "America/Mexico_City"],
  ["FM", "Palikir", "Pacific/Pohnpei"],
  ["MD", "Chișinău", "Europe/Chisinau"],
  ["MC", "Monaco", "Europe/Monaco"],
  ["MN", "Ulaanbaatar", "Asia/Ulaanbaatar"],
  ["ME", "Podgorica", "Europe/Podgorica"],
  ["MA", "Rabat", "Africa/Casablanca"],
  ["MZ", "Maputo", "Africa/Maputo"],
  ["MM", "Naypyidaw", "Asia/Yangon"],
  ["NA", "Windhoek", "Africa/Windhoek"],
  ["NR", "Yaren", "Pacific/Nauru"],
  ["NP", "Kathmandu", "Asia/Kathmandu"],
  ["NL", "Amsterdam", "Europe/Amsterdam"],
  ["NZ", "Wellington", "Pacific/Auckland"],
  ["NI", "Managua", "America/Managua"],
  ["NE", "Niamey", "Africa/Niamey"],
  ["NG", "Abuja", "Africa/Lagos"],
  ["KP", "Pyongyang", "Asia/Pyongyang"],
  ["MK", "Skopje", "Europe/Skopje"],
  ["NO", "Oslo", "Europe/Oslo"],
  ["OM", "Muscat", "Asia/Muscat"],
  ["PK", "Islamabad", "Asia/Karachi"],
  ["PW", "Ngerulmud", "Pacific/Palau"],
  ["PS", "Ramallah", "Asia/Hebron"],
  ["PA", "Panama City", "America/Panama"],
  ["PG", "Port Moresby", "Pacific/Port_Moresby"],
  ["PY", "Asunción", "America/Asuncion"],
  ["PE", "Lima", "America/Lima"],
  ["PH", "Manila", "Asia/Manila"],
  ["PL", "Warsaw", "Europe/Warsaw"],
  ["PT", "Lisbon", "Europe/Lisbon"],
  ["QA", "Doha", "Asia/Qatar"],
  ["RO", "Bucharest", "Europe/Bucharest"],
  ["RU", "Moscow", "Europe/Moscow"],
  ["RW", "Kigali", "Africa/Kigali"],
  ["KN", "Basseterre", "America/St_Kitts"],
  ["LC", "Castries", "America/St_Lucia"],
  ["VC", "Kingstown", "America/St_Vincent"],
  ["WS", "Apia", "Pacific/Apia"],
  ["SM", "San Marino", "Europe/San_Marino"],
  ["ST", "São Tomé", "Africa/Sao_Tome"],
  ["SA", "Riyadh", "Asia/Riyadh"],
  ["SN", "Dakar", "Africa/Dakar"],
  ["RS", "Belgrade", "Europe/Belgrade"],
  ["SC", "Victoria", "Indian/Mahe"],
  ["SL", "Freetown", "Africa/Freetown"],
  ["SG", "Singapore", "Asia/Singapore"],
  ["SK", "Bratislava", "Europe/Bratislava"],
  ["SI", "Ljubljana", "Europe/Ljubljana"],
  ["SB", "Honiara", "Pacific/Guadalcanal"],
  ["SO", "Mogadishu", "Africa/Mogadishu"],
  ["ZA", "Pretoria", "Africa/Johannesburg"],
  ["KR", "Seoul", "Asia/Seoul"],
  ["SS", "Juba", "Africa/Juba"],
  ["ES", "Madrid", "Europe/Madrid"],
  ["LK", "Colombo", "Asia/Colombo"],
  ["SD", "Khartoum", "Africa/Khartoum"],
  ["SR", "Paramaribo", "America/Paramaribo"],
  ["SE", "Stockholm", "Europe/Stockholm"],
  ["CH", "Bern", "Europe/Zurich"],
  ["SY", "Damascus", "Asia/Damascus"],
  ["TW", "Taipei", "Asia/Taipei"],
  ["TJ", "Dushanbe", "Asia/Dushanbe"],
  ["TZ", "Dodoma", "Africa/Dar_es_Salaam"],
  ["TH", "Bangkok", "Asia/Bangkok"],
  ["TL", "Dili", "Asia/Dili"],
  ["TG", "Lomé", "Africa/Lome"],
  ["TO", "Nukuʻalofa", "Pacific/Tongatapu"],
  ["TT", "Port of Spain", "America/Port_of_Spain"],
  ["TN", "Tunis", "Africa/Tunis"],
  ["TR", "Ankara", "Europe/Istanbul"],
  ["TM", "Ashgabat", "Asia/Ashgabat"],
  ["TV", "Funafuti", "Pacific/Funafuti"],
  ["UG", "Kampala", "Africa/Kampala"],
  ["UA", "Kyiv", "Europe/Kiev"],
  ["AE", "Abu Dhabi", "Asia/Dubai"],
  ["GB", "London", "Europe/London"],
  ["US", "Washington, D.C.", "America/New_York"],
  ["UY", "Montevideo", "America/Montevideo"],
  ["UZ", "Tashkent", "Asia/Tashkent"],
  ["VU", "Port Vila", "Pacific/Efate"],
  ["VA", "Vatican City", "Europe/Vatican"],
  ["VE", "Caracas", "America/Caracas"],
  ["VN", "Hanoi", "Asia/Ho_Chi_Minh"],
  ["YE", "Sana'a", "Asia/Aden"],
  ["ZM", "Lusaka", "Africa/Lusaka"],
  ["ZW", "Harare", "Africa/Harare"],
  // Territories and special regions
  ["HK", "Hong Kong", "Asia/Hong_Kong"],
  ["MO", "Macao", "Asia/Macau"],
  ["PR", "San Juan", "America/Puerto_Rico"],
  ["GU", "Hagåtña", "Pacific/Guam"],
  ["NC", "Nouméa", "Pacific/Noumea"],
  ["PF", "Papeete", "Pacific/Tahiti"],
  ["BM", "Hamilton", "Atlantic/Bermuda"],
  ["KY", "George Town", "America/Cayman"],
  ["FO", "Tórshavn", "Atlantic/Faroe"],
  ["IM", "Douglas", "Europe/Isle_of_Man"],
  ["GI", "Gibraltar", "Europe/Gibraltar"],
];

// [city, ISO country code, IANA time zone, optional extra search words]
const CITIES: Array<[string, string, string, string?]> = [
  // United States
  ["New York", "US", "America/New_York", "nyc manhattan brooklyn"],
  ["Los Angeles", "US", "America/Los_Angeles", "la"],
  ["Chicago", "US", "America/Chicago"],
  ["Houston", "US", "America/Chicago"],
  ["Austin", "US", "America/Chicago"],
  ["Dallas", "US", "America/Chicago"],
  ["Phoenix", "US", "America/Phoenix"],
  ["Philadelphia", "US", "America/New_York"],
  ["San Francisco", "US", "America/Los_Angeles", "sf bay area"],
  ["San Diego", "US", "America/Los_Angeles"],
  ["Seattle", "US", "America/Los_Angeles"],
  ["Las Vegas", "US", "America/Los_Angeles"],
  ["Miami", "US", "America/New_York"],
  ["Boston", "US", "America/New_York"],
  ["Atlanta", "US", "America/New_York"],
  ["Detroit", "US", "America/Detroit"],
  ["Denver", "US", "America/Denver"],
  ["Anchorage", "US", "America/Anchorage"],
  ["Honolulu", "US", "Pacific/Honolulu", "hawaii"],
  // Canada
  ["Toronto", "CA", "America/Toronto"],
  ["Vancouver", "CA", "America/Vancouver"],
  ["Montreal", "CA", "America/Toronto"],
  ["Calgary", "CA", "America/Edmonton"],
  ["Winnipeg", "CA", "America/Winnipeg"],
  ["Halifax", "CA", "America/Halifax"],
  ["St. John's", "CA", "America/St_Johns", "newfoundland"],
  // Latin America
  ["Guadalajara", "MX", "America/Mexico_City"],
  ["Monterrey", "MX", "America/Monterrey"],
  ["Tijuana", "MX", "America/Tijuana"],
  ["Cancún", "MX", "America/Cancun"],
  ["São Paulo", "BR", "America/Sao_Paulo"],
  ["Rio de Janeiro", "BR", "America/Sao_Paulo", "rio"],
  ["Manaus", "BR", "America/Manaus"],
  ["Salvador", "BR", "America/Bahia"],
  ["Fortaleza", "BR", "America/Fortaleza"],
  ["Recife", "BR", "America/Recife"],
  ["Córdoba", "AR", "America/Argentina/Cordoba"],
  ["Medellín", "CO", "America/Bogota"],
  // Europe
  ["Manchester", "GB", "Europe/London"],
  ["Birmingham", "GB", "Europe/London"],
  ["Liverpool", "GB", "Europe/London"],
  ["Edinburgh", "GB", "Europe/London", "scotland"],
  ["Glasgow", "GB", "Europe/London", "scotland"],
  ["Marseille", "FR", "Europe/Paris"],
  ["Lyon", "FR", "Europe/Paris"],
  ["Nice", "FR", "Europe/Paris"],
  ["Munich", "DE", "Europe/Berlin", "munchen"],
  ["Frankfurt", "DE", "Europe/Berlin"],
  ["Hamburg", "DE", "Europe/Berlin"],
  ["Milan", "IT", "Europe/Rome", "milano"],
  ["Naples", "IT", "Europe/Rome", "napoli"],
  ["Barcelona", "ES", "Europe/Madrid"],
  ["Las Palmas", "ES", "Atlantic/Canary", "canary islands"],
  ["Porto", "PT", "Europe/Lisbon"],
  ["Zurich", "CH", "Europe/Zurich"],
  ["Geneva", "CH", "Europe/Zurich"],
  ["Rotterdam", "NL", "Europe/Amsterdam"],
  ["Istanbul", "TR", "Europe/Istanbul"],
  ["Saint Petersburg", "RU", "Europe/Moscow", "st petersburg leningrad"],
  ["Kaliningrad", "RU", "Europe/Kaliningrad"],
  ["Yekaterinburg", "RU", "Asia/Yekaterinburg"],
  ["Novosibirsk", "RU", "Asia/Novosibirsk"],
  ["Vladivostok", "RU", "Asia/Vladivostok"],
  // Middle East and Africa
  ["Dubai", "AE", "Asia/Dubai"],
  ["Jeddah", "SA", "Asia/Riyadh"],
  ["Mecca", "SA", "Asia/Riyadh", "makkah"],
  ["Tel Aviv", "IL", "Asia/Jerusalem"],
  ["Lagos", "NG", "Africa/Lagos"],
  ["Cape Town", "ZA", "Africa/Johannesburg"],
  ["Johannesburg", "ZA", "Africa/Johannesburg"],
  ["Durban", "ZA", "Africa/Johannesburg"],
  ["Alexandria", "EG", "Africa/Cairo"],
  ["Casablanca", "MA", "Africa/Casablanca"],
  ["Mombasa", "KE", "Africa/Nairobi"],
  ["Dar es Salaam", "TZ", "Africa/Dar_es_Salaam"],
  // South Asia
  ["Delhi", "IN", "Asia/Kolkata", "new delhi ncr"],
  ["Mumbai", "IN", "Asia/Kolkata", "bombay"],
  ["Kolkata", "IN", "Asia/Kolkata", "calcutta west bengal"],
  ["Howrah", "IN", "Asia/Kolkata", "west bengal kolkata"],
  ["Chennai", "IN", "Asia/Kolkata", "madras"],
  ["Bengaluru", "IN", "Asia/Kolkata", "bangalore"],
  ["Hyderabad", "IN", "Asia/Kolkata"],
  ["Pune", "IN", "Asia/Kolkata"],
  ["Ahmedabad", "IN", "Asia/Kolkata"],
  ["Jaipur", "IN", "Asia/Kolkata"],
  ["Karachi", "PK", "Asia/Karachi"],
  ["Lahore", "PK", "Asia/Karachi"],
  ["Chittagong", "BD", "Asia/Dhaka", "chattogram"],
  // East and Southeast Asia
  ["Shanghai", "CN", "Asia/Shanghai"],
  ["Guangzhou", "CN", "Asia/Shanghai"],
  ["Shenzhen", "CN", "Asia/Shanghai"],
  ["Chengdu", "CN", "Asia/Shanghai"],
  ["Urumqi", "CN", "Asia/Urumqi"],
  ["Osaka", "JP", "Asia/Tokyo"],
  ["Kyoto", "JP", "Asia/Tokyo"],
  ["Sapporo", "JP", "Asia/Tokyo"],
  ["Busan", "KR", "Asia/Seoul"],
  ["Phuket", "TH", "Asia/Bangkok"],
  ["Ho Chi Minh City", "VN", "Asia/Ho_Chi_Minh", "saigon"],
  ["Surabaya", "ID", "Asia/Jakarta"],
  ["Denpasar", "ID", "Asia/Makassar", "bali"],
  ["Makassar", "ID", "Asia/Makassar"],
  ["Jayapura", "ID", "Asia/Jayapura"],
  ["Cebu", "PH", "Asia/Manila"],
  ["Yangon", "MM", "Asia/Yangon", "rangoon"],
  ["Kuching", "MY", "Asia/Kuching"],
  // Oceania
  ["Sydney", "AU", "Australia/Sydney"],
  ["Melbourne", "AU", "Australia/Melbourne"],
  ["Brisbane", "AU", "Australia/Brisbane"],
  ["Perth", "AU", "Australia/Perth"],
  ["Adelaide", "AU", "Australia/Adelaide"],
  ["Darwin", "AU", "Australia/Darwin"],
  ["Hobart", "AU", "Australia/Hobart"],
  ["Auckland", "NZ", "Pacific/Auckland"],
];

const COUNTRY_NAME_OVERRIDES: Record<string, string> = {
  US: "United States",
  GB: "United Kingdom",
  AE: "United Arab Emirates",
  KR: "South Korea",
  KP: "North Korea",
  RU: "Russia",
  HK: "Hong Kong",
  MO: "Macao",
  TW: "Taiwan",
  PS: "Palestine",
  CD: "DR Congo",
  CG: "Republic of the Congo",
  MM: "Myanmar",
  CZ: "Czechia",
  MK: "North Macedonia",
  SZ: "Eswatini",
  TL: "Timor-Leste",
  CI: "Côte d’Ivoire",
  VA: "Vatican City",
  TR: "Türkiye",
  CV: "Cape Verde",
};

const COUNTRY_ALIASES: Record<string, string> = {
  US: "usa america united states of america",
  GB: "uk england scotland wales northern ireland britain great britain",
  AE: "uae emirates",
  KR: "korea republic of korea",
  KP: "korea dprk",
  CZ: "czech republic",
  TR: "turkey turkiye",
  NL: "holland",
  MM: "burma",
  CI: "ivory coast",
  SZ: "swaziland",
  MK: "macedonia",
  CD: "congo drc",
  CG: "congo",
  TL: "east timor",
  RU: "russian federation",
  CN: "prc mainland china",
  VA: "holy see",
  IR: "persia",
  LA: "lao",
  CV: "cabo verde",
  BA: "bosnia",
  PS: "gaza west bank",
  TW: "republic of china",
  HK: "hksar",
  MX: "mexico",
};

const POPULAR_IDS = [
  "new-york-us",
  "los-angeles-us",
  "london-gb",
  "paris-fr",
  "dubai-ae",
  "kolkata-in",
  "singapore-sg",
  "tokyo-jp",
  "sydney-au",
  "sao-paulo-br",
];

const DEFAULT_IDS = ["new-york-us", "london-gb", "tokyo-jp"];
const MAX_SELECTED = 24;
const STORAGE_KEY = "toolsab-world-clock-v2";
const LEGACY_FAVORITES_KEY = "toolsab-country-time-favorites";
const REGIONS = ["All", "Favorites", "Americas", "Europe", "Africa", "Asia", "Oceania"] as const;
type Region = (typeof REGIONS)[number];

/* -------------------------------------------------------------------------- */
/*  Search index                                                              */
/* -------------------------------------------------------------------------- */

function norm(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’'`.,]/g, "")
    .replace(/[_-]/g, " ")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function slug(input: string): string {
  return norm(input).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

let regionNames: Intl.DisplayNames | null | undefined;

function countryName(code: string): string {
  if (COUNTRY_NAME_OVERRIDES[code]) return COUNTRY_NAME_OVERRIDES[code];
  if (regionNames === undefined) {
    try {
      regionNames = new Intl.DisplayNames(["en"], { type: "region" });
    } catch {
      regionNames = null;
    }
  }
  try {
    return regionNames?.of(code) ?? code;
  } catch {
    return code;
  }
}

function makePlace(
  name: string,
  code: string,
  timezone: string,
  kind: PlaceKind,
  rank: number,
  alt = "",
  countryLabel?: string
): Place {
  const country = countryLabel ?? countryName(code);
  return {
    id: code ? `${slug(name)}-${code.toLowerCase()}` : `zone-${slug(timezone)}`,
    name,
    country,
    code,
    timezone,
    kind,
    rank,
    nName: norm(name),
    nCountry: norm(country),
    nAlt: norm(alt),
    nCountryAlias: norm(COUNTRY_ALIASES[code] ?? ""),
    nTz: norm(timezone),
  };
}

const ZONE_REGION_LABELS: Record<string, string> = {
  America: "Americas",
  Europe: "Europe",
  Asia: "Asia",
  Africa: "Africa",
  Australia: "Australia",
  Pacific: "Pacific",
  Atlantic: "Atlantic",
  Indian: "Indian Ocean",
  Antarctica: "Antarctica",
  Arctic: "Arctic",
};

let placeCache: Place[] | null = null;

function buildPlaces(): Place[] {
  if (placeCache) return placeCache;

  const map = new Map<string, Place>();

  for (const [code, capital, tz] of COUNTRIES) {
    if (!isValidTimeZone(tz)) continue;
    const place = makePlace(capital, code, tz, "capital", 3, "capital");
    map.set(place.id, place);
  }

  for (const [name, code, tz, alt] of CITIES) {
    if (!isValidTimeZone(tz)) continue;
    const place = makePlace(name, code, tz, "city", 4, alt ?? "");
    const existing = map.get(place.id);
    if (existing) {
      existing.rank = 5;
      existing.nAlt = norm(`${existing.nAlt} ${alt ?? ""}`);
    } else {
      map.set(place.id, place);
    }
  }

  const utc = makePlace("UTC", "", "UTC", "zone", 2, "gmt coordinated universal time utc", "Coordinated Universal Time");
  map.set(utc.id, utc);

  // Add every IANA zone the browser knows about so any city name resolves.
  try {
    const intlWithValues = Intl as unknown as { supportedValuesOf?: (key: string) => string[] };
    const zones = intlWithValues.supportedValuesOf?.("timeZone") ?? [];
    const knownNames = new Set(Array.from(map.values()).map((p) => p.nName));
    const canonical = (tz: string) => {
      try {
        return new Intl.DateTimeFormat("en-US", { timeZone: tz }).resolvedOptions().timeZone;
      } catch {
        return tz;
      }
    };
    const knownZones = new Set(Array.from(map.values()).map((p) => canonical(p.timezone)));

    for (const tz of zones) {
      if (!tz.includes("/") || tz.startsWith("Etc/")) continue;
      const segments = tz.split("/");
      const name = segments[segments.length - 1].replace(/_/g, " ");
      if (knownNames.has(norm(name)) || knownZones.has(canonical(tz))) continue;
      const label = ZONE_REGION_LABELS[segments[0]] ?? segments[0];
      const place = makePlace(name, "", tz, "zone", 0, "", label);
      if (!map.has(place.id)) {
        map.set(place.id, place);
        knownNames.add(place.nName);
      }
    }
  } catch {
    // Older browsers: the curated list is still available.
  }

  placeCache = Array.from(map.values());
  return placeCache;
}

function wordStartsWith(text: string, query: string): boolean {
  return text.split(" ").some((word) => word.startsWith(query));
}

function searchPlaces(places: Place[], rawQuery: string, limit = 40): Place[] {
  const q = norm(rawQuery);
  if (!q) return [];
  const tokens = q.split(" ").filter(Boolean);
  const scored: Array<{ place: Place; score: number }> = [];

  for (const p of places) {
    const haystack = `${p.nName} ${p.nCountry} ${p.nAlt} ${p.nCountryAlias} ${p.nTz} ${p.code.toLowerCase()}`;
    if (!tokens.every((token) => haystack.includes(token))) continue;

    let score = 10;
    if (p.nName === q) score = 100;
    else if (p.nCountry === q || p.nCountryAlias.split(" ").includes(q)) score = 92;
    else if (q.length === 2 && p.code.toLowerCase() === q) score = 90;
    else if (p.nName.startsWith(q)) score = 85;
    else if (wordStartsWith(p.nName, q)) score = 70;
    else if (p.nCountry.startsWith(q)) score = 62;
    else if (p.nName.includes(q)) score = 55;
    else if (wordStartsWith(p.nAlt, q)) score = 52;
    else if (p.nCountry.includes(q)) score = 40;
    else if (p.nTz.includes(q)) score = 30;

    // For country queries, the capital should lead the list.
    if (p.kind === "capital" && score >= 90 && score < 100) score += 4;
    scored.push({ place: p, score: score + p.rank });
  }

  scored.sort((a, b) => b.score - a.score || a.place.name.localeCompare(b.place.name));
  return scored.slice(0, limit).map((item) => item.place);
}

function regionOf(p: Place): Exclude<Region, "All" | "Favorites"> | "Other" {
  const first = p.timezone.split("/")[0];
  if (p.code === "US") return "Americas";
  switch (first) {
    case "America":
      return "Americas";
    case "Europe":
      return "Europe";
    case "Africa":
      return "Africa";
    case "Asia":
      return "Asia";
    case "Australia":
    case "Pacific":
      return "Oceania";
    default:
      return "Other";
  }
}

/* -------------------------------------------------------------------------- */
/*  Time helpers (all use Intl, no external dependencies)                     */
/* -------------------------------------------------------------------------- */

const partsFormatters = new Map<string, Intl.DateTimeFormat>();
const dateFormatters = new Map<string, Intl.DateTimeFormat>();
const longNameFormatters = new Map<string, Intl.DateTimeFormat>();
const dstCache = new Map<string, [number, number]>();

function getPartsFormatter(tz: string): Intl.DateTimeFormat {
  let fmt = partsFormatters.get(tz);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    partsFormatters.set(tz, fmt);
  }
  return fmt;
}

function getParts(tz: string, date: Date): Parts {
  const values: Record<string, number> = {};
  for (const part of getPartsFormatter(tz).formatToParts(date)) {
    if (
      part.type === "year" ||
      part.type === "month" ||
      part.type === "day" ||
      part.type === "hour" ||
      part.type === "minute" ||
      part.type === "second"
    ) {
      values[part.type] = parseInt(part.value, 10);
    }
  }
  return {
    y: values.year,
    mo: values.month,
    d: values.day,
    h: (values.hour ?? 0) % 24,
    mi: values.minute ?? 0,
    s: values.second ?? 0,
  };
}

function getOffsetMs(tz: string, date: Date): number {
  const p = getParts(tz, date);
  const asUtc = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s);
  const truncated = Math.floor(date.getTime() / 1000) * 1000;
  return asUtc - truncated;
}

function getOffsetMin(tz: string, date: Date): number {
  return Math.round(getOffsetMs(tz, date) / 60000);
}

function formatOffset(minutes: number): string {
  if (minutes === 0) return "UTC";
  const sign = minutes > 0 ? "+" : "-";
  const abs = Math.abs(minutes);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return `UTC${sign}${h}${m ? `:${String(m).padStart(2, "0")}` : ""}`;
}

function formatDuration(minutes: number): string {
  const abs = Math.abs(minutes);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  const out: string[] = [];
  if (h) out.push(`${h}h`);
  if (m) out.push(`${m}m`);
  return out.join(" ");
}

function relativeToYou(cityOffset: number, localOffset: number): string {
  const diff = cityOffset - localOffset;
  if (diff === 0) return "Same time as you";
  return `${formatDuration(diff)} ${diff > 0 ? "ahead of" : "behind"} you`;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function formatClock(p: Parts, hour12: boolean, seconds: boolean) {
  const hours = hour12 ? p.h % 12 || 12 : p.h;
  let main = `${pad2(hours)}:${pad2(p.mi)}`;
  if (seconds) main += `:${pad2(p.s)}`;
  return { main, period: hour12 ? (p.h >= 12 ? "PM" : "AM") : "" };
}

function getDateFormatter(tz: string, style: "long" | "short"): Intl.DateTimeFormat {
  const key = `${tz}|${style}`;
  let fmt = dateFormatters.get(key);
  if (!fmt) {
    fmt =
      style === "long"
        ? new Intl.DateTimeFormat("en-US", {
            timeZone: tz,
            weekday: "long",
            day: "numeric",
            month: "long",
            year: "numeric",
          })
        : new Intl.DateTimeFormat("en-US", {
            timeZone: tz,
            weekday: "short",
            day: "numeric",
            month: "short",
          });
    dateFormatters.set(key, fmt);
  }
  return fmt;
}

function getLongZoneName(tz: string, date: Date): string {
  let fmt = longNameFormatters.get(tz);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "long" });
    longNameFormatters.set(tz, fmt);
  }
  return fmt.formatToParts(date).find((part) => part.type === "timeZoneName")?.value ?? tz;
}

function dayNumber(p: Parts): number {
  return Math.floor(Date.UTC(p.y, p.mo - 1, p.d) / 86400000);
}

function relativeDayLabel(diff: number): string {
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff === -1) return "Yesterday";
  return diff > 0 ? `In ${diff} days` : `${Math.abs(diff)} days ago`;
}

function isDaylightSaving(tz: string, date: Date): boolean {
  const year = date.getUTCFullYear();
  const key = `${tz}|${year}`;
  let pair = dstCache.get(key);
  if (!pair) {
    pair = [
      getOffsetMin(tz, new Date(Date.UTC(year, 0, 1))),
      getOffsetMin(tz, new Date(Date.UTC(year, 6, 1))),
    ];
    dstCache.set(key, pair);
  }
  if (pair[0] === pair[1]) return false;
  return getOffsetMin(tz, date) === Math.max(pair[0], pair[1]);
}

/** Converts a wall-clock date/time in a time zone to the exact UTC instant. */
function zonedTimeToUtc(dateStr: string, timeStr: string, tz: string): Date | null {
  const [y, m, d] = dateStr.split("-").map(Number);
  const [hh, mm] = timeStr.split(":").map(Number);
  if ([y, m, d, hh, mm].some((n) => !Number.isFinite(n))) return null;
  if (y < 1900 || y > 2200) return null;

  const wall = Date.UTC(y, m - 1, d, hh, mm, 0);
  const firstOffset = getOffsetMs(tz, new Date(wall));
  let utc = wall - firstOffset;
  const secondOffset = getOffsetMs(tz, new Date(utc));
  if (secondOffset !== firstOffset) utc = wall - secondOffset;
  return new Date(utc);
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the legacy approach below.
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

/* -------------------------------------------------------------------------- */
/*  Small presentational components                                           */
/* -------------------------------------------------------------------------- */

function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };

  switch (name) {
    case "search":
      return (
        <svg {...common}>
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
      );
    case "star":
      return (
        <svg {...common}>
          <path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" />
        </svg>
      );
    case "close":
      return (
        <svg {...common}>
          <path d="M18 6 6 18M6 6l12 12" />
        </svg>
      );
    case "copy":
      return (
        <svg {...common}>
          <rect x="9" y="9" width="11" height="11" rx="2" />
          <path d="M5 15V6a2 2 0 0 1 2-2h9" />
        </svg>
      );
    case "sun":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </svg>
      );
    case "moon":
      return (
        <svg {...common}>
          <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
        </svg>
      );
    case "plus":
      return (
        <svg {...common}>
          <path d="M12 5v14M5 12h14" />
        </svg>
      );
    case "check":
      return (
        <svg {...common}>
          <path d="m5 12 5 5L20 7" />
        </svg>
      );
    case "globe":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="10" />
          <path d="M2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20" />
        </svg>
      );
    case "clock":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="10" />
          <path d="M12 6v6l4 2" />
        </svg>
      );
  }
}

function AnalogClock({ p, seconds, night }: { p: Parts; seconds: boolean; night: boolean }) {
  const hourDeg = ((p.h % 12) + p.mi / 60) * 30;
  const minuteDeg = (p.mi + p.s / 60) * 6;
  const secondDeg = p.s * 6;

  return (
    <svg
      className={`ctf-analog ${night ? "night" : ""}`}
      viewBox="0 0 100 100"
      role="img"
      aria-label={`Analog clock showing ${pad2(p.h)}:${pad2(p.mi)}`}
    >
      <circle className="face" cx="50" cy="50" r="47" />
      {Array.from({ length: 12 }).map((_, i) => {
        const major = i % 3 === 0;
        return (
          <line
            key={i}
            className={`tick ${major ? "major" : ""}`}
            x1="50"
            y1={major ? 7 : 9}
            x2="50"
            y2={major ? 15 : 12}
            transform={`rotate(${i * 30} 50 50)`}
          />
        );
      })}
      <line className="hand hour" x1="50" y1="55" x2="50" y2="29" transform={`rotate(${hourDeg} 50 50)`} />
      <line className="hand minute" x1="50" y1="57" x2="50" y2="17" transform={`rotate(${minuteDeg} 50 50)`} />
      {seconds && (
        <line className="hand second" x1="50" y1="60" x2="50" y2="13" transform={`rotate(${secondDeg} 50 50)`} />
      )}
      <circle className="pivot" cx="50" cy="50" r="2.6" />
    </svg>
  );
}

/* -------------------------------------------------------------------------- */
/*  Main component                                                            */
/* -------------------------------------------------------------------------- */

export default function CountryTimeFinder() {
  const uid = useId().replace(/:/g, "");
  const inputRef = useRef<HTMLInputElement>(null);
  const searchBoxRef = useRef<HTMLDivElement>(null);

  const [now, setNow] = useState<Date | null>(null);
  const [localTz, setLocalTz] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const [selectedIds, setSelectedIds] = useState<string[]>(DEFAULT_IDS);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [hour12, setHour12] = useState(true);
  const [showSeconds, setShowSeconds] = useState(true);
  const [showAnalog, setShowAnalog] = useState(true);
  const [sortMode, setSortMode] = useState<SortMode>("added");

  const [region, setRegion] = useState<Region>("All");
  const [visibleCount, setVisibleCount] = useState(18);

  const [convSource, setConvSource] = useState<string>("");
  const [convInput, setConvInput] = useState<{ date: string; time: string } | null>(null);

  const [notice, setNotice] = useState("");

  const places = useMemo(() => buildPlaces(), []);
  const placeMap = useMemo(() => new Map(places.map((p) => [p.id, p])), [places]);

  /* ----- Clock ticking, aligned to the system second ----- */
  useEffect(() => {
    let timer = 0;
    const tick = () => {
      const current = new Date();
      setNow(current);
      timer = window.setTimeout(tick, 1000 - current.getMilliseconds() + 4);
    };
    tick();
    return () => window.clearTimeout(timer);
  }, []);

  /* ----- Detect the visitor's own time zone ----- */
  useEffect(() => {
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      setLocalTz(tz && isValidTimeZone(tz) ? tz : "UTC");
    } catch {
      setLocalTz("UTC");
    }
  }, []);

  /* ----- Load saved preferences ----- */
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved: unknown = JSON.parse(raw);
        if (saved && typeof saved === "object") {
          const s = saved as Record<string, unknown>;
          const validIds = (value: unknown) =>
            Array.isArray(value)
              ? value.filter((id): id is string => typeof id === "string" && placeMap.has(id))
              : null;

          const sel = validIds(s.selected);
          if (sel) setSelectedIds(sel.slice(0, MAX_SELECTED));
          const fav = validIds(s.favorites);
          if (fav) setFavorites(fav);
          if (typeof s.hour12 === "boolean") setHour12(s.hour12);
          if (typeof s.seconds === "boolean") setShowSeconds(s.seconds);
          if (typeof s.analog === "boolean") setShowAnalog(s.analog);
          if (s.sort === "added" || s.sort === "name" || s.sort === "time" || s.sort === "favorites") {
            setSortMode(s.sort);
          }
        }
      } else {
        const legacy = localStorage.getItem(LEGACY_FAVORITES_KEY);
        if (legacy) {
          const parsed: unknown = JSON.parse(legacy);
          if (Array.isArray(parsed)) {
            const migrated = parsed
              .filter((id): id is string => typeof id === "string")
              .map((id) => {
                // Old ids were plain slugs such as "new-york".
                if (placeMap.has(id)) return id;
                return places.find((p) => slug(p.name) === id)?.id ?? "";
              })
              .filter((id) => id && placeMap.has(id));
            setFavorites(Array.from(new Set(migrated)));
          }
        }
      }
    } catch {
      // Ignore unreadable storage and keep the defaults.
    }
    setLoaded(true);
  }, [placeMap, places]);

  /* ----- Save preferences ----- */
  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          selected: selectedIds,
          favorites,
          hour12,
          seconds: showSeconds,
          analog: showAnalog,
          sort: sortMode,
        })
      );
    } catch {
      // Storage may be unavailable (private mode); the tool still works.
    }
  }, [loaded, selectedIds, favorites, hour12, showSeconds, showAnalog, sortMode]);

  /* ----- Auto-dismiss notices ----- */
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 3200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  /* ----- Close the dropdown on outside click ----- */
  useEffect(() => {
    function onPointerDown(event: MouseEvent) {
      if (searchBoxRef.current && !searchBoxRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, []);

  /* ----- Keyboard shortcuts: "/" or Ctrl/Cmd+K focus the search ----- */
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const typing =
        !!target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      const wantsSearch =
        ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") ||
        (event.key === "/" && !typing);
      if (wantsSearch) {
        event.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
        setOpen(true);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  /* ----- Derived data ----- */
  const selectedPlaces = useMemo(
    () =>
      selectedIds
        .map((id) => placeMap.get(id))
        .filter((place): place is Place => Boolean(place)),
    [selectedIds, placeMap]
  );

  const orderedPlaces = useMemo(() => {
    const list = [...selectedPlaces];
    if (sortMode === "name") {
      list.sort((a, b) => a.name.localeCompare(b.name));
    } else if (sortMode === "time" && now) {
      list.sort(
        (a, b) =>
          getOffsetMin(a.timezone, now) - getOffsetMin(b.timezone, now) ||
          a.name.localeCompare(b.name)
      );
    } else if (sortMode === "favorites") {
      list.sort((a, b) => Number(favorites.includes(b.id)) - Number(favorites.includes(a.id)));
    }
    return list;
  }, [selectedPlaces, sortMode, favorites, now]);

  const results = useMemo(() => searchPlaces(places, query), [places, query]);

  const sections = useMemo(() => {
    const q = query.trim();
    if (q) {
      return [
        {
          title: results.length ? `${results.length} ${results.length === 1 ? "match" : "matches"}` : "",
          items: results,
        },
      ];
    }
    const favs = favorites
      .map((id) => placeMap.get(id))
      .filter((p): p is Place => Boolean(p))
      .slice(0, 6);
    const popular = POPULAR_IDS.map((id) => placeMap.get(id)).filter(
      (p): p is Place => Boolean(p) && !favs.includes(p as Place)
    );
    const out: Array<{ title: string; items: Place[] }> = [];
    if (favs.length) out.push({ title: "Saved locations", items: favs });
    out.push({ title: "Popular", items: popular });
    return out;
  }, [query, results, favorites, placeMap]);

  const flatOptions = useMemo(() => sections.flatMap((section) => section.items), [sections]);
  const activeIdx = flatOptions.length ? Math.min(activeIndex, flatOptions.length - 1) : -1;

  useEffect(() => {
    if (!open || activeIdx < 0) return;
    document.getElementById(`${uid}-opt-${activeIdx}`)?.scrollIntoView({ block: "nearest" });
  }, [activeIdx, open, uid]);

  const quickChips = useMemo(() => {
    const ids = [...favorites, ...POPULAR_IDS];
    const seen = new Set<string>();
    const out: Place[] = [];
    for (const id of ids) {
      const place = placeMap.get(id);
      if (!place || seen.has(id) || selectedIds.includes(id)) continue;
      seen.add(id);
      out.push(place);
      if (out.length >= 6) break;
    }
    return out;
  }, [favorites, selectedIds, placeMap]);

  const directoryPlaces = useMemo(() => {
    return places
      .filter((p) => p.kind !== "zone")
      .filter((p) => {
        if (region === "All") return true;
        if (region === "Favorites") return favorites.includes(p.id);
        return regionOf(p) === region;
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [places, region, favorites]);

  /* ----- Actions ----- */
  const addPlace = useCallback(
    (place: Place) => {
      if (selectedIds.includes(place.id)) {
        setNotice(`${place.name} is already on your board.`);
        return;
      }
      if (selectedIds.length >= MAX_SELECTED) {
        setNotice(`You can compare up to ${MAX_SELECTED} locations. Remove one to add another.`);
        return;
      }
      setSelectedIds((current) => [...current, place.id]);
      setNotice(`${place.name} added.`);
    },
    [selectedIds]
  );

  const removePlace = useCallback((id: string) => {
    setSelectedIds((current) => current.filter((item) => item !== id));
  }, []);

  const toggleFavorite = useCallback(
    (place: Place) => {
      const isFav = favorites.includes(place.id);
      setFavorites((current) =>
        isFav ? current.filter((item) => item !== place.id) : [...current, place.id]
      );
      setNotice(isFav ? `${place.name} removed from saved locations.` : `${place.name} saved.`);
    },
    [favorites]
  );

  function chooseOption(place: Place) {
    addPlace(place);
    setQuery("");
    setOpen(false);
    setActiveIndex(0);
  }

  function onSearchKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) setOpen(true);
      else if (flatOptions.length) setActiveIndex((activeIdx + 1) % flatOptions.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) setOpen(true);
      else if (flatOptions.length) {
        setActiveIndex((activeIdx - 1 + flatOptions.length) % flatOptions.length);
      }
    } else if (event.key === "Enter") {
      if (open && activeIdx >= 0 && flatOptions[activeIdx]) {
        event.preventDefault();
        chooseOption(flatOptions[activeIdx]);
      }
    } else if (event.key === "Escape") {
      if (open) {
        event.preventDefault();
        setOpen(false);
      } else if (query) {
        setQuery("");
      }
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  }

  async function copyCard(place: Place) {
    if (!now) return;
    const p = getParts(place.timezone, now);
    const clock = formatClock(p, hour12, false);
    const text = `${place.name}, ${place.country}: ${clock.main}${clock.period ? ` ${clock.period}` : ""}, ${getDateFormatter(place.timezone, "short").format(now)} (${formatOffset(getOffsetMin(place.timezone, now))})`;
    const ok = await copyText(text);
    setNotice(ok ? `Copied the time for ${place.name}.` : "Copy isn't available in this browser.");
  }

  async function copyAll() {
    if (!now || orderedPlaces.length === 0) return;
    const lines = orderedPlaces.map((place) => {
      const p = getParts(place.timezone, now);
      const clock = formatClock(p, hour12, false);
      return `${place.name}, ${place.country}: ${clock.main}${clock.period ? ` ${clock.period}` : ""}, ${getDateFormatter(place.timezone, "short").format(now)} (${formatOffset(getOffsetMin(place.timezone, now))})`;
    });
    const ok = await copyText(lines.join("\n"));
    setNotice(ok ? "Copied all times." : "Copy isn't available in this browser.");
  }

  function clearBoard() {
    setSelectedIds([]);
    setNotice("Board cleared. Search for a city to start again.");
  }

  function resetTool() {
    setSelectedIds(DEFAULT_IDS);
    setQuery("");
    setOpen(false);
    setHour12(true);
    setShowSeconds(true);
    setShowAnalog(true);
    setSortMode("added");
    setRegion("All");
    setVisibleCount(18);
    setConvInput(null);
    setConvSource("");
    setNotice("Tool reset to defaults.");
  }

  /* ----- Converter ----- */
  const convPlace = selectedPlaces.find((p) => p.id === convSource) ?? selectedPlaces[0] ?? null;

  const convNowParts = now && convPlace ? getParts(convPlace.timezone, now) : null;
  const convDate =
    convInput?.date ??
    (convNowParts ? `${String(convNowParts.y).padStart(4, "0")}-${pad2(convNowParts.mo)}-${pad2(convNowParts.d)}` : "");
  const convTime = convInput?.time ?? (convNowParts ? `${pad2(convNowParts.h)}:${pad2(convNowParts.mi)}` : "");

  const convInstant: Date | null = (() => {
    if (!convPlace || !convDate || !convTime) return null;
    if (!convInput) return now;
    return zonedTimeToUtc(convDate, convTime, convPlace.timezone);
  })();

  const convRows = useMemo(() => {
    if (!convInstant || !convPlace) return [];
    const sourceParts = getParts(convPlace.timezone, convInstant);
    return selectedPlaces.map((place) => {
      const p = getParts(place.timezone, convInstant);
      const clock = formatClock(p, hour12, false);
      const frac = (p.h + p.mi / 60) / 24;
      const working = p.h >= 9 && p.h < 18;
      const shoulder = !working && ((p.h >= 7 && p.h < 9) || (p.h >= 18 && p.h < 22));
      return {
        place,
        clock,
        frac,
        working,
        status: working ? "Working hours" : shoulder ? "Early or late" : "Night",
        tone: working ? "work" : shoulder ? "edge" : "night",
        date: getDateFormatter(place.timezone, "short").format(convInstant),
        dayDiff: dayNumber(p) - dayNumber(sourceParts),
        offset: formatOffset(getOffsetMin(place.timezone, convInstant)),
      };
    });
  }, [convInstant, convPlace, selectedPlaces, hour12]);

  const everyoneWorking = convRows.length > 0 && convRows.every((row) => row.working);

  function updateConv(partial: Partial<{ date: string; time: string }>) {
    setConvInput({ date: convDate, time: convTime, ...partial });
  }

  /* ----- Local clock for the hero ----- */
  const localParts = now && localTz ? getParts(localTz, now) : null;
  const localClock = localParts ? formatClock(localParts, hour12, showSeconds) : null;
  const localOffset = now && localTz ? getOffsetMin(localTz, now) : null;

  /* ----- Render helpers ----- */
  function renderOption(place: Place, index: number) {
    const isActive = index === activeIdx;
    const isSelected = selectedIds.includes(place.id);
    const clock = now ? formatClock(getParts(place.timezone, now), hour12, false) : null;

    return (
      <li
        key={place.id}
        id={`${uid}-opt-${index}`}
        role="option"
        aria-selected={isActive}
        className={`ctf-option ${isActive ? "active" : ""}`}
        onMouseEnter={() => setActiveIndex(index)}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => chooseOption(place)}
      >
        <span className="ctf-code">{place.code || <Icon name="globe" size={14} />}</span>
        <span className="ctf-option-main">
          <strong>{place.name}</strong>
          <small>
            {place.country}
            {"  ·  "}
            {place.timezone.replace(/_/g, " ")}
          </small>
        </span>
        <span className="ctf-option-time">
          {clock ? (
            <>
              {clock.main}
              {clock.period && <i>{clock.period}</i>}
            </>
          ) : (
            "--:--"
          )}
        </span>
        <span className={`ctf-option-tag ${isSelected ? "added" : ""}`}>
          {isSelected ? <Icon name="check" size={13} /> : <Icon name="plus" size={13} />}
          {isSelected ? "Added" : "Add"}
        </span>
      </li>
    );
  }

  let optionCursor = 0;

  return (
    <ToolShell title="Country Time Finder" onReset={resetTool} wide>
      <div className="ctf">
        {/* ------------------------------ Hero ------------------------------ */}
        <section className="ctf-hero">
          <div className="ctf-hero-bg" aria-hidden="true" />
          <div className="ctf-hero-inner">
            <div className="ctf-hero-copy">
              <h2>Find the current time anywhere</h2>
              <p>
                Search any city or country, compare it with your own time, and plan meetings across
                time zones.
              </p>
            </div>

            <div className="ctf-local" aria-live="off">
              <span className="ctf-local-label">
                <span className="ctf-live-dot" /> Your local time
              </span>
              <div className="ctf-local-time">
                {localClock ? (
                  <>
                    {localClock.main}
                    {localClock.period && <small>{localClock.period}</small>}
                  </>
                ) : (
                  "--:--:--"
                )}
              </div>
              <div className="ctf-local-meta">
                {now && localTz
                  ? `${getDateFormatter(localTz, "long").format(now)}`
                  : "Detecting your time zone..."}
              </div>
              {localTz && localOffset !== null && (
                <div className="ctf-local-zone">
                  {localTz.replace(/_/g, " ")} ({formatOffset(localOffset)})
                </div>
              )}
            </div>
          </div>

          <div className="ctf-search" ref={searchBoxRef}>
            <div className="ctf-search-field">
              <span className="ctf-search-icon">
                <Icon name="search" size={19} />
              </span>
              <input
                ref={inputRef}
                value={query}
                role="combobox"
                aria-expanded={open}
                aria-controls={`${uid}-list`}
                aria-autocomplete="list"
                aria-activedescendant={open && activeIdx >= 0 ? `${uid}-opt-${activeIdx}` : undefined}
                aria-label="Search any city, country or time zone"
                placeholder="Search any city, country or time zone, for example Tokyo, Brazil or Asia/Kolkata"
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setActiveIndex(0);
                  setOpen(true);
                }}
                onFocus={() => setOpen(true)}
                onKeyDown={onSearchKeyDown}
              />
              {query ? (
                <button
                  type="button"
                  className="ctf-search-clear"
                  aria-label="Clear search"
                  onClick={() => {
                    setQuery("");
                    inputRef.current?.focus();
                  }}
                >
                  <Icon name="close" size={16} />
                </button>
              ) : (
                <kbd className="ctf-kbd" aria-hidden="true">
                  /
                </kbd>
              )}
            </div>

            {open && (
              <div className="ctf-dropdown">
                {query.trim() && results.length === 0 ? (
                  <div className="ctf-dropdown-empty">
                    <strong>No locations match &ldquo;{query.trim()}&rdquo;</strong>
                    <span>
                      Check the spelling, or try a country name, a larger nearby city, or a time zone
                      such as Europe/Paris.
                    </span>
                  </div>
                ) : (
                  <ul id={`${uid}-list`} role="listbox" aria-label="Matching locations">
                    {sections.map((section) => (
                      <li key={section.title || "results"} role="presentation" className="ctf-group">
                        {section.title && <div className="ctf-group-title">{section.title}</div>}
                        <ul role="presentation">
                          {section.items.map((place) => {
                            const index = optionCursor;
                            optionCursor += 1;
                            return renderOption(place, index);
                          })}
                        </ul>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

          {quickChips.length > 0 && (
            <div className="ctf-chips">
              <span className="ctf-chips-label">Quick add</span>
              {quickChips.map((place) => (
                <button type="button" key={place.id} className="ctf-chip" onClick={() => addPlace(place)}>
                  <Icon name="plus" size={13} />
                  {place.name}
                </button>
              ))}
            </div>
          )}
        </section>

        {/* ----------------------------- Toolbar ---------------------------- */}
        <div className="ctf-toolbar">
          <div className="ctf-segment" role="group" aria-label="Time format">
            <button type="button" className={hour12 ? "active" : ""} onClick={() => setHour12(true)}>
              12h
            </button>
            <button type="button" className={!hour12 ? "active" : ""} onClick={() => setHour12(false)}>
              24h
            </button>
          </div>

          <button
            type="button"
            className={`ctf-toggle ${showSeconds ? "active" : ""}`}
            aria-pressed={showSeconds}
            onClick={() => setShowSeconds((value) => !value)}
          >
            Seconds
          </button>

          <button
            type="button"
            className={`ctf-toggle ${showAnalog ? "active" : ""}`}
            aria-pressed={showAnalog}
            onClick={() => setShowAnalog((value) => !value)}
          >
            Clock faces
          </button>

          <label className="ctf-select">
            <span>Sort</span>
            <select value={sortMode} onChange={(event) => setSortMode(event.target.value as SortMode)}>
              <option value="added">Order added</option>
              <option value="name">Name A to Z</option>
              <option value="time">Earliest time zone first</option>
              <option value="favorites">Saved first</option>
            </select>
          </label>

          <div className="ctf-toolbar-spacer" />

          <button type="button" className="ctf-ghost" onClick={copyAll} disabled={!selectedPlaces.length}>
            <Icon name="copy" size={14} /> Copy all
          </button>
          <button type="button" className="ctf-ghost" onClick={clearBoard} disabled={!selectedPlaces.length}>
            Clear board
          </button>
        </div>

        {notice && (
          <div className="ctf-notice" role="status" aria-live="polite">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice("")} aria-label="Dismiss message">
              <Icon name="close" size={15} />
            </button>
          </div>
        )}

        {/* ------------------------------ Board ----------------------------- */}
        <div className="ctf-section-heading">
          <div>
            <h3>Your board</h3>
            <p>
              {selectedPlaces.length} of {MAX_SELECTED} locations
            </p>
          </div>
          <span className="ctf-updated">
            {now ? `Updated ${now.toLocaleTimeString()}` : "Starting clock..."}
          </span>
        </div>

        {orderedPlaces.length > 0 ? (
          <div className="ctf-grid">
            {orderedPlaces.map((place) => {
              const p = now ? getParts(place.timezone, now) : null;
              const clock = p ? formatClock(p, hour12, showSeconds) : null;
              const night = p ? p.h < 6 || p.h >= 18 : false;
              const offsetMin = now ? getOffsetMin(place.timezone, now) : null;
              const localParts2 = now && localTz ? getParts(localTz, now) : null;
              const dayDiff = p && localParts2 ? dayNumber(p) - dayNumber(localParts2) : null;
              const dst = now ? isDaylightSaving(place.timezone, now) : false;
              const isFav = favorites.includes(place.id);

              return (
                <article className={`ctf-card ${night ? "night" : ""}`} key={place.id}>
                  <header className="ctf-card-top">
                    <div className="ctf-card-title">
                      <span className="ctf-code small">{place.code || <Icon name="globe" size={13} />}</span>
                      <div>
                        <h4>{place.name}</h4>
                        <p>{place.country}</p>
                      </div>
                    </div>
                    <div className="ctf-card-actions">
                      <button
                        type="button"
                        className={`ctf-icon-btn star ${isFav ? "saved" : ""}`}
                        onClick={() => toggleFavorite(place)}
                        aria-pressed={isFav}
                        aria-label={isFav ? `Remove ${place.name} from saved` : `Save ${place.name}`}
                        title={isFav ? "Remove from saved" : "Save location"}
                      >
                        <Icon name="star" size={15} />
                      </button>
                      <button
                        type="button"
                        className="ctf-icon-btn"
                        onClick={() => copyCard(place)}
                        aria-label={`Copy time for ${place.name}`}
                        title="Copy time"
                      >
                        <Icon name="copy" size={15} />
                      </button>
                      <button
                        type="button"
                        className="ctf-icon-btn"
                        onClick={() => removePlace(place.id)}
                        aria-label={`Remove ${place.name}`}
                        title="Remove from board"
                      >
                        <Icon name="close" size={15} />
                      </button>
                    </div>
                  </header>

                  <div className="ctf-card-body">
                    <div className="ctf-card-time-wrap">
                      <div className="ctf-time">
                        {clock ? (
                          <>
                            {clock.main}
                            {clock.period && <small>{clock.period}</small>}
                          </>
                        ) : (
                          "--:--"
                        )}
                      </div>
                      <div className="ctf-date">
                        {now ? getDateFormatter(place.timezone, "long").format(now) : "Loading date..."}
                      </div>
                    </div>
                    {showAnalog && p && <AnalogClock p={p} seconds={showSeconds} night={night} />}
                  </div>

                  <div className="ctf-badges">
                    <span className={`ctf-badge ${night ? "moon" : "sun"}`}>
                      <Icon name={night ? "moon" : "sun"} size={12} />
                      {night ? "Night" : "Daytime"}
                    </span>
                    {dayDiff !== null && <span className="ctf-badge">{relativeDayLabel(dayDiff)}</span>}
                    {dst && <span className="ctf-badge dst">Daylight saving</span>}
                  </div>

                  <footer className="ctf-card-footer">
                    <div>
                      <span>{place.timezone.replace(/_/g, " ")}</span>
                      <small>{now ? getLongZoneName(place.timezone, now) : ""}</small>
                    </div>
                    <div className="ctf-card-offset">
                      <strong>{offsetMin !== null ? formatOffset(offsetMin) : "UTC"}</strong>
                      <small>
                        {offsetMin !== null && localOffset !== null
                          ? relativeToYou(offsetMin, localOffset)
                          : ""}
                      </small>
                    </div>
                  </footer>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="ctf-empty">
            <div className="ctf-empty-icon">
              <Icon name="clock" size={28} />
            </div>
            <h3>Your board is empty</h3>
            <p>Search for a city or country above, or pick one of the quick add locations.</p>
          </div>
        )}

        {/* ---------------------------- Converter --------------------------- */}
        <section className="ctf-converter" aria-labelledby={`${uid}-conv`}>
          <div className="ctf-section-heading tight">
            <div>
              <h3 id={`${uid}-conv`}>Meeting planner</h3>
              <p>Pick a date and time in one location to see it everywhere on your board.</p>
            </div>
            {convInput && (
              <button type="button" className="ctf-ghost" onClick={() => setConvInput(null)}>
                Use current time
              </button>
            )}
          </div>

          {convPlace ? (
            <>
              <div className="ctf-conv-controls">
                <label className="ctf-field">
                  <span>Location</span>
                  <select value={convPlace.id} onChange={(event) => setConvSource(event.target.value)}>
                    {selectedPlaces.map((place) => (
                      <option key={place.id} value={place.id}>
                        {place.name}, {place.country}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="ctf-field">
                  <span>Date</span>
                  <input
                    type="date"
                    value={convDate}
                    onChange={(event) => event.target.value && updateConv({ date: event.target.value })}
                  />
                </label>
                <label className="ctf-field">
                  <span>Time</span>
                  <input
                    type="time"
                    value={convTime}
                    onChange={(event) => event.target.value && updateConv({ time: event.target.value })}
                  />
                </label>
                <span className={`ctf-mode ${convInput ? "custom" : "live"}`}>
                  {convInput ? "Custom time" : "Live"}
                </span>
              </div>

              {convInstant ? (
                <>
                  <div className={`ctf-verdict ${everyoneWorking ? "good" : ""}`}>
                    {everyoneWorking
                      ? "Everyone on your board is within 9:00 to 18:00 at this time."
                      : "Some locations are outside 9:00 to 18:00 at this time."}
                  </div>

                  <div className="ctf-conv-list">
                    {convRows.map((row) => (
                      <div className="ctf-conv-row" key={row.place.id}>
                        <div className="ctf-conv-place">
                          <strong>{row.place.name}</strong>
                          <small>
                            {row.place.country} ({row.offset})
                          </small>
                        </div>
                        <div className="ctf-conv-time">
                          {row.clock.main}
                          {row.clock.period && <small>{row.clock.period}</small>}
                        </div>
                        <div className="ctf-conv-date">
                          {row.date}
                          {row.dayDiff !== 0 && (
                            <em>{row.dayDiff > 0 ? `+${row.dayDiff} day` : `${row.dayDiff} day`}</em>
                          )}
                        </div>
                        <div className="ctf-conv-bar" title="Position in the local day, working hours shaded">
                          <span className="ctf-conv-work" />
                          <span className={`ctf-conv-marker ${row.tone}`} style={{ left: `${row.frac * 100}%` }} />
                        </div>
                        <span className={`ctf-status ${row.tone}`}>{row.status}</span>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <div className="ctf-verdict warn">
                  Enter a valid date and time to convert it. Years between 1900 and 2200 are supported.
                </div>
              )}
            </>
          ) : (
            <div className="ctf-no-results">Add at least one location to your board to plan a meeting.</div>
          )}
        </section>

        {/* ----------------------------- Directory -------------------------- */}
        <section className="ctf-directory">
          <div className="ctf-section-heading">
            <div>
              <h3>Browse locations</h3>
              <p>{places.filter((p) => p.kind !== "zone").length} capitals and major cities. Use the search above for anywhere else.</p>
            </div>
            <span className="ctf-count">{directoryPlaces.length} results</span>
          </div>

          <div className="ctf-tabs" role="tablist" aria-label="Filter by region">
            {REGIONS.map((item) => (
              <button
                key={item}
                type="button"
                role="tab"
                aria-selected={region === item}
                className={region === item ? "active" : ""}
                onClick={() => {
                  setRegion(item);
                  setVisibleCount(18);
                }}
              >
                {item}
                {item === "Favorites" && favorites.length > 0 ? ` (${favorites.length})` : ""}
              </button>
            ))}
          </div>

          <div className="ctf-city-list">
            {directoryPlaces.slice(0, visibleCount).map((place) => {
              const isSelected = selectedIds.includes(place.id);
              const isFav = favorites.includes(place.id);
              const clock = now ? formatClock(getParts(place.timezone, now), hour12, false) : null;

              return (
                <div className="ctf-city-row" key={place.id}>
                  <span className="ctf-code small">{place.code}</span>
                  <div className="ctf-city-info">
                    <strong>{place.name}</strong>
                    <span>
                      {place.country}
                      {"  ·  "}
                      {place.timezone.replace(/_/g, " ")}
                    </span>
                  </div>
                  <div className="ctf-city-actions">
                    {clock && (
                      <span className="ctf-city-time">
                        {clock.main} {clock.period}
                      </span>
                    )}
                    <button
                      type="button"
                      className={`ctf-icon-btn star plain ${isFav ? "saved" : ""}`}
                      onClick={() => toggleFavorite(place)}
                      aria-pressed={isFav}
                      aria-label={isFav ? `Remove ${place.name} from saved` : `Save ${place.name}`}
                    >
                      <Icon name="star" size={16} />
                    </button>
                    <button
                      type="button"
                      className={`ctf-add ${isSelected ? "added" : ""}`}
                      onClick={() => (isSelected ? removePlace(place.id) : addPlace(place))}
                    >
                      {isSelected ? "Remove" : "Add"}
                    </button>
                  </div>
                </div>
              );
            })}

            {directoryPlaces.length === 0 && (
              <div className="ctf-no-results">
                {region === "Favorites"
                  ? "You haven't saved any locations yet. Select the star next to a city to save it."
                  : "No locations in this region."}
              </div>
            )}
          </div>

          {directoryPlaces.length > visibleCount && (
            <div className="ctf-more">
              <button type="button" className="ctf-ghost" onClick={() => setVisibleCount((count) => count + 24)}>
                Show {Math.min(24, directoryPlaces.length - visibleCount)} more
              </button>
            </div>
          )}
        </section>

        <div className="ctf-info">
          <strong>About these times</strong>
          <p>
            Times are calculated in your browser from your device clock and the IANA time zone
            database built into it, so daylight saving changes are applied automatically. Countries
            with several time zones are represented by their capital and major cities. Search also
            covers every time zone name your browser provides.
          </p>
        </div>
      </div>

      <style jsx global>{`
        .ctf {
          --accent: #f15a24;
          --accent-strong: #d94b1b;
          --accent-soft: #fff1ea;
          --ink: #141824;
          --ink-2: #3a4150;
          --muted: #6b7280;
          --faint: #98a0ad;
          --line: #e5e8ee;
          --paper: #ffffff;
          --wash: #f6f7f9;
          --dusk-1: #131a30;
          --dusk-2: #1f2a4d;
          --good: #1f9d6b;
          color: var(--ink);
          width: 100%;
          font-feature-settings: "tnum" 1, "cv11" 1;
        }

        .ctf *,
        .ctf *::before,
        .ctf *::after {
          box-sizing: border-box;
        }

        .ctf button,
        .ctf select,
        .ctf input {
          font-family: inherit;
        }

        .ctf button:focus-visible,
        .ctf select:focus-visible,
        .ctf input:focus-visible {
          outline: 2px solid var(--accent);
          outline-offset: 2px;
        }

        /* ------------------------------ Hero ------------------------------ */
        .ctf-hero {
          position: relative;
          margin-bottom: 18px;
          padding: 26px;
          border-radius: 20px;
          color: #fff;
          background: linear-gradient(140deg, #0f1424 0%, #1a2142 58%, #2b1d2c 100%);
          box-shadow: 0 18px 40px -22px rgba(15, 20, 36, 0.7);
        }

        .ctf-hero-bg {
          position: absolute;
          inset: 0;
          overflow: hidden;
          border-radius: inherit;
          pointer-events: none;
        }

        .ctf-hero-bg::before {
          content: "";
          position: absolute;
          width: 460px;
          height: 460px;
          right: -120px;
          top: -220px;
          border-radius: 50%;
          background: radial-gradient(circle, rgba(241, 90, 36, 0.5), rgba(241, 90, 36, 0) 68%);
        }

        .ctf-hero-bg::after {
          content: "";
          position: absolute;
          inset: 0;
          background-image: radial-gradient(rgba(255, 255, 255, 0.07) 1px, transparent 1px);
          background-size: 22px 22px;
          mask-image: linear-gradient(120deg, transparent 20%, #000 100%);
          -webkit-mask-image: linear-gradient(120deg, transparent 20%, #000 100%);
        }

        .ctf-hero-inner {
          position: relative;
          z-index: 2;
          display: flex;
          justify-content: space-between;
          align-items: flex-end;
          gap: 24px;
          margin-bottom: 22px;
        }

        .ctf-hero-copy {
          max-width: 420px;
        }

        .ctf-hero-copy h2 {
          margin: 0 0 10px;
          font-size: clamp(24px, 3.4vw, 34px);
          line-height: 1.12;
          letter-spacing: -0.9px;
          color: #fff;
        }

        .ctf-hero-copy p {
          margin: 0;
          color: rgba(255, 255, 255, 0.68);
          font-size: 14px;
          line-height: 1.65;
        }

        .ctf-local {
          text-align: right;
          min-width: 0;
        }

        .ctf-local-label {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          color: rgba(255, 255, 255, 0.72);
          font-size: 12.5px;
          font-weight: 600;
        }

        .ctf-live-dot {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background: #3ddc97;
          box-shadow: 0 0 0 4px rgba(61, 220, 151, 0.2);
          animation: ctf-pulse 2.4s ease-in-out infinite;
        }

        .ctf-local-time {
          margin: 6px 0 4px;
          font-size: clamp(38px, 6.2vw, 64px);
          font-weight: 300;
          line-height: 1;
          letter-spacing: -2.5px;
          font-variant-numeric: tabular-nums;
          white-space: nowrap;
        }

        .ctf-local-time small {
          margin-left: 8px;
          font-size: 0.3em;
          font-weight: 600;
          letter-spacing: 0;
          color: var(--accent);
        }

        .ctf-local-meta {
          color: rgba(255, 255, 255, 0.82);
          font-size: 13px;
        }

        .ctf-local-zone {
          margin-top: 3px;
          color: rgba(255, 255, 255, 0.5);
          font-size: 12px;
        }

        /* ------------------------------ Search ---------------------------- */
        .ctf-search {
          position: relative;
          z-index: 20;
        }

        .ctf-search-field {
          position: relative;
        }

        .ctf-search-field input {
          width: 100%;
          height: 54px;
          padding: 0 52px 0 50px;
          border: 1px solid rgba(255, 255, 255, 0.16);
          border-radius: 14px;
          background: rgba(255, 255, 255, 0.09);
          color: #fff;
          font-size: 15px;
          outline: none;
          backdrop-filter: blur(8px);
          -webkit-backdrop-filter: blur(8px);
          transition: border-color 0.15s ease, background 0.15s ease, box-shadow 0.15s ease;
        }

        .ctf-search-field input::placeholder {
          color: rgba(255, 255, 255, 0.5);
          text-overflow: ellipsis;
        }

        .ctf-search-field input:focus {
          border-color: rgba(241, 90, 36, 0.9);
          background: rgba(255, 255, 255, 0.13);
          box-shadow: 0 0 0 4px rgba(241, 90, 36, 0.2);
        }

        .ctf-search-icon {
          position: absolute;
          left: 17px;
          top: 50%;
          transform: translateY(-50%);
          display: flex;
          color: rgba(255, 255, 255, 0.6);
          pointer-events: none;
        }

        .ctf-search-clear {
          position: absolute;
          right: 10px;
          top: 50%;
          transform: translateY(-50%);
          display: flex;
          align-items: center;
          justify-content: center;
          width: 32px;
          height: 32px;
          border: 0;
          border-radius: 8px;
          background: rgba(255, 255, 255, 0.1);
          color: rgba(255, 255, 255, 0.8);
          cursor: pointer;
        }

        .ctf-search-clear:hover {
          background: rgba(255, 255, 255, 0.18);
        }

        .ctf-kbd {
          position: absolute;
          right: 14px;
          top: 50%;
          transform: translateY(-50%);
          min-width: 24px;
          padding: 3px 7px;
          border: 1px solid rgba(255, 255, 255, 0.22);
          border-radius: 6px;
          color: rgba(255, 255, 255, 0.55);
          font-family: inherit;
          font-size: 12px;
          text-align: center;
        }

        .ctf-dropdown {
          position: absolute;
          left: 0;
          right: 0;
          top: calc(100% + 8px);
          max-height: 420px;
          overflow-y: auto;
          border: 1px solid var(--line);
          border-radius: 14px;
          background: var(--paper);
          color: var(--ink);
          box-shadow: 0 28px 60px -20px rgba(10, 14, 28, 0.55);
          animation: ctf-drop 0.14s ease-out;
        }

        .ctf-dropdown ul {
          list-style: none;
          margin: 0;
          padding: 0;
        }

        .ctf-group + .ctf-group {
          border-top: 1px solid var(--line);
        }

        .ctf-group-title {
          padding: 12px 16px 6px;
          color: var(--muted);
          font-size: 12px;
          font-weight: 600;
        }

        .ctf-option {
          display: flex;
          align-items: center;
          gap: 12px;
          margin: 0 6px;
          padding: 9px 10px;
          border-radius: 10px;
          cursor: pointer;
        }

        .ctf-option.active {
          background: var(--accent-soft);
        }

        .ctf-option-main {
          display: flex;
          flex-direction: column;
          gap: 2px;
          flex: 1;
          min-width: 0;
        }

        .ctf-option-main strong {
          font-size: 14px;
          color: var(--ink);
        }

        .ctf-option-main small {
          color: var(--muted);
          font-size: 12px;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        .ctf-option-time {
          color: var(--ink-2);
          font-size: 13px;
          font-weight: 600;
          font-variant-numeric: tabular-nums;
          white-space: nowrap;
        }

        .ctf-option-time i {
          margin-left: 4px;
          color: var(--faint);
          font-size: 10px;
          font-style: normal;
        }

        .ctf-option-tag {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          min-width: 64px;
          justify-content: center;
          padding: 5px 9px;
          border-radius: 8px;
          background: var(--accent-soft);
          color: var(--accent-strong);
          font-size: 12px;
          font-weight: 600;
        }

        .ctf-option-tag.added {
          background: #e8f6ef;
          color: var(--good);
        }

        .ctf-dropdown-empty {
          display: flex;
          flex-direction: column;
          gap: 6px;
          padding: 22px 20px;
          font-size: 13px;
          color: var(--muted);
          line-height: 1.55;
        }

        .ctf-dropdown-empty strong {
          color: var(--ink);
          font-size: 14px;
        }

        .ctf-code {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
          width: 36px;
          height: 28px;
          border-radius: 8px;
          background: var(--wash);
          border: 1px solid var(--line);
          color: var(--ink-2);
          font-size: 11px;
          font-weight: 700;
          letter-spacing: 0.4px;
        }

        .ctf-code.small {
          width: 32px;
          height: 24px;
          font-size: 10px;
        }

        .ctf-chips {
          position: relative;
          z-index: 1;
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 8px;
          margin-top: 14px;
        }

        .ctf-chips-label {
          color: rgba(255, 255, 255, 0.55);
          font-size: 12.5px;
          margin-right: 2px;
        }

        .ctf-chip {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          padding: 6px 11px;
          border: 1px solid rgba(255, 255, 255, 0.16);
          border-radius: 999px;
          background: rgba(255, 255, 255, 0.07);
          color: rgba(255, 255, 255, 0.9);
          font-size: 12.5px;
          cursor: pointer;
          transition: background 0.15s ease, border-color 0.15s ease;
        }

        .ctf-chip:hover {
          background: rgba(241, 90, 36, 0.28);
          border-color: rgba(241, 90, 36, 0.7);
        }

        /* ----------------------------- Toolbar ---------------------------- */
        .ctf-toolbar {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 10px;
          margin-bottom: 8px;
        }

        .ctf-toolbar-spacer {
          flex: 1;
        }

        .ctf-segment {
          display: inline-flex;
          padding: 3px;
          border: 1px solid var(--line);
          border-radius: 10px;
          background: var(--paper);
        }

        .ctf-segment button {
          min-width: 44px;
          height: 32px;
          border: 0;
          border-radius: 7px;
          background: transparent;
          color: var(--muted);
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
        }

        .ctf-segment button.active {
          background: var(--ink);
          color: #fff;
        }

        .ctf-toggle,
        .ctf-ghost {
          height: 38px;
          padding: 0 13px;
          border: 1px solid var(--line);
          border-radius: 10px;
          background: var(--paper);
          color: var(--ink-2);
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          gap: 6px;
          transition: border-color 0.15s ease, background 0.15s ease;
        }

        .ctf-toggle:hover,
        .ctf-ghost:hover:not(:disabled) {
          border-color: #cdd2db;
          background: var(--wash);
        }

        .ctf-toggle.active {
          border-color: #f5b49c;
          background: var(--accent-soft);
          color: var(--accent-strong);
        }

        .ctf-ghost:disabled {
          opacity: 0.45;
          cursor: not-allowed;
        }

        .ctf-select {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          height: 38px;
          padding: 0 6px 0 13px;
          border: 1px solid var(--line);
          border-radius: 10px;
          background: var(--paper);
          color: var(--muted);
          font-size: 13px;
          font-weight: 600;
        }

        .ctf-select select {
          height: 30px;
          border: 0;
          background: transparent;
          color: var(--ink);
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
        }

        .ctf-notice {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 12px;
          margin: 10px 0 0;
          padding: 10px 14px;
          border: 1px solid #f5d7c9;
          border-radius: 10px;
          background: #fff8f4;
          color: #8f4023;
          font-size: 13px;
          animation: ctf-drop 0.18s ease-out;
        }

        .ctf-notice button {
          display: flex;
          border: 0;
          background: transparent;
          color: inherit;
          cursor: pointer;
        }

        /* ------------------------------ Headings -------------------------- */
        .ctf-section-heading {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 12px;
          margin: 26px 0 14px;
        }

        .ctf-section-heading.tight {
          margin-top: 0;
        }

        .ctf-section-heading h3 {
          margin: 0 0 3px;
          font-size: 19px;
          letter-spacing: -0.4px;
          color: var(--ink);
        }

        .ctf-section-heading p {
          margin: 0;
          color: var(--muted);
          font-size: 13px;
          line-height: 1.5;
        }

        .ctf-updated,
        .ctf-count {
          color: var(--faint);
          font-size: 12px;
          white-space: nowrap;
        }

        /* ------------------------------- Cards ---------------------------- */
        .ctf-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 14px;
        }

        .ctf-card {
          display: flex;
          flex-direction: column;
          min-width: 0;
          padding: 18px;
          border: 1px solid var(--line);
          border-radius: 16px;
          background: linear-gradient(180deg, #ffffff 0%, #fbf8f5 100%);
          box-shadow: 0 2px 4px rgba(20, 30, 50, 0.03), 0 14px 30px -22px rgba(20, 30, 50, 0.28);
          transition: box-shadow 0.2s ease, transform 0.2s ease;
        }

        .ctf-card:hover {
          box-shadow: 0 2px 4px rgba(20, 30, 50, 0.04), 0 22px 36px -22px rgba(20, 30, 50, 0.38);
          transform: translateY(-1px);
        }

        .ctf-card.night {
          border-color: #27325a;
          background: linear-gradient(160deg, var(--dusk-1) 0%, var(--dusk-2) 100%);
          color: #fff;
        }

        .ctf-card-top {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          gap: 8px;
        }

        .ctf-card-title {
          display: flex;
          align-items: center;
          gap: 10px;
          min-width: 0;
        }

        .ctf-card-title h4 {
          margin: 0 0 2px;
          font-size: 16px;
          letter-spacing: -0.2px;
          color: inherit;
          overflow-wrap: anywhere;
        }

        .ctf-card-title p {
          margin: 0;
          color: var(--muted);
          font-size: 12px;
        }

        .ctf-card.night .ctf-card-title p {
          color: rgba(255, 255, 255, 0.6);
        }

        .ctf-card.night .ctf-code {
          background: rgba(255, 255, 255, 0.08);
          border-color: rgba(255, 255, 255, 0.14);
          color: rgba(255, 255, 255, 0.85);
        }

        .ctf-card-actions {
          display: flex;
          gap: 4px;
          flex-shrink: 0;
        }

        .ctf-icon-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 30px;
          height: 30px;
          border: 1px solid var(--line);
          border-radius: 8px;
          background: transparent;
          color: var(--faint);
          cursor: pointer;
          transition: color 0.15s ease, background 0.15s ease, border-color 0.15s ease;
        }

        .ctf-icon-btn:hover {
          color: var(--ink);
          background: var(--wash);
        }

        .ctf-icon-btn.star.saved {
          color: #e89b22;
          border-color: #f3d79f;
        }

        .ctf-icon-btn.star.saved svg {
          fill: currentColor;
        }

        .ctf-icon-btn.plain {
          border-color: transparent;
        }

        .ctf-card.night .ctf-icon-btn {
          border-color: rgba(255, 255, 255, 0.14);
          color: rgba(255, 255, 255, 0.55);
        }

        .ctf-card.night .ctf-icon-btn:hover {
          background: rgba(255, 255, 255, 0.1);
          color: #fff;
        }

        .ctf-card.night .ctf-icon-btn.star.saved {
          color: #f4b543;
          border-color: rgba(244, 181, 67, 0.45);
        }

        .ctf-card-body {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          margin: 18px 0 12px;
          min-width: 0;
        }

        .ctf-card-time-wrap {
          min-width: 0;
        }

        .ctf-time {
          font-size: clamp(28px, 3.2vw, 38px);
          font-weight: 600;
          line-height: 1.05;
          letter-spacing: -1.6px;
          font-variant-numeric: tabular-nums;
          white-space: nowrap;
        }

        .ctf-time small {
          margin-left: 6px;
          color: var(--accent);
          font-size: 0.38em;
          font-weight: 700;
          letter-spacing: 0;
        }

        .ctf-date {
          margin-top: 6px;
          color: var(--muted);
          font-size: 12.5px;
          line-height: 1.4;
        }

        .ctf-card.night .ctf-date {
          color: rgba(255, 255, 255, 0.66);
        }

        .ctf-analog {
          flex-shrink: 0;
          width: 78px;
          height: 78px;
        }

        .ctf-analog .face {
          fill: #fff;
          stroke: #dfe3ea;
          stroke-width: 1.5;
        }

        .ctf-analog .tick {
          stroke: #b8bfcb;
          stroke-width: 1.2;
          stroke-linecap: round;
        }

        .ctf-analog .tick.major {
          stroke: #5d6575;
          stroke-width: 2.2;
        }

        .ctf-analog .hand {
          stroke-linecap: round;
        }

        .ctf-analog .hand.hour {
          stroke: var(--ink);
          stroke-width: 4;
        }

        .ctf-analog .hand.minute {
          stroke: var(--ink);
          stroke-width: 2.6;
        }

        .ctf-analog .hand.second {
          stroke: var(--accent);
          stroke-width: 1.4;
        }

        .ctf-analog .pivot {
          fill: var(--accent);
        }

        .ctf-analog.night .face {
          fill: rgba(255, 255, 255, 0.05);
          stroke: rgba(255, 255, 255, 0.22);
        }

        .ctf-analog.night .tick {
          stroke: rgba(255, 255, 255, 0.32);
        }

        .ctf-analog.night .tick.major {
          stroke: rgba(255, 255, 255, 0.8);
        }

        .ctf-analog.night .hand.hour,
        .ctf-analog.night .hand.minute {
          stroke: #fff;
        }

        .ctf-badges {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
          margin-bottom: 14px;
        }

        .ctf-badge {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          padding: 4px 9px;
          border-radius: 999px;
          background: var(--wash);
          border: 1px solid var(--line);
          color: var(--ink-2);
          font-size: 11.5px;
          font-weight: 600;
        }

        .ctf-badge.sun {
          background: #fff6e0;
          border-color: #f6e0a8;
          color: #92630a;
        }

        .ctf-badge.moon {
          background: rgba(255, 255, 255, 0.1);
          border-color: rgba(255, 255, 255, 0.2);
          color: #c9d3ff;
        }

        .ctf-badge.dst {
          background: #eaf6ef;
          border-color: #cdebd9;
          color: #1c7a53;
        }

        .ctf-card.night .ctf-badge:not(.moon):not(.dst) {
          background: rgba(255, 255, 255, 0.08);
          border-color: rgba(255, 255, 255, 0.16);
          color: rgba(255, 255, 255, 0.85);
        }

        .ctf-card.night .ctf-badge.dst {
          background: rgba(61, 220, 151, 0.14);
          border-color: rgba(61, 220, 151, 0.3);
          color: #7ee8b9;
        }

        .ctf-card-footer {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          gap: 10px;
          margin-top: auto;
          padding-top: 12px;
          border-top: 1px solid var(--line);
          font-size: 11.5px;
        }

        .ctf-card-footer > div {
          display: flex;
          flex-direction: column;
          gap: 3px;
          min-width: 0;
        }

        .ctf-card-footer span {
          color: var(--ink-2);
          font-weight: 600;
          overflow-wrap: anywhere;
        }

        .ctf-card-footer small {
          color: var(--faint);
          font-size: 11px;
          line-height: 1.4;
        }

        .ctf-card-offset {
          align-items: flex-end;
          text-align: right;
        }

        .ctf-card-offset strong {
          color: var(--ink);
          font-size: 12.5px;
          white-space: nowrap;
        }

        .ctf-card.night .ctf-card-footer {
          border-top-color: rgba(255, 255, 255, 0.14);
        }

        .ctf-card.night .ctf-card-footer span,
        .ctf-card.night .ctf-card-offset strong {
          color: #fff;
        }

        .ctf-card.night .ctf-card-footer small {
          color: rgba(255, 255, 255, 0.55);
        }

        .ctf-empty {
          padding: 40px 16px;
          border: 1px dashed #d6dae2;
          border-radius: 16px;
          background: var(--wash);
          text-align: center;
        }

        .ctf-empty-icon {
          display: inline-flex;
          color: var(--accent);
        }

        .ctf-empty h3 {
          margin: 10px 0 6px;
          font-size: 16px;
        }

        .ctf-empty p {
          margin: 0;
          color: var(--muted);
          font-size: 13px;
        }

        /* ----------------------------- Converter -------------------------- */
        .ctf-converter {
          margin-top: 32px;
          padding: 22px;
          border: 1px solid var(--line);
          border-radius: 18px;
          background: var(--paper);
          box-shadow: 0 14px 30px -26px rgba(20, 30, 50, 0.4);
        }

        .ctf-conv-controls {
          display: flex;
          flex-wrap: wrap;
          align-items: flex-end;
          gap: 12px;
        }

        .ctf-field {
          display: flex;
          flex-direction: column;
          gap: 6px;
          flex: 1 1 160px;
          min-width: 0;
          color: var(--muted);
          font-size: 12px;
          font-weight: 600;
        }

        .ctf-field:first-child {
          flex-basis: 240px;
        }

        .ctf-field select,
        .ctf-field input {
          width: 100%;
          height: 42px;
          padding: 0 12px;
          border: 1px solid var(--line);
          border-radius: 10px;
          background: var(--wash);
          color: var(--ink);
          font-size: 14px;
        }

        .ctf-mode {
          align-self: flex-end;
          display: inline-flex;
          align-items: center;
          height: 42px;
          padding: 0 14px;
          border-radius: 10px;
          font-size: 12.5px;
          font-weight: 700;
        }

        .ctf-mode.live {
          background: #e8f6ef;
          color: var(--good);
        }

        .ctf-mode.custom {
          background: var(--accent-soft);
          color: var(--accent-strong);
        }

        .ctf-verdict {
          margin: 16px 0 12px;
          padding: 10px 14px;
          border-radius: 10px;
          background: var(--wash);
          color: var(--ink-2);
          font-size: 13px;
        }

        .ctf-verdict.good {
          background: #e8f6ef;
          color: #17724e;
        }

        .ctf-verdict.warn {
          margin-top: 16px;
          background: #fff8f4;
          color: #8f4023;
        }

        .ctf-conv-list {
          display: flex;
          flex-direction: column;
        }

        .ctf-conv-row {
          display: grid;
          grid-template-columns: minmax(130px, 1.3fr) 118px minmax(110px, 1fr) minmax(130px, 1.4fr) 112px;
          align-items: center;
          gap: 14px;
          padding: 13px 4px;
          border-top: 1px solid var(--line);
        }

        .ctf-conv-place {
          display: flex;
          flex-direction: column;
          gap: 2px;
          min-width: 0;
        }

        .ctf-conv-place strong {
          font-size: 14px;
        }

        .ctf-conv-place small {
          color: var(--muted);
          font-size: 12px;
        }

        .ctf-conv-time {
          font-size: 20px;
          font-weight: 600;
          letter-spacing: -0.5px;
          font-variant-numeric: tabular-nums;
          white-space: nowrap;
        }

        .ctf-conv-time small {
          margin-left: 4px;
          color: var(--accent);
          font-size: 11px;
          font-weight: 700;
          letter-spacing: 0;
        }

        .ctf-conv-date {
          color: var(--ink-2);
          font-size: 13px;
        }

        .ctf-conv-date em {
          display: block;
          margin-top: 2px;
          color: var(--accent-strong);
          font-size: 11.5px;
          font-style: normal;
          font-weight: 700;
        }

        .ctf-conv-bar {
          position: relative;
          height: 8px;
          border-radius: 999px;
          background: #e9ecf1;
        }

        .ctf-conv-work {
          position: absolute;
          left: 37.5%;
          width: 37.5%;
          top: 0;
          bottom: 0;
          border-radius: 999px;
          background: #bfe6d3;
        }

        .ctf-conv-marker {
          position: absolute;
          top: 50%;
          width: 14px;
          height: 14px;
          border: 3px solid #fff;
          border-radius: 50%;
          background: var(--ink);
          box-shadow: 0 1px 4px rgba(0, 0, 0, 0.3);
          transform: translate(-50%, -50%);
        }

        .ctf-conv-marker.work {
          background: var(--good);
        }

        .ctf-conv-marker.edge {
          background: #e89b22;
        }

        .ctf-conv-marker.night {
          background: #4a5aa8;
        }

        .ctf-status {
          justify-self: start;
          padding: 4px 10px;
          border-radius: 999px;
          font-size: 11.5px;
          font-weight: 700;
          white-space: nowrap;
        }

        .ctf-status.work {
          background: #e8f6ef;
          color: #17724e;
        }

        .ctf-status.edge {
          background: #fff3dc;
          color: #92630a;
        }

        .ctf-status.night {
          background: #eceffa;
          color: #3c4a8f;
        }

        /* ----------------------------- Directory -------------------------- */
        .ctf-directory {
          margin-top: 34px;
        }

        .ctf-directory .ctf-section-heading {
          margin-top: 0;
        }

        .ctf-tabs {
          display: flex;
          gap: 6px;
          margin-bottom: 12px;
          padding-bottom: 2px;
          overflow-x: auto;
        }

        .ctf-tabs button {
          flex-shrink: 0;
          height: 34px;
          padding: 0 14px;
          border: 1px solid var(--line);
          border-radius: 999px;
          background: var(--paper);
          color: var(--muted);
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
        }

        .ctf-tabs button.active {
          border-color: var(--ink);
          background: var(--ink);
          color: #fff;
        }

        .ctf-city-list {
          overflow: hidden;
          border: 1px solid var(--line);
          border-radius: 14px;
          background: var(--paper);
        }

        .ctf-city-row {
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 11px 16px;
          border-bottom: 1px solid #eef0f3;
        }

        .ctf-city-row:last-child {
          border-bottom: 0;
        }

        .ctf-city-info {
          display: flex;
          flex-direction: column;
          gap: 3px;
          flex: 1;
          min-width: 0;
        }

        .ctf-city-info strong {
          font-size: 14px;
          color: var(--ink);
        }

        .ctf-city-info span {
          color: var(--muted);
          font-size: 12px;
          overflow-wrap: anywhere;
        }

        .ctf-city-actions {
          display: flex;
          align-items: center;
          gap: 10px;
          flex-shrink: 0;
        }

        .ctf-city-time {
          min-width: 86px;
          text-align: right;
          color: var(--ink-2);
          font-size: 13px;
          font-weight: 600;
          font-variant-numeric: tabular-nums;
        }

        .ctf-add {
          min-width: 72px;
          height: 32px;
          padding: 0 12px;
          border: 1px solid #f2b59f;
          border-radius: 8px;
          background: var(--accent-soft);
          color: var(--accent-strong);
          font-size: 12.5px;
          font-weight: 700;
          cursor: pointer;
        }

        .ctf-add:hover {
          background: #ffe4d8;
        }

        .ctf-add.added {
          border-color: var(--line);
          background: var(--wash);
          color: var(--muted);
        }

        .ctf-no-results {
          padding: 28px 16px;
          color: var(--muted);
          font-size: 13px;
          line-height: 1.6;
          text-align: center;
        }

        .ctf-more {
          display: flex;
          justify-content: center;
          margin-top: 14px;
        }

        .ctf-info {
          margin-top: 26px;
          padding: 16px 18px;
          border: 1px solid var(--line);
          border-radius: 12px;
          background: var(--wash);
        }

        .ctf-info strong {
          color: var(--ink-2);
          font-size: 13px;
        }

        .ctf-info p {
          margin: 6px 0 0;
          color: var(--muted);
          font-size: 12.5px;
          line-height: 1.7;
        }

        @keyframes ctf-pulse {
          0%,
          100% {
            box-shadow: 0 0 0 4px rgba(61, 220, 151, 0.2);
          }
          50% {
            box-shadow: 0 0 0 7px rgba(61, 220, 151, 0.06);
          }
        }

        @keyframes ctf-drop {
          from {
            opacity: 0;
            transform: translateY(-4px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }

        @media (prefers-reduced-motion: reduce) {
          .ctf-live-dot,
          .ctf-dropdown,
          .ctf-notice {
            animation: none;
          }

          .ctf-card {
            transition: none;
          }
        }

        /* ----------------------------- Responsive ------------------------- */
        @media (max-width: 980px) {
          .ctf-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }

          .ctf-conv-row {
            grid-template-columns: minmax(120px, 1.2fr) 108px minmax(100px, 1fr) 100px;
          }

          .ctf-conv-bar {
            display: none;
          }
        }

        @media (max-width: 640px) {
          .ctf-hero {
            padding: 18px;
            border-radius: 16px;
          }

          .ctf-hero-inner {
            flex-direction: column;
            align-items: flex-start;
            gap: 18px;
          }

          .ctf-local {
            text-align: left;
          }

          .ctf-search-field input {
            height: 50px;
            font-size: 14px;
          }

          .ctf-kbd {
            display: none;
          }

          .ctf-toolbar {
            gap: 8px;
          }

          .ctf-toolbar-spacer {
            display: none;
          }

          .ctf-grid {
            grid-template-columns: 1fr;
          }

          .ctf-section-heading {
            align-items: flex-start;
          }

          .ctf-converter {
            padding: 16px;
          }

          .ctf-conv-row {
            grid-template-columns: 1fr auto;
            gap: 6px 12px;
          }

          .ctf-conv-date {
            grid-column: 1;
          }

          .ctf-status {
            grid-column: 2;
            grid-row: 2;
            justify-self: end;
          }

          .ctf-option-time {
            display: none;
          }

          .ctf-city-row {
            align-items: flex-start;
            flex-wrap: wrap;
          }

          .ctf-city-actions {
            width: 100%;
            justify-content: flex-end;
          }

          .ctf-city-time {
            margin-right: auto;
            text-align: left;
          }
        }
      `}</style>
    </ToolShell>
  );
}