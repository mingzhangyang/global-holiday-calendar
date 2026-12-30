// H2.3-B: scoped official publication layer. Raw v3 allocation records and
// ledger remain immutable; a scope-specific exclusion is NOT UID retirement.
// The same pure projection runs at build and at the Worker trust boundary.
import registry from '../dataset/config/official-publication.json' with { type: 'json' };
import projections from '../dataset/config/rule-projections.json' with { type: 'json' };
import { PROJECTED_VERIFICATION } from './official-status.js';

export const OFFICIAL_PUBLICATION_REVISION = registry.revision;
export const officialPublicationRegistry = registry;
const assert = (v, message) => { if (!v) throw new Error(message); };
const canonical = value => JSON.stringify(value, (_, v) => v && typeof v === 'object' && !Array.isArray(v)
  ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);
export const samePublication = (a,b) => canonical(a) === canonical(b);
const order = (a,b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id);
// Publication keys include basis, not just path/year. A multi-basis regional
// group MUST nominate a default; registry order must never decide a calendar.
// National publication remains a single authority and never gains alternatives.
export function indexOfficialPlans(source) {
  const index = new Map(), groups = new Map(), ids = new Set();
  const defaults = source.defaultScopes ?? {};
  assert(defaults && typeof defaults === 'object' && !Array.isArray(defaults), 'invalid default scopes');
  for (const plan of source.scopes) {
    const key = `${plan.country}/${plan.year}`, groupKey = `${plan.path}/${plan.year}`;
    const plans = index.get(key) ?? [], group = groups.get(groupKey) ?? [];
    assert(!ids.has(plan.id) && !group.some(p => p.basis === plan.basis), `duplicate official publication scope: ${plan.id}`);
    assert(plan.countryInventory === undefined || (plan.countryInventory === 'exclude' && plan.path !== plan.country), 'invalid country inventory policy');
    assert(plan.namePolicy === undefined || (plan.namePolicy === 'official' && plan.path !== plan.country), 'invalid official display name policy');
    ids.add(plan.id); plans.push(plan); index.set(key,plans);
    group.push(plan); groups.set(groupKey,group);
  }
  const used = new Set();
  for (const [key,group] of groups) {
    if (group.length === 1) continue;
    assert(group.every(p => p.path !== p.country) && Object.hasOwn(defaults,key) &&
      group.some(p => p.id === defaults[key]), `missing/invalid default official scope: ${key}`);
    used.add(key);
  }
  assert(used.size === Object.keys(defaults).length, 'unused default official scope');
  return index;
}

/** Calculated calendars still in use: an official one for the same path, year
 * and basis always replaces its projection, without any edit to the latter. */
export function activeProjections(official, projected) {
  const key = scope => `${scope.path}/${scope.year}/${scope.basis}`;
  const reviewed = official.scopes.filter(scope => scope.comparisonPolicy !== 'diagnostic');
  const taken = new Set(reviewed.map(key));
  const scopes = projected.scopes.filter(scope => !taken.has(key(scope)));
  const defaultScopes = Object.fromEntries(Object.entries(projected.defaultScopes).filter(([group, id]) => {
    const members = [...reviewed, ...scopes].filter(scope => `${scope.path}/${scope.year}` === group);
    return !official.defaultScopes?.[group] && members.length > 1 && members.some(scope => scope.id === id);
  }));
  const used = new Set(scopes.flatMap(scope => scope.sourceIds));
  return { scopes, defaultScopes, sources: Object.fromEntries(Object.entries(projected.sources).filter(([id]) => used.has(id))) };
}
/** What the build and the Worker serve: official scopes plus active projections. */
export function withProjections(official, projected = projections) {
  const active = activeProjections(official, projected);
  return { ...official, sources: { ...active.sources, ...official.sources },
    defaultScopes: { ...official.defaultScopes, ...active.defaultScopes }, scopes: [...official.scopes, ...active.scopes] };
}
export const servedRegistry = withProjections(registry);
const scopePlans = indexOfficialPlans(servedRegistry);
const isProjected = plan => plan.verification === PROJECTED_VERIFICATION;

