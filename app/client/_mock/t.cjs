const {chromium}=require('playwright');
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1280,height:760}});p.setDefaultTimeout(4000);p.on('pageerror',e=>console.log('ERR',e.message));
const ok=(n,c,x='')=>console.log(c?'ok  ':'FAIL',n,x);
await p.goto('file:///home/user/out/app.html');await p.waitForTimeout(3000);
await p.evaluate(()=>{const i=__TAURI_INTERNALS__.invoke;window.log=[];__TAURI_INTERNALS__.invoke=(c,a)=>{if(/plan_move|create_path|clipboard_set/.test(c))log.push([c,JSON.stringify(a)]);if(c=='plan_move')return Promise.resolve({moves:[],files:0,merged:[]});return i(c,a)}});
const rows=()=>p.evaluate(()=>[...document.querySelectorAll('.tree [data-path]')].map(r=>r.dataset.path.replace('/home/dev/my-shop','')));
const row=x=>p.locator(`.tree [data-path="/home/dev/my-shop${x}"]`);
const btn=p.getByLabel('Show Only the Filtered Folder');const C='/apps/web/src/checkout';
const w=(t=350)=>p.waitForTimeout(t);const top=async()=>(await rows())[0];
ok('only at start',await top()===C&&await btn.getAttribute('aria-pressed')==='true');
ok('opened file selected',await row(C+'/cart.ts').evaluate(e=>e.classList.contains('selected')));
// drag to empty space
const a=await row(C+'/money.ts').boundingBox();await p.mouse.move(a.x+60,a.y+8);await p.mouse.down();await p.mouse.move(a.x+80,a.y+150,{steps:5});await p.mouse.move(a.x+80,600);await p.mouse.up();await w();
await row(C+'/steps').locator('.chevron').click();await w();
const l=await row(C+'/steps/Address.tsx').boundingBox();await p.mouse.move(l.x+60,l.y+8);await p.mouse.down();await p.mouse.move(l.x+80,l.y+150,{steps:5});await p.mouse.move(l.x+80,600);await p.mouse.up();await w();
console.log(await p.evaluate(()=>log));
// new file
await p.mouse.click(200,600,{button:'right'});await p.getByText('New File…').click();await w();
ok('new file row first at left',await p.locator('.tree .row').nth(1).evaluate(e=>e.style.paddingLeft.includes('18px')&&!!e.querySelector('input')));
await p.keyboard.press('Escape');
// keys
await row(C+'/types.ts').click();await w();await p.locator('.tree').focus();await p.keyboard.press('Home');await w(100);
ok('Home goes to first item',await row(C+'/steps').evaluate(e=>e.classList.contains('selected')));
// opened from outside: follow doesn't leave
await btn.click();await w();await row('/README.md').dblclick();await w();ok('README selected',await row('/README.md').evaluate(e=>e.classList.contains('selected')));
await btn.click();await w();ok('stays in folder with outside file open',await top()===C);
ok('nothing selected out of sight',await p.locator('.tree .row.selected').count()===0);
await p.locator('.tree').focus();await p.keyboard.press('Control+c');await w(100);ok('copy does nothing',!(await p.evaluate(()=>log.some(x=>/clipboard_set/.test(x[0])))));
await p.getByLabel('Select Opened File').click();await w(600);ok('crosshair: whole project, README selected',await top()===''&&await row('/README.md').evaluate(e=>e.classList.contains('selected')));
// rename parent
await row('/apps/web').click({button:'right'});await p.getByText(/^Rename/).click();await p.locator('input.rename').fill('site');await p.keyboard.press('Enter');await w(600);
await btn.click();await w();ok('filter follows rename',await top()==='/apps/site/src/checkout',(await rows()).length);
// rename inside only mode keeps
await p.evaluate(()=>{for(const k of Object.keys(files))if(k.includes('checkout'))delete files[k];emitFs()});await w(1500);
ok('folder gone: whole project',await top()==='',await btn.getAttribute('aria-pressed'));
await b.close()})().catch(e=>{console.log(e.message);process.exit(1)})
