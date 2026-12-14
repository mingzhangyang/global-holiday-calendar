// H2.3-B: scoped official publication layer. Raw v3 allocation records and
// ledger remain immutable; a scope-specific exclusion is NOT UID retirement.
// The same pure projection runs at build and at the Worker trust boundary.
import registry from '../dataset/config/official-publication.json' with { type: 'json' };

export const OFFICIAL_PUBLICATION_REVISION = registry.revision;
export const officialPublicationRegistry = registry;
const assert = (v, message) => { if (!v) throw new Error(message); };
const canonical = value => JSON.stringify(value, (_, v) => v && typeof v === 'object' && !Array.isArray(v)
  ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);
export const samePublication = (a,b) => canonical(a) === canonical(b);
const order = (a,b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id);
const scopePlans = new Map();
for (const plan of registry.scopes) {
  const key = `${plan.country}/${plan.year}`;
  const plans = scopePlans.get(key) ?? [];
  assert(!plans.some(p => p.path === plan.path), `duplicate official publication scope: ${plan.id}`);
  plans.push(plan); scopePlans.set(key,plans);
}
export function officialPlans(country,year) { return scopePlans.get(`${country}/${year}`) ?? []; }
export function publicationSummary() {
  return { revision:registry.revision, scopes:registry.scopes.length, shards:scopePlans.size,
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
function metadata(plan,event,excluded) {
  return { revision:registry.revision, scopeId:plan.id, path:plan.path, basis:plan.basis,
    scopeNote:plan.scopeNote, status:excluded?'outside-reviewed-scope':plan.verification,
    officialId:excluded?null:event.officialId, officialRole:excluded?null:event.role,
    correctionId:event.correctionId, sourceIds:plan.sourceIds,
    references:plan.sourceIds.map(id=>({id,...registry.sources[id]})),
    ...(excluded?{reason:event.reason}:{}) };
}
function publishedRow(plan,event,raw) {
  const regional=plan.path!==plan.country;
  const officialEvidence=metadata(plan,event,false);
  let row=raw;
  if (!row) {
    const { id,...identity }=event.newIdentity;
    row={ id, icsUid:`${id}@global-holiday-calendar`, name:event.name,
      localName:plan.country==='CN'?(event.key.startsWith('spring-')?'春节':event.key.startsWith('labor-')?'劳动节':event.name):event.name,
      date:event.date, type:'public', legalNature:'statutory', scope:regional?'extended':'public',
      global:!regional, jurisdictions:[plan.path], subdivisionCodes:[], substitute:identity.role==='substitute',
      source:'official-evidence',sourceVersion:registry.revision,identity:{status:'adopted',...identity},
      ...(regional?{jurisdiction:plan.path,verification:'rule-predicted',applicability:'exact-engine-path'}:{}) };
  }
  // Observed state-employee leave is an explicitly bounded sector schedule,
  // not a claim of statutory entitlement for everyone in the jurisdiction.
  // Display the authority's name while retaining the matched raw ID and UID.
  const employee = plan.basis === 'regional-state-employee';
  return { ...row, ...(plan.basis==='regional-bank'?{legalNature:'bank'}:{}),
    ...(employee ? { name:event.name, localName:event.name, legalNature:'sector',
      scope:'extended', global:false, jurisdictions:[plan.path] } : {}), officialEvidence,
    verification:plan.verification, ...(regional?{applicability:'official-scope'}:{}),
    description:`${employee ? event.name : row.name}. ${plan.scopeNote} Official evidence: ${officialEvidence.references.map(r=>r.authority).join('; ')}.` };
}
function outsideRow(plan,decision,raw) {
  // A nominal US holiday remains a federal statutory date, even when it is
  // not the observed day off. Other exclusions do not assert the raw legal
  // classification in this reviewed scope (partial-citizen or local rules).
  const nominal=plan.basis==='federal-observed' || plan.basis==='regional-state-employee';
  return { ...raw, scope:'extended', verification:'rule-predicted', ...(nominal?{}:{type:'observance',legalNature:'unknown'}),
    officialEvidence:metadata(plan,decision,true), description:decision.reason };
}
function uniqueRows(rows, scope) {
  assert(new Set(rows.map(r=>r.id)).size===rows.length && new Set(rows.map(r=>r.icsUid)).size===rows.length,
    `duplicate official event identity/UID: ${scope}`);
  return rows;
}
export function buildOfficialPublication(shard) {
  const plans=officialPlans(shard.country,shard.year);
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
      const row=publishedRow(plan,e,e.before?byId.get(e.before.id):null);
      if (!e.before) {
        assert(!existingIds.has(row.id)&&!existingUids.has(row.icsUid),`new official allocation collides: ${plan.id}/${e.key}`);
        existingIds.add(row.id);existingUids.add(row.icsUid);
      }
      return row;
    }).sort(order);
    const excludedRows=plan.exclusions.map(e=>outsideRow(plan,e,byId.get(e.before.id))).sort(order);
    uniqueRows([...publicRows,...excludedRows],plan.id);
    scopes.push({id:plan.id,path:plan.path,basis:plan.basis,publicRows,excludedRows,
      additions:plan.events.filter(e=>!e.before).map(e=>e.newIdentity.id)});
  }
  return {revision:registry.revision,scopes};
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
  // extended inventory, never in the country default. Employee-sector
  // additions belong only to the exact regional employee calendar.
  for (const scope of publication.scopes.filter(s=>s.path!==shard.country && s.basis!=='regional-state-employee')) {
    rows.push(...scope.publicRows.filter(r=>scope.additions.includes(r.id)));
  }
  return uniqueRows(rows,`${shard.country}/${shard.year}`).sort(order);
}
export function officialRegionSelection(publication,path,scope,raw,calendarBasis=null) {
  const reviewed=publication?.scopes.find(s=>s.path===path && (!calendarBasis || s.basis===calendarBasis));
  if (calendarBasis && (!reviewed || scope!=='public')) return {status:'unavailable',verification:'rule-predicted',issues:[],holidays:[]};
  if (!reviewed) return raw;
  // The authority list is complete for this public scope. It does not certify
  // the extended ledger; the latter retains the original fail-closed gate.
  if (scope==='public') return {status:'complete',verification:'rule-predicted',issues:[],holidays:reviewed.publicRows,
    officialScope:{id:reviewed.id,path:reviewed.path,basis:reviewed.basis,revision:registry.revision}};
  if (raw.status!=='complete') return raw;
  return {...raw,holidays:replaceRows(raw.holidays,reviewed),officialScope:{id:reviewed.id,path:reviewed.path,basis:reviewed.basis,revision:registry.revision}};
}
