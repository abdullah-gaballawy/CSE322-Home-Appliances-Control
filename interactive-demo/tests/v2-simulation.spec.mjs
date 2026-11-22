import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

const viewer = new URL("../index.html", import.meta.url).href;
const observations = new WeakMap();
const state = page => page.evaluate(() => Sim.state);
const tick = (page, duration) => page.clock.runFor(duration);
const control = (page, action) => page.locator(`[data-fault-action="${action}"]`);
const packets = (model, kind) => model.inbound.filter(record => record.kind === kind);
const receipts = (model, kind) => packets(model, kind).filter(record => record.state === "received");

async function runFault(page, id, option) {
  await page.locator(`[data-fault-case="${id}"]`).click();
  if (option) await page.locator("#" + option[0]).selectOption(option[1]);
  await control(page, "run").click();
}

test.beforeEach(async ({ page }) => {
  const observed = {errors:[], requests:[]};
  observations.set(page, observed);
  page.on("pageerror", error => observed.errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") observed.errors.push(message.text()); });
  page.on("request", request => { if (/^https?:/i.test(request.url())) observed.requests.push(request.url()); });
  const epoch = Date.UTC(2026, 10, 22, 6);
  await page.clock.install({time:epoch});
  await page.clock.pauseAt(epoch + 10000);
  await page.goto(viewer);
  await expect(page.locator("#professor")).toBeAttached();
  expect(await page.evaluate(() => navigator.onLine)).toBe(false);
});

test.afterEach(async ({ page }) => {
  const {errors, requests} = observations.get(page);
  expect(errors, "uncaught browser and console errors").toEqual([]);
  expect(requests, "external requests").toEqual([]);
});

test("F1 cuts in-flight Bluetooth before UART and drops the offline door event", async ({ page }) => {
  await runFault(page, "disconnect");
  await tick(page, 2950);
  const model = await state(page);
  expect(model).toMatchObject({connected:false, lampRelay:false, doorOpen:true,
    app:{doorOpen:false, fresh:false}, history:[], finished:true});
  expect(model.outbound[0].state).toBe("dropped");
  expect(receipts(model, "ack")).toEqual([]);
  expect(receipts(model, "door")).toEqual([]);
  await expect(page.locator("#fault-freshness")).toContainText("stale");
});

test("F2 drops a configured command after sending and before delivery or actuation", async ({ page }) => {
  await runFault(page, "drop-command", ["fault-command", "PLUG:1"]);
  await tick(page, 2500);
  const model = await state(page);
  expect(model.plugPowered).toBe(false);
  expect(model.app.plugRelay).toBe(false);
  expect(model.outbound[0]).toMatchObject({text:"PLUG:1", state:"dropped"});
  expect(model.outbound[0].lifecycle.map(entry => entry.state)).toEqual(["queued","sending","dropped"]);
  expect(receipts(model, "ack")).toEqual([]);
  await expect(page.locator("#fault-line")).toContainText("PLUG:1");
  await expect(page.locator("#fault-events")).toContainText(/drop/i);
});

test("F3 executes a command with no phone receipt until conceptual STATUS resync", async ({ page }) => {
  await runFault(page, "lost-ack");
  await tick(page, 3550);
  const lost = await state(page);
  expect(lost).toMatchObject({lampRelay:true, actualLamp:true, app:{lampRelay:false, lastAck:null, fresh:false}});
  expect(packets(lost, "ack")).toMatchObject([{text:"ACK:LAMP:1", state:"dropped"}]);
  await expect(page.locator("[data-fault-read=board-lamp]")).toHaveText(/^On$/i);
  await expect(page.locator("[data-fault-read=app-lamp]")).toHaveText(/Off/i);
  await expect(page.locator("#application [data-value=app-link]")).toContainText("stale");
  await control(page, "resync").click();
  expect((await state(page)).app.fresh).toBe(false);
  await tick(page, 2350);
  const recovered = await state(page);
  expect(recovered.app).toMatchObject({lampRelay:true, fresh:true, lastAck:null});
  expect(receipts(recovered, "status")).toMatchObject([{wire:false}]);
  expect(receipts(recovered, "ack")).toHaveLength(0);
});

test("F4 marks held samples stale and rejects an older late observation after pause", async ({ page }) => {
  await runFault(page, "delay-telemetry", ["fault-delay","2200"]);
  await tick(page, 1610);
  const stale = await state(page);
  expect(stale.measuredTemperature).toBe(33);
  expect(stale.app).toMatchObject({temperature:26, temperatureStale:true});
  await expect(page.locator("#phone-overview [data-temperature-stale]")).toBeVisible();
  await control(page, "pause").click();
  const paused = await state(page);
  await tick(page, 3200);
  expect(await state(page)).toEqual(paused);
  await control(page, "pause").click();
  await tick(page, 4500);
  const final = await state(page);
  expect(final.app).toMatchObject({temperature:36, temperatureStale:false});
  expect(final.trace.some(event => event.stage === "telemetry-superseded")).toBe(true);
  expect(final.samples.some(sample => sample.value === 33)).toBe(false);
  await expect(page.locator("#phone-overview [data-temperature-stale]")).toBeHidden();
});

test("F5 reconnects stale, requests five conceptual fields, and preserves receipt-only history", async ({ page }) => {
  await runFault(page, "reconnect");
  await tick(page, 1630);
  expect(await state(page)).toMatchObject({connected:true, doorOpen:true,
    history:[], app:{doorOpen:false, fresh:false}});
  await tick(page, 3100);
  const model = await state(page);
  expect(model.app).toMatchObject({doorOpen:true, fresh:true});
  expect(model.history).toEqual([]);
  expect(Object.keys(model.status)).toEqual(["lamp","plug","door","temperature","alarm"]);
  expect(receipts(model, "status")).toMatchObject([{wire:false}]);
});

test("F6 injects one duplicate delivery of an idempotent command", async ({ page }) => {
  await runFault(page, "duplicate");
  await tick(page, 5850);
  const model = await state(page);
  expect(model).toMatchObject({lampRelay:true, actualLamp:true, app:{lampRelay:true}});
  expect(model.trace.filter(event => event.kind === "command" && event.stage === "app")).toHaveLength(1);
  expect(model.trace.filter(event => event.stage === "duplicate-delivered")).toHaveLength(1);
  expect(model.outbound.filter(record => record.duplicate)).toHaveLength(1);
  expect(receipts(model, "ack").map(record => record.text)).toEqual(["ACK:LAMP:1","ACK:LAMP:1"]);
});

test("F7 compares raw switch bounce with a stable-time filter and phone timestamps", async ({ page }) => {
  for (const [window, count] of [["45",1], ["0",5]]) {
    await runFault(page, "bounce", ["fault-debounce",window]);
    await tick(page, 2250);
    const model = await state(page);
    expect(model.doorOpen).toBe(true);
    expect(model.app.doorOpen).toBe(true);
    expect(model.fault.contact.edges).toHaveLength(5);
    expect(model.fault.contact.accepted).toHaveLength(count);
    expect(model.history.map(event => event.time)).toEqual(receipts(model, "door").map(record => record.receivedAt));
    expect(model.history).toHaveLength(count);
    await expect(page.locator("#fault-wave")).toBeVisible();
  }
});

test("Fault replay is deterministic and reset has no outstanding transport or stale readout", async ({ page }) => {
  await page.evaluate(() => Sim.faults.select("delay-telemetry", {delayMs:3600}));
  await page.evaluate(() => Sim.seekStep(2));
  const first = await state(page);
  expect(first.finished).toBe(true);
  await page.evaluate(() => Sim.faults.select("delay-telemetry", {delayMs:3600}));
  await page.evaluate(() => Sim.seekStep(2));
  expect(await state(page)).toEqual(first);
  await page.evaluate(() => { Sim.faults.select("delay-telemetry", {delayMs:3600}); Sim.play(); });
  await tick(page, 1350);
  expect((await state(page)).fault.heldTelemetry).toHaveLength(1);
  await page.evaluate(() => Sim.free());
  await tick(page, 5000);
  const reset = await state(page);
  expect(reset).toMatchObject({scenario:null, fault:{heldTelemetry:[],armed:[],contact:null}, app:{temperatureStale:false,temperature:26}});
  expect(reset.inbound.some(record => record.delayMs)).toBe(false);
});

test("Professor mode rehearses all six requirements and rewinds against the same trace", async ({ page }) => {
  await page.locator("#professor-play").click();
  expect(await state(page)).toMatchObject({scenario:"professor", step:0, initialized:false, connected:false});
  await tick(page, 4650);
  expect(await state(page)).toMatchObject({initialized:true,connected:true,app:{fresh:true}});
  await page.locator("#professor-play").click();
  const paused = await state(page);
  await tick(page, 2900);
  expect(await state(page)).toEqual(paused);
  await page.locator("#professor-next").click();
  await expect(page.locator("#professor-scene-title")).toContainText("one lamp");
  expect(await state(page)).toMatchObject({step:1, clock:32000,paused:true});
  await page.locator("#professor-play").click();
  await tick(page, 19300);
  expect(await state(page)).toMatchObject({lampRelay:false,manualClosed:true,actualLamp:true});
  await page.evaluate(() => Sim.seekStep(7));
  const full = await state(page);
  expect(full).toMatchObject({step:7,finished:true,clock:300000, measuredTemperature:30, alarm:false, app:{alarm:false}});
  expect(full.history.map(entry => entry.open)).toEqual([true,false,true,false]);
  expect(full.trace.length).toBeGreaterThan(1000);
  const notes = full.trace.map(event => event.text).join("\n");
  for (const content of ["LAMP:1","LAMP:0","PLUG:1","PLUG:0","DOOR:OPEN","DOOR:CLOSED","TEMP:27.5","LIMIT:30","ALARM:1","ALARM:0","STATUS?"]) {
    expect(notes).toContain(content);
  }
  await expect(page.locator("#professor-summary")).toContainText("Physical validation pending");
  await page.locator("#professor-previous").click();
  await expect(page.locator("#professor-stage")).toHaveAttribute("data-scene","6");
  await page.evaluate(() => Sim.seekStep(7));
  expect(await state(page)).toEqual(full);
});

test("Professor focus shortcuts, fullscreen and simulation-only trace export work offline", async ({ page }) => {
  await page.locator("#professor-stage").focus();
  await page.keyboard.press("Space");
  expect((await state(page)).playing).toBe(true);
  await page.keyboard.press("Space");
  expect((await state(page)).paused).toBe(true);
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("#professor-stage")).toHaveAttribute("data-scene","1");
  await page.keyboard.press("Home");
  await expect(page.locator("#professor-stage")).toHaveAttribute("data-scene","0");
  await page.locator("#professor-fullscreen").click();
  await expect(page.locator("#professor-fullscreen")).toHaveAttribute("aria-pressed","true");
  await page.locator("#professor-fullscreen").click();
  await expect(page.locator("#professor-fullscreen")).toHaveAttribute("aria-pressed","false");
  const pending = page.waitForEvent("download");
  await page.locator("#professor-export").click();
  const download = await pending;
  const trace = JSON.parse(await readFile(await download.path(), "utf-8"));
  expect(download.suggestedFilename()).toBe("CSE322_professor_simulation_trace.json");
  expect(trace).toMatchObject({simulationOnly:true,scenario:"professor",sceneIndex:0});
  expect(trace.scenes.map(scene => scene.durationMs).reduce((sum, duration) => sum+duration,0)).toBe(300000);
});

