import { describe, expect, it } from 'vitest';
import { rollingSubscriptionBases } from './subscriptionBasis.js';

const statutory = 'regional-statutory', employee = 'regional-state-employee', bank = 'regional-bank';
const multi = (...bases) => ({ status: 'complete', officialScopes: bases.map(basis => ({ basis })) });
const single = basis => ({ status: 'complete', officialScope: { basis } });

describe('rolling subscription authorities', () => {
  it('retains the first UTC year default order for shared authorities', () => {
    expect(rollingSubscriptionBases([multi(statutory, employee), multi(employee, statutory)])).toEqual([statutory, employee]);
  });
  it('offers authorities shared by both years first, then those of the current year only', () => {
    expect(rollingSubscriptionBases([multi(statutory, employee), single(employee)])).toEqual([employee, statutory]);
    expect(rollingSubscriptionBases([single(employee), multi(statutory, employee)])).toEqual([employee]);
    expect(rollingSubscriptionBases([multi(statutory, employee), single(bank)])).toEqual([statutory, employee]);
  });
  it('pins the current authorities while the next year has no calendar', () => {
    expect(rollingSubscriptionBases([multi(statutory, employee), { status: 'unavailable' }])).toEqual([statutory, employee]);
    expect(rollingSubscriptionBases([single(bank), { status: 'unavailable' }])).toEqual([bank]);
  });
  it('fails closed when the current year lacks a required explicit authority', () => {
    expect(rollingSubscriptionBases([{ status: 'unavailable' }, multi(statutory, employee)])).toEqual([]);
  });
  it('leaves unambiguous subscriptions to the existing feed preflight', () => {
    expect(rollingSubscriptionBases([single(statutory), single(statutory)])).toBeNull();
    expect(rollingSubscriptionBases([{ status: 'complete' }, { status: 'complete' }])).toBeNull();
    expect(rollingSubscriptionBases([single(bank), { status: 'complete' }])).toBeNull();
    expect(rollingSubscriptionBases([{ status: 'complete' }, { status: 'unavailable' }])).toBeNull();
  });
});
