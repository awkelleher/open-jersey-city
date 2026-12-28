process.env.PLAYWRIGHT_BROWSERS_PATH='0';
const {chromium}=await import('playwright');
const browser=await chromium.launch({args:['--ignore-gpu-blocklist','--enable-webgl','--use-angle=metal','--enable-unsafe-swiftshader']});
try {
 const page=await browser.newPage({viewport:{width:1600,height:1000}});
 const errors=[];
 page.on('pageerror',e=>errors.push(String(e)));
 page.on('console',m=>{if(m.type()==='error'||(m.type()==='warning'&&/webgl|three|fallback/i.test(m.text())))errors.push(m.text())});
 page.on('response',r=>{if(!r.ok()&&r.status()>=400)errors.push(r.url())});
 await page.goto('http://127.0.0.1:43971/');
 await page.waitForFunction(()=>window.ob?.ready,null,{timeout:120000});
 await page.evaluate(()=>{ob.setSun('summer',930);document.querySelector('#traffic-on').click()});
 await page.addStyleTag({content:'#app > :not(canvas) { visibility:hidden !important }'});
 const shots=[['street-corner',1409,1895,49,48],['street-mailbox',1661,2007,315,21],['street-bikes',1523,1943,145,23],['people-closeup',1493.9,1121.8,57,44],['parent',1501.5,1128.7,220,46],["street-lamp",-711,1173.3,60,20],["village",1500,1116,45,30]];
 for(const [name,x,y,h,tilt=30] of (process.argv[2]?JSON.parse(process.argv[2]):shots)){
   await page.evaluate(a=>ob.walkAt(...a),[x,y,h]);
   await page.waitForFunction(()=>{const names=new Set();ob._three.scene.traverse(m=>{if(m.isInstancedMesh&&m.name.match(/^(person_|street_lamp|sidewalk_bench|usps_|bike_rack)/))names.add(m.name)});return names.size===10},null,{timeout:60000});
   await page.mouse.move(800,460);
   await page.mouse.down();
   await page.mouse.move(800,460+tilt);
   await page.mouse.up();
   await page.waitForTimeout(2000);
   console.log(name,await page.evaluate(()=>{
     const {camera,scene}=ob._three,seen=[];
     scene.traverseVisible(m=>{
       if(!m.isInstancedMesh||!m.name||!m.name.match(/^(person_|street_lamp|sidewalk_bench|usps_|bike_rack)/))return;
       for(let i=0;i<m.count;i++){
         const matrix=m.matrixWorld.clone();m.getMatrixAt(i,matrix);
         const p=camera.position.clone().setFromMatrixPosition(matrix);p.y+=1;
         const d=p.distanceTo(camera.position);p.project(camera);
         const label=m.name+' '+d.toFixed(1)+'m';
         if(p.z<1&&Math.abs(p.x)<1&&d<25&&!seen.includes(label))seen.push(label);
       }
     });return seen;
   }));
   const samples=[];
   for(let i=0;i<5;i++){
     await page.waitForTimeout(550);
     samples.push(await page.evaluate(()=>window.ob.stats().fps));
   }
   console.log(name,'median fps',samples.sort((a,b)=>a-b)[2].toFixed(1));
   if(!process.env.BENCH_ONLY) await page.screenshot({path:'screenshots/blender-'+name+'.png'});
 }
 console.log({errors});if(errors.length)process.exitCode=1;
}finally{await browser.close()}
