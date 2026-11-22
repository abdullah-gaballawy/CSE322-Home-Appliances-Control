(() => {
  const stage = document.getElementById("professor-stage");
  const sim = window.Sim;
  if (!stage || !sim?.registerScenario) return;

  const id = "professor";
  const scenes = [
    {
      chapter: "Startup", title: "Bring the controller online.", duration: 32000, focus: "firmware",
      copy: "Initialize the TM4C123, establish the simulated HC-05 link, and request the board’s current state.",
      note: "Point out that the phone talks to HC-05, which bridges to UART1 at 9600 baud. STATUS? requests five fields. The course leaves the reply encoding open.",
      path: ["app","bt","uart","firmware"],
      run(a) {
        a.boot();
        a.schedule(1150, () => a.setConnection(true));
        a.schedule(2100, () => a.send("STATUS?"));
      }
    },
    {
      chapter: "Lamp and wall switch", title: "Two paths can light one lamp.", duration: 43000, focus: "lamp",
      copy: "Send LAMP:1, close the manual switch, then send LAMP:0. The lamp stays lit until the manual contact opens.",
      note: "Compare PA2 with the actual light. The recorded ACK changes the phone’s relay readout. The simulated lamp follows the OR of both parallel contacts.",
      path: ["app","bt","uart","firmware","pa2","lampRelay","lamp","manual"],
      run(a) {
        a.send("LAMP:1");
        a.schedule(9000, a.toggleManual);
        a.schedule(16000, () => a.send("LAMP:0"));
        a.schedule(30000, a.toggleManual);
      }
    },
    {
      chapter: "Plug control", title: "The socket follows PA3.", duration: 34000, focus: "plug",
      copy: "Send PLUG:1 and PLUG:0. The simulated socket loses power when its single relay opens.",
      note: "Pause while the relay is energized to show the difference from the lamp’s wall-switch path. This presentation shows contact logic at a conceptual level.",
      path: ["app","bt","uart","firmware","pa3","plugRelay","plug"],
      run(a) {
        a.send("PLUG:1");
        a.schedule(16000, () => a.send("PLUG:0"));
      }
    },
    {
      chapter: "Door sensing", title: "A door movement becomes a message.", duration: 32000, focus: "door",
      copy: "Open the door. The magnetic switch changes PA4, and the firmware sends DOOR:OPEN through UART1 and HC-05.",
      note: "The simulated pin is an input. The phone cannot sense the door directly. Its door status changes when it receives the serial line.",
      path: ["door","pa4","firmware","uart","bt","app"],
      run(a) { a.toggleDoor(); }
    },
    {
      chapter: "Temperature sampling", title: "Sample the room once a second.", duration: 32000, focus: "lm35",
      copy: "Move the room to 27.5 °C. The LM35’s nominal voltage goes into PE3 / AIN0 and the next sample reaches the phone.",
      note: "At 27.5 °C, describe the nominal 275 mV output and the conceptual ADC conversion. Compare the simulator’s one-second cadence with the intentionally slowed packet animation.",
      path: ["lm35","pe3","firmware","uart","bt","app"],
      run(a) { a.setTemperature(27.5); }
    },
    {
      chapter: "Threshold and alarm", title: "Above means strictly above.", duration: 44000, focus: "lm35",
      copy: "Send LIMIT:30. Heat the room to 34 °C, then return to exactly 30 °C. At equality the alarm clears.",
      note: "Point to ALARM:1 when the last sample exceeds the limit and ALARM:0 when it reaches equality. The threshold is set by a whole-number ASCII command.",
      path: ["app","bt","uart","firmware","pe3","lm35"],
      run(a) {
        a.send("LIMIT:30");
        a.schedule(6500, () => a.setTemperature(34));
        a.schedule(23000, () => a.setTemperature(30));
      }
    },
    {
      chapter: "Phone event history", title: "The phone supplies the time.", duration: 40000, focus: "app",
      copy: "Close, reopen and close the door again. Each received edge adds a timestamp from the simulated phone clock.",
      note: "Open the Phone event log to compare message receipts with the stored entries. STATUS? can refresh the current door state without creating a log entry.",
      path: ["door","pa4","firmware","uart","bt","app"],
      run(a) {
        a.toggleDoor();
        a.schedule(8500, a.toggleDoor);
        a.schedule(16000, a.toggleDoor);
      }
    },
    {
      chapter: "Engineering handoff", title: "Review the simulation evidence.", duration: 43000, focus: "firmware",
      copy: "Request a final status snapshot. Review the covered course behaviors and the checks remaining for the physical prototype.",
      note: "Export the simulated trace if a reviewer wants the exact sequence. Discuss the hardware that still needs acquisition and bench testing.",
      path: ["app","bt","uart","firmware"],
      run(a) { a.send("STATUS?"); }
    }
  ];
  sim.registerScenario({
    id, title: "Professor presentation", description: "Five-minute simulation across all six course requirements.",
    traceCapacity: 1800, coldStart: true,
    steps: scenes.map(scene => ({ title:scene.chapter, description:scene.copy, path:scene.path,
      duration:scene.duration, run:scene.run }))
  });

  const el = name => stage.querySelector("#professor-" + name);
  const visual = el("visual");
  const progress = el("progress");
  const screen = el("fullscreen");
  const play = el("play");
  const total = scenes.reduce((sum, scene) => sum + scene.duration, 0);
  const stateValues = Array.from(visual.querySelectorAll("[data-pro-value]"));
  const devices = Array.from(visual.querySelectorAll("[data-pro-device]"));
  const sceneButtons = [];
  let activeIndex;
  let extended = false;

  function format(time) {
    const seconds = Math.floor(time / 1000);
    return String(Math.floor(seconds / 60)).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0");
  }

  function text(node, value) {
    if (node.textContent !== value) node.textContent = value;
  }

  function signal(element, key, value) {
    const serialized = String(value);
    if (element.dataset[key] !== serialized) element.dataset[key] = serialized;
  }

  function cue(index) {
    const wasPlaying = sim.state.scenario === id && sim.state.playing;
    if (sim.state.scenario !== id) sim.selectScenario(id);
    sim.cueStep(Math.max(0, Math.min(index, scenes.length - 1)));
    if (wasPlaying) sim.play();
  }

  for (const [index, scene] of scenes.entries()) {
    const row = document.createElement("li");
    const button = document.createElement("button");
    const number = document.createElement("span");
    button.type = "button";
    button.dataset.proScene = String(index);
    number.textContent = String(index + 1).padStart(2, "0");
    button.append(number, document.createTextNode(scene.chapter));
    button.addEventListener("click", () => cue(index));
    row.append(button);
    el("scenes").append(row);
    sceneButtons.push(button);
  }

  function showScene(index) {
    if (index === activeIndex) return;
    activeIndex = index;
    const current = scenes[Math.max(index, 0)];
    const next = scenes[index + 1] ?? scenes[0];
    text(el("scene-label"), String(Math.max(index, 0) + 1).padStart(2, "0") + " / 08 · " + current.chapter.toUpperCase());
    text(el("scene-title"), current.title);
    text(el("scene-copy"), current.copy);
    text(el("note"), current.note);
    text(el("next-title"), index === scenes.length - 1 ? "Questions and bench validation" :
      (index === -1 ? scenes[1].chapter : next.chapter));
    sceneButtons.forEach((button, i) => {
      if (i === index) button.setAttribute("aria-current", "step");
      else button.removeAttribute("aria-current");
    });
    el("summary").hidden = index !== scenes.length - 1;
    if (index >= 0) window.PhoenixRoom?.focus(current.focus === "app" ? "firmware" : current.focus);
  }

  function render(s) {
    const active = s.scenario === id;
    const index = active ? s.step : -1;
    showScene(index);
    signal(stage, "scene", index);
    signal(stage, "playing", active && s.playing);
    progress.value = active ? Math.min(s.clock, total) : 0;
    text(el("clock"), format(progress.value));
    text(el("play-state"), active && s.finished ? "Complete" : active && s.playing ? "Playing" :
      active && index >= 0 ? "Paused" : "Ready");
    text(play, !active || index < 0 ? "Start presentation" : s.finished ? "Replay presentation" :
      s.playing ? "Pause" : "Resume");
    el("previous").disabled = index <= 0;
    el("next").disabled = index >= scenes.length - 1;
    el("export").disabled = !active || index < 0;

    const activity = active ? s.activity : null;
    text(el("activity-stage"), activity?.stage ? activity.stage.replaceAll("-", " ").replace(/([a-z])([A-Z])/g, "$1 $2").toUpperCase() : "SIGNAL");
    text(el("activity"), activity?.text ?? "Start the presentation to initialize the simulated controller.");
    const current = scenes[Math.max(index, 0)];
    for (const device of devices) {
      const key = device.dataset.proDevice;
      signal(device, "highlight", active && (key === current.focus || key === activity?.to));
    }
    for (const [key, value] of Object.entries({
      door:s.doorOpen, lamp:s.actualLamp, plug:s.plugPowered, alarm:s.alarm, manual:s.manualClosed,
      active:Boolean(s.playing && activity?.from && activity?.to)
    })) signal(visual, key, value);
    const values = {
      lamp:s.actualLamp ? "Lit" : "Dark", plug:s.plugPowered ? "On" : "Off",
      door:s.doorOpen ? "Open" : "Closed", temp:s.initialized ? s.measuredTemperature.toFixed(1) + " °C" : "–",
      alarm:s.alarm ? "Active" : "Clear"
    };
    for (const node of stateValues) text(node, values[node.dataset.proValue]);
    text(visual.querySelector(".phoenix-pro-svg-temp"),
      s.app.temperature == null ? "–" : s.app.temperature.toFixed(1) + "°");
    const lastDoor = active ? s.history.at(-1) : null;
    el("latest-door").hidden = !lastDoor || index !== 6;
    if (lastDoor) text(el("latest-door"), "Most recent phone receipt · " + sim.formatClock(lastDoor.time)
      + " · Door " + (lastDoor.open ? "opened" : "closed") + " · " + s.history.length + " entries");
  }

  function togglePlayback() {
    const s = sim.state;
    if (s.scenario !== id || s.finished) sim.selectScenario(id);
    if (sim.state.playing) sim.pause();
    else sim.play();
  }

  function restart() {
    sim.selectScenario(id);
    sim.cueStep(0);
  }

  function updateFullscreen() {
    const active = extended || document.fullscreenElement === stage;
    screen.setAttribute("aria-pressed", String(active));
    text(screen, active ? "Exit fullscreen" : "Fullscreen");
  }

  async function fullscreen() {
    if (document.fullscreenElement === stage) {
      await document.exitFullscreen();
    } else if (extended) {
      extended = false;
    } else if (document.fullscreenEnabled && stage.requestFullscreen) {
      try { await stage.requestFullscreen(); }
      catch { extended = true; }
    } else {
      extended = true;
    }
    stage.classList.toggle("phoenix-pro-expanded", extended);
    updateFullscreen();
  }

  function exportTrace() {
    const s = sim.state;
    if (s.scenario !== id) return;
    const payload = {
      simulationOnly: true, scenario: id, playbackRate: s.speed, clockMs: s.clock, sceneIndex:s.step,
      scenes: scenes.map(({chapter, duration}) => ({chapter, durationMs:duration})),
      events: s.trace, phoneDoorHistory: s.history.map(entry => ({ ...entry, phoneTime:sim.formatClock(entry.time) }))
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], {type:"application/json"}));
    const link = document.createElement("a");
    link.href = url;
    link.download = "CSE322_professor_simulation_trace.json";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    text(el("announcement"), "Simulation trace exported.");
  }

  play.addEventListener("click", togglePlayback);
  el("previous").addEventListener("click", () => cue(activeIndex - 1));
  el("next").addEventListener("click", () => cue(activeIndex + 1));
  el("reset").addEventListener("click", restart);
  el("export").addEventListener("click", exportTrace);
  screen.addEventListener("click", fullscreen);
  document.addEventListener("fullscreenchange", updateFullscreen);
  el("room").addEventListener("click", async () => {
    if (document.fullscreenElement === stage || extended) await fullscreen();
    const target = scenes[Math.max(0, activeIndex)].focus;
    window.PhoenixRoom?.focus(target === "app" ? "firmware" : target);
    document.getElementById("twin")?.scrollIntoView();
  });
  stage.addEventListener("keydown", event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.target.closest("input,select,textarea,[contenteditable='true']")) return;
    const key = event.key.toLowerCase();
    if (key === " " && event.target.closest("button,a,summary")) return;
    const actions = {
      " ":togglePlayback,
      arrowleft:() => { if (!el("previous").disabled) cue(activeIndex - 1); },
      arrowright:() => { if (!el("next").disabled) cue(activeIndex + 1); },
      home:restart, f:fullscreen,
      escape:() => { if (extended) fullscreen(); }
    };
    if (!actions[key] || (key === "escape" && !extended)) return;
    event.preventDefault();
    actions[key]();
  });

  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver(([entry]) => signal(stage, "inView", entry.isIntersecting));
    observer.observe(stage);
  } else {
    signal(stage, "inView", true);
  }

  sim.subscribe(render);
})();
