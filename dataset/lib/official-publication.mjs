// Independently bind the publication decisions to the reviewed A evidence.
import { validateEvidence, digest } from './official-evidence.mjs';
import { officialPublicationRegistry as registry, samePublication, publicationSummary, indexOfficialPlans } from '../../shared/official-publication.js';
import { isSafeCalendarUid } from '../../shared/public-identity.js';
const assert = (v,message) => {if (!v) throw new Error(message);};
const hash = (prefix,parts) => `${prefix}-${digest(parts)}`;
export function validatePublicationRegistry(evidence,corrections,identityDigest=corrections.evidenceSha256) {
  validateEvidence(evidence,corrections);
  assert(registry.schema==='global-holiday-official-publication-v1' &&
    registry.officialEvidenceSha256===digest(evidence) && registry.correctionsSha256===digest(corrections) &&
    registry.evidenceSha256===identityDigest && identityDigest===corrections.evidenceSha256,
    'official publication evidence revision drift');
  indexOfficialPlans(registry);
  assert(samePublication(registry.defaultScopes??{},evidence.defaultScopes??{}),'official default scope evidence drift');
  const reviewed=evidence.scopes.filter(s=>s.comparisonPolicy==='reviewed');
  assert(reviewed.length===registry.scopes.length,'official publication scope coverage drift');
  const used=new Set(), scopeIds=new Set(), newIds=new Set();
  const catalogIds=new Set();
  for (const plan of registry.scopes) {
    const scope=reviewed.find(s=>s.id===plan.id);
    assert(scope&&!scopeIds.has(plan.id),'unknown/duplicate publication scope'); scopeIds.add(plan.id);
    for(const field of ['country','year','path','basis','verification','scopeNote','sourceIds','namePolicy','countryInventory']) assert(samePublication(plan[field],scope[field]),`publication scope mismatch: ${plan.id}/${field}`);
    for(const id of plan.sourceIds) {
      catalogIds.add(id);
      const {authority,url,document}=evidence.sources[id];
      assert(samePublication(registry.sources[id],{authority,url,document}),'official publication reference drift');
    }
    assert(plan.events.length===scope.events.length&&new Set(plan.events.map(e=>e.key)).size===plan.events.length,'official publication event coverage drift');
    for (const entry of plan.events) {
      const event=scope.events.find(e=>e.key===entry.key);
      assert(event&&['name','date','role'].every(k=>entry[k]===event[k]),`publication event mismatch: ${plan.id}/${entry.key}`);
      assert(entry.officialId===hash('of1',[scope.country,scope.path,scope.basis,scope.year,event.key]),'official identity mismatch');
      if(entry.before) {
        assert(entry.correctionId===null&&!entry.newIdentity&&entry.before.date===event.date&&event.aliases.includes(entry.before.name)&&
          (!event.engineRole||entry.before.role===event.engineRole),'publication match no longer supported');
        assert(entry.retainedUid===undefined||(isSafeCalendarUid(entry.retainedUid)&&entry.retainedUid!==entry.before.icsUid),'invalid retained UID');
        assert(entry.retainedName===undefined||(typeof entry.retainedName==='string'&&event.aliases.includes(entry.retainedName)&&entry.retainedName!==entry.before.name),'invalid retained name');
      } else {
        assert(entry.retainedUid===undefined,'only a matched event can retain a UID');
        const correction=corrections.decisions.find(d=>d.id===entry.correctionId);
        assert(correction?.scopeId===plan.id&&correction.action==='add-to-scope'&&correction.eventKey===entry.key&&!used.has(correction.id),'unreviewed official addition');
        used.add(correction.id);
        const expected={id:'ev1-'+entry.officialId.slice(4),holidayKey:hash('hk1',['official',scope.country,scope.path,scope.basis,event.key]),
          occurrenceId:hash('oc1',['official',scope.country,scope.path,scope.basis,scope.year,event.key]),
          role:event.engineRole??(['substitute','observed'].includes(event.role)?'substitute':'nominal'),slot:1};
        assert(samePublication(entry.newIdentity,expected)&&!newIds.has(expected.id),'invalid or duplicate new official allocation');newIds.add(expected.id);
      }
    }
    for (const exclusion of plan.exclusions) {
      const d=corrections.decisions.find(d=>d.id===exclusion.correctionId);
      // Regional variants have different published IDs than source candidates.
      // The exact published tuple is additionally checked against the v3 shard.
      assert(d?.scopeId===plan.id&&d.action==='exclude-from-scope'&&!used.has(d.id)&&exclusion.reason===d.reason&&
        ['date','name','role'].every(k=>exclusion.before[k]===d.before[k]),'unreviewed official exclusion');
      used.add(d.id);
    }
  }
  assert(used.size===corrections.decisions.length&&catalogIds.size===Object.keys(registry.sources).length,'unused publication correction/reference');
  return publicationSummary();
}
