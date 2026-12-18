import { expect, test } from '@playwright/test';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const target = process.env.MYTHIC_HTML
  ? pathToFileURL(resolve(process.env.MYTHIC_HTML)).href
  : new URL('../index.html', import.meta.url).href;
const viewports = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'laptop', width: 1366, height: 768 },
  { name: 'mobile', width: 390, height: 844 },
  { name: 'small-mobile', width: 360, height: 740 },
];

const simState = page => page.evaluate(() => window.Sim.state);
const tick = (page, milliseconds) => page.clock.runFor(milliseconds);
const free = page => page.evaluate(() => window.Sim.free());
const panel = (page, id) => page.locator(`#${id}`);
const readout = (page, scope, key) => panel(page, scope).locator(`[data-value="${key}"]`).first();
const room = (page, action) => panel(page, 'twin').locator(`[data-control="${action}"]`).first();
const link = page => panel(page, 'protocol').locator('[data-control="connection"]');
const preset = (page, line) => panel(page, 'protocol').locator(`[data-send="${line}"]`);
const scenario = (page, id) => panel(page, 'scenarios').locator(`[data-scenario-id="${id}"]`);
const playback = (page, action) => page.locator(`#scenario-${action}`);
const paletteSearch = page => page.getByLabel('Search commands');
const paletteOptions = page => panel(page, 'mythic-results').getByRole('option');
const received = (state, kind) => state.inbound.filter(packet => packet.kind === kind && packet.state === 'received');
const observations = new WeakMap();

async function start(page) {
  const epoch = Date.UTC(2026, 10, 21, 21);
  await page.clock.install({ time: epoch });
  await page.clock.pauseAt(epoch + 10_000);
  await page.goto(target);
  await expect(page.locator('#command-center')).toBeAttached();
}

async function roomTemperature(page, celsius) {
  await page.locator('#room-temperature').evaluate((slider, target) => {
    slider.value = String(target);
    slider.dispatchEvent(new Event('input', { bubbles: true }));
  }, celsius);
}

function observe(page) {
  const issues = [];
  const requests = [];
  page.on('pageerror', error => issues.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error') issues.push(message.text());
  });
  page.on('request', request => {
    if (/^https?:/i.test(request.url())) requests.push(request.url());
  });
  observations.set(page, { issues, requests });
}

test.beforeEach(({ page }) => observe(page));
test.afterEach(async ({ page }, testInfo) => {
  const { issues, requests } = observations.get(page) ?? { issues: [], requests: [] };
  await testInfo.attach('browser observations', {
    contentType: 'application/json', body: JSON.stringify({ issues, requests }),
  });
  expect(issues, 'browser errors').toEqual([]);
  expect(requests, 'external requests').toEqual([]);
});