test("Leaving a presentation cancels its future scripted actions", async ({ page }) => {
  await page.locator('[data-pro-scene="1"]').click();
  await page.locator("#professor-play").click();
  await tick(page, 3600);
  expect((await state(page)).lampRelay).toBe(true);
  await page.evaluate(() => Sim.toggleDoor());
  await tick(page, 32000);
  const model = await state(page);
  expect(model).toMatchObject({scenario:null,doorOpen:true,lampRelay:true,manualClosed:false});
  expect(model.trace.some(event => event.text.includes("Manual switch closed"))).toBe(false);
});

test("Full viewer has unique targets and no document overflow at the four reference sizes", async ({ page }) => {
  for (const [width, height] of [[1440,900],[1366,768],[390,844],[360,740]]) {
    await page.setViewportSize({width,height});
    const layout = await page.evaluate(() => {
      const ids = [...document.querySelectorAll("[id]")].map(element => element.id);
      const missing = [...document.querySelectorAll("a[href^='#']")].map(link => link.hash.slice(1))
        .filter(id => id && !document.getElementById(id));
      return {width:document.documentElement.scrollWidth, duplicates:ids.length - new Set(ids).size, missing};
    });
    expect(layout, `Viewport ${width}×${height}`).toEqual({width, duplicates:0, missing:[]});
  }
});
