import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";

const [candidate, baseline, output, mode] = process.argv.slice(2);
if (!candidate || !baseline || !output || (mode && !["--visual-only","--performance-only"].includes(mode))) {
  throw new Error("Usage: node scripts/capture-v2.mjs <v2 HTML> <P0 HTML> <output directory> [--visual-only|--performance-only]");
}

const views = [
  {id:"desktop", width:1440, height:900},
  {id:"laptop", width:1366, height:768},
  {id:"mobile", width:390, height:844, touch:true},
  {id:"small-mobile", width:360, height:740, touch:true},
];
const url = file => pathToFileURL(path.resolve(file)).href;
const checksum = async file => createHash("sha256").update(await readFile(file)).digest("hex");
const defaults = {channel:process.env.MYTHIC_BROWSER_CHANNEL || undefined, headless:true};
const webglFlags = ["--use-angle=swiftshader","--enable-unsafe-swiftshader"];
await mkdir(output, {recursive:true});
const browser = await chromium.launch({...defaults, args:webglFlags});
let nativeBrowser;
const report = {
  browser:browser.version(), channel:defaults.channel ?? "Playwright Chromium",
  flags:{headlessWebGL:webglFlags, commandCenter:[]},
  system:{os:os.type(),release:os.release(),cpu:os.cpus()[0]?.model, logicalCores:os.cpus().length},
  hashes:{candidate:await checksum(candidate),baseline:await checksum(baseline)},
  visuals:{}, performance:{},
};

