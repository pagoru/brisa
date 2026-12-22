const {chromium}=require('playwright');
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1280,height:760},deviceScaleFactor:2});p.on('pageerror',e=>console.log('ERR',e.message));
await p.goto('file:///home/user/out/index.html');await p.waitForTimeout(3500);const f=p.frames()[1];
p.setDefaultTimeout(5000);const s=n=>p.screenshot({path:`/home/user/${n}.png`});
const rows=()=>f.evaluate(()=>[...document.querySelectorAll('.tree [data-path]')].map(r=>r.style.paddingLeft.match(/\d+/)[0]+' '+r.textContent).join('\n'));
await f.locator('.tree .chevron').nth(0).click();await p.waitForTimeout(300);await s('only');console.log(await rows());
const btn=f.getByLabel('Show Only the Filtered Folder');
await btn.click();await p.waitForTimeout(500);await s('all');console.log('--\n'+await rows());
await btn.click();await p.waitForTimeout(300);await f.locator('.tree .row').first().click({button:'right'});await p.waitForTimeout(300);await s('menu');
await f.getByText('Clear Folder Filter').click();await p.waitForTimeout(300);await s('none');console.log(await btn.isDisabled(), await btn.getAttribute('title'));
await f.locator('.tree .row',{hasText:/^api$/}).first().click({button:'right'});await f.getByText('Filter from Here').click();await btn.click();await p.waitForTimeout(400);console.log('api\n'+await rows());
await f.getByLabel('Select Opened File').click();await p.waitForTimeout(400);console.log('target, whole project back:',await btn.getAttribute('aria-pressed'));
await b.close()})()
