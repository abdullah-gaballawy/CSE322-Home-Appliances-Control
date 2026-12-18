import {chromium} from "@playwright/test";
import {mkdir, readFile, writeFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import os from "node:os";
import path from "node:path";
import {pathToFileURL} from "node:url";

const [source, output, mode] = process.argv.slice(2);
if (!source || !output) {
  throw new Error("Usage: node scripts/capture-evidence.mjs PATH_TO_HTML OUTPUT_DIRECTORY [--performance-only]");
}
const browser = await chromium.launch({
  headless: true,
  channel: process.env.MYTHIC_BROWSER_CHANNEL || undefined,
});
const p = (width, height, mobile = false) => ({
  viewport: {width, height},
  deviceScaleFactor: 1,
  isMobile: mobile,
  hasTouch: mobile,
  offline: true,
});
const viewports = [
  {id:"desktop", ...p(1440, 900), evidence:true},
  {id:"laptop", ...p(1366, 768)},
  {id:"mobile", ...p(390, 844, true), evidence:true},
  {id:"smallMobile", ...p(360, 740, true)},
];
const fileUrl = pathToFileURL(path.resolve(source)).href;
const evidence = {
  source: path.basename(source),
  sourceSha256: createHash("sha256").update(await readFile(source)).digest("hex"),
  browser: browser.version(),
  browserChannel: process.env.MYTHIC_BROWSER_CHANNEL || "Playwright Chromium",
  machine: {os:os.type(), release:os.release(), cpu:os.cpus()[0].model, logicalCores:os.cpus().length},
  layouts: {},
  performance: {},
};
await mkdir(output, {recursive:true});

async function alignBelowMast(page, selector) {
  await page.evaluate(selector => {
    const target = document.querySelector(selector);
    const margin = Math.max(85, document.querySelector(".mast").getBoundingClientRect().height + 11);
    scrollTo({top:scrollY + target.getBoundingClientRect().top - margin,behavior:"instant"});
  }, selector);
}

async function captureLayout({id, evidence: capture, ...options}) {
  const context = await browser.newContext({...options, reducedMotion:"reduce"});
  const page = await context.newPage();
  const errors = [], externalRequests = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", request => {
    if (/^https?:/i.test(request.url())) externalRequests.push(request.url());
  });
  await page.goto(fileUrl, {waitUntil:"domcontentloaded",timeout:60000});
  await page.evaluate(() => {Sim.free(); Sim.pause();});
  if (capture) {
    await page.screenshot({path:path.join(output,id+"-landing.png"), animations:"disabled"});
  }
  await alignBelowMast(page, ".mythic-status-line");
  if (capture) {
    await page.screenshot({path:path.join(output,id+"-command-center.png"), animations:"disabled"});
    await alignBelowMast(page, "#application .phone-frame");
    await page.screenshot({path:path.join(output,id+"-mobile-dashboard.png"), animations:"disabled"});
  }
  const report = await page.evaluate(() => {
    const stage = document.querySelector(".mythic-stage").getBoundingClientRect();
    const nodes = [...document.querySelectorAll(".mythic-stage .mythic-node")].map(el => ({key:el.dataset.mythicNode, box:el.getBoundingClientRect()}));
    const clipped = nodes.filter(({box}) => box.left < stage.left || box.right > stage.right || box.top < stage.top || box.bottom > stage.bottom).map(node=>node.key);
    const overlapping = nodes.flatMap((a, index) => nodes.slice(index+1).flatMap(b => {
      const w = Math.min(a.box.right,b.box.right) - Math.max(a.box.left,b.box.left);
      const h = Math.min(a.box.bottom,b.box.bottom) - Math.max(a.box.top,b.box.top);
      return w > 1 && h > 1 ? [{targets:[a.key,b.key],pixels:[Math.round(w),Math.round(h)]}] : [];
    }));
    const targets = Object.fromEntries([".mythic-action", ".mythic-node", ".phone-tabs button", ".mast-demo", "#mobile-nav summary", ".room-hotspot"].map(selector => [
      selector, [...document.querySelectorAll(selector)].map(el=>Math.round(el.getBoundingClientRect().height)).filter(height=>height>0).sort((a,b)=>a-b),
    ]));
    const animations = Object.fromEntries([".mythic-sweep", ".mythic-pulse", ".mythic-circuit-svg path.live", ".hero-packets"].map(selector => {
      const style = getComputedStyle(document.querySelector(selector));
      return [selector, {name:style.animationName,duration:style.animationDuration,iterations:style.animationIterationCount}];
    }));
    const demoBox = document.querySelector(".mast-demo").getBoundingClientRect();
    return {
      effectiveViewport:[innerWidth,innerHeight], expectedViewport:[screen.width,screen.height],
      clientWidth:document.documentElement.clientWidth,pageWidth:document.documentElement.scrollWidth,
      mastDemoOverflowPixels:Math.max(0,Math.round(demoBox.right-document.documentElement.clientWidth)),
      clipped, overlapping, targets, animations,
    };
  });
  if (options.hasTouch) {
    await page.locator('[data-mythic-node="door"]').tap();
    report.touchDoorOperational = await page.evaluate(() => Sim.state.doorOpen);
    await page.locator("#mobile-nav summary").tap();
    report.menuOpenWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    const paletteButton = page.getByRole("button", {name:/quick actions/i}).or(page.getByRole("link", {name:/quick actions/i})).filter({visible:true});
    report.touchPaletteButton = Boolean(await paletteButton.count());
    if (report.touchPaletteButton) {
      await paletteButton.first().tap();
      report.touchPaletteOperational = await page.locator("#mythic-palette").evaluate(dialog => dialog.open);
    }
  } else {
    await page.goto(fileUrl, {waitUntil:"domcontentloaded",timeout:60000});
    await page.keyboard.press("Tab");
    report.skipLinkFocused = await page.evaluate(() => document.activeElement.matches(".skip") && getComputedStyle(document.activeElement).outlineStyle !== "none");
    await page.keyboard.press("Control+k");
    report.paletteKeyboard = await page.evaluate(() => {
      const search = document.querySelector("#mythic-search");
      return { opened:document.querySelector("#mythic-palette").open, focused:search===document.activeElement,
        visibleOutline:getComputedStyle(search).outlineStyle !== "none", activeDescendant:search.getAttribute("aria-activedescendant") };
    });
    await page.keyboard.press("Escape");
    const tourStart = page.getByRole("button", {name:"Explore with a guide"});
    await tourStart.focus();
    await page.keyboard.press("Enter");
    report.tourKeyboard = await page.evaluate(() => ({
      started:document.querySelector("#mythic-tour").dataset.open === "true",
      focusedControl:document.activeElement.closest("#mythic-tour")?.id ?? null,
    }));
    await page.keyboard.press("Escape");
    report.tourKeyboard.escapeCloses = await page.locator("#mythic-tour").getAttribute("data-open") === "false";
    report.tourKeyboard.restoredFocus = await tourStart.evaluate(el => el === document.activeElement);
  }
  Object.assign(report,{errors,externalRequests});
  evidence.layouts[id] = report;
  await context.close();
}

