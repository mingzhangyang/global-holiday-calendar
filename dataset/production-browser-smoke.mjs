// Explicit, read-only deployed-site smoke. Do not run against production in PR CI.
// Run after npm ci and npm run test:e2e:install, or set SMOKE_BROWSER_PATH to
// an installed Chromium. Runs monthly in .github/workflows/maintenance.yml.
import assert from 'node:assert/strict';
import { chromium, devices, expect } from '@playwright/test';
import { performance } from 'node:perf_hooks';

const base = new URL(process.argv[2] || 'https://holidays.orangely.xyz');
assert(['http:','https:'].includes(base.protocol) && !base.username && !base.password,'Invalid origin');
// Both values are optional for generic smoke, but required for H4 release
// fingerprint evidence. Supply paths from the intended commit's build log.
const expectedEntry = process.env.H4_EXPECTED_ENTRY || null;
const expectedCss = process.env.H4_EXPECTED_CSS || null;
assert(Boolean(expectedEntry) === Boolean(expectedCss), 'Supply both H4_EXPECTED_ENTRY and H4_EXPECTED_CSS, or neither');
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const browser = await chromium.launch({headless:true, executablePath:process.env.SMOKE_BROWSER_PATH || undefined,
  proxy:proxy ? {server:proxy} : undefined});
const browserVersion = browser.version();
const results = [];

// Playwright routing disables browser HTTP caching. A reload in the same
// context measures warm application storage, not an HTTP-cache benchmark.
function shouldBlockRequest(method, url) {
  return !['GET', 'HEAD'].includes(method) || new URL(url).pathname.startsWith('/api/holiday-info');
}

// Analytics and Cloudflare beacons are expected. They are blocked like every
// other write, so a check never counts as a visit, but they are not a finding.
const isBeacon = url => /^\/cdn-cgi\/(rum|challenge-platform)\b|\/g\/collect$/.test(new URL(url).pathname);

function collectBrowserMetrics() {
  const nav = performance.getEntriesByType('navigation')[0];
  const resources = performance.getEntriesByType('resource')
    .filter(entry => new URL(entry.name).origin === location.origin);
  const assetPaths = selector => [...document.querySelectorAll(selector)]
    .map(el => new URL(el.src || el.href).pathname).sort();
  const count = kind => resources.filter(entry => kind(new URL(entry.name).pathname)).length;
  return {
    entryPaths: assetPaths('script[type="module"][src]'),
    cssPaths: assetPaths('link[rel="stylesheet"][href]'),
    responseStartMs: Math.round(nav.responseStart),
    domContentLoadedMs: Math.round(nav.domContentLoadedEventEnd),
    observedReadyMs: Math.round(performance.now()),
    resourceCount: resources.length,
    scriptResources: count(path => path.endsWith('.js')),
    styleResources: count(path => path.endsWith('.css')),
    apiResources: count(path => path.startsWith('/api/')),
    observedTransferBytes: nav.transferSize + resources.reduce((sum, entry) => sum + entry.transferSize, 0)
  };
}

