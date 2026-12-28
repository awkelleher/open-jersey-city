process.env.PLAYWRIGHT_BROWSERS_PATH='0';
const {chromium}=await import('playwright');
const browser=await chromium.launch({args:['--ignore-gpu-blocklist','--enable-webgl','--use-angle=metal','--enable-unsafe-swiftshader']});
try {
const page=await browser.newPage({viewport:{width:1440,height:900}});
const errors=[];
page.on('pageerror',e=>errors.push(String(e)));
page.on('console',m=>{if(m.type()==='error'||(m.type()==='warning'&&/webgl|three/i.test(m.text())))errors.push(m.text())});
await page.goto('http://127.0.0.1:4187/');
await page.waitForFunction(()=>window.ob?.ready,null,{timeout:120000});
await page.evaluate(()=>{ob.setSun('summer',930);document.querySelector('#traffic-on').click()});
for(const [name,x,y,h] of [['benchmark',1433,1943,340],['corner',1409,1895,49],['bikes',1523,1943,145],['mailbox',1661,2007,315],['village',1500,1116,45],['park',2103,475,309]]) {
 if(process.argv.includes('--bikes') && name!=='bikes') continue;
 await page.evaluate(a=>ob.walkAt(...a),[x,y,h]);
 await page.waitForTimeout(3500);
 const stats=[];
 for(let i=0;i<(name==="benchmark"?5:0);i++){await page.waitForTimeout(1050);stats.push(await page.evaluate(()=>ob.stats()))}
 if(stats.length) {
   console.log(name,stats);
   if(process.argv.includes('--baseline')) break;
   await page.evaluate(()=>ob.setLayer('objects',false));
   await page.waitForTimeout(700);
   const hidden=await page.evaluate(()=>ob.stats());
   if(hidden.calls>=stats[0].calls) errors.push('Object toggle did not reduce calls');
   await page.evaluate(()=>{ob.setLayer('objects',true);ob.setLayer('landmarks',false)});
 }
 if(name!=='benchmark'&&!process.argv.includes('--baseline'))await page.screenshot({path:'screenshots/objects-'+name+'.png'});
}
console.log({errors});if(errors.length)process.exitCode=1;
}finally{await browser.close()}
