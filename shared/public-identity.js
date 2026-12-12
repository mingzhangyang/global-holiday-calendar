// Public v3 identity envelope. v2 source evidence still uses the legacy
// projection; its IDs are not the public canonical IDs.
export const PUBLIC_SCHEMA = 'global-holiday-dataset-v3';
export const IDENTITY_REGISTRY = 'h2-b2-identity-registry-v1';
const hashId = (prefix, value) => typeof value === 'string' && new RegExp(`^${prefix}-[a-f0-9]{64}$`).test(value);
const nonempty = value => typeof value === 'string' && value.trim().length > 0;

/** @param {{date: string, name?: string, countryCode?: string}} holiday */
export function legacySubscriptionUid(holiday) {
  return `${holiday.date.replace(/-/g, '')}-${encodeURIComponent(String(holiday.name).trim())}-${holiday.countryCode}@global-holiday-calendar`;
}

/** @param {unknown} value @returns {value is string} */
export function isSafeCalendarUid(value) {
  return typeof value === 'string' && /^[A-Za-z0-9%_.!'()~*-]+@global-holiday-calendar$/.test(value);
}

/** @param {{date: string, name?: string, countryCode?: string, icsUid?: string}} holiday */
export function subscriptionUid(holiday) {
  return isSafeCalendarUid(holiday.icsUid) ? holiday.icsUid : legacySubscriptionUid(holiday);
}

/** Validate the v3 envelope in the Worker and the independent snapshot reader.
 * B2.1 changes identity only: every historical subscription UID must remain
 * exactly the legacy allocation. A later reviewed correction must explicitly
 * extend this policy, never silently regenerate a previously assigned UID.
 * @param {any[]} rows
 * @param {string} country
 */
export function validPublicIdentityRows(rows, country) {
  if (!Array.isArray(rows) || !rows.length) return false;
  const ids = new Set(), legacyIds = new Set(), uids = new Set();
  const uniqueStrings = values => Array.isArray(values) && values.length > 0 &&
    values.every(nonempty) && new Set(values).size === values.length;
  for (const row of rows) {
    const identity = row?.identity;
    if (!row || !identity || typeof row.date !== 'string' || !nonempty(row.name) ||
        !nonempty(row.id) || !nonempty(row.legacyId) || !isSafeCalendarUid(row.icsUid) ||
        row.icsUid !== legacySubscriptionUid({ ...row, countryCode: country }) ||
        ids.has(row.id) || legacyIds.has(row.legacyId) || uids.has(row.icsUid)) return false;
    if (identity.status === 'adopted') {
      if (!hashId('ev1', row.id) || !hashId('hk1', identity.holidayKey) ||
          !hashId('oc1', identity.occurrenceId) || !['nominal', 'substitute', 'observance'].includes(identity.role) ||
          !Number.isSafeInteger(identity.slot) || identity.slot < 1 ||
          (identity.role === 'substitute') !== (row.substitute === true) ||
          identity.candidateIds !== undefined || identity.reasons !== undefined) return false;
    } else if (identity.status === 'needs-review') {
      if (row.id !== row.legacyId || !uniqueStrings(identity.candidateIds) ||
          !identity.candidateIds.every(id => hashId('ev1', id)) || !uniqueStrings(identity.reasons) ||
          identity.holidayKey !== undefined || identity.occurrenceId !== undefined ||
          identity.role !== undefined || identity.slot !== undefined) return false;
    } else return false;
    ids.add(row.id); legacyIds.add(row.legacyId); uids.add(row.icsUid);
  }
  return true;
}