async function verifyAssets(page) {
  const observed = await page.evaluate(collectBrowserMetrics);
  if (expectedEntry) {
    assert(observed.entryPaths.includes(expectedEntry), `Entry asset mismatch: ${JSON.stringify(observed.entryPaths)}`);
    assert(observed.cssPaths.includes(expectedCss), `CSS asset mismatch: ${JSON.stringify(observed.cssPaths)}`);
  }
  return observed;
}
async function check(label, fn) {
  const start = performance.now();
  try { const metrics = await fn(); results.push({label,status:'PASS',ms:Math.round(performance.now()-start),...metrics}); }
  catch(error) {
    const status = /ERR_NAME_NOT_RESOLVED|ERR_BLOCKED_BY_ADMINISTRATOR/.test(error.message) ? 'BLOCKED' : 'FAIL';
    results.push({label,status,ms:Math.round(performance.now()-start),error:error.message});
  }
}
async function inContext(options, fn) {
  const context = await browser.newContext({...options,serviceWorkers:'block'});
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror',error=>errors.push(error.message));
    // Block all writes and every holiday-info request before it leaves the
    // browser (including query strings). No service worker can bypass routing.
    const blockedRequests = [];
    await context.route('**/*', route => {
      const request = route.request();
      if (shouldBlockRequest(request.method(), request.url())) {
        if (!isBeacon(request.url())) blockedRequests.push(`${request.method()} ${request.url()}`);
        return route.abort();
      }
      return route.continue();
    });
    const metrics = await fn(page);
    assert.deepEqual(errors,[], 'Uncaught browser errors');
    assert.deepEqual(blockedRequests, [], 'Unexpected write or AI request was blocked');
    return metrics;
  } finally { await context.close(); }
}
const open = async (page,path) => {
  const response = await page.goto(new URL(path,base).href,{waitUntil:'domcontentloaded',timeout:20000});
  assert.equal(response?.status(),200);
  assert.equal(new URL(page.url()).origin, base.origin, 'Unexpected navigation origin');
  await verifyAssets(page);
};
try {
  await check('Desktop calendar navigation and accessible dialog',()=>inContext({viewport:{width:1440,height:900},locale:'en-US'},async page=>{
    await open(page,'/?lang=en&countries=US&month=2027-01');
    await page.getByRole('button',{name:/January 2027/}).waitFor();
    const day = page.getByRole('button',{name:/January 1, 2027, \d+ holiday/});
    await day.waitFor();
    await page.waitForLoadState('load');
    const cold = await verifyAssets(page);
    // Same context retains the holiday/year data in application storage.
    const response = await page.reload({waitUntil:'load',timeout:20000});
    assert.equal(response?.status(),200);
    await day.waitFor();
    const warmApplicationStorage = await verifyAssets(page);
    assert.deepEqual(warmApplicationStorage.entryPaths,cold.entryPaths,'Entry changed during smoke');
    assert.deepEqual(warmApplicationStorage.cssPaths,cold.cssPaths,'CSS changed during smoke');
    await day.click();
    const dialog = page.getByRole('dialog'); await dialog.waitFor();
    await dialog.getByRole('heading',{name:"New Year's Day"}).waitFor();
    await page.keyboard.press('Escape'); await dialog.waitFor({state:'hidden'});
    await page.getByRole('button',{name:'Next month'}).click();
    await page.getByRole('button',{name:/February 2027/}).waitFor();
    assert.match(page.url(),/month=2027-02/);
    return {cold,warmApplicationStorage};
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
    const searchStart = performance.now();
    await page.getByRole('button',{name:'Search Holidays'}).click();
    const dialog = page.getByRole('dialog',{name:'Search Holidays'}); await dialog.waitFor();
    await dialog.getByRole('textbox').fill('New Year');
    await dialog.getByRole('button',{name:/New Year.s Day/}).first().waitFor();
    return {searchOpenToMatchMs:Math.round(performance.now()-searchStart),resourcesAtMatch:await verifyAssets(page)};
  }));
  await check('Desktop H4 keyboard navigation, About focus and list toggle',()=>inContext({viewport:{width:1440,height:900},locale:'en-US'},async page=>{
    await open(page,'/?lang=en&countries=US&month=2027-01&view=calendar&category=public');
    const publicRadio = page.getByRole('radiogroup',{name:'Holiday category'}).getByRole('radio',{name:'Public Holidays',exact:true});
    const all = page.getByRole('radio',{name:'All Observances',exact:true});
    await publicRadio.focus();
    await page.keyboard.press('ArrowLeft');
    await expect(all).toBeFocused();
    await expect(all).toHaveAttribute('aria-checked','true');
    await page.keyboard.press('ArrowRight');
    await expect(publicRadio).toBeFocused();
    await expect(publicRadio).toHaveAttribute('aria-checked','true');
    const opener = page.getByRole('button',{name:'Settings',exact:true});
    await opener.focus(); await page.keyboard.press('Enter');
    await page.locator('#settings-panel').getByRole('button',{name:'About',exact:true}).focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog',{name:'About Global Holiday Calendar'});
    await expect(dialog).toBeVisible();
    const close = dialog.getByRole('button',{name:'Close',exact:true});
    await expect(close.first()).toBeFocused();
    await page.keyboard.press('Shift+Tab'); await expect(close.last()).toBeFocused();
    await page.keyboard.press('Escape'); await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
    await page.keyboard.press('Enter');
    const list = page.getByRole('group',{name:'View',exact:true}).getByRole('button',{name:'List View',exact:true});
    await list.focus(); await page.keyboard.press('Enter');
    await expect(list).toHaveAttribute('aria-pressed','true');
    await expect(page.getByRole('button',{name:/New Year.s Day/}).first()).toBeVisible();
    return await verifyAssets(page);
  }));
  await check('Short mobile list, month picker, search and reduced motion',()=>inContext({viewport:{width:390,height:420},isMobile:true,hasTouch:true,deviceScaleFactor:1,locale:'en-US',colorScheme:'dark',reducedMotion:'reduce'},async page=>{
    await open(page,'/?lang=en&countries=US&month=2027-01&view=list&category=public');
    await expect(page.getByRole('button',{name:/New Year.s Day/}).first()).toBeVisible();
    await page.waitForLoadState('load');
    const cold = await verifyAssets(page);
    const response = await page.reload({waitUntil:'load',timeout:20000});
    assert.equal(response?.status(),200);
    await expect(page.getByRole('button',{name:/New Year.s Day/}).first()).toBeVisible();
    const warmApplicationStorage = await verifyAssets(page);
    assert.deepEqual(warmApplicationStorage.entryPaths,cold.entryPaths,'Entry changed during smoke');
    assert.deepEqual(warmApplicationStorage.cssPaths,cold.cssPaths,'CSS changed during smoke');
    const trigger = page.getByRole('button',{name:'January 2027',exact:true});
    await trigger.click();
    const picker = page.getByRole('dialog',{name:'Change month and year'});
    await expect(picker).toBeVisible();
    const december = picker.getByRole('button',{name:'December',exact:true});
    await december.scrollIntoViewIfNeeded();
    const box = await picker.boundingBox();
    const target = await december.boundingBox();
    assert(box && box.x>=-1 && box.y>=-1 && box.x+box.width<=391 && box.y+box.height<=421,'Month picker outside viewport');
    assert(target && target.height>=44,'Month target too small');
    await page.keyboard.press('Escape'); await expect(picker).toBeHidden();
    await expect(trigger).toBeFocused();
    // Reopen and exercise a real selection, not just the target's geometry.
    await trigger.click();
    await expect(picker).toBeVisible();
    await december.click();
    await expect(picker).toBeHidden();
    await expect(page.getByRole('button',{name:'December 2027',exact:true})).toBeVisible();
    await expect.poll(()=>new URL(page.url()).searchParams.get('month')).toBe('2027-12');
    const search = page.getByRole('navigation').getByRole('button',{name:'Search',exact:true});
    const searchStart = performance.now();
    await search.click();
    const dialog = page.getByRole('dialog',{name:'Search Holidays'});
    const input = dialog.getByRole('textbox');
    await expect(input).toBeFocused();
    await input.fill('New Year');
    await expect(dialog.getByRole('button',{name:/New Year.s Day/}).first()).toBeVisible();
    const searchOpenToMatchMs = Math.round(performance.now()-searchStart);
    await page.keyboard.press('Escape'); await expect(dialog).toBeHidden();
    await expect(search).toBeFocused();
    assert.equal(await page.locator('.animate-fade-in-up').first().evaluate(el=>getComputedStyle(el).animationName),'none');
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),'Horizontal overflow');
    return {cold,warmApplicationStorage,searchOpenToMatchMs};
  }));
} finally { await browser.close(); }
console.table(results.map(({label,status,ms,error})=>({label,status,ms,error})));
console.log(JSON.stringify({origin:base.origin,browser:browserVersion,expectedEntry,expectedCss,
  httpCacheDisabledByRouting:true,results},null,2));
console.log(`${results.filter(r=>r.status==='PASS').length}/${results.length} real-browser smoke checks passed. Timings are single-run observations; warm reload retains application storage but routing disables the browser HTTP cache. Not a performance SLA, Core Web Vitals certification or proof of Worker commit identity.`);
if (results.some(r=>r.status==='FAIL')) process.exitCode=1;
else if (results.some(r=>r.status==='BLOCKED')) process.exitCode=2;
