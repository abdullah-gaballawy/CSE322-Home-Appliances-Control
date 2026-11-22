(() => {
  const root = document.getElementById("failure-lab");
  if (!root) return;
  const pick = selector => root.querySelector(selector);
  const all = selector => Array.from(root.querySelectorAll(selector));
  const { Sim } = window;
  const experiments = new Map(Sim.faults.experiments.map(experiment => [experiment.id, experiment]));
  const buttons = new Map();
  const fields = new Map(all("[data-fault-read]").map(element => [element.dataset.faultRead, element]));
  const actions = new Map(all("[data-fault-action]").map(element => [element.dataset.faultAction, element]));
  const stages = new Map(all("[data-fault-stage]").map(element =>
    [element.dataset.faultStage, { element, time: element.querySelector("time") }]));
  const labels = {
    "fault-armed": "Fault armed",
    "fault-blocked": "Fault blocked",
    "link-cut": "Bluetooth link cut",
    "command-dropped": "Transmission dropped",
    "ack-lost": "Acknowledgment lost",
    "telemetry-held": "Sample held",
    "telemetry-superseded": "Older sample received",
    "duplicate-queued": "Duplicate queued",
    "duplicate-delivered": "Duplicate delivered",
    "contact-start": "Physical movement",
    "contact-edge": "Raw bounce edge",
    "contact-accepted": "PA4 level accepted",
    "contact-stable": "Contact settled",
    "ready": "Checkpoint",
    "app": "Line created",
    "bluetooth": "Bluetooth transmission",
    "uart": "UART1 receive",
    "parse": "Complete line delivered",
    "gpio": "GPIO action",
    "relay": "Board state changed",
    "load": "Load state",
    "adc": "ADC sampled",
    "compare": "Threshold compared",
    "boardTx": "UART1 transmit",
    "phoneRx": "Phone receipt",
    "ack": "Phone confirmed",
    "status": "Conceptual status",
    "link": "Link changed",
    "blocked": "Command blocked",
    "local": "Physical input"
  };
  const readout = {
    description: pick("#fault-experiment-description"), title: pick("#fault-experiment-title"),
    phase: pick("#fault-phase"), hint: pick("#fault-action-hint"), clock: pick("#fault-clock"),
    step: pick("#fault-step-title"), stepDetail: pick("#fault-step-description"),
    line: pick("#fault-line"), lineDetail: pick("#fault-line-detail"), link: pick("#fault-link"),
    freshness: pick("#fault-freshness"), rawWave: pick("#fault-wave-raw"),
    acceptedWave: pick("#fault-wave-accepted"), waveEnd: pick("#fault-wave-end"),
    waveSummary: pick("#fault-wave-summary"), wave: pick("#fault-wave"), events: pick("#fault-events")
  };
  let selected = "disconnect";
  let latestEvent;
  let previousActive = false;

  function say(element, value) {
    if (element.textContent !== value) element.textContent = value;
  }

  function setFlag(element, flag, value) {
    const text = String(value);
    if (element.dataset[flag] !== text) element.dataset[flag] = text;
  }

  for (const experiment of experiments.values()) {
    const button = document.createElement("button");
    button.className = "fault-case";
    button.type = "button";
    button.dataset.faultCase = experiment.id;
    const code = document.createElement("code");
    code.textContent = experiment.code;
    const name = document.createElement("strong");
    name.textContent = experiment.title;
    button.append(code, name);
    button.addEventListener("click", () => {
      selected = experiment.id;
      showSelection();
      render(Sim.state);
    });
    buttons.set(experiment.id, button);
    pick("#fault-case-list").append(button);
  }

  function showSelection() {
    const experiment = experiments.get(selected);
    for (const [id, button] of buttons) button.setAttribute("aria-pressed", String(id === selected));
    for (const field of all("[data-fault-setting]")) field.hidden = !experiment.options.includes(field.dataset.faultSetting);
    say(readout.phase, experiment.phase);
    say(readout.title, experiment.title);
    say(readout.description, experiment.description);
    say(actions.get("inject"), experiment.injection);
    readout.wave.hidden = selected !== "bounce";
  }

  const config = () => ({
    command: pick("#fault-command").value,
    delayMs: Number(pick("#fault-delay").value),
    debounceMs: Number(pick("#fault-debounce").value)
  });

  showSelection();
  actions.get("run").addEventListener("click", () => {
    Sim.faults.select(selected, config());
    Sim.play();
  });
  actions.get("inject").addEventListener("click", () => Sim.faults.inject(selected, config()));
  actions.get("pause").addEventListener("click", () => {
    if (Sim.state.paused) Sim.play();
    else Sim.pause();
  });
  actions.get("next").addEventListener("click", () => {
    if (Sim.state.scenario !== experiments.get(selected).scenario) Sim.faults.select(selected, config());
    Sim.next();
  });
  actions.get("reset").addEventListener("click", () => Sim.faults.select(selected, config()));
  actions.get("resync").addEventListener("click", () => {
    selected = "reconnect";
    showSelection();
    Sim.faults.inject("reconnect");
  });
  pick("#fault-speed").addEventListener("change", event => Sim.setSpeed(Number(event.target.value)));

  const bit = (value, yes = "ON", no = "OFF") => value === null ? "—" : value ? yes : no;
  const celsius = (value, places) => value === null ? "—" :
    (places ? Number(value).toFixed(places) : String(value)) + " °C";

  function renderComparison(state) {
    const { app } = state;
    const compare = (id, board, phone, format) => {
      say(fields.get("board-" + id), format(board));
      const phoneField = fields.get("app-" + id);
      say(phoneField, format(phone));
      setFlag(phoneField, "mismatch", typeof phone !== "undefined" && phone !== null && board !== phone);
    };
    compare("lamp", state.lampRelay, app.lampRelay, bit);
    compare("plug", state.plugPowered, app.plugRelay, bit);
    compare("door", state.fault.contact?.stableOpen ?? state.doorOpen, app.doorOpen, value => bit(value, "OPEN", "CLOSED"));
    compare("temp", state.measuredTemperature, app.temperature, value => celsius(value, 1));
    compare("limit", state.limit, app.limit, value => celsius(value, 0));
    compare("alarm", state.alarm, app.alarm, value => bit(value, "Active", "Clear"));
    setFlag(fields.get("app-temp"), "stale", app.temperatureStale);
    say(readout.link, state.connected ? "Connected" : "Offline");
    const freshness = !app.fresh ? "Phone board state is stale. Reconnect and request status to refresh the snapshot." :
      app.temperatureStale ? "Temperature reading is stale. The phone shows its last accepted observation." :
      "The phone has a board snapshot. New device states take time to arrive.";
    say(readout.freshness, freshness);
    setFlag(readout.freshness, "stale", !app.fresh || app.temperatureStale);
  }

  function renderCommand(state, active) {
    const line = active ? state.outbound.findLast(packet => !packet.duplicate) : undefined;
    say(readout.line, line?.text ?? "No app line yet");
    const flags = new Map(line?.lifecycle.map(entry => [entry.state, entry.time]));
    if (flags.has("confirmed")) flags.set("receipt", flags.get("confirmed"));
    for (const [key, { element, time }] of stages) {
      const at = flags.get(key);
      say(time, at === undefined ? "—" : Sim.formatClock(at));
      setFlag(element, "reached", at !== undefined);
    }
    const dropped = ["dropped", "blocked", "rejected"].includes(line?.state) ||
      (line?.state === "executed" && state.inbound.some(packet =>
        packet.kind === "ack" && packet.text === "ACK:" + line.text && packet.state === "dropped"));
    setFlag(readout.lineDetail, "dropped", dropped);
    say(readout.lineDetail, line?.detail ??
      "The relay confirmation changes only after the phone receives an acknowledgment or status reply.");
  }

  function renderWave(contact) {
    if (readout.wave.hidden) return;
    const duration = Math.max(160, 72 + (contact?.debounceMs ?? 45) + 35);
    const initialOpen = contact?.edges.length ? !contact.edges[0].open : false;
    const draw = (path, edges, high, low) => {
      let line = "M102 " + (initialOpen ? high : low);
      for (const edge of edges) line += "H" + (102 + 522 * edge.offset / duration) + "V" + (edge.open ? high : low);
      const next = line + "H624";
      if (path.getAttribute("d") !== next) path.setAttribute("d", next);
    };
    draw(readout.rawWave, contact?.edges ?? [], 34, 61);
    draw(readout.acceptedWave, contact?.accepted ?? [], 96, 123);
    say(readout.waveEnd, duration + " ms");
    say(readout.waveSummary, contact ? contact.edges.length + " raw edge(s) · " + contact.accepted.length +
      " accepted · " + contact.debounceMs + " ms stable-time window." :
      "Run the bounce experiment to compare the contact with a stable-time filter.");
  }

  function noteworthy(event, experiment) {
    if (event.kind === "temperature" && experiment !== "delay-telemetry") return false;
    if (event.kind === "temperature") return ["adc", "phoneRx"].includes(event.stage);
    return Object.hasOwn(labels, event.stage);
  }

  function renderEvents(state, active) {
    const latest = active ? state.trace.findLast(event => noteworthy(event, selected)) : undefined;
    if (latest === latestEvent && active === previousActive) return;
    latestEvent = latest;
    previousActive = active;
    if (!latest) {
      const empty = document.createElement("li");
      empty.className = "fault-empty";
      empty.textContent = "Experiment events will appear here.";
      readout.events.replaceChildren(empty);
      return;
    }
    const rows = state.trace.filter(event => noteworthy(event, selected)).slice(-8).reverse().map(event => {
      const row = document.createElement("li");
      row.dataset.kind = event.kind;
      row.dataset.stage = event.stage;
      const time = document.createElement("time");
      time.textContent = Sim.formatClock(event.time);
      const body = document.createElement("div");
      const title = document.createElement("strong");
      title.textContent = labels[event.stage];
      const detail = document.createElement("p");
      detail.textContent = event.text;
      body.append(title, detail);
      row.append(time, body);
      return row;
    });
    readout.events.replaceChildren(...rows);
  }

  function render(state) {
    const experiment = experiments.get(selected);
    const guided = state.scenario === experiment.scenario;
    const active = guided || state.fault.experiment === selected;
    const scenario = guided ? Sim.getScenario(state.scenario) : null;
    const step = scenario?.steps[state.step];
    const pause = actions.get("pause");
    pause.disabled = !active || state.finished || (guided && state.step < 0);
    say(pause, state.paused ? "Resume" : "Pause");
    actions.get("next").disabled = guided && state.finished;
    actions.get("reset").disabled = !active;
    pick("#fault-speed").value = String(state.speed);
    say(readout.clock, Sim.formatClock(state.clock));
    say(readout.step, step?.title ?? (guided ? "Experiment loaded" : active ? "Live intervention" : "Awaiting intervention"));
    say(readout.stepDetail, step?.description ?? (guided ? "Run or step through the configured experiment." :
      active ? "This intervention runs on the current simulated connection and clock." :
        "Choose a fault, then run its deterministic experiment."));
    const armed = state.fault.armed.some(fault => fault.id === selected);
    say(readout.hint, armed ? "Armed for one matching transmission on this connection." : guided ?
      "Replay settings apply when you run or reset the experiment." : "Run the scripted experiment or inject into the current simulation.");
    renderComparison(state);
    renderCommand(state, active);
    renderWave(state.fault.contact);
    renderEvents(state, active);
  }

  Sim.subscribe(render);
})();
