window.Sim = (() => {
  const paths = {
    lamp: ["user", "app", "bt", "uart", "firmware", "pa2", "lampRelay", "lamp"],
    plug: ["user", "app", "bt", "uart", "firmware", "pa3", "plugRelay", "plug"],
    manual: ["user", "manual", "lamp"],
    door: ["door", "pa4", "firmware", "uart", "bt", "app"],
    temperature: ["lm35", "pe3", "firmware", "uart", "bt", "app"],
    fromBoard: ["firmware", "uart", "bt", "app"],
    toBoard: ["user", "app", "bt", "uart", "firmware"],
    link: ["app", "bt"],
    boot: ["firmware", "uart", "pa2", "pa3", "pa4", "pe3"]
  };

  const listeners = new Set();
  const clockStart = 9 * 3600000 + 41 * 60000;
  let state;
  let scheduled = [];
  let nextSample = Infinity;
  let stepDeadline = Infinity;
  let sequence = 0;
  let linkVersion = 0;
  let lastStatusObservation = -Infinity;
  let temperatureSampledAt = 0;
  let lastTemperatureObservation = -Infinity;
  let commandQueue = [];
  let activeCommand = null;
  let priorityUntil = 0;
  let currentPriority = 0;
  let lastPublishedClock = -Infinity;
  let dirty = false;

  function formatClock(time) {
    const total = Math.floor(clockStart + time);
    const h = Math.floor(total / 3600000) % 24;
    const m = Math.floor(total / 60000) % 60;
    const s = Math.floor(total / 1000) % 60;
    return [h, m, s].map(value => String(value).padStart(2, "0")).join(":") +
      "." + String(total % 1000).padStart(3, "0");
  }

  function resetRuntime(scenario = null, faultOptions) {
    const initialized = scenario !== "full" && !scenarioById.get(scenario)?.coldStart;
    const connected = initialized;
    const known = value => connected ? value : null;
    const experiment = experiments.find(item => item.scenario === scenario);
    const options = faultOptions ?? (experiment && state?.scenario === scenario ? state.fault.options : defaultFaultOptions);
    state = {
      connected, initialized, lampRelay: false, plugRelay: false,
      lampRequested: false, plugRequested: false, manualClosed: false,
      doorOpen: false, temperature: 26, measuredTemperature: 26, limit: 30,
      alarm: false, busy: false, clock: 0, paused: Boolean(scenario), playing: false, finished: false,
      speed: state?.speed ?? 1, scenario, step: -1, activity: null,
      app: {
        lampRelay: known(false), plugRelay: known(false), doorOpen: known(false),
        temperature: known(26), limit: known(30), alarm: known(false),
        lastAck: null, fresh: connected, temperatureAt: known(0),
        get temperatureStale() {
          return !state.connected || this.temperatureAt === null || state.clock - this.temperatureAt > 1650 ||
            state.fault.heldTelemetry.some(sample => sample.observedAt > lastTemperatureObservation);
        }
      },
      fault: { experiment: experiment?.id ?? null, options, armed: [], heldTelemetry: [], contact: null },
      history: [], samples: connected ? [{ time: 0, value: 26 }] : [],
      outbound: [], inbound: [], trace: [], status: null,
      get actualLamp() { return this.lampRelay || this.manualClosed; },
      get plugPowered() { return this.plugRelay; }
    };
    sequence = 0;
    linkVersion = 0;
    lastStatusObservation = -Infinity;
    temperatureSampledAt = 0;
    lastTemperatureObservation = connected ? 0 : -Infinity;
    commandQueue = [];
    activeCommand = null;
    scheduled = [];
    nextSample = initialized ? 1000 : Infinity;
    stepDeadline = Infinity;
    priorityUntil = 0;
    currentPriority = 0;
    lastPublishedClock = -Infinity;
    activity("system", "idle", initialized ? "Controller ready. Select a device or send a command." :
      "Controller is off. Start the walkthrough to boot the board.", [], null, null, 0);
  }

  function publish() {
    lastPublishedClock = state.clock;
    dirty = false;
    for (const listener of listeners) listener(state);
  }

  function append(buffer, item, maximum = Infinity) {
    buffer.push(item);
    if (buffer.length > maximum) buffer.shift();
    dirty = true;
    return item;
  }

  function activity(kind, stage, text, path, from = null, to = null, priority = 3) {
    const entry = append(state.trace, {
      id: ++sequence, time: state.clock, kind, stage, text, path, from, to
    }, scenarioById.get(state.scenario)?.traceCapacity ?? 220);
    if (priority >= currentPriority || state.clock >= priorityUntil) {
      state.activity = entry;
      currentPriority = priority;
      priorityUntil = state.clock + (priority >= 3 ? 550 : 300);
    }
  }

  function schedule(delay, run, scenario = null) {
    const task = { when: state.clock + delay, run, scenario };
    const followingIndex = scheduled.findIndex(entry => entry.when > task.when);
    if (followingIndex === -1) scheduled.push(task);
    else scheduled.splice(followingIndex, 0, task);
  }

  function scheduleScenarioAction(delay, run) {
    schedule(delay, run, state.scenario);
  }

  function advance(target, runScenario) {
    while (true) {
      const nextTime = Math.min(scheduled[0]?.when ?? Infinity, nextSample,
        runScenario ? stepDeadline : Infinity);
      if (nextTime > target) break;
      state.clock = nextTime;
      if (nextTime === nextSample) {
        nextSample += 1000;
        sampleTemperature();
      }
      while (scheduled[0]?.when === nextTime) scheduled.shift().run();
      if (runScenario && nextTime === stepDeadline) {
        const scenario = scenarioById.get(state.scenario);
        if (state.step === scenario.steps.length - 1) {
          state.paused = true;
          state.playing = false;
          state.finished = true;
          stepDeadline = Infinity;
          dirty = true;
          return;
        }
        startStep(state.step + 1);
      }
    }
    state.clock = target;
  }

  function protocolRecord(direction, text, kind, path, transmissionState, detail) {
    const record = {
      id: ++sequence, text, time: state.clock, state: transmissionState, detail, kind, path
    };
    if (direction === "outbound") record.lifecycle = [{ state: transmissionState, time: state.clock }];
    return append(state[direction], record, 140);
  }

  function recordState(record, transmissionState, detail) {
    if (record.lifecycle && record.state !== transmissionState) {
      record.lifecycle.push({ state: transmissionState, time: state.clock });
    }
    record.state = transmissionState;
    record.detail = record.duplicate ? "Simulated repeat of an existing app line. " + detail : detail;
    dirty = true;
  }

  function setConnection(connected) {
    if (connected === state.connected) return;
    if (connected && !state.initialized) {
      activity("diagnostic", "blocked", "Start the controller before connecting to it.", paths.link);
      return;
    }
    state.connected = connected;
    linkVersion++;
    if (!connected) {
      state.app.fresh = false;
      state.fault.armed = [];
      state.fault.heldTelemetry = [];
      for (const record of state.inbound.filter(item => item.state === "sending")) {
        recordState(record, "dropped", "Phone link closed before receipt.");
      }
      for (const queued of commandQueue) {
        recordState(queued.record, "dropped", "Phone link closed while waiting to send.");
      }
      commandQueue = [];
      if (activeCommand && !activeCommand.received) {
        recordState(activeCommand.record, "dropped", "Phone link closed before a complete line reached UART1.");
        activeCommand = null;
      }
      updateRequests();
    }
    activity("system", "link", connected ?
      "Bluetooth connected. Request STATUS? to refresh confirmed board state." :
      "Bluetooth disconnected. Local inputs and outputs still run in this model.",
    paths.link, connected ? "app" : null, connected ? "bt" : null);
  }

  function transmit({ text, kind, detail, path, onReceipt, onComplete,
    origin = linkVersion, priority = 3, wire = true, lostAck = false, delayMs = 0, observedAt }) {
    const linked = state.connected && origin === linkVersion;
    const record = protocolRecord("inbound", text, kind, path,
      linked ? "sending" : "dropped", linked ? detail : "Phone link unavailable. The app did not receive this board output.");
    record.wire = wire;
    if (!linked) {
      onComplete?.(false);
      return;
    }

    const canContinue = () => state.connected && origin === linkVersion && record.state === "sending";
    activity(kind, "boardTx", wire ? "UART1 TX · " + text + " ↵" :
      "Firmware prepares the conceptual status response.", path, "firmware", "uart", priority);
    if (delayMs) {
      record.delayMs = delayMs;
      state.fault.heldTelemetry.push({ id: record.id, observedAt });
      recordState(record, "sending", "Failure Lab holds this temperature packet for " + delayMs + " ms.");
      activity("fault", "telemetry-held", record.detail, path, "uart", "bt");
    }
    schedule(180, () => {
      if (canContinue()) activity(kind, "bluetooth", "HC-05 forwards board data over Bluetooth.",
        path, "uart", "bt", priority);
    });
    schedule(350 + delayMs, () => {
      if (!lostAck && canContinue()) activity(kind, "phoneRx", "The phone receives data over the serial link.",
        path, "bt", "app", priority);
    });
    schedule(520 + delayMs, () => {
      if (delayMs) state.fault.heldTelemetry = state.fault.heldTelemetry.filter(sample => sample.id !== record.id);
      const available = canContinue();
      const delivered = available && !lostAck;
      if (available && lostAck) {
        recordState(record, "dropped", "Failure Lab discarded the acknowledgment before phone receipt.");
        state.app.fresh = false;
        activity("fault", "ack-lost", record.detail, path, "bt");
      }
      if (delivered) {
        record.receivedAt = state.clock;
        recordState(record, "received", detail);
        onReceipt?.(record);
      }
      onComplete?.(delivered);
    });
  }

  function parseCommand(text) {
    const relay = /^(LAMP|PLUG):([01])$/.exec(text);
    if (relay) return { type: relay[1].toLowerCase(), value: relay[2] === "1" };
    const limit = /^LIMIT:([+-]?\d+)$/.exec(text);
    if (limit) {
      const exact = BigInt(limit[1]);
      const numeric = Number(exact);
      return { type: "limit", value: Number.isSafeInteger(numeric) ? numeric : String(exact) };
    }
    return text === "STATUS?" ? { type: "status" } : null;
  }

  function updateRequests() {
    for (const relay of ["lamp", "plug"]) {
      const pending = commandQueue.findLast(command => command.parsed?.type === relay) ??
        (activeCommand?.parsed?.type === relay ? activeCommand : null);
      state[relay + "Requested"] = pending?.parsed.value ?? state.app[relay + "Relay"] ?? false;
    }
    state.busy = Boolean(activeCommand || commandQueue.length);
    dirty = true;
  }

  function send(input) {
    const line = String(input);
    const text = line.endsWith("\n") ? line.slice(0, -1) : line;
    const ascii = /^[\x20-\x7e]+$/.test(text);
    const parsed = ascii ? parseCommand(text) : null;
    const path = paths[parsed?.type] ?? paths.toBoard;
    const record = protocolRecord("outbound", text || "(empty line)", "command", path, "queued",
      "App prepares one newline-terminated ASCII line.");
    record.wire = ascii;
    if (!state.connected) {
      recordState(record, "blocked", "Simulator diagnostic · Bluetooth is disconnected. Nothing was transmitted.");
      activity("diagnostic", "blocked", "The disconnected Bluetooth link blocks the app command.", paths.link, "app");
      return;
    }
    if (!ascii) {
      recordState(record, "rejected", "Simulator diagnostic · Enter a single printable ASCII line.");
      activity("diagnostic", "diagnostic", "Use one printable ASCII command per line.", paths.link, "app");
      return;
    }

    commandQueue.push({ text, parsed, path, record, origin: linkVersion, received: false });
    updateRequests();
    startCommand();
  }

  function startCommand() {
    if (activeCommand || !commandQueue.length) return;
    const command = commandQueue.shift();
    activeCommand = command;
    const { text, path, record } = command;
    const validLink = () => activeCommand === command && state.connected && command.origin === linkVersion;
    const receive = () => {
      if (!validLink()) return;
      command.received = true;
      recordState(record, "received", "UART1 received the complete line. The firmware parser now inspects it.");
      if (!command.duplicate && command.parsed && consumeFault("duplicate")) {
        const repeat = protocolRecord("outbound", text, "command", path, "queued",
          "Failure Lab queued a second delivery of the same transmitted ASCII line.");
        repeat.wire = true;
        repeat.duplicate = true;
        commandQueue.unshift({ ...command, record: repeat, received: false, duplicate: true });
        activity("fault", "duplicate-queued", repeat.detail, path, "bt", "uart");
      }
      activity("command", "parse", "Firmware parses the complete " + text + " line.", path, "uart", "firmware");
      schedule(290, () => executeCommand(command));
    };
    if (command.duplicate) {
      recordState(record, "sending", "The same line arrives a second time without another phone transmission.");
      activity("fault", "duplicate-delivered", record.detail, path, "bt", "uart");
      schedule(180, receive);
      return;
    }
    recordState(record, "sending", "App sends this line with a trailing LF.");
    activity("command", "app", "The app creates " + text + " and appends LF.", path, "user", "app");
    schedule(300, () => {
      if (validLink()) activity("command", "bluetooth", "Bluetooth carries the ASCII command to HC-05.",
        path, "app", "bt");
    });
    schedule(625, () => {
      if (!validLink()) return;
      if (consumeFault("drop-command")) {
        recordState(record, "dropped", "Failure Lab dropped the app transmission before UART1 received the line.");
        activity("fault", "command-dropped", record.detail, path, "bt");
        finishCommand(command);
        return;
      }
      activity("command", "uart", "HC-05 TXD feeds PB0 / U1Rx. UART1 collects bytes through LF.",
        path, "bt", "uart");
    });
    schedule(950, receive);
  }

  function finishCommand(command) {
    if (activeCommand !== command) return;
    activeCommand = null;
    updateRequests();
    startCommand();
  }

  function executeCommand(command) {
    const { text, parsed, path, record, origin } = command;
    if (!parsed) {
      recordState(record, "rejected", "Simulator diagnostic · Unsupported command. No board error line is defined.");
      activity("diagnostic", "diagnostic", "The simulator rejected the line after parsing. No ACK was generated.",
        path, "firmware");
      finishCommand(command);
      return;
    }
    if (parsed.type === "status") {
      sendStatus(command);
      return;
    }
    if (parsed.type === "limit") {
      state.limit = parsed.value;
      recordState(record, "executed", "Firmware saved the requested limit.");
      activity("command", "compare", "Firmware sets the limit to " + parsed.value + " °C and compares the last sample.",
        path, "firmware");
      evaluateAlarm();
      schedule(430, () => acknowledge(command));
      return;
    }

    const isLamp = parsed.type === "lamp";
    const pin = isLamp ? "pa2" : "pa3";
    const relay = isLamp ? "lampRelay" : "plugRelay";
    const load = isLamp ? "lamp" : "plug";
    const action = parsed.value ? "close" : "open";
    const energized = () => isLamp ? state.actualLamp : state.plugPowered;
    activity("command", "gpio", pin.toUpperCase() + " drives the " + load + " relay input.", path, "firmware", pin);
    schedule(325, () => {
      state[relay] = parsed.value;
      recordState(record, "executed", "Relay switched on the board. Awaiting app confirmation.");
      activity("command", "relay", "The " + load + " relay contacts " + action + ".", path, pin, relay);
    });
    schedule(640, () => {
      const outcome = isLamp && state.manualClosed && !state.lampRelay ?
        "The lamp stays lit through the closed manual switch." :
        (isLamp ? "The lamp is " : "The socket is ") + (energized() ? "energized." : "de-energized.");
      activity("command", "load", outcome, path, relay, load);
    });
    schedule(980, () => {
      if (origin !== linkVersion) recordState(record, "executed", "Relay switched on the board during the previous link session.");
      acknowledge(command);
    });
  }

  function acknowledge(command) {
    const { text, parsed, record, origin } = command;
    const ack = "ACK:" + text;
    transmit({
      text: ack, kind: "ack", path: paths.fromBoard, origin,
      lostAck: state.connected && origin === linkVersion && Boolean(consumeFault("lost-ack")),
      detail: text === "LAMP:1" ? "Documented example. The ACK repeats the command." :
        "Protocol-pattern illustration. The ACK repeats the exact command.",
      onReceipt() {
        if (parsed.type === "limit") state.app.limit = parsed.value;
        else state.app[parsed.type + "Relay"] = parsed.value;
        state.app.lastAck = ack;
        recordState(record, "confirmed", "The phone received " + ack + ".");
        activity("command", "ack", "The phone confirmed the operation with " + ack + ".", paths.fromBoard, "bt", "app");
      },
      onComplete(delivered) {
        if (!delivered) recordState(record, "executed", "The board applied the command. The phone missed the ACK.");
        finishCommand(command);
      }
    });
  }

  function sendStatus(command) {
    recordState(command.record, "executed", "Firmware is preparing the five required fields.");
    activity("status", "status", "Firmware prepares to report lamp, plug, door, temperature and alarm state.",
      paths.toBoard, "firmware");
    schedule(250, () => {
      // Capture at TX so an earlier telemetry packet cannot be overwritten by an older snapshot.
      const observedAt = state.clock;
      const statusTemperatureObservation = temperatureSampledAt;
      const snapshot = {
        lamp: state.lampRelay, plug: state.plugRelay,
        door: (state.fault.contact?.stableOpen ?? state.doorOpen) ? "OPEN" : "CLOSED",
        temperature: state.measuredTemperature, alarm: state.alarm
      };
      const detail = "Lamp relay " + (snapshot.lamp ? "on" : "off") + " · Plug relay " +
        (snapshot.plug ? "on" : "off") + " · Door " + snapshot.door.toLowerCase() +
        " · " + snapshot.temperature.toFixed(1) + " °C · Alarm " + (snapshot.alarm ? "on" : "off");
      transmit({
        text: "Status reply fields · conceptual", kind: "status", detail,
        path: paths.fromBoard, wire: false, origin: command.origin,
        onReceipt() {
          state.status = snapshot;
          lastStatusObservation = observedAt;
          lastTemperatureObservation = statusTemperatureObservation;
          Object.assign(state.app, { lampRelay: snapshot.lamp, plugRelay: snapshot.plug,
            doorOpen: snapshot.door === "OPEN", temperature: snapshot.temperature, temperatureAt: state.clock,
            alarm: snapshot.alarm, fresh: true });
          recordState(command.record, "confirmed", "The phone received the conceptual status fields.");
          activity("status", "status", "Phone status refreshed. Door history records only door event messages.",
            paths.fromBoard, "bt", "app");
        },
        onComplete(delivered) {
          if (!delivered) recordState(command.record, "executed", "The board prepared the snapshot. The phone missed it.");
          finishCommand(command);
        }
      });
    });
  }

  function toggleManual() {
    state.manualClosed = !state.manualClosed;
    activity("manual", "local", "Manual switch " + (state.manualClosed ? "closed" : "open") +
      ". The lamp is " + (state.actualLamp ? "lit." : "dark."), paths.manual, "manual", "lamp");
  }

  function toggleDoor() {
    const open = !state.doorOpen;
    const prior = state.fault.contact?.stableOpen ?? state.doorOpen;
    state.fault.contact = null;
    state.doorOpen = open;
    const detail = open === prior ? " and returns to the previously accepted PA4 level." :
      " and the magnetic switch changes state.";
    activity("door", "local", "The door " + (open ? "opens" : "closes") + detail, paths.door, "door", "pa4");
    if (open !== prior) reportDoorTransition(open);
  }

  function reportDoorTransition(open) {
    if (!state.initialized) return;
    const origin = linkVersion;
    const observedAt = state.clock;
    schedule(195, () => activity("door", "gpio", "Firmware detects the transition on digital input PA4.",
      paths.door, "pa4", "firmware"));
    schedule(415, () => transmit({
      text: open ? "DOOR:OPEN" : "DOOR:CLOSED", kind: "door", path: paths.door, origin,
      detail: "Door transition. The phone stamps its local receipt time.",
      onReceipt() {
        // Keep the receipt in history even if a newer status snapshot already represents the door.
        if (observedAt >= lastStatusObservation) state.app.doorOpen = open;
        append(state.history, { id: ++sequence, open, time: state.clock });
        activity("door", "phoneRx", "The phone logs the door transition at " + formatClock(state.clock) + ".",
          paths.door, "bt", "app");
      }
    }));
  }

  function setTemperature(value) {
    if (!Number.isFinite(value)) return;
    state.temperature = value;
    activity("temperature", "local", "Room temperature set to " + value.toFixed(1) +
      " °C. The next ADC sample will measure it.", paths.temperature, "lm35", "pe3", 1);
  }

  function sampleTemperature() {
    const value = Number(state.temperature.toFixed(1));
    const observedAt = state.clock;
    const origin = linkVersion;
    temperatureSampledAt = observedAt;
    state.measuredTemperature = value;
    activity("temperature", "adc", "PE3 / AIN0 samples approximately " + (value * 10).toFixed(0) +
      " mV. Firmware converts the reading to " + value.toFixed(1) + " °C.", paths.temperature, "pe3", "firmware", 1);
    schedule(125, () => {
      const delayed = state.connected && origin === linkVersion ? consumeFault("delay-telemetry") : null;
      transmit({
        text: "TEMP:" + value.toFixed(1), kind: "temperature", path: paths.temperature, priority: 1, origin,
        delayMs: delayed?.options.delayMs ?? 0, observedAt,
        detail: "Periodic temperature sample. The board takes a reading every simulation second.",
        onReceipt(record) {
          if (observedAt < lastTemperatureObservation) {
            const annotation = "The phone received this older observation but kept its newer temperature.";
            recordState(record, "received", annotation);
            activity("fault", "telemetry-superseded", annotation, paths.temperature, "bt", "app");
            return;
          }
          lastTemperatureObservation = observedAt;
          state.app.temperature = value;
          state.app.temperatureAt = state.clock;
          append(state.samples, { time: state.clock, value }, 60);
        }
      });
      evaluateAlarm();
    });
  }

  function evaluateAlarm() {
    const limit = typeof state.limit === "string" ? BigInt(state.limit) : state.limit;
    const alarm = state.measuredTemperature > limit;
    if (alarm === state.alarm) return;
    state.alarm = alarm;
    const origin = linkVersion;
    activity("alarm", "compare", state.measuredTemperature.toFixed(1) + " °C " +
      (alarm ? "exceeds " : "is at or below ") + state.limit + " °C. Alarm " +
      (alarm ? "triggered." : "cleared."), paths.temperature, "pe3", "firmware", 2);
    schedule(100, () => transmit({
      text: alarm ? "ALARM:1" : "ALARM:0", kind: "alarm", path: paths.fromBoard, origin, priority: 2,
      detail: alarm ? "Temperature exceeds the configured limit." : "Temperature returned to the limit or below.",
      onReceipt() {
        state.app.alarm = alarm;
        activity("alarm", "phoneRx", alarm ? "The phone displays a temperature alert." :
          "The phone clears the temperature alert.", paths.fromBoard, "bt", "app", 2);
      }
    }));
  }

  function boot() {
    activity("system", "boot", "The TM4C123GH6PM starts its initialization sequence.", paths.boot, "firmware");
    schedule(460, () => activity("system", "peripherals", "Firmware configures GPIO, UART1 and ADC AIN0.",
      paths.boot, "firmware", "uart"));
    schedule(940, () => {
      state.initialized = true;
      nextSample = state.clock + 1000;
      activity("system", "ready", "Outputs start off and the one-second sampler begins.", paths.boot, "firmware");
    });
  }

  const step = (title, description, path, duration, run = () => {}) => ({
    title, description, path, duration, run
  });

  const lampSteps = [
    step("Send a lamp command", "The app sends LAMP:1 with LF. HC-05 passes the bytes to UART1.",
      paths.lamp, 930, () => send("LAMP:1")),
    step("Drive the relay", "The parser accepts the complete line. PA2 drives the relay to close its contact.",
      paths.lamp, 750),
    step("Light the lamp and confirm", "The relay completes the lamp path. ACK:LAMP:1 returns and the app confirms the relay.",
      paths.lamp, 1160)
  ];
  const doorSteps = [
    step("Open the door", "The magnet moves away and the digital input PA4 changes.",
      paths.door, 400, toggleDoor),
    step("Receive the door event", "The board sends DOOR:OPEN. The app reads its own clock when it logs the message.",
      paths.door, 780)
  ];
  const plugStep = step("Energize the socket", "PLUG:1 passes through the parser and PA3. The app waits for confirmation.",
    paths.plug, 2840, () => send("PLUG:1"));

  const scenarios = [
    { id: "lamp", title: "Turn on the lamp", description: "Follow a command from the phone to PA2 and its confirmation back.",
      steps: lampSteps },
    { id: "manual", title: "Use the manual switch", description: "Explore the two parallel paths that can power the lamp.",
      steps: [
        step("Turn on the lamp remotely", "The relay path completes the lamp circuit.", paths.lamp, 2840, () => send("LAMP:1")),
        step("Close the manual switch", "Both paths are now closed. Either one can keep the lamp energized.",
          paths.manual, 1000, toggleManual),
        step("Open the relay from the app", "LAMP:0 opens only the relay path. The separate manual path keeps the lamp lit.",
          paths.lamp, 2840, () => send("LAMP:0")),
        step("Open the manual switch", "Both paths are now open and the lamp goes dark.", paths.manual, 1100, toggleManual)
      ] },
    { id: "door", title: "Open and close the door", description: "Watch the input transition become a timestamped phone event.",
      steps: [...doorSteps, step("Close the door", "DOOR:CLOSED creates a second phone-clock entry after delivery.",
        paths.door, 1220, toggleDoor)] },
    { id: "temperature", title: "Trip the temperature alarm", description: "Follow the analog sample and test the exact threshold.",
      steps: [
        step("Set 30 °C as the limit", "The app sends a whole number. The parser saves it and sends confirmation.",
          paths.toBoard, 2400, () => send("LIMIT:30")),
        step("Heat the room to 34 °C", "LM35 changes its output. The next AIN0 sample exceeds the limit and raises the alarm.",
          paths.temperature, 2050, () => setTemperature(34)),
        step("Return to the limit", "At exactly 30 °C the strict comparison is false. The app receives ALARM:0.",
          paths.temperature, 2050, () => setTemperature(30))
      ] },
    { id: "plug", title: "Control the power plug", description: "Use PA3 to make the socket follow its relay state.",
      steps: [plugStep, step("De-energize the socket", "PLUG:0 opens the relay. The socket loses power and the app confirms it.",
        paths.plug, 2840, () => send("PLUG:0"))] },
    { id: "offline", title: "Lose the Bluetooth link", description: "Explore the proposed local operation and explicit reconnection.",
      steps: [
        step("Disconnect Bluetooth", "The phone keeps its last known state while the link is down.",
          paths.link, 950, () => setConnection(false)),
        step("Attempt a phone command", "The simulator blocks the outbound line. No board execution or confirmation follows.",
          paths.link, 1110, () => send("LAMP:1")),
        step("Open the door locally", "PA4 still detects the transition in this proposed offline model. The phone misses the event.",
          paths.door, 1150, toggleDoor),
        step("Reconnect Bluetooth", "The link reopens. The missed door event was never recorded on the phone.",
          paths.link, 880, () => setConnection(true)),
        step("Request the board state", "STATUS? supplies the current door state without adding a history event.",
          paths.toBoard, 2200, () => send("STATUS?"))
      ] },
    { id: "full", title: "Complete smart home demo", description: "Boot the controller and run the complete control and monitoring workflow.",
      steps: [
        step("Initialize the controller", "The firmware sets up GPIO, UART1 and ADC before entering its sampling loop.",
          paths.boot, 1150, boot),
        step("Establish the Bluetooth link", "The phone connects to the HC-05 serial link.", paths.link, 850, () => setConnection(true)),
        step("Display the initial room state", "STATUS? asks for the five specified board-state fields.",
          paths.toBoard, 2280, () => send("STATUS?")),
        ...lampSteps,
        ...doorSteps,
        step("Configure the temperature limit", "LIMIT:30 sets the board threshold and confirms the value on the phone.",
          paths.toBoard, 2320, () => send("LIMIT:30")),
        step("Watch periodic temperature data", "The ADC reports its sample every simulated second. Heating to 29 °C stays below the limit.",
          paths.temperature, 1900, () => setTemperature(29)),
        step("Exceed the temperature limit", "At 34 °C the next reading triggers ALARM:1 and a phone alert.",
          paths.temperature, 2050, () => setTemperature(34)),
        step("Cool the room and clear the alarm", "At 28 °C the threshold test clears and the board sends ALARM:0.",
          paths.temperature, 2050, () => setTemperature(28)),
        plugStep,
        step("Display the final synchronized state", "A final STATUS? aligns the phone with current board state and leaves the door history intact.",
          paths.toBoard, 2250, () => send("STATUS?"))
      ] }
  ];
  const scenarioById = new Map(scenarios.map(scenario => [scenario.id, scenario]));

  const defaultFaultOptions = Object.freeze({ command: "LAMP:1", delayMs: 2200, debounceMs: 45 });
  const experiments = [
    { id: "disconnect", code: "F1", title: "Bluetooth disconnection", phase: "Link session",
      description: "Drop the link before UART1 receives a complete command. The board can still sense the door locally.",
      injection: "Disconnect now", options: ["command"] },
    { id: "drop-command", code: "F2", title: "Dropped command", phase: "App → UART1",
      description: "Let the phone create and transmit a line, then drop it before UART1. Neither execution nor confirmation follows.",
      injection: "Arm next command drop", options: ["command"] },
    { id: "lost-ack", code: "F3", title: "Lost acknowledgment", phase: "Board → phone",
      description: "Apply the command on the board while dropping its receipt on the phone. The displayed relay confirmation becomes stale.",
      injection: "Arm next ACK loss", options: ["command"] },
    { id: "delay-telemetry", code: "F4", title: "Delayed telemetry", phase: "LM35 → phone",
      description: "Hold one temperature packet as the board continues sampling every simulated second. A late older sample can arrive without overwriting a newer observation.",
      injection: "Arm next TEMP delay", options: ["delayMs"] },
    { id: "reconnect", code: "F5", title: "Reconnect and resync", phase: "Conceptual STATUS?",
      description: "Observe a missed door transition, reconnect with stale phone state, then receive the five conceptual status fields.",
      injection: "Reconnect and request status", options: [] },
    { id: "duplicate", code: "F6", title: "Duplicate delivery", phase: "HC-05 → UART1",
      description: "Deliver a single transmitted line twice. Absolute relay and limit assignments are idempotent. Toggle-like or count-incrementing operations would need a duplicate guard.",
      injection: "Arm next duplicate", options: ["command"] },
    { id: "bounce", code: "F7", title: "Button bounce", phase: "PA4 digital input",
      description: "One simulated door movement produces multiple raw contact edges. Compare a stable-time debounce window with a raw edge stream.",
      injection: "Bounce door contact now", options: ["debounceMs"] }
  ].map(experiment => ({ ...experiment, scenario: "fault-" + experiment.id }));
  const experimentById = new Map(experiments.map(experiment => [experiment.id, experiment]));

  function normalizeFaultOptions(options = {}) {
    const validCommand = parseCommand(String(options.command ?? ""));
    const command = validCommand && validCommand.type !== "status" ? String(options.command) : defaultFaultOptions.command;
    const bounded = (key, min, max) => {
      const value = Number(options[key] ?? defaultFaultOptions[key]);
      return Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : defaultFaultOptions[key];
    };
    return { command, delayMs: bounded("delayMs", 1200, 6000), debounceMs: bounded("debounceMs", 0, 200) };
  }

  function armFault(id, options) {
    if (!state.connected) {
      activity("fault", "fault-blocked", "Connect Bluetooth before arming a transport fault.", paths.link, "app");
      return;
    }
    state.fault.armed = state.fault.armed.filter(entry => entry.id !== id);
    state.fault.armed.push({ id, options, origin: linkVersion });
    activity("fault", "fault-armed", experimentById.get(id).title + " armed for one matching transmission.",
      paths.link, "app", "bt");
  }

  function consumeFault(id) {
    const index = state.fault.armed.findIndex(entry => entry.id === id && entry.origin === linkVersion);
    if (index === -1) return null;
    return state.fault.armed.splice(index, 1)[0];
  }

  function bounceContact(debounceMs) {
    if (!state.initialized || state.fault.contact?.bouncing) return;
    const prior = state.fault.contact?.stableOpen ?? state.doorOpen;
    const target = !state.doorOpen;
    const offsets = [0, 18, 36, 54, 72];
    const contact = { rawOpen: prior, stableOpen: prior, debounceMs, bouncing: true, edges: [], accepted: [] };
    state.fault.contact = contact;
    state.doorOpen = target;
    activity("fault", "contact-start", "One physical door movement changes a simulated PA4 contact.", paths.door, "door", "pa4");

    function rawEdge(open, offset) {
      if (state.fault.contact !== contact) return;
      contact.rawOpen = open;
      const entry = { time: state.clock, offset, open };
      append(contact.edges, entry);
      activity("fault", "contact-edge", "Raw PA4 contact " + (open ? "OPEN" : "CLOSED") + " at +" + offset + " ms.",
        paths.door, "door", "pa4");
      const accept = () => {
        if (state.fault.contact !== contact || contact.edges.at(-1) !== entry || contact.stableOpen === open) return;
        contact.stableOpen = open;
        append(contact.accepted, { time: state.clock, offset: offset + debounceMs, open });
        activity("fault", "contact-accepted", debounceMs ?
          "Firmware accepts the level after " + debounceMs + " ms of stability." : "With the window off, firmware accepts this raw edge.",
        paths.door, "pa4", "firmware");
        reportDoorTransition(open);
      };
      if (debounceMs) schedule(debounceMs, accept);
      else accept();
    }

    for (const [index, offset] of offsets.entries()) {
      const edge = () => rawEdge(index % 2 ? !target : target, offset);
      if (offset) schedule(offset, edge);
      else edge();
    }
    // The final edge schedules its own acceptance, so settle strictly afterward.
    schedule(offsets.at(-1) + debounceMs + 1, () => {
      if (state.fault.contact !== contact) return;
      contact.bouncing = false;
      activity("fault", "contact-stable", contact.accepted.length + " transition(s) accepted from five raw edges.",
        paths.door, "pa4", "firmware");
    });
  }

  function injectFault(id, options = {}) {
    if (!experimentById.has(id)) return;
    const config = normalizeFaultOptions(options);
    state.fault.experiment = id;
    state.fault.options = config;
    if (id === "disconnect") {
      setConnection(false);
      activity("fault", "link-cut", "Failure Lab opened the Bluetooth link.", paths.link, "bt");
    } else if (id === "reconnect") {
      setConnection(true);
      send("STATUS?");
    } else if (id === "bounce") {
      bounceContact(config.debounceMs);
    } else {
      armFault(id, config);
    }
  }

  const faultCommand = () => send(state.fault.options.command);
  function faultSteps(id) {
    switch (id) {
      case "disconnect": return [
        step("Cut a link in flight", "Begin an app transmission, then cut Bluetooth before UART1 receives the complete line.", paths.link, 1150, () => {
          faultCommand();
          scheduleScenarioAction(630, () => injectFault(id, state.fault.options));
        }),
        step("Move the door offline", "The local PA4 input changes. The phone still shows its earlier status and receives no door event.",
          paths.door, 1300, toggleDoor)
      ];
      case "drop-command": return [
        step("Transmit one line", "Arm a one-shot drop and send the selected line over the simulated link.", paths.toBoard, 850, () => {
          armFault(id, state.fault.options);
          faultCommand();
        }),
        step("Verify that the board stayed put", "UART1 never completed the line. Compare the board state, phone state and acknowledgment ledger.",
          paths.toBoard, 1300)
      ];
      case "lost-ack": return [
        step("Deliver and execute", "Arm a one-shot acknowledgment loss. The complete command reaches the parser and changes the board.",
          paths.toBoard, 1900, () => {
            armFault(id, state.fault.options);
            faultCommand();
          }),
        step("Observe the missing confirmation", "The board remains changed. The phone's confirmed state becomes stale until a status reply arrives.",
          paths.fromBoard, 1300)
      ];
      case "delay-telemetry": return [
        step("Hold the next temperature packet", "Set the room to 33 °C and hold exactly one outgoing sample.",
          paths.temperature, 1480, () => {
            armFault(id, state.fault.options);
            setTemperature(33);
          }),
        step("Sample a newer temperature", "The board keeps sampling. The next 36 °C reading may arrive before the held packet.",
          paths.temperature, 1200, () => setTemperature(36)),
        step("Resolve out-of-order arrivals", "A late packet stays visible in the protocol log. It cannot overwrite a newer phone observation.",
          paths.fromBoard, options => options.delayMs + 380)
      ];
      case "reconnect": return [
        step("Lose connection before an input change", "The phone misses this local door event.", paths.link, 1180, () => {
          setConnection(false);
          toggleDoor();
        }),
        step("Restore transport", "The HC-05 link opens, but connection alone cannot refresh the phone's board state.",
          paths.link, 840, () => setConnection(true)),
        step("Receive a conceptual status snapshot", "Request the five course fields. The board sends a new snapshot while phone history keeps only received door events.",
          paths.fromBoard, 2350, () => send("STATUS?"))
      ];
      case "duplicate": return [
        step("Send one command", "The app transmits one ASCII line. The lab injects a second UART delivery of the same line.",
          paths.toBoard, 2830, () => {
            armFault(id, state.fault.options);
            faultCommand();
          }),
        step("Process the duplicate", "Each complete line follows the same parser, output or configuration path, and acknowledgment policy.",
          paths.toBoard, 2550)
      ];
      case "bounce": return [
        step("Move the door once", "The physical door moves once while the modeled electrical contact emits five edges.",
          paths.door, 300, () => bounceContact(state.fault.options.debounceMs)),
        step("Observe the accepted PA4 transitions", "The debounce window filters short alternations. Compare the raw edges with the delivered phone history.",
          paths.door, 1500)
      ];
    }
  }

  for (const experiment of experiments) {
    scenarioById.set(experiment.scenario, { ...experiment, id: experiment.scenario, steps: faultSteps(experiment.id) });
  }

  const scenarioActions = Object.freeze({
    send, toggleDoor, toggleManual, setTemperature, setConnection, boot, schedule: scheduleScenarioAction
  });

  function registerScenario(scenario) {
    const { id, title, description, steps, traceCapacity, coldStart } = scenario;
    if (typeof id !== "string" || !id || scenarioById.has(id) || !steps?.length ||
      !steps.every(item => Number.isFinite(item.duration) && item.duration > 0 && typeof item.run === "function")) return false;
    scenarioById.set(id, {
      id, title, description, steps, coldStart: coldStart === true,
      traceCapacity: Number.isFinite(traceCapacity) ? Math.max(220, Math.min(traceCapacity, 2000)) : 220
    });
    return true;
  }

  function selectScenario(id) {
    if (scenarioById.has(id)) resetRuntime(id);
  }

  function startStep(index) {
    state.finished = false;
    const current = scenarioById.get(state.scenario).steps[index];
    state.step = index;
    const duration = typeof current.duration === "function" ? current.duration(state.fault.options) : current.duration;
    stepDeadline = state.clock + duration;
    activity("system", "ready", current.title + ". " + current.description, current.path, null, null, 0);
    current.run(scenarioActions);
  }

  function seek(index) {
    if (!state.scenario || !Number.isInteger(index)) return;
    const scenario = scenarioById.get(state.scenario);
    const end = Math.max(-1, Math.min(index, scenario.steps.length - 1));
    resetRuntime(scenario.id);
    for (let stepIndex = 0; stepIndex <= end; stepIndex++) {
      startStep(stepIndex);
      advance(stepDeadline, false);
    }
    state.finished = end === scenario.steps.length - 1;
    stepDeadline = Infinity;
  }

  function cueStep(index) {
    const scenario = scenarioById.get(state.scenario);
    if (!scenario || !Number.isInteger(index) || index < 0 || index >= scenario.steps.length) return;
    seek(index - 1);
    startStep(index);
  }

  function stepEvent() {
    if (!state.scenario || state.finished) return;
    pause();
    if (stepDeadline === Infinity) {
      startStep(state.step + 1);
      return;
    }
    const prior = state.trace.at(-1);
    do {
      advance(Math.min(scheduled[0]?.when ?? Infinity, nextSample, stepDeadline), true);
    } while (!state.finished && state.trace.at(-1) === prior);
  }

  function previousEvent() {
    if (!state.scenario || state.step < 0) return;
    const target = state.trace.findLast(entry => entry.time < state.clock)?.time;
    resetRuntime(state.scenario);
    if (target === undefined) return;
    startStep(0);
    advance(target, true);
    pause();
  }

  function play() {
    if (state.scenario && stepDeadline === Infinity) {
      const lastStep = scenarioById.get(state.scenario).steps.length - 1;
      if (state.step >= lastStep) seek(-1);
      startStep(state.step + 1);
    }
    state.playing = Boolean(state.scenario);
    state.paused = false;
  }

  function pause() {
    state.playing = false;
    state.paused = true;
  }

  function setSpeed(value) {
    if ([0.5, 1, 2].includes(value)) state.speed = value;
  }

  // A single virtual clock drives the scheduler, replay and phone timestamps.
  // Pausing freezes both protocol packets and periodic samples.
  resetRuntime();
  let lastWallTime = performance.now();
  setInterval(() => {
    const now = performance.now();
    const elapsed = Math.min(now - lastWallTime, 100);
    lastWallTime = now;
    if (state.paused) return;
    advance(state.clock + elapsed * state.speed, state.playing);
    if (dirty || state.clock - lastPublishedClock >= 250) publish();
  }, 35);

  const action = (perform, allowFreePlay = false) => (...args) => {
    if (allowFreePlay) {
      if (!state.initialized && state.step === -1) {
        resetRuntime();
      } else if (state.scenario) {
        // User input leaves the script but lets packets already in transit complete.
        scheduled = scheduled.filter(task => task.scenario !== state.scenario);
        state.scenario = null;
        state.finished = false;
        stepDeadline = Infinity;
        state.step = -1;
      }
      play();
    }
    perform(...args);
    publish();
  };

  return {
    get state() { return state; },
    subscribe(listener) {
      listeners.add(listener);
      listener(state);
      return () => listeners.delete(listener);
    },
    scenarios, formatClock, paths,
    registerScenario,
    getScenario: id => scenarioById.get(id),
    seekStep: action(seek),
    cueStep: action(cueStep),
    stepEvent: action(stepEvent),
    previousEvent: action(previousEvent),
    faults: Object.freeze({
      experiments,
      select: action((id, options) => {
        const experiment = experimentById.get(id);
        if (experiment) resetRuntime(experiment.scenario, normalizeFaultOptions(options));
      }),
      inject: action(injectFault, true)
    }),
    send: action(send, true),
    toggleConnection: action(() => setConnection(!state.connected), true),
    toggleDoor: action(toggleDoor, true),
    toggleManual: action(toggleManual, true),
    toggleLamp: action(() => send("LAMP:" + (state.lampRequested ? "0" : "1")), true),
    togglePlug: action(() => send("PLUG:" + (state.plugRequested ? "0" : "1")), true),
    setTemperature: action(setTemperature, true),
    selectScenario: action(selectScenario),
    play: action(play),
    pause: action(pause),
    resetScenario: action(() => resetRuntime(state.scenario)),
    next: action(() => seek(state.step + 1)),
    previous: action(() => seek(state.step - 1)),
    setSpeed: action(setSpeed),
    free: action(() => resetRuntime())
  };
})();