test.describe('Desktop acceptance', () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  test.beforeEach(async ({ page }) => {
    await start(page);
    await free(page);
  });

  test('Gate 0 offline, retained sections, simulation label, and keyboard controls', async ({ page }) => {
    expect(page.url()).toMatch(/^file:/);
    expect(await page.evaluate(() => navigator.onLine)).toBe(false);
    await expect(page).toHaveTitle(/MYTHIC Smart Home Experience/);
    await expect(page.locator('main > section')).toHaveCount(13);
    for (const id of ['architecture', 'twin', 'application', 'protocol', 'scenarios', 'command-center', 'demo']) {
      await expect(panel(page, id)).toBeVisible();
    }
    for (const id of ['command-center', 'application', 'protocol']) {
      await expect(panel(page, id)).toContainText(/simulat/i);
    }
    const pin = page.locator('#arch-map [aria-label="PA2"]');
    await pin.focus();
    await pin.press('Enter');
    await expect(page.locator('#arch-inspect-title')).toContainText('PA2');
    const quick = page.getByRole('button', { name: /quick actions/i }).first();
    await quick.focus();
    const focusStyle = await quick.evaluate(element => {
      const style = getComputedStyle(element);
      return style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0;
    });
    expect(focusStyle).toBe(true);
    await quick.press('Enter');
    const search = paletteSearch(page);
    await expect(search).toBeFocused();
    await search.fill('lamp');
    await search.press('ArrowDown');
    const activeOptionId = await search.getAttribute('aria-activedescendant');
    expect(activeOptionId).toBeTruthy();
    await expect(page.locator(`#${activeOptionId}`)).toHaveAttribute('aria-selected', 'true');
    await search.fill('Toggle manual wall switch');
    await expect(paletteOptions(page)).toHaveCount(1);
    await search.press('Escape');
    await expect(quick).toBeFocused();

    const guide = page.getByRole('button', { name: /explore with a guide/i });
    await guide.click();
    await expect(page.getByRole('region', { name: 'Guided project tour' })).toBeVisible();
    await expect(page.locator('#mythic-tour-count')).toHaveText('01 / 06');
    await expect(page.locator('#mythic-tour-title')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('#mythic-tour-next')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#mythic-tour-count')).toHaveText('02 / 06');
    await page.keyboard.press('Escape');
    await expect(guide).toBeFocused();
  });

  test('Gate 0 retained room, phone and palette use the authoritative Sim state', async ({ page }) => {
    await expect(page.locator('#mythic-system-status')).toContainText(/simulat/i);
    await room(page, 'lamp').click();
    await room(page, 'door').click();
    await tick(page, 3250);
    await expect(page.locator('#phone-log')).toContainText('Door opened');
    await page.keyboard.press('Control+k');
    await paletteSearch(page).fill('architecture');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: 'Command palette' })).toBeHidden();
  });

  test('F01 stages LAMP:1 and confirms exactly one ACK', async ({ page }) => {
    expect((await simState(page)).connected).toBe(true);
    await preset(page, 'LAMP:1').click();
    expect(await simState(page)).toMatchObject({ lampRelay: false, lampRequested: true, app: { lampRelay: false } });
    await tick(page, 1730);
    expect(await simState(page)).toMatchObject({ lampRelay: true, actualLamp: true, app: { lampRelay: false } });
    await tick(page, 1350);
    const final = await simState(page);
    expect(received(final, 'ack').map(packet => packet.text)).toEqual(['ACK:LAMP:1']);
    expect(final.trace.some(event => event.stage === 'gpio' && event.path.includes('pa2'))).toBe(true);
    await expect(readout(page, 'application', 'app-lamp')).toHaveText('On');
    await expect(page.locator('#mythic-stat-lamp')).toHaveText('Lit');
  });

  test('F02 opens the relay while the parallel manual contact keeps the lamp lit', async ({ page }) => {
    await preset(page, 'LAMP:1').click();
    await tick(page, 3100);
    await room(page, 'manual').click();
    await preset(page, 'LAMP:0').click();
    await tick(page, 3100);
    expect(await simState(page)).toMatchObject({ lampRelay: false, manualClosed: true, actualLamp: true, app: { lampRelay: false } });
    await expect(readout(page, 'twin', 'actual-lamp')).toHaveText('Illuminated');
    await expect(readout(page, 'application', 'app-lamp')).toHaveText('Off');
    await room(page, 'manual').click();
    await expect(page.locator('#mythic-stat-lamp')).toHaveText('Dark');
  });

  test('F03 de-energizes the plug on PLUG:0', async ({ page }) => {
    await preset(page, 'PLUG:1').click();
    await tick(page, 3100);
    expect((await simState(page)).plugPowered).toBe(true);
    await preset(page, 'PLUG:0').click();
    await tick(page, 3100);
    expect(await simState(page)).toMatchObject({ plugPowered: false, plugRelay: false, app: { plugRelay: false } });
    await expect(readout(page, 'twin', 'socket')).toHaveText('Off');
    expect(received(await simState(page), 'ack').map(packet => packet.text)).toEqual(['ACK:PLUG:1', 'ACK:PLUG:0']);
  });

  test('F04 stamps both door events on the phone at receipt time', async ({ page }) => {
    await room(page, 'door').click();
    await tick(page, 550);
    expect((await simState(page)).history).toEqual([]);
    await tick(page, 550);
    await room(page, 'door').click();
    await tick(page, 1100);
    const state = await simState(page);
    const packets = received(state, 'door');
    expect(packets.map(packet => packet.text)).toEqual(['DOOR:OPEN', 'DOOR:CLOSED']);
    expect(state.history.map(event => event.open)).toEqual([true, false]);
    expect(state.history.map(event => event.time)).toEqual(packets.map(packet => packet.receivedAt));
    expect(packets.every(packet => packet.receivedAt > packet.time)).toBe(true);
    await page.getByRole('tab', { name: 'Door history' }).click();
    const stamps = await page.evaluate(() => Sim.state.history.map(event => Sim.formatClock(event.time)).reverse());
    await expect(page.locator('#phone-log time')).toHaveText(stamps);
  });

  test('F05 alarms at 34 and clears at equality with the 30 °C limit', async ({ page }) => {
    expect((await simState(page)).temperature).toBe(26);
    await preset(page, 'LIMIT:30').click();
    await tick(page, 2400);
    await roomTemperature(page, 34);
    expect((await simState(page)).alarm).toBe(false);
    await tick(page, 2100);
    expect(await simState(page)).toMatchObject({ alarm: true, measuredTemperature: 34, app: { alarm: true, temperature: 34 } });
    await roomTemperature(page, 30);
    await tick(page, 2100);
    const final = await simState(page);
    expect(final).toMatchObject({ alarm: false, measuredTemperature: 30, app: { alarm: false, temperature: 30 } });
    expect(received(final, 'alarm').map(packet => packet.text)).toEqual(['ALARM:1', 'ALARM:0']);
    await expect(page.locator('#mythic-stat-alarm')).toContainText('Clear');
  });

  test('F06 emits and receives TEMP every virtual second', async ({ page }) => {
    await tick(page, 4700);
    const state = await simState(page);
    const packets = received(state, 'temperature');
    expect(packets).toHaveLength(4);
    expect(packets.every(packet => packet.text === 'TEMP:26.0')).toBe(true);
    expect(packets.slice(1).map((packet, i) => packet.time - packets[i].time)).toEqual([1000, 1000, 1000]);
    expect(state.samples.slice(1).map(sample => sample.time)).toEqual(packets.map(packet => packet.receivedAt));
    expect(await page.locator('#chart-trace').getAttribute('d')).toContain('L');
  });

  test('F07 renders the five conceptual STATUS fields without a wire message', async ({ page }) => {
    await room(page, 'door').click();
    await preset(page, 'STATUS?').click();
    await tick(page, 2400);
    const state = await simState(page);
    expect(state.status).toEqual({ lamp: false, plug: false, door: 'OPEN', temperature: 26, alarm: false });
    expect(received(state, 'status')).toEqual([expect.objectContaining({ wire: false, text: expect.stringMatching(/conceptual/i) })]);
    expect(received(state, 'ack')).toEqual([]);
    await expect(page.locator('#status-result span')).toHaveText(['Lamp relay Off', 'Plug relay Off', 'Door open', 'Temperature 26.0 °C', 'Alarm clear']);
    expect(state.history).toHaveLength(1);
  });

  test('F08 blocks offline commands and drops ACKs interrupted by disconnect', async ({ page }) => {
    await link(page).click();
    await preset(page, 'PLUG:1').click();
    await tick(page, 2500);
    expect(await simState(page)).toMatchObject({ connected: false, plugRelay: false, app: { plugRelay: false, lastAck: null } });
    expect((await simState(page)).outbound.at(-1).state).toBe('blocked');
    await link(page).click();
    await preset(page, 'LAMP:1').click();
    await tick(page, 1740);
    await link(page).click();
    await tick(page, 1200);
    const interrupted = await simState(page);
    expect(interrupted).toMatchObject({ lampRelay: true, app: { lampRelay: false, lastAck: null, fresh: false } });
    expect(received(interrupted, 'ack')).toEqual([]);
  });

  test('F09 keeps phone state stale until the new session receives STATUS', async ({ page }) => {
    await link(page).click();
    await room(page, 'door').click();
    await tick(page, 1100);
    await link(page).click();
    await tick(page, 1800);
    expect(await simState(page)).toMatchObject({ connected: true, doorOpen: true, app: { doorOpen: false, fresh: false } });
    await preset(page, 'STATUS?').click();
    await tick(page, 1700);
    expect((await simState(page)).app.fresh).toBe(false);
    await tick(page, 600);
    expect(await simState(page)).toMatchObject({ history: [], app: { doorOpen: true, fresh: true } });
  });

  test('F09 keeps the latest temperature and alarm when a STATUS overlaps telemetry', async ({ page }) => {
    await page.evaluate(() => { Sim.toggleConnection(); Sim.toggleConnection(); });
    await tick(page, 850);
    await page.evaluate(() => Sim.send('STATUS?'));
    await tick(page, 1050);
    await page.evaluate(() => Sim.setTemperature(34));
    await tick(page, 1000);
    const state = await simState(page);
    expect(received(state, 'alarm').map(packet => packet.text)).toEqual(['ALARM:1']);
    expect(received(state, 'status')).toHaveLength(1);
    expect(state).toMatchObject({
      alarm: true, measuredTemperature: 34, status: { alarm: true, temperature: 34 },
      app: { alarm: true, temperature: 34, fresh: true },
    });
  });

  test('F09 does not replay a door edge across link sessions before its TX', async ({ page }) => {
    await page.evaluate(() => { Sim.toggleConnection(); Sim.toggleDoor(); Sim.toggleConnection(); });
    await tick(page, 1200);
    const state = await simState(page);
    expect(state).toMatchObject({ doorOpen: true, history: [], app: { doorOpen: false, fresh: false } });
    expect(received(state, 'door')).toEqual([]);
  });

  test('F09 does not replay a delayed alarm when the link reconnects before TX', async ({ page }) => {
    await page.evaluate(() => { Sim.toggleConnection(); Sim.setTemperature(34); });
    await tick(page, 1160);
    expect((await simState(page)).alarm).toBe(true);
    await page.evaluate(() => Sim.toggleConnection());
    await tick(page, 650);
    expect(received(await simState(page), 'alarm')).toEqual([]);
    expect((await simState(page)).app.alarm).toBe(false);
  });

  test('F09 logs old door edges without undoing the newer STATUS door state', async ({ page }) => {
    await page.evaluate(() => Sim.send('STATUS?'));
    await tick(page, 1320);
    await page.evaluate(() => Sim.toggleDoor());
    await tick(page, 100);
    await page.evaluate(() => Sim.toggleDoor());
    await tick(page, 840);
    const openReceived = await simState(page);
    expect(openReceived.status.door).toBe('CLOSED');
    expect(openReceived.history.map(event => event.open)).toEqual([true]);
    expect(openReceived.app.doorOpen).toBe(false);
    await tick(page, 150);
    const final = await simState(page);
    expect(final.history.map(event => event.open)).toEqual([true, false]);
    expect(final.app.doorOpen).toBe(false);
  });

  test('F10 pauses, resumes, seeks and resets without orphaned simulation tasks', async ({ page }) => {
    await scenario(page, 'lamp').click();
    await playback(page, 'play').click();
    await tick(page, 800);
    await playback(page, 'pause').click();
    const paused = await simState(page);
    await tick(page, 2300);
    expect(await simState(page)).toEqual(paused);
    await playback(page, 'play').click();
    await tick(page, 8000);
    const finished = await simState(page);
    expect(finished.finished).toBe(true);
    expect(received(finished, 'ack').map(packet => packet.text)).toEqual(['ACK:LAMP:1']);
    await playback(page, 'previous').click();
    await playback(page, 'next').click();
    expect(await simState(page)).toEqual(finished);

    await playback(page, 'reset').click();
    await playback(page, 'play').click();
    await tick(page, 800);
    await playback(page, 'reset').click();
    await tick(page, 6000);
    expect(await simState(page)).toMatchObject({
      step: -1, clock: 0, lampRelay: false, inbound: [], outbound: [], app: { lastAck: null },
    });
  });

  test('F10 clears old cockpit trace and permits the same alarm on replay', async ({ page }) => {
    await scenario(page, 'full').click();
    await expect(page.locator('#mythic-events')).toContainText('Controller is off');
    await free(page);
    const raiseAlarm = async () => {
      await roomTemperature(page, 34);
      await tick(page, 1800);
      await expect(page.locator('#mythic-toast-stack')).toContainText('Temperature alert');
    };
    await raiseAlarm();
    await free(page);
    await expect(page.locator('#mythic-toast-stack')).not.toContainText('Temperature alert');
    await raiseAlarm();
  });

  test('F11 0.5× and 2× scale the clock with identical logical ordering', async ({ page }) => {
    const run = async speed => {
      await scenario(page, 'temperature').click();
      await playback(page, 'speed').selectOption(String(speed));
      const startClock = await page.evaluate(() => {
        Sim.play();
        return Sim.state.clock;
      });
      await expect(playback(page, 'speed')).toHaveValue(String(speed));
      await tick(page, 900);
      const clock = (await simState(page)).clock - startClock;
      expect(clock).toBeGreaterThan(840 * speed);
      expect(clock).toBeLessThan(1020 * speed);
      await tick(page, 8000 / speed);
      const state = await simState(page);
      expect(state.finished).toBe(true);
      return { clock: state.clock, trace: state.trace, packets: state.inbound, app: state.app };
    };
    expect(await run(0.5)).toEqual(await run(2));
  });

  test('F12 navigation during live playback yields the same trace and synchronized return view', async ({ page }) => {
    const baseline = await page.evaluate(() => {
      Sim.selectScenario('full');
      for (const _step of Sim.scenarios.find(scenario => scenario.id === 'full').steps) Sim.next();
      return Sim.state;
    });
    await scenario(page, 'full').click();
    await playback(page, 'speed').selectOption('2');
    await playback(page, 'play').click();
    await tick(page, 1400);
    await page.keyboard.press('Control+k');
    await paletteSearch(page).fill('Interactive room');
    await page.keyboard.press('Enter');
    await tick(page, 1400);
    await page.locator('.mast a[href="#protocol"]').first().click();
    await tick(page, 13000);
    const result = await simState(page);
    expect(result).toMatchObject({
      app: baseline.app, alarm: baseline.alarm, actualLamp: baseline.actualLamp, plugPowered: baseline.plugPowered,
      history: baseline.history, samples: baseline.samples, trace: baseline.trace, status: baseline.status,
    });
    await expect(readout(page, 'twin', 'actual-lamp')).toHaveText('Illuminated');
    await expect(readout(page, 'application', 'app-plug')).toHaveText('On');
    await expect(page.locator('#demo-live-title')).toContainText('final synchronized state');
  });

  test('Protocol lab rejects malformed and non-integer lines without an ACK', async ({ page }) => {
    const input = page.getByRole('textbox', { name: 'Custom ASCII command' });
    for (const command of ['WHAT?', 'LAMP:2', 'LIMIT:30.5']) {
      await input.fill(command);
      await input.press('Enter');
    }
    await tick(page, 4600);
    const state = await simState(page);
    expect(state.outbound.map(packet => [packet.text, packet.state])).toEqual([
      ['WHAT?', 'rejected'], ['LAMP:2', 'rejected'], ['LIMIT:30.5', 'rejected'],
    ]);
    expect(received(state, 'ack')).toEqual([]);
    expect(state.limit).toBe(30);
  });
});

