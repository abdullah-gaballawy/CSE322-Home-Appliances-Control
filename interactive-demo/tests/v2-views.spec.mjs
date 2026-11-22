import { expect, test } from '@playwright/test';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const viewer = process.env.MYTHIC_HTML
  ? pathToFileURL(resolve(process.env.MYTHIC_HTML)).href
  : new URL('../index.html', import.meta.url).href;

const projection = page => page.locator('#phoenix-room');
const original = page => page.locator('#room-scene');
const mode = (page, value) => page.locator('#phoenix-room-' + value);
const command = (page, value) => projection(page).locator(`[data-room-act="${value}"]`);
const xray = (page, selector) => page.locator('#firmware-xray').locator(selector);
const traceAction = (page, value) => xray(page, `[data-xray-action="${value}"]`);
const state = page => page.evaluate(() => Sim.state);
const diagnostics = page => page.evaluate(() => PhoenixRoom.diagnostics);
const receive = (current, kind) => current.inbound.filter(packet => packet.kind === kind && packet.state === 'received');
const advance = (page, time) => page.clock.runFor(time);
const observations = new WeakMap();

test.use({ launchOptions: {args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']} });

test.beforeEach(({ page }) => {
  const consoleErrors = [];
  const network = [];
  page.on('pageerror', error => consoleErrors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('request', request => {
    if (/^https?:/i.test(request.url())) network.push(request.url());
  });
  observations.set(page, { consoleErrors, network });
});

test.afterEach(async ({ page }, testInfo) => {
  const report = observations.get(page);
  await testInfo.attach('browser observations', {
    contentType: 'application/json', body: JSON.stringify(report),
  });
  expect(report.consoleErrors, 'browser errors').toEqual([]);
  expect(report.network, 'external HTTP requests').toEqual([]);
});

async function open(page, { useVirtualClock = true } = {}) {
  if (useVirtualClock) {
    const start = Date.UTC(2026, 10, 21, 21);
    await page.clock.install({ time: start });
    await page.clock.pauseAt(start + 10_000);
  }
  await page.goto(viewer);
  await expect(projection(page)).toBeAttached();
  expect(page.url()).toMatch(/^file:/);
  expect(await page.evaluate(() => navigator.onLine)).toBe(false);
}

async function enable3D(page) {
  await mode(page, '3d').click();
  await expect(projection(page)).toHaveAttribute('data-mode', '3d');
  await expect(mode(page, 'view')).toBeVisible();
  await expect(page.locator('#twin .twin-grid')).toBeHidden();
  await setRoomVisibility(page, true);
  expect(await diagnostics(page)).toMatchObject({ initialized: true, subscriptions: 1 });
}

async function expectLamp(page, relay, manual, lit) {
  expect(await state(page)).toMatchObject({ lampRelay: relay, manualClosed: manual, actualLamp: lit });
  await expect(projection(page)).toHaveAttribute('data-lamp', String(lit));
  await expect(original(page)).toHaveAttribute('data-lamp', String(lit));
  await expect(command(page, 'lamp')).toHaveAttribute('aria-pressed', String(relay));
  await expect(command(page, 'manual')).toHaveAttribute('aria-pressed', String(manual));
  await expect(mode(page, 'lamp')).toHaveText(`${relay ? 'On' : 'Off'} · ${lit ? 'lit' : 'dark'}`);
}

async function setRoomTemperature(page, value) {
  await page.locator('#room-temperature').evaluate((slider, temperature) => {
    slider.value = String(temperature);
    slider.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
}

function setRoomVisibility(page, visible) {
  return page.evaluate(visible => new Promise(resolve => {
    const stage = document.querySelector('#phoenix-room-stage');
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting !== visible) return;
      observer.disconnect();
      resolve();
    });
    observer.observe(stage);
    if (visible) stage.scrollIntoView({ block: 'center', behavior: 'instant' });
    else scrollTo({ top: 0, behavior: 'instant' });
  }), visible);
}

async function advanceWithRoomOffscreen(page, time) {
  await setRoomVisibility(page, false);
  await advance(page, time);
}

test.describe('V2 WebGL room', () => {
  test.describe.configure({ timeout: 75_000 });
  test.use({
    viewport: {width: 1440, height: 900},
    contextOptions: {reducedMotion: 'no-preference'},
  });

  test('3D renders with WebGL and mirrors all four relay and wall-switch combinations', async ({ page }) => {
    await open(page);
    await expect(page.locator('#twin .twin-grid')).toBeVisible();
    await enable3D(page);
    await advance(page, 50);
    const rendered = await mode(page, 'canvas').evaluate(canvas => {
      const gl = canvas.getContext('webgl');
      return Boolean(gl && !gl.isContextLost() && gl.getParameter(gl.CURRENT_PROGRAM) && gl.drawingBufferWidth > 300);
    });
    expect(rendered).toBe(true);
    expect((await diagnostics(page)).draws).toBeGreaterThan(0);
    await expectLamp(page, false, false, false);

    await command(page, 'lamp').click();
    expect(await state(page)).toMatchObject({ lampRelay: false, lampRequested: true });
    await advanceWithRoomOffscreen(page, 1740);
    await expectLamp(page, true, false, true);
    expect((await state(page)).app.lampRelay).toBe(false);
    await advance(page, 1350);
    await expect(mode(page, 'confirmation')).toContainText('ACK:LAMP:1');

    await command(page, 'manual').click();
    await expectLamp(page, true, true, true);
    await command(page, 'lamp').click();
    await advanceWithRoomOffscreen(page, 3100);
    await expectLamp(page, false, true, true);
    await expect(mode(page, 'confirmation')).toContainText('ACK:LAMP:0');
    await command(page, 'manual').click();
    await expectLamp(page, false, false, false);

    await mode(page, '2d').click();
    await expect(original(page)).toBeVisible();
    await page.locator('#twin [data-control="manual"]').click();
    await enable3D(page);
    await expectLamp(page, false, true, true);
    await mode(page, 'reset-sim').click();
    await expectLamp(page, false, false, false);
    expect(await state(page)).toMatchObject({scenario:null, outbound:[], history:[], app:{lastAck:null}});
  });

  test('3D tracks plug power, door receipt history, sensor samples, and threshold equality', async ({ page }) => {
    await open(page);
    await enable3D(page);
    await command(page, 'plug').click();
    await advanceWithRoomOffscreen(page, 3100);
    await expect(projection(page)).toHaveAttribute('data-plug', 'true');
    await expect(original(page)).toHaveAttribute('data-socket', 'true');
    await expect(mode(page, 'plug')).toHaveText('Powered');
    await command(page, 'plug').click();
    await advanceWithRoomOffscreen(page, 3100);
    await expect(projection(page)).toHaveAttribute('data-plug', 'false');
    await expect(original(page)).toHaveAttribute('data-socket', 'false');
    expect(receive(await state(page), 'ack').map(packet => packet.text)).toEqual(['ACK:PLUG:1', 'ACK:PLUG:0']);

    await command(page, 'door').click();
    await expect(projection(page)).toHaveAttribute('data-door', 'true');
    await expect(original(page)).toHaveAttribute('data-door', 'true');
    expect((await state(page)).history).toEqual([]);
    await advanceWithRoomOffscreen(page, 1100);
    await command(page, 'door').click();
    await expect(projection(page)).toHaveAttribute('data-door', 'false');
    await expect(original(page)).toHaveAttribute('data-door', 'false');
    await advanceWithRoomOffscreen(page, 1100);
    const afterDoor = await state(page);
    const receivedDoor = receive(afterDoor, 'door');
    expect(receivedDoor.map(packet => packet.text)).toEqual(['DOOR:OPEN', 'DOOR:CLOSED']);
    expect(afterDoor.history.map(event => event.time)).toEqual(receivedDoor.map(packet => packet.receivedAt));
    expect(receivedDoor.every(packet => packet.receivedAt > packet.time)).toBe(true);

    for (const [degrees, alarm] of [[34, true], [30, false]]) {
      await setRoomTemperature(page, degrees);
      await advanceWithRoomOffscreen(page, 2100);
      await expect(mode(page, 'temperature')).toHaveText(degrees.toFixed(1) + ' °C');
      await expect(page.locator('#twin [data-value="measured"]')).toHaveText(degrees.toFixed(1) + ' °C');
      await expect(mode(page, 'alarm')).toHaveText(alarm ? 'Active' : 'Clear');
      await expect(page.locator('#twin [data-value="board-alarm"]')).toHaveText(alarm ? 'Active' : 'Clear');
    }
    expect(receive(await state(page), 'alarm').map(packet => packet.text)).toEqual(['ALARM:1', 'ALARM:0']);
  });

  test('keyboard camera control and repeated switching leave no pending draws or subscriptions in 2D', async ({ page }) => {
    await open(page);
    await enable3D(page);
    await advance(page, 50);
    const initialHeading = await mode(page, 'heading').textContent();
    const stage = mode(page, 'stage');
    await stage.press('ArrowRight');
    await advance(page, 40);
    await expect(mode(page, 'heading')).not.toHaveText(initialHeading);
    await stage.press('Home');
    await advance(page, 40);
    await expect(mode(page, 'heading')).toHaveText(initialHeading);

    await setRoomVisibility(page, false);
    const offscreen = await diagnostics(page);
    await page.evaluate(() => Sim.toggleDoor());
    await advance(page, 1100);
    expect(await diagnostics(page)).toMatchObject({ draws: offscreen.draws, framesPending: 0 });

    for (let cycle = 0; cycle < 3; cycle += 1) {
      await mode(page, '2d').click();
      await expect(original(page)).toBeVisible();
      const stopped = await diagnostics(page);
      expect(stopped).toMatchObject({ initialized: false, subscriptions: 0, framesPending: 0, width: 0, height: 0 });
      await advance(page, 1000);
      expect((await diagnostics(page)).draws).toBe(stopped.draws);
      await enable3D(page);
      await advance(page, 50);
      expect((await diagnostics(page)).draws).toBeGreaterThan(stopped.draws);
    }
  });

  test('actual WebGL context loss restores interactive 2D with current simulated state', async ({ page }) => {
    await open(page, { useVirtualClock: false });
    await enable3D(page);
    await expect.poll(async () => (await diagnostics(page)).draws).toBeGreaterThan(0);
    await command(page, 'manual').click();
    expect(await mode(page, 'canvas').evaluate(canvas => {
      const extension = canvas.getContext('webgl')?.getExtension('WEBGL_lose_context');
      if (!extension) return false;
      extension.loseContext();
      return true;
    })).toBe(true);
    await expect(mode(page, 'status')).toContainText('graphics context was lost');
    await expect(projection(page)).toHaveAttribute('data-mode', '2d');
    expect(await diagnostics(page)).toMatchObject({ initialized: false, subscriptions: 0, framesPending: 0 });
    await expect(original(page)).toBeVisible();
    await expect(original(page)).toHaveAttribute('data-lamp', 'true');
    await page.locator('#twin [data-control="manual"]').click();
    await expect(original(page)).toHaveAttribute('data-lamp', 'false');
  });

  test('an unavailable WebGL context leaves the original interactive room in place', async ({ page }) => {
    await page.addInitScript(() => {
      const getContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function(type, ...options) {
        return type.includes('webgl') ? null : getContext.call(this, type, ...options);
      };
    });
    await open(page);
    await mode(page, '3d').click();
    await expect(mode(page, 'status')).toContainText('3D graphics are unavailable');
    await expect(projection(page)).toHaveAttribute('data-mode', '2d');
    expect(await diagnostics(page)).toMatchObject({ initialized: false, subscriptions: 0, framesPending: 0 });
    await page.locator('#twin [data-control="door"]').click();
    await expect(original(page)).toHaveAttribute('data-door', 'true');
  });

  test('a reduced-motion preference change disposes of 3D and retains all 2D controls', async ({ page }) => {
    await open(page, { useVirtualClock: false });
    await enable3D(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(projection(page)).toHaveAttribute('data-mode', '2d');
    await expect(mode(page, '3d')).toHaveAttribute('aria-disabled', 'true');
    await expect(mode(page, 'status')).toContainText('Reduced motion is enabled');
    expect(await diagnostics(page)).toMatchObject({ initialized: false, subscriptions: 0, framesPending: 0 });
    await page.locator('#twin [data-control="door"]').click();
    await expect(original(page)).toHaveAttribute('data-door', 'true');
  });

  test.describe('touch viewport', () => {
    test.use({
      viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true, deviceScaleFactor: 1,
    });

    test('inspection, camera, and device actions work by touch without horizontal overflow', async ({ page }) => {
      await open(page);
      await mode(page, '3d').tap();
      await expect(projection(page)).toHaveAttribute('data-mode', '3d');
      await setRoomVisibility(page, true);
      await advance(page, 60);
      const size = await page.evaluate(() => ({
        width: document.documentElement.scrollWidth, viewport: innerWidth,
      }));
      expect(size).toEqual({ width: 390, viewport: 390 });
      const heading = await mode(page, 'heading').textContent();
      await projection(page).getByRole('button', {name: 'Orbit camera left'}).tap();
      await advance(page, 40);
      await expect(mode(page, 'heading')).not.toHaveText(heading);
      await projection(page).locator('[data-room-select="lm35"]').tap();
      await expect(mode(page, 'pin')).toContainText('PE3 / AIN0');
      await command(page, 'door').tap();
      await advance(page, 1100);
      await expect(mode(page, 'door')).toHaveText('Open');
      expect((await state(page)).history).toHaveLength(1);
      await mode(page, '2d').tap();
      await expect(original(page)).toBeVisible();
      await expect(original(page)).toHaveAttribute('data-door', 'true');
    });
  });
});

test.describe('V2 Firmware X-Ray', () => {
  test.use({ viewport: {width: 1366, height: 768} });

  test('working event stepping, deterministic rewind, paused clock, and real LAMP acknowledgment', async ({ page }) => {
    await open(page);
    await xray(page, '[data-xray-scenario="lamp"]').click();
    for (const label of ['COMPOSE ASCII','BLUETOOTH','UART1 RX','PARSE LF LINE']) {
      await traceAction(page, 'next').click();
      await expect(xray(page, '[data-xray-stage]')).toHaveText(label);
    }
    await expect(xray(page, '[data-xray-event]')).toContainText('LAMP:1');
    await expect(xray(page, '[data-xray-node="cpu"]')).toHaveAttribute('data-active', 'true');
    const beforeGPIO = await state(page);
    await traceAction(page, 'next').click();
    await expect(xray(page, '[data-xray-stage]')).toContainText('VALIDATED');
    await expect(xray(page, '[data-xray-stage]')).toContainText('PA2');
    const gpioClock = (await state(page)).clock;
    await traceAction(page, 'previous').click();
    await expect(xray(page, '[data-xray-stage]')).toHaveText('PARSE LF LINE');
    const rewound = await state(page);
    expect(rewound.clock).toBeLessThan(gpioClock);
    expect(rewound.trace.filter(event => event.kind === 'command'))
      .toEqual(beforeGPIO.trace.filter(event => event.kind === 'command'));

    await xray(page, '#xray-speed').selectOption('2');
    await traceAction(page, 'play').click();
    await advance(page, 200);
    await traceAction(page, 'pause').click();
    await expect(xray(page, '[data-xray-mode]')).toHaveText('CLOCK PAUSED');
    const paused = await state(page);
    await advance(page, 1000);
    expect((await state(page)).clock).toBe(paused.clock);
    await traceAction(page, 'play').click();
    await advance(page, 1700);
    expect(receive(await state(page), 'ack').map(packet => packet.text)).toEqual(['ACK:LAMP:1']);
    await expect(xray(page, '[data-xray-mode]')).toHaveText('REPLAY COMPLETE');
    await expect(xray(page, '[data-xray-history]')).toContainText('ACK:LAMP:1');
    await expect(xray(page, '[data-xray-inspector-values]')).toContainText('PA2 On');
    await traceAction(page, 'reset').click();
    expect(await state(page)).toMatchObject({ clock: 0, lampRelay: false, actualLamp: false });
    await expect(xray(page, '[data-xray-inspector-values]')).toContainText('PA2 Off');
  });

  test('conceptual register inspector shows the real pin mapping and sensor threshold from Sim', async ({ page }) => {
    await open(page);
    await expect(xray(page, '.xray-inspector-head')).toContainText('CONCEPTUAL');
    const inspector = xray(page, '[data-xray-inspector-values]');
    await expect(inspector).toContainText('PA2 output · PA3 output · PA4 input');
    for (const field of ['DATA','DIR','DEN']) await expect(inspector).toContainText(field);
    await xray(page, '[data-xray-register="uart"]').click();
    for (const field of ['HC-05 TXD → PB0 / U1Rx','PB1 / U1Tx → HC-05 RXD','9600 baud · ASCII · LF delimiter']) {
      await expect(inspector).toContainText(field);
    }
    await xray(page, '[data-xray-register="adc"]').click();
    await expect(inspector).toContainText('LM35 → PE3 / AIN0');
    await expect(inspector).toContainText('260 mV');
    await setRoomTemperature(page, 34);
    await advance(page, 2100);
    await expect(inspector).toContainText('340 mV');
    await expect(inspector).toContainText('34.0 °C');
    await xray(page, '[data-xray-register="compare"]').click();
    await expect(inspector).toContainText('sample > limit');
    await expect(inspector).toContainText(/Board alarm\s*Active/);
    await expect(inspector).toContainText(/Phone alarm\s*Active/);
    await setRoomTemperature(page, 30);
    await advance(page, 2100);
    await expect(inspector).toContainText(/Board alarm\s*Clear/);
    await expect(inspector).toContainText(/Phone alarm\s*Clear/);
  });
});
