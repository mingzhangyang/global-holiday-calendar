import { describe, expect, it } from 'vitest';
import { rollingSubscriptionBases } from './subscriptionBasis.js';

const statutory = 'regional-statutory', employee = 'regional-state-employee', bank = 'regional-bank';
const multi = (...bases) => ({ status: 'complete', officialScopes: bases.map(basis => ({ basis })) });
const single = basis => ({ status: 'complete', officialScope: { basis } });

describe('rolling subscription authorities', () => {
  it('retains the first UTC year default order for shared authorities', () => {
    expect(rollingSubscriptionBases([multi(statutory, employee), multi(employee, statutory)])).toEqual([statutory, employee]);
  });
  it('only offers authorities shared by both years, even if one has a single scope', () => {
    expect(rollingSubscriptionBases([multi(statutory, employee), single(employee)])).toEqual([employee]);
    expect(rollingSubscriptionBases([single(employee), multi(statutory, employee)])).toEqual([employee]);
  });
  it('fails closed when a required explicit authority is not shared', () => {
    expect(rollingSubscriptionBases([multi(statutory, employee), single(bank)])).toEqual([]);
    expect(rollingSubscriptionBases([multi(statutory, employee), { status: 'unavailable' }])).toEqual([]);
  });
  it('leaves unambiguous subscriptions to the existing feed preflight', () => {
    expect(rollingSubscriptionBases([single(statutory), single(statutory)])).toBeNull();
    expect(rollingSubscriptionBases([{ status: 'complete' }, { status: 'complete' }])).toBeNull();
  });
});