/** Select the explicit basis or the nominated default, never the first alternative. */
export function chooseOfficialScope(scopes, path, basis = null) {
  const group = (scopes ?? []).filter(scope => scope.path === path);
  if (basis) return group.find(scope => scope.basis === basis);
  if (group.length <= 1) return group[0];
  const defaults = group.filter(scope => scope.defaultForPath === true);
  assert(defaults.length === 1, `invalid published default official scope: ${path}`);
  return defaults[0];
}

/** Metadata only, from the verified overlay. No diagnostic scopes or rows. */
export function availableOfficialScopes(publication, path) {
  const group = (publication?.scopes ?? []).filter(scope => scope.path === path);
  if (!group.length) return [];
  const primary = chooseOfficialScope(group,path);
  return [primary,...group.filter(scope => scope !== primary)].map(scope => ({
    ...scopeReference(scope,publication)
  }));
}
function scopeReference(scope,publication) {
  return {id:scope.id,path:scope.path,basis:scope.basis,revision:publication.revision,...(scope.projected?{projected:true}:{})};
}
/** Official and calculated plans of one shard. */
export function officialPlans(country,year) { return scopePlans.get(`${country}/${year}`) ?? []; }
/** Counts of official scopes; calculated ones are counted separately. */
export function publicationSummary() {
  return { revision:registry.revision, scopes:registry.scopes.length, projectedScopes:servedRegistry.scopes.length-registry.scopes.length, shards:scopePlans.size,
    events:registry.scopes.reduce((n,p)=>n+p.events.length,0),
    added:registry.scopes.reduce((n,p)=>n+p.events.filter(e=>!e.before).length,0),
    excluded:registry.scopes.reduce((n,p)=>n+p.exclusions.length,0) };
}
function tuple(row, role = row.substitute ? 'substitute' : 'nominal') {
  return { id:row.id, date:row.date, name:row.name, role, icsUid:row.icsUid };
}
function rawRegionalRows(shard, path) {
  return shard.regionalLedger.records.filter(r=>r.paths.includes(path) && r.legalNature==='statutory').map(row=>{
    const labels=row.labels.filter(label=>label.paths.includes(path));
    assert(labels.length===1,`official regional label mismatch: ${path}/${row.id}`);
    const global=row.allocation==='retained' && row.paths.includes(shard.country);
    return { id:row.id, icsUid:row.icsUid, name:labels[0].name, localName:labels[0].localName,
      date:row.date, type:row.type, legalNature:row.legalNature, providerType:row.providerType,
      scope:global?'public':'extended', global, jurisdictions:global?[shard.country]:[path], subdivisionCodes:[],
      substitute:row.role==='substitute', source:row.source, sourceVersion:row.sourceVersion,
      verification:'rule-predicted', applicability:'exact-engine-path', jurisdiction:path, sourceKey:row.sourceKey,
      reviewReasons:row.reviewReasons, identity:{status:'adopted',holidayKey:row.holidayKey,occurrenceId:row.occurrenceId,role:row.role,slot:row.slot} };
  });
}
function metadata(source,plan,event,excluded) {
  return { revision:source.revision, scopeId:plan.id, path:plan.path, basis:plan.basis,
    scopeNote:plan.scopeNote, status:excluded?'outside-reviewed-scope':plan.verification,
    officialId:excluded?null:event.officialId, officialRole:excluded?null:event.role,
    correctionId:event.correctionId, sourceIds:plan.sourceIds,
    references:plan.sourceIds.map(id=>({id,...source.sources[id]})),
    ...(excluded?{reason:event.reason}:{}) };
}
/** The UID subscribers have for an official event, whichever engine row it is bound to. */
export const officialUid = event => event.retainedUid ?? event.before?.icsUid ?? `${event.newIdentity.id}@global-holiday-calendar`;
function publishedRow(source,plan,event,raw) {
  const regional=plan.path!==plan.country;
  const officialEvidence=metadata(source,plan,event,false);
  let row=raw;
  if (!row) {
    const { id,...identity }=event.newIdentity;
    row={ id, icsUid:`${id}@global-holiday-calendar`, name:event.name,
      localName:plan.country==='CN'?(event.key.startsWith('spring-')?'春节':event.key.startsWith('labor-')?'劳动节':event.name):event.name,
      date:event.date, type:'public', legalNature:'statutory', scope:regional?'extended':'public',
      global:!regional, jurisdictions:[plan.path], subdivisionCodes:[], substitute:identity.role==='substitute',
      source:isProjected(plan)?'holiday-rules':'official-evidence',sourceVersion:source.revision,identity:{status:'adopted',...identity},
      ...(regional?{jurisdiction:plan.path,verification:'rule-predicted',applicability:'exact-engine-path'}:{}) };
  }
  // The engine can move a holiday to another rule or row; subscribers keep the UID and name they have.
  if (event.retainedUid) row={ ...row, icsUid:event.retainedUid };
  if (event.retainedName) row={ ...row, name:event.retainedName, localName:event.retainedName };
  // Observed state-employee leave is an explicitly bounded sector schedule,
  // not a claim of statutory entitlement for everyone in the jurisdiction.
  // Display the authority's name while retaining the matched raw ID and UID.
  const employee = plan.basis === 'regional-state-employee';
  const officialName = employee || plan.namePolicy === 'official';
  return { ...row, ...(plan.basis==='regional-bank'?{legalNature:'bank'}:{}),
    ...(officialName ? {name:event.name,localName:event.name}:{}),
    ...(employee ? { legalNature:'sector',
      scope:'extended', global:false, jurisdictions:[plan.path] } : {}), officialEvidence,
    verification:plan.verification, ...(regional?{applicability:'official-scope'}:{}),
    description:`${officialName ? event.name : row.name}. ${plan.scopeNote} ${isProjected(plan) ? 'Calculated from' : 'Official evidence'}: ${officialEvidence.references.map(r=>r.authority).join('; ')}.` };
}
function outsideRow(source,plan,decision,raw) {
  // A nominal US holiday remains a federal statutory date, even when it is
  // not the observed day off. Other exclusions do not assert the raw legal
  // classification in this reviewed scope (partial-citizen or local rules).
  const nominal=plan.basis==='federal-observed' || plan.basis==='regional-state-employee';
  return { ...raw, scope:'extended', verification:'rule-predicted', ...(nominal?{}:{type:'observance',legalNature:'unknown'}),
    officialEvidence:metadata(source,plan,decision,true), description:decision.reason };
}
function uniqueRows(rows, scope) {
  assert(new Set(rows.map(r=>r.id)).size===rows.length && new Set(rows.map(r=>r.icsUid)).size===rows.length,
    `duplicate official event identity/UID: ${scope}`);
  return rows;
}
export function buildOfficialPublication(shard, source=servedRegistry) {
  const plans=(source===servedRegistry?scopePlans:indexOfficialPlans(source)).get(`${shard.country}/${shard.year}`)??[];
  if (!plans.length) return null;
  const scopes=[];
  const existingIds=new Set(shard.holidays.map(r=>r.id));
  const existingUids=new Set(shard.holidays.map(r=>r.icsUid));
  for (const r of shard.regionalLedger?.records??[]) {existingIds.add(r.id);existingUids.add(r.icsUid);}
  for (const plan of plans) {
    assert(shard.jurisdictionInventory.includes(plan.path),`missing official path: ${plan.id}`);
    const root=plan.path===plan.country;
    const raw=root?shard.holidays.filter(r=>r.scope==='public'):rawRegionalRows(shard,plan.path);
    const byId=new Map(raw.map(r=>[r.id,r]));
    const expected=[...plan.events.filter(e=>e.before).map(e=>e.before),...plan.exclusions.map(e=>e.before)];
    assert(byId.size===raw.length && raw.length===expected.length && new Set(expected.map(r=>r.id)).size===expected.length,
      `official before-set coverage drift: ${plan.id}`);
    for (const before of expected) {
      const row=byId.get(before.id);
      assert(row && samePublication(tuple(row,root?undefined:row.identity.role),before),`official before tuple drift: ${plan.id}/${before.id}`);
    }
    const publicRows=plan.events.map(e=>{
      const row=publishedRow(source,plan,e,e.before?byId.get(e.before.id):null);
      if (!e.before) {
        assert(!existingIds.has(row.id)&&!existingUids.has(row.icsUid),`new official allocation collides: ${plan.id}/${e.key}`);
        existingIds.add(row.id);existingUids.add(row.icsUid);
      }
      return row;
    }).sort(order);
    const excludedRows=plan.exclusions.map(e=>outsideRow(source,plan,e,byId.get(e.before.id))).sort(order);
    uniqueRows([...publicRows,...excludedRows],plan.id);
    const defaultId=source.defaultScopes?.[`${plan.path}/${plan.year}`];
    scopes.push({id:plan.id,path:plan.path,basis:plan.basis,publicRows,excludedRows,
      ...(defaultId?{defaultForPath:defaultId===plan.id}:{}),
      ...(plan.countryInventory==='exclude'?{countryInventory:'exclude'}:{}),
      ...(isProjected(plan)?{projected:true}:{}),
      additions:plan.events.filter(e=>!e.before).map(e=>e.newIdentity.id)});
  }
  return {revision:source.revision,scopes};
}