async function withPage(view, worker, instance = browser) {
  const context = await instance.newContext({
    viewport:{width:view.width, height:view.height}, offline:true, hasTouch:Boolean(view.touch),
    isMobile:Boolean(view.touch), deviceScaleFactor:1, reducedMotion:"no-preference"
  });
  const page = await context.newPage();
  const observations = {errors:[], requests:[]};
  page.on("pageerror", error => observations.errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") observations.errors.push(message.text()); });
  page.on("request", request => { if (/^https?:/i.test(request.url())) observations.requests.push(request.url()); });
  try {
    const result = await worker(page,context);
    if (observations.errors.length || observations.requests.length) {
      throw new Error(JSON.stringify(observations));
    }
    return {...result, ...observations};
  } finally {
    await context.close();
  }
}

async function align(page, selector) {
  await page.locator(selector).first().evaluate(element => {
    const mast = document.querySelector(".mast").getBoundingClientRect().height;
    scrollTo({top:scrollY + element.getBoundingClientRect().top - mast - 12, behavior:"instant"});
  });
}

async function capture(view) {
  return withPage(view, async page => {
    const epoch = Date.UTC(2026,10,22,6);
    await page.clock.install({time:epoch});
    await page.clock.pauseAt(epoch + 10000);
    await page.goto(url(candidate));
    await page.evaluate(() => { Sim.free(); Sim.pause(); });
    const sizes = {};
    async function frame(name, selector) {
      if (selector) await align(page,selector);
      await page.clock.runFor(160);
      const width = await page.evaluate(() => document.documentElement.scrollWidth);
      if (width !== view.width) throw new Error(view.id + " / " + name + " overflows at width " + width);
      await page.screenshot({path:path.join(output,view.id+"-"+name+".jpg"),type:"jpeg",quality:88,animations:"disabled"});
      sizes[name] = {viewport:[view.width,view.height],documentWidth:width};
    }
    await frame("hero");
    await page.evaluate(() => { Sim.selectScenario("full"); Sim.seekStep(7); });
    await frame("command-center",".mythic-status-line");
    await align(page,"#phoenix-room");
    await page.evaluate(() => PhoenixRoom.selectMode("3d"));
    await page.clock.runFor(450);
    const room = await page.evaluate(() => ({
      mode:PhoenixRoom.mode, ...PhoenixRoom.diagnostics
    }));
    if (room.mode !== "3d" || room.draws < 1) throw new Error("WebGL view failed in " + view.id);
    await frame("3d-room","#phoenix-room");
    await page.evaluate(() => {
      PhoenixRoom.selectMode("2d");
      Sim.selectScenario("lamp");
      for (let step = 0; step < 5; step++) Sim.stepEvent();
    });
    await frame("firmware-xray","#firmware-xray");
    await page.locator("[data-fault-case=lost-ack]").click();
    await page.evaluate(() => { Sim.faults.select("lost-ack"); Sim.seekStep(1); });
    await frame("failure-lab","#failure-lab");
    await page.evaluate(() => {
      Sim.selectScenario("professor");
      Sim.cueStep(1);
      for (let step = 0; step < 40 && !Sim.state.app.lampRelay; step++) Sim.stepEvent();
    });
    await frame("professor","#professor");
    return {sizes,room};
  });
}

const heapMiB = async cdp => Number(((await cdp.send("Runtime.getHeapUsage")).usedSize / 1048576).toFixed(2));

async function frameSample(page) {
  return page.evaluate(() => new Promise(resolve => {
    let start, prior;
    const intervals = [];
    function frame(now) {
      if (prior === undefined) start = now;
      else intervals.push(now-prior);
      prior = now;
      if (now-start < 2000) return requestAnimationFrame(frame);
      const sorted = [...intervals].sort((a,b) => a-b);
      resolve({frames:intervals.length,fps:Number((intervals.length * 1000/(now-start)).toFixed(2)),
        p95Ms:Number(sorted[Math.floor(sorted.length * .95)].toFixed(2)), maximumMs:Number(sorted.at(-1).toFixed(2))});
    }
    requestAnimationFrame(frame);
  }));
}

async function samples(page, cdp) {
  const initialHeapMiB = await heapMiB(cdp);
  const windows = [];
  for (let sample = 0; sample < 3; sample++) {
    windows.push({...await frameSample(page), heapMiB:await heapMiB(cdp)});
  }
  return { initialHeapMiB, windows, meanFps:Number((windows.reduce((sum,item) => sum+item.fps,0) / windows.length).toFixed(2)),
    maximumFrameMs:Math.max(...windows.map(item => item.maximumMs)), peakSampledHeapMiB:Math.max(initialHeapMiB,...windows.map(item => item.heapMiB)) };
}

async function benchmarkMain(file, view, instance) {
  return withPage(view, async (page, context) => {
    await page.goto(url(file));
    await align(page,".mythic-status-line");
    const cdp = await context.newCDPSession(page);
    await page.evaluate(() => { Sim.selectScenario("full"); Sim.play(); });
    return samples(page,cdp);
  }, instance);
}

async function benchmarkRoom(view) {
  return withPage(view, async (page,context) => {
    await page.goto(url(candidate));
    await align(page,"#phoenix-room");
    const cdp = await context.newCDPSession(page);
    const init = await page.evaluate(() => new Promise((resolve,reject) => {
      const start = performance.now();
      if (!PhoenixRoom.selectMode("3d")) return reject(new Error("WebGL unavailable"));
      function frame() {
        if (PhoenixRoom.diagnostics.draws > 0) {
          const gl = document.getElementById("phoenix-room-canvas").getContext("webgl");
          const debug = gl.getExtension("WEBGL_debug_renderer_info");
          resolve({...PhoenixRoom.diagnostics,firstFrameMs:performance.now()-start,
            renderer:debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)});
        }
        else if (performance.now()-start > 4000) reject(new Error("3D did not render a first frame"));
        else requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
    }));
    await page.evaluate(() => {
      const left = document.querySelector("[data-room-camera=left]");
      const right = document.querySelector("[data-room-camera=right]");
      let tick = 0;
      window.stopEvidenceOrbit = (() => {
        const id = setInterval(() => (++tick % 40 < 20 ? left : right).click(),25);
        return () => clearInterval(id);
      })();
    });
    const orbit = await samples(page,cdp);
    await page.evaluate(() => { window.stopEvidenceOrbit(); Sim.pause(); });
    await page.waitForFunction(() => !PhoenixRoom.diagnostics.framesPending);
    const idleStart = await page.evaluate(() => PhoenixRoom.diagnostics.draws);
    await page.waitForTimeout(1000);
    const idleDraws = (await page.evaluate(() => PhoenixRoom.diagnostics.draws)) - idleStart;
    await page.evaluate(() => scrollTo({top:0,behavior:"instant"}));
    await page.waitForTimeout(350);
    const offscreenStart = await page.evaluate(() => PhoenixRoom.diagnostics.draws);
    await page.evaluate(() => Sim.toggleManual());
    await page.waitForTimeout(500);
    const offscreenDraws = (await page.evaluate(() => PhoenixRoom.diagnostics.draws)) - offscreenStart;
    const teardown = await page.evaluate(() => {
      for (let i=0; i<4; i++) { PhoenixRoom.selectMode("2d"); PhoenixRoom.selectMode("3d"); }
      PhoenixRoom.selectMode("2d");
      return PhoenixRoom.diagnostics;
    });
    return {init,orbit,idleDraws,offscreenDraws,teardown};
  });
}

async function benchmarkReplay(instance) {
  return withPage(views[0], async (page, context) => {
    await page.goto(url(candidate));
    await page.evaluate(() => { Sim.free(); Sim.pause(); });
    const cdp = await context.newCDPSession(page);
    const snapshots = [];
    for (const count of [0,4,8]) {
      if (count) await page.evaluate(() => {
        for (let cycle = 0; cycle < 4; cycle++) {
          Sim.selectScenario("professor");
          Sim.seekStep(7);
          Sim.free();
          Sim.pause();
        }
      });
      await cdp.send("HeapProfiler.collectGarbage");
      const reset = await page.evaluate(() => ({
        clock:Sim.state.clock, trace:Sim.state.trace.length, pending:Sim.state.busy
      }));
      snapshots.push({count, heapMiB:await heapMiB(cdp), reset});
    }
    return snapshots;
  }, instance);
}

try {
  if (mode !== "--performance-only") {
    for (const view of views) {
      report.visuals[view.id] = await capture(view);
      console.log("Captured six offline screens at " + view.width + "×" + view.height);
    }
  }
  if (mode !== "--visual-only") {
    nativeBrowser = await chromium.launch(defaults);
    for (const view of [views[0],views[2]]) {
      report.performance[view.id] = {
        baseline:await benchmarkMain(baseline,view,nativeBrowser),
        candidate:await benchmarkMain(candidate,view,nativeBrowser),
        room:await benchmarkRoom(view),
      };
      console.log("Sampled P0, V2 and WebGL frame timing at " + view.width + "×" + view.height);
    }
    report.replayReset = await benchmarkReplay(nativeBrowser);
  }
  const suffix = mode === "--visual-only" ? "visuals" : mode === "--performance-only" ? "performance" : "capture";
  await writeFile(path.join(output,suffix+".json"),JSON.stringify(report,null,2)+"\n");
} finally {
  await nativeBrowser?.close();
  await browser.close();
}