async function samplePerformance({id, evidence: _capture, ...options}) {
  const context = await browser.newContext({...options,reducedMotion:"no-preference"});
  const page = await context.newPage();
  await page.goto(fileUrl, {waitUntil:"domcontentloaded",timeout:60000});
  await alignBelowMast(page, ".mythic-status-line");
  const cdp = await context.newCDPSession(page);
  const sample = async () => {
    const heap = await cdp.send("Runtime.getHeapUsage");
    const dom = await cdp.send("Memory.getDOMCounters");
    return {heapMiB:Number((heap.usedSize / (1024*1024)).toFixed(2)),domNodes:dom.nodes};
  };
  const before = await sample();
  await page.evaluate(() => {Sim.selectScenario("full"); Sim.play();});
  const records = [];
  for (let index=0; index<3; index++) {
    const frames = await page.evaluate(() => new Promise(resolve=>{
      const deltas = [];
      const sampleFrame = now => {
        if (previous === undefined) { start = now; previous = now; }
        else { deltas.push(now - previous); previous = now; }
        if (now-start < 2000) {
          requestAnimationFrame(sampleFrame);
          return;
        }
        const sorted = deltas.slice().sort((a,b) => a-b);
        resolve({
          samples:deltas.length,
          fps:Number((1000*deltas.length/(now-start)).toFixed(2)),
          p95FrameMs:Number(sorted[Math.floor(sorted.length*.95)].toFixed(2)),
          longestFrameMs:Number(sorted.at(-1).toFixed(2)),
          scenarioClock:Math.round(Sim.state.clock),
        });
      };
      let start, previous;
      requestAnimationFrame(sampleFrame);
    }));
    records.push({...frames,...await sample()});
  }
  evidence.performance[id] = {
    sampleDescription:"Three consecutive 2 s requestAnimationFrame samples after starting the full scenario, focused headless browser, default motion, no CPU throttling. Heap is used V8 heap from CDP (not process memory). Touch shape is desktop emulation, not a physical phone.",
    before, records,
    meanFps:Number((records.reduce((sum, item)=>sum+item.fps,0)/records.length).toFixed(2)),
  };
  await context.close();
}

try {
  if (mode !== "--performance-only") {
    for (const viewport of viewports) {
      console.error("Layout: "+viewport.id);
      await captureLayout(viewport);
    }
  }
  for (const viewport of viewports.filter(item=>item.evidence)) {
    console.error("Performance: "+viewport.id);
    await samplePerformance(viewport);
  }
  await writeFile(path.join(output,"visual-performance.json"), JSON.stringify(evidence,null,2)+"\n");
  console.log(JSON.stringify(evidence,null,2));
} finally {
  await browser.close();
}
