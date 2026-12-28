// Run after npm run build. Exercise the real render loop, including changes
// between direct rendering, daytime occlusion and night bloom.
import { mkdir } from 'node:fs/promises';
import { preview } from 'vite';
import { PNG } from 'pngjs';
import assert from 'node:assert/strict';
process.env.PLAYWRIGHT_BROWSERS_PATH ??= '0';
const { chromium } = await import('playwright');
const server = await preview({preview:{host:'127.0.0.1',port:4187}});
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args:['--enable-unsafe-swiftshader','--ignore-gpu-blocklist']
  });
  const page = await browser.newPage({viewport:{width:1360,height:860},deviceScaleFactor:1});
  const errors=[];
  page.on('pageerror', e=>errors.push(e.message));
  page.on('console', m=>{
    if(m.type()==='error'||(m.type()==='warning' && /WebGL|THREE/.test(m.text()))) errors.push(m.text());
  });
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForFunction(()=>window.ob?.ready,null,{timeout:240000});
  await page.addStyleTag({content:'body *:not(:has(#scene)):not(#scene){visibility:hidden!important}'});
  await page.evaluate(()=>{
    window.ob.setLayer('construction',false);
    window.ob.setLayer('objects',true);
    window.ob.traffic.enabled=false;
  });
  await mkdir('screenshots/coolidge',{recursive:true});
  for(const [name,x,y,heading,drag,minute,weather,quality] of [
    ['beacon',1574,1947,323,38,615,'clear','high'],
    ['corner',1570,1966,311,59,615,'clear','high'],
    ['harvard',1579,1981,278,50,615,'clear','high'],
    ['rain',1579,1981,278,50,1160,'rain','high'],
    ['overcast',1579,1981,278,50,640,'overcast','low'],
    ['morning',1574,1947,323,38,545,'clear','high']
  ]) {
    await page.evaluate(([x,y,heading,minute,weather,quality])=>{
      const api=window.ob;
      api.setQuality(quality);
      api.setWeather(weather);
      api.setSun('equinox',minute);
      api.walkAt(x,y,heading);
    },[x,y,heading,minute,weather,quality]);
    await page.mouse.move(675,427);
    await page.mouse.down();
    await page.mouse.move(675,427-drag);
    await page.mouse.up();
    await page.waitForTimeout(850);
    const png=PNG.sync.read(await page.screenshot({path:'screenshots/coolidge/'+name+'.png',timeout:120000}));
    let min=255,max=0;
    for(let i=0;i<png.data.length;i+=64) {
      min=Math.min(min,png.data[i]);
      max=Math.max(max,png.data[i]);
    }
    assert.ok(max-min>45,'Blank or low contrast view: '+name);
    assert.deepEqual(errors,[]);
    console.log(name,'OK');
  }
} finally {
  await browser?.close();
  server.httpServer.close();
}
