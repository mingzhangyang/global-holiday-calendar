// Shared shapes for holiday data, used by the services and the components
// that render them.

/** The canonical holiday taxonomy. Every provider type is mapped onto one. */
export type HolidayType = 'public' | 'religious' | 'seasonal' | 'cultural' | 'observance';

/**
 * `public` is the country-default statutory set; `extended` also covers
 * regional statutory records and non-statutory observances. A selected
 * region can return statutory rows whose country-default scope is extended.
 */
export type HolidayScope = 'public' | 'extended';
export type HolidayLegalNature = 'statutory' | 'bank' | 'sector' | 'none' | 'unknown';

/** What the client asks the API for. `all` means public + extended. */
export type RequestScope = 'public' | 'all';

/** The category chips in the UI. */
export type HolidayCategory = 'all' | 'public' | 'cultural' | 'astronomical';

export interface CulturalInfo {
  origin?: string;
  significance?: string;
  traditions?: string;
}

export type OfficialVerification = 'official-confirmed' | 'official-rule-derived' | 'official-announced';
/** Reviewed calendars whose dates are official, or calculated and awaiting confirmation. */
export type ScopeVerification = OfficialVerification | 'rule-projected';
export type CalendarBasis = 'regional-bank' | 'regional-statutory' | 'regional-state-employee';
export type OfficialBasis = 'national-statutory' | 'federal-observed' | CalendarBasis;
export interface OfficialScope { id: string; path: string; basis: OfficialBasis; revision: string; projected?: boolean }
export interface OfficialEvidence {
  revision: string; scopeId: string; path: string; basis: OfficialBasis;
  status: ScopeVerification | 'outside-reviewed-scope';
  scopeNote: string; officialId: string | null; officialRole: string | null; correctionId: string | null;
  sourceIds: string[]; references: { id: string; authority: string; url: string; document: string }[];
  reason?: string;
}

export interface Holiday {
  id?: string;
  legacyId?: string;
  icsUid?: string;
  verification?: 'rule-predicted' | ScopeVerification;
  officialEvidence?: OfficialEvidence;
  applicability?: 'exact-engine-path' | 'official-scope';
  jurisdiction?: string;
  sourceKey?: string;
  reviewReasons?: string[];
  identity?: { status: 'adopted'; holidayKey: string; occurrenceId: string; role: 'nominal' | 'substitute' | 'observance'; slot: number }
    | { status: 'needs-review'; candidateIds: string[]; reasons: string[] };
  name: string;
  localName?: string;
  /** Calendar date, always YYYY-MM-DD. */
  date: string;
  type: HolidayType;
  scope: HolidayScope;
  /** Rule-engine legal claim, not official confirmation. */
  legalNature?: HolidayLegalNature;
  providerType?: string;
  jurisdictions?: string[];
  subdivisionCodes?: string[];
  substitute?: boolean;
  subtype?: string;
  source?: string;
  description?: string;
  culturalInfo?: CulturalInfo;
  /** ISO 3166-1 alpha-2 code of the country this record came from. */
  countryCode: string;
  /** Every country this holiday applies to, once merged across a selection. */
  countryCodes: string[];
  /** English country name; display names are resolved per language. */
  country?: string;
  global?: boolean;
  fixed?: boolean;
  canonical_url?: string;
}

/**
 * A holiday record that has not been normalized yet: API payloads and cache
 * entries written by earlier releases carry free-form `type` strings.
 */
export type HolidayLike = Omit<Partial<Holiday>, 'type'> & {
  type?: string;
  subtype?: string;
};

export type HolidayDataStatus = 'complete' | 'partial' | 'unavailable' | 'unsupported' | 'stale';

export interface HolidayDataQuality {
  status: HolidayDataStatus;
  officialScope?: OfficialScope;
  /** Verified exact path/year choices, default first. */
  officialScopes?: OfficialScope[];
  regionReview?: { path: string; issueCount: number };
  verification?: 'rule-predicted';
  updatedAt?: string;
  sources?: Record<string, string>;
}

export type HolidayQualityByCountry = Record<string, HolidayDataQuality>;

export interface Country {
  code: string;
  name: string;
  popular?: boolean;
}

export interface LocalizedCountry extends Country {
  displayName: string;
}

/** Holidays for a month, keyed by YYYY-MM-DD. */
export type HolidaysByDate = Record<string, Holiday[]>;
