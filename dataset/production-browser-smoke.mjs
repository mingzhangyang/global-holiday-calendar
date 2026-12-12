// Explicit, read-only deployed-site smoke. Do not run against production in PR CI.
// Run after npm ci and npm run test:e2e:install.
import assert from 'node:assert/strict';
import { chromium, devices } from '@playwright/test';
import { performance } from 'node:perf_hooks';

const base = new URL(process.argv[2] || 'https://holidays.orangely.xyz');
assert(['http:','https:'].includes(base.protocol) && !base.username && !base.password,'Invalid origin');
const browser = await chromium.launch({headless:true});
const results = [];
async function check(label, fn) {
  const start = performance.now();
  try { const metrics = await fn(); results.push({label,status:'PASS',ms:Math.round(performance.now()-start),...metrics}); }
  catch(error) { results.push({label,status:'FAIL',ms:Math.round(performance.now()-start),error:error.message}); }
}
async function inContext(options, fn) {
  const context = await browser.newContext(options);
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror',error=>errors.push(error.message));
    // The smoke is read-only: do not exercise the optional AI service.
    await page.route('**/api/holiday-info',route=>route.abort());
    const metrics = await fn(page);
    assert.deepEqual(errors,[], 'Uncaught browser errors');
    return metrics;
  } finally { await context.close(); }
}
const open = async (page,path) => {
  const response = await page.goto(new URL(path,base).href,{waitUntil:'domcontentloaded',timeout:20000});
  assert.equal(response?.status(),200);
};
try {
  await check('Desktop calendar navigation and accessible dialog',()=>inContext({viewport:{width:1440,height:900},locale:'en-US'},async page=>{
    await open(page,'/?lang=en&countries=US&month=2027-01');
    await page.getByRole('button',{name:/January 2027/}).waitFor();
    const day = page.getByRole('button',{name:/January 1, 2027, \d+ holiday/});
    await day.waitFor(); await day.click();
    const dialog = page.getByRole('dialog'); await dialog.waitFor();
    await dialog.getByRole('heading',{name:"New Year's Day"}).waitFor();
    await page.keyboard.press('Escape'); await dialog.waitFor({state:'hidden'});
    await page.getByRole('button',{name:'Next month'}).click();
    await page.getByRole('button',{name:/February 2027/}).waitFor();
    assert.match(page.url(),/month=2027-02/);
    const timing = await page.evaluate(()=>{
      const nav = performance.getEntriesByType('navigation')[0];
      return {domContentLoadedMs:Math.round(nav.domContentLoadedEventEnd),responseStartMs:Math.round(nav.responseStart)};
    });
    return timing;
  }));
  await check('Mobile shared link, responsive layout and keyboard close',()=>inContext({...devices['iPhone 13'],locale:'en-US'},async page=>{
    await open(page,'/?lang=en&countries=US&month=2027-01&holiday=New+Year%27s+Day&date=2027-01-01&country=US');
    const dialog = page.getByRole('dialog'); await dialog.waitFor();
    await dialog.getByRole('heading',{name:"New Year's Day"}).waitFor();
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),'Horizontal overflow');
    await page.keyboard.press('Escape'); await dialog.waitFor({state:'hidden'});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),'Horizontal overflow');
  }));
  await check('Chinese language pack and calendar data',()=>inContext({viewport:{width:390,height:844},locale:'zh-CN'},async page=>{
    await open(page,'/?lang=zh-CN&countries=CN&month=2027-02');
    await page.waitForFunction(()=>document.body.innerText.includes('2027') && /春节|二月|2月/.test(document.body.innerText));
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),'Horizontal overflow');
  }));
  await check('Search dialog against real national calendar data',()=>inContext({viewport:{width:1280,height:800},locale:'en-US'},async page=>{
    await open(page,'/?lang=en&countries=US&month=2027-01');
    await page.getByRole('button',{name:/January 1, 2027, \d+ holiday/}).waitFor();
    await page.getByRole('button',{name:'Search Holidays'}).click();
    const dialog = page.getByRole('dialog',{name:'Search Holidays'}); await dialog.waitFor();
    await dialog.getByRole('textbox').fill('New Year');
    await dialog.getByRole('button',{name:/New Year.s Day/}).first().waitFor();
  }));
} finally { await browser.close(); }
console.table(results);
console.log(`${results.filter(r=>r.status==='PASS').length}/${results.length} real-browser smoke checks passed. Reported timings are single-run observations, not a performance SLA or Core Web Vitals certification.`);
if (results.some(r=>r.status==='FAIL')) process.exitCode=1;