for (const viewport of viewports) {
  test.describe(`Layout ${viewport.width}×${viewport.height}`, () => {
    const mobile = viewport.width < 600;
    test.use({ viewport: { width: viewport.width, height: viewport.height },
      isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1 });

    test('Screenshot evidence and offline responsive smoke', async ({ page }, testInfo) => {
      await start(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
      expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true);
      const demo = await page.locator('.mast-demo').boundingBox();
      expect(demo.x + demo.width).toBeLessThanOrEqual(viewport.width);
      const screenshot = testInfo.outputPath(`${viewport.name}-${viewport.width}x${viewport.height}.png`);
      await page.screenshot({ path: screenshot, animations: 'disabled' });
      await testInfo.attach(`${viewport.name} viewport`, { path: screenshot, contentType: 'image/png' });
    });

    if (mobile) {
      test('Touch controls reach the palette and state changes under reduced motion', async ({ page }) => {
        await start(page);
        await page.locator('#mobile-nav summary').tap();
        const mobileQuick = page.locator('#mobile-nav').getByRole('button', { name: /quick actions/i });
        await mobileQuick.tap();
        const search = paletteSearch(page);
        await expect(search).toBeFocused();
        await search.fill('Toggle manual wall switch');
        await paletteOptions(page).tap();
        await expect(page.getByRole('dialog', { name: 'Command palette' })).toBeHidden();
        await expect(readout(page, 'twin', 'actual-lamp')).toHaveText('Illuminated');
        const door = room(page, 'door');
        expect((await door.boundingBox()).height).toBeGreaterThanOrEqual(44);
        await door.tap();
        await tick(page, 1100);
        await expect(page.locator('#phone-log')).toContainText('Door opened');
      });
    }
  });
}
