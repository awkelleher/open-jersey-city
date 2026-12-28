// Run after npm run build. Exercise real multi-touch input and both skinned rigs.
import assert from 'node:assert/strict';
import { preview } from 'vite';
process.env.PLAYWRIGHT_BROWSERS_PATH = '0';
const { chromium } = await import('playwright');
const server = await preview({ preview: { port: 4192, host: '127.0.0.1' } });
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-unsafe-swiftshader'] });
const errors = [];
try {
  async function open(options) {
    const page = await browser.newPage(options);
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => {
      if (m.type() === 'error' || (m.type() === 'warning' && /WebGL|THREE/i.test(m.text()))) {
        errors.push(m.text());
        console.error(m.text());
      }
    });
    await page.goto(server.resolvedUrls.local[0]);
    await page.waitForFunction(() => window.ob?.ready && ob.ride.models.jet.children.length, null, { timeout: 120000 });
    return page;
  }
  let page = await open({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  const point = async (selector, id, offset = 0) => {
    const r = await page.locator(selector).boundingBox();
    assert(r, selector);
    return { id, x: r.x + r.width / 2, y: r.y + r.height * (0.5 + offset) };
  };
  const shot = async name => {
    if (process.env.RIDER_SHOTS) await page.screenshot({ path: process.env.RIDER_SHOTS + '/' + name + '.png' });
  };
  for (const mode of ['walk', 'bike', 'drive', 'jet']) {
    await page.evaluate(m => {
      if (m === 'walk') ob.walkAt(930.8, 1699.7, 73);
      else ob.rideAt(m, 930.8, 1699.7, 73);
    }, mode);
    await page.waitForTimeout(500);
    assert.equal(await page.evaluate(() => ob.mode()), mode);
    const stick = await point('#stick', 1, -0.3);
    const position = () => page.evaluate(() => ob._three.camera.position.toArray());
    const before = await position();
    await touch('touchStart', stick);
    if (mode === 'bike' || mode === 'jet') {
      const key = mode === 'bike' ? 'ShiftLeft' : 'Space';
      await touch('touchStart', stick, await point('[data-key="' + key + '"]', 2));
      assert(await page.evaluate(k => ob.ride.keys.has(k), key));
    }
    await page.waitForTimeout(1000);
    await shot('phone-' + mode);
    assert(Math.hypot(...(await position()).map((v,i) => v - before[i])) > 0.05, mode + ' movement');
    if (mode === 'jet') assert(await page.evaluate(() => ob.ride.vz > 0));
    await touch('touchEnd');
    if (mode !== 'walk') {
      assert(await page.evaluate(() => !['KeyW', 'ShiftLeft', 'Space'].some(k => ob.ride.keys.has(k))));
      const key = { drive: 'Brake', jet: 'KeyQ' }[mode];
      if (key) {
        await touch('touchStart', await point('[data-key="' + key + '"]', 1));
        assert(await page.evaluate(k => ob.ride.keys.has(k), key));
        await touch('touchEnd');
      } else {
        await page.tap('#hop');
        await page.waitForFunction(() => ob.ride.hop > 0);
      }
    }
    console.log(mode, 'touch passed');
  }
  await page.close();
  page = await open({ viewport: { width: 1440, height: 900 } });
  for (const mode of ['bike', 'jet']) {
    await page.evaluate(m => ob.rideAt(m, 930.8, 1699.7, 73), mode);
    await page.waitForTimeout(700);
    await shot(mode + '-rear');
    const pose = () => page.evaluate(m => {
      const rig = ob.ride.models[m].children[0];
      const mesh = rig.children.find(o => o.isSkinnedMesh);
      const d = rig.getWorldDirection(rig.position.clone()).negate();
      return { alignment: d.x * Math.sin(ob.ride.heading) - d.z * Math.cos(ob.ride.heading),
        bones: Array.from(mesh.skeleton.boneMatrices), shadow: mesh.castShadow && mesh.receiveShadow };
    }, mode);
    const rest = await pose();
    assert(rest.alignment > 0.99 && rest.shadow && rest.bones.length > 500);
    await page.keyboard.down('w');
    if (mode === 'jet') await page.keyboard.down('Space');
    await page.waitForTimeout(1400);
    const moving = await pose();
    assert(moving.bones.every(Number.isFinite) && moving.bones.some((v,i) => Math.abs(v - rest.bones[i]) > 0.1));
    if (mode === 'bike') {
      assert(await page.evaluate(() => {
        const rig = ob.ride.models.bike;
        return ['WheelFront', 'WheelRear', 'Crank'].every(n => Math.abs(rig.getObjectByName(n).rotation.x) > 0.01);
      }));
    } else {
      assert(await page.evaluate(() => {
        const rig = ob.ride.models.jet.children[0];
        const up = rig.position.clone().set(0, 1, 0).transformDirection(rig.matrixWorld);
        return up.x * Math.sin(ob.ride.heading) - up.z * Math.cos(ob.ride.heading) > 0.1;
      }), 'pilot pitches forward');
    }
    await shot(mode + '-moving');
    await page.keyboard.up('w');
    await page.keyboard.up('Space');
    await page.evaluate(() => { ob.ride.camYaw = Math.PI / 2; ob.ride.lastDrag = performance.now(); });
    await page.waitForTimeout(650);
    await shot(mode + '-side');
    console.log(mode, 'rig passed');
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  server.httpServer.close();
}
