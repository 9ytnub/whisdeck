// One comparable form for every way a phone number is written.
export interface PhoneKey {
  /** "+" followed by the digits. */
  e164: string;
  /** The same number without the "+" (the form a webhook payload carries). */
  digits: string;
}

export const MIN_DIGITS = 5;
export const MAX_DIGITS = 15;

interface Country {
  region: string;
  cc: string;
  /** Digits after the country code and any trunk prefix. */
  national: number;
  /** The national format starts with a trunk "0" that is dropped in E.164. */
  trunk: boolean;
}

// ponytail: a tiny explicit table, NOT libphonenumber. One fixed national length per country
// (so GB 9-digit numbers and every other country are rejected unless written with a "+").
// Upgrade path: libphonenumber-js `parsePhoneNumberFromString(raw, region)?.number` behind this same signature.
export const COUNTRIES: readonly Country[] = [
  { region: "IN", cc: "91", national: 10, trunk: true },
  { region: "US", cc: "1", national: 10, trunk: false },
  { region: "CA", cc: "1", national: 10, trunk: false },
  { region: "GB", cc: "44", national: 10, trunk: true },
  { region: "AU", cc: "61", national: 9, trunk: true },
  { region: "AE", cc: "971", national: 9, trunk: true },
  { region: "CH", cc: "41", national: 9, trunk: true },
  { region: "ES", cc: "34", national: 9, trunk: false },
  { region: "FR", cc: "33", national: 9, trunk: true },
  { region: "HK", cc: "852", national: 8, trunk: false },
  { region: "MX", cc: "52", national: 10, trunk: false },
  { region: "NG", cc: "234", national: 10, trunk: true },
  { region: "NL", cc: "31", national: 9, trunk: true },
  { region: "PL", cc: "48", national: 9, trunk: false },
  { region: "PT", cc: "351", national: 9, trunk: false },
  { region: "SA", cc: "966", national: 9, trunk: true },
  { region: "SG", cc: "65", national: 8, trunk: false },
  { region: "TR", cc: "90", national: 10, trunk: true },
  { region: "ZA", cc: "27", national: 9, trunk: true },
];

const SEPARATORS = " \t-.()";

function key(digits: string): PhoneKey {
  return { e164: `+${digits}`, digits };
}

/** Full digits (country code included) for a number written without "+", or null. */
function withCountryCode(digits: string, c: Country): string | null {
  // Payload form: the country code is already there and the total length fits.
  if (digits.startsWith(c.cc) && digits.length === c.cc.length + c.national) return digits;
  const national = c.trunk && digits.startsWith("0") ? digits.slice(1) : digits;
  return national.length === c.national ? c.cc + national : null;
}

/** Canonical E.164 plus digits, or null. Never throws. */
export function normalizePhone(raw: unknown, defaultRegion?: string): PhoneKey | null {
  if (typeof raw !== "string") return null;
  let plus = false;
  let seenDigit = false;
  let digits = "";
  for (const ch of raw) {
    if (ch >= "0" && ch <= "9") {
      digits += ch;
      seenDigit = true;
    } else if (ch === "+" && !plus && !seenDigit) {
      plus = true;
    } else if (!SEPARATORS.includes(ch)) {
      return null; // letters, extensions ("x12"), a "+" in the middle: not a phone number
    }
  }
  if (plus) {
    // E.164 country codes never start with 0.
    return digits.length >= MIN_DIGITS && digits.length <= MAX_DIGITS && !digits.startsWith("0") ? key(digits) : null;
  }
  const region = defaultRegion?.replace(/[a-z]/g, (c) => c.toUpperCase()); // ASCII-only, like Rust
  const country = COUNTRIES.find((c) => c.region === region);
  if (country) {
    const full = withCountryCode(digits, country);
    return full === null ? null : key(full);
  }
  // No usable region: accept only what unambiguously carries a known country code.
  // Ten digits are a local number somewhere far more often than one with a code, such as a US 650 number read as Singapore.
  const known = digits.length > 10 && COUNTRIES.find((c) => digits.startsWith(c.cc) && digits.length === c.cc.length + c.national);
  return known ? key(digits) : null;
}

/** The digits of the canonical number: use it as the unique-index and join key. */
export function phoneMatchKey(raw: unknown, defaultRegion?: string): string | null {
  return normalizePhone(raw, defaultRegion)?.digits ?? null;
}