// Missing overlay for a reviewed shard is an error, not a raw-data fallback.
export function verifyOfficialPublication(shard) {
  const expected=buildOfficialPublication(shard);
  assert(samePublication(shard.officialPublication??null,expected),`official publication mismatch: ${shard.country}/${shard.year}`);
  return expected;
}
function replaceRows(rows, scope) {
  const replacements=new Map([...scope.publicRows,...scope.excludedRows].map(r=>[r.id,r]));
  const updated=rows.map(r=>{const replacement=replacements.get(r.id);replacements.delete(r.id);return replacement??r;});
  return uniqueRows([...updated,...replacements.values()],scope.id).sort(order);
}
export function officialCountryRows(shard,publication) {
  if (!publication) return shard.holidays;
  const root=publication.scopes.find(s=>s.path===shard.country);
  const rows=root?replaceRows(shard.holidays,root):[...shard.holidays];
  // New regional-only statutory/bank events are visible in country-wide
  // extended inventory, never in the country default. Employee-sector,
  // nondefault and explicitly region-only additions never enter that inventory.
  for (const scope of publication.scopes.filter(s=>s.path!==shard.country &&
      s.basis!=='regional-state-employee' && s.countryInventory!=='exclude' &&
      chooseOfficialScope(publication.scopes,s.path)===s)) {
    rows.push(...scope.publicRows.filter(r=>scope.additions.includes(r.id)));
  }
  return uniqueRows(rows,`${shard.country}/${shard.year}`).sort(order);
}
export function officialRegionSelection(publication,path,scope,raw,calendarBasis=null) {
  const reviewed=chooseOfficialScope(publication?.scopes,path,calendarBasis);
  if (calendarBasis && (!reviewed || scope!=='public')) return {status:'unavailable',verification:'rule-predicted',issues:[],holidays:[]};
  if (!reviewed) return raw;
  // The authority list is complete for this public scope. It does not certify
  // the extended ledger; the latter retains the original fail-closed gate.
  if (scope==='public') return {status:'complete',verification:'rule-predicted',issues:[],holidays:reviewed.publicRows,
    officialScope:scopeReference(reviewed,publication)};
  if (raw.status!=='complete') return raw;
  return {...raw,holidays:replaceRows(raw.holidays,reviewed),officialScope:scopeReference(reviewed,publication)};
}
