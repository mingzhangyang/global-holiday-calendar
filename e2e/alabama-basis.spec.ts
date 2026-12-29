import { test, expect } from '@playwright/test';
import { JANUARY_2026, US_HOLIDAYS, stubHolidayApi } from './fixtures';

const path='US/AL', statutory='regional-statutory', bank='regional-bank';
const inventory=['US',path], id='ev1-'+'a'.repeat(64);
const nameFor=(basis:string)=>basis===bank?'Bank Test Holiday':'Statutory Test Holiday';

for(const viewport of [{width:1280,height:800},{width:390,height:844}]){
 test('Alabama basis selection, reload and unavailable year at '+viewport.width+'px',async({page})=>{
  await page.setViewportSize(viewport);
  await page.clock.setFixedTime(new Date('2026-01-01T12:00:00Z'));
  await stubHolidayApi(page);
  await page.route('**/api/holidays?*',route=>{
   const params=new URL(route.request().url()).searchParams;
   if(params.get('country')!=='US')return route.fallback();
   const year=Number(params.get('year')),scope=params.get('scope')||'public',jurisdiction=params.get('jurisdiction');
   if(!jurisdiction)return route.fulfill({json:{countryCode:'US',year,scope,jurisdiction:null,jurisdictionInventory:inventory,holidays:US_HOLIDAYS,qualityByCountry:{US:{status:'complete'}}}});
   if(jurisdiction!==path||year!==2026)return route.fulfill({status:503,json:{error:'Unavailable'}});
   const officialScopes=[statutory,bank].map(basis=>({id:basis+'-2026',basis,path,revision:'test'}));
   const officialScope=officialScopes.find(s=>s.basis===(params.get('calendarBasis')||statutory));
   if(!officialScope)return route.fulfill({status:503,json:{error:'Unavailable'}});
   const name=nameFor(officialScope.basis);
   const holiday={id,icsUid:'stable-al@global-holiday-calendar',date:'2026-01-02',name,localName:name,
    type:'public',scope:'extended',global:false,legalNature:officialScope.basis===bank?'bank':'statutory',
    countryCode:'US',country:'United States',jurisdiction:path,jurisdictions:[path],verification:'official-confirmed',
    applicability:'official-scope',identity:{status:'adopted',holidayKey:'hk1-'+'c'.repeat(64),occurrenceId:'oc1-'+'d'.repeat(64),role:'nominal',slot:1},
    officialEvidence:{...officialScope,scopeId:officialScope.id,status:'official-confirmed',scopeNote:'Reviewed calendar',officialId:'test',officialRole:'nominal',correctionId:null,sourceIds:['al'],references:[{id:'al',authority:'Alabama',document:'Calendar',url:'https://example.test/al'}]}};
   return route.fulfill({json:{countryCode:'US',year,scope,jurisdiction:path,
    ...(params.has('calendarBasis')?{calendarBasis:officialScope.basis}:{}),jurisdictionInventory:inventory,holidays:[holiday],
    qualityByCountry:{US:{status:'complete',verification:'rule-predicted',officialScope,officialScopes}}}});
  });
  await page.route('**/api/holidays.ics?*',route=>{
   const params=new URL(route.request().url()).searchParams;
   expect(params.get('calendarBasis')).toBe(bank);
   expect(params.get('jurisdiction')).toBe(path);
   return route.fulfill({status:503,body:'Holiday data is incomplete. Please retry later.'});
  });
  const url=JANUARY_2026+'&jurisdiction=US%2FAL&regionMode=rule-predicted';
  await page.goto(url);
  const selector=page.getByLabel('Calendar basis',{exact:true});
  await expect(selector).toBeVisible();
  await expect(selector.locator('option')).toHaveCount(3);
  await expect(selector).toHaveValue('');
  await expect(page.getByRole('button',{name:/January 2, 2026, 1 holiday/})).toBeVisible();
  await selector.selectOption(bank);
  await expect(page).toHaveURL(/calendarBasis=regional-bank/);
  await page.reload();
  await expect(selector).toHaveValue(bank);
  const day=page.getByRole('button',{name:/January 2, 2026, 1 holiday/});
  await day.click();
  await expect(page.getByRole('dialog').getByRole('heading',{name:'Bank Test Holiday'})).toBeVisible();
  await expect(page.getByRole('dialog').getByRole('heading',{name:'Statutory Test Holiday'})).toHaveCount(0);
  await page.goto(url+'&calendarBasis='+bank);
  await page.getByRole('button',{name:'Subscribe to calendar'}).click();
  await expect(page.getByText(/The next two years are not fully available/)).toBeVisible();
  await expect(page.getByLabel(/Copy this rolling two-year subscription address/)).toHaveCount(0);
  await page.goto(url.replace('2026-01','2027-01')+'&calendarBasis='+bank);
  await expect(selector).toHaveValue(bank);
  await expect(page.getByText('The selected calendar basis is unavailable for this year. No other calendar is substituted.')).toBeVisible();
  await expect(page.getByRole('button',{name:/January 2, 2027, 1 holiday/})).toHaveCount(0);
 });
}
