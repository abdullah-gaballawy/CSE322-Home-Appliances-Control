(() => {
  const root = document.getElementById('firmware-xray');
  const sim = window.Sim;
  if (!root || !sim) return;

  const find = selector => root.querySelector(selector);
  const list = selector => [...root.querySelectorAll(selector)];
  const scenarioButtons = list('[data-xray-scenario]');
  const nodeButtons = list('[data-xray-node]');
  const registerButtons = list('[data-xray-register], [data-xray-inspect]');
  const controls = Object.fromEntries(list('[data-xray-action]').map(button => [button.dataset.xrayAction, button]));
  const knownScenarios = new Set(scenarioButtons.map(button => button.dataset.xrayScenario));
  const schematic = find('.xray-schematic');
  const history = find('[data-xray-history]');
  const values = find('[data-xray-inspector-values]');
  const time = find('[data-xray-clock]');
  const mode = find('[data-xray-mode]');
  const parser = find('[data-xray-parser]');
  const stageReadout = find('[data-xray-stage]');
  const eventReadout = find('[data-xray-event]');
  const inspectorTitle = find('[data-xray-inspector-title]');
  const inspectorCopy = find('[data-xray-inspector-copy]');
  const inspectorSource = find('[data-xray-inspector-source]');
  const playLabel = controls.play.querySelector('span');
  const speed = find('#xray-speed');

  const stageNames = {
    idle: 'Ready', ready: 'Ready', boot: 'Boot', peripherals: 'Initialize', link: 'Link state',
    app: 'Compose ASCII', bluetooth: 'Bluetooth', uart: 'UART1 RX', parse: 'Parse LF line',
    gpio: 'GPIO', relay: 'Relay changes', load: 'Load state', adc: 'ADC sample',
    compare: 'Compare', boardTx: 'UART1 TX', phoneRx: 'Phone RX', ack: 'Confirmed',
    status: 'Status', blocked: 'Blocked', diagnostic: 'Rejected', local: 'Input changes',
  };
  const stageNodes = {
    boot: ['cpu'], peripherals: ['rx', 'cpu', 'adc', 'gpio'], link: ['app', 'bt'],
    app: ['app'], uart: ['bt', 'rx'], parse: ['rx', 'cpu'], relay: ['gpio', 'device'],
    load: ['device'], adc: ['adc', 'cpu'], compare: ['adc', 'cpu', 'compare'],
    boardTx: ['cpu', 'tx'], phoneRx: ['bt', 'app'], ack: ['app'], status: ['cpu', 'app'],
    blocked: ['app'], diagnostic: ['cpu'],
  };
  const gpioNames = {
    lamp: 'PA2 / lamp relay', plug: 'PA3 / plug relay', door: 'PA4 / door input',
    temperature: 'PE3 / AIN0',
  };
  const switchState = value => value === null || value === undefined ? 'Unknown' : value ? 'On' : 'Off';
  const temperature = value => value === null || value === undefined ? 'Unknown' : value.toFixed(1) + ' °C';
  const doorState = value => value === null || value === undefined ? 'Unknown' : value ? 'Open' : 'Closed';
  const stateName = record => record ? record.state.replaceAll('-', ' ') : 'Waiting';
  const wireText = record => {
    if (!record) return '—';
    if (record.wire === false) return 'Conceptual fields or diagnostic';
    return record.text.length > 34 ? record.text.slice(0, 34) + '…' : record.text + ' [LF]';
  };

  const views = {
    gpio: {
      title: 'GPIO DATA, DIR & DEN',
      copy: 'DATA reflects the logical port state. DIR selects input or output. DEN enables the digital path. During bounce, PA4 reflects the simulated raw contact.',
      source: 'executeCommand() · toggleDoor()',
      rows: state => [
        ['DATA', state.initialized ? `PA2 ${switchState(state.lampRelay)} · PA3 ${switchState(state.plugRelay)} · PA4 ${doorState(state.fault?.contact?.rawOpen ?? state.doorOpen)}` : 'Controller off'],
        ['DIR', 'PA2 output · PA3 output · PA4 input'],
        ['DEN', 'PA2, PA3 and PA4 digital roles'],
        ['Polarity', 'Relay drive and switch voltage depend on wiring'],
      ],
    },
    uart: {
      title: 'UART1 receive and transmit',
      copy: 'The board collects ASCII characters through line feed. Its receive pin connects to the module’s transmit pin, and its transmit pin connects to the module’s receive pin.',
      source: 'startCommand() · transmit()',
      rows: state => [
        ['RX wiring', 'HC-05 TXD → PB0 / U1Rx'],
        ['TX wiring', 'PB1 / U1Tx → HC-05 RXD'],
        ['Frame', '9600 baud · ASCII · LF delimiter'],
        ['App attempt', wireText(state.outbound.at(-1)) + ' · ' + stateName(state.outbound.at(-1))],
        ['Board output', wireText(state.inbound.at(-1)) + ' · ' + stateName(state.inbound.at(-1))],
      ],
    },
    adc: {
      title: 'ADC sample and conversion',
      copy: 'The LM35 changes its output by about 10 mV per °C. This illustration assumes a 3.3 V reference and an ideal 12-bit conversion.',
      source: 'sampleTemperature()',
      rows: state => {
        const mv = Math.round(state.measuredTemperature * 10);
        const count = Math.round(Math.min(3300, Math.max(0, mv)) * 4095 / 3300);
        return [
          ['Input', 'LM35 → PE3 / AIN0'],
          ['Nominal V', state.initialized ? mv + ' mV' : '—'],
          ['Ideal count', state.initialized ? count + ' / 4095' : '—'],
          ['Last sample', state.initialized ? temperature(state.measuredTemperature) : '—'],
          ['Cadence', 'One sample per simulated second'],
        ];
      },
    },
    compare: {
      title: 'Temperature threshold',
      copy: 'The board activates the alarm above the configured limit and clears it at or below the limit. An ALARM line reports a change.',
      source: 'sampleTemperature() · evaluateAlarm()',
      rows: state => [
        ['Condition', 'sample > limit'],
        ['Board sample', state.initialized ? temperature(state.measuredTemperature) : '—'],
        ['Board limit', state.limit + ' °C'],
        ['Board alarm', state.initialized ? (state.alarm ? 'Active' : 'Clear') : 'Waiting'],
        ['Phone alarm', state.app.alarm === null ? 'Unknown' : state.app.alarm ? 'Active' : 'Clear'],
      ],
    },
    parser: {
      title: 'Command parser and dispatch',
      copy: 'Once UART1 receives a complete line, the parser validates a command before firmware touches a relay or limit. A valid LAMP:1 requests the PA2 relay path and receives ACK:LAMP:1 when delivery succeeds.',
      source: 'parseCommand() · executeCommand() · acknowledge()',
      rows: state => [
        ['Frame ending', 'Line feed (LF)'],
        ['Latest line', wireText(state.outbound.at(-1))],
        ['Lifecycle', stateName(state.outbound.at(-1))],
        ['Response', state.app.lastAck || 'No confirmation yet'],
      ],
    },
    phone: {
      title: 'Phone request and receipt',
      copy: 'The app creates a line. It confirms the requested state after successful acknowledgment, and stamps each door event with its own receipt clock.',
      source: 'send() · acknowledge() · toggleDoor() · sendStatus()',
      rows: state => [
        ['Latest ACK', state.app.lastAck || '—'],
        ['Lamp relay', switchState(state.app.lampRelay)],
        ['Last reported', temperature(state.app.temperature) + (state.app.temperatureStale ? ' · stale' : '')],
        ['Door receipt', state.history.length ? sim.formatClock(state.history.at(-1).time) : 'No door events'],
        ['Board snapshot', state.app.fresh ? 'Current' : 'Stale or awaiting sync'],
      ],
    },
    transport: {
      title: 'HC-05 serial bridge',
      copy: 'The link carries app commands toward UART1 and sends board messages back to the phone. Packets from an interrupted Bluetooth session cannot confirm a later session.',
      source: 'setConnection() · startCommand() · transmit()',
      rows: state => [
        ['Link', state.connected ? 'Connected' : 'Disconnected'],
        ['App → MCU', 'HC-05 TXD → PB0 / U1Rx'],
        ['MCU → App', 'PB1 / U1Tx → HC-05 RXD'],
        ['Board snapshot', state.app.fresh ? 'Current' : 'Stale or awaiting sync'],
      ],
    },
    device: {
      title: 'Outputs and physical indications',
      copy: 'PA2 drives the lamp relay and PA3 drives the socket relay. The lamp stays lit whenever either parallel path is closed. The magnetic door switch changes the PA4 input.',
      source: 'executeCommand() · toggleManual() · toggleDoor()',
      rows: state => [
        ['Lamp relay', switchState(state.lampRelay)],
        ['Wall switch', state.manualClosed ? 'Closed' : 'Open'],
        ['Lamp', state.actualLamp ? 'Illuminated' : 'Dark'],
        ['Socket', state.plugPowered ? 'Powered' : 'Unpowered'],
        ['Door', doorState(state.doorOpen)],
      ],
    },
  };

  let register = 'gpio';
  let currentInspectorKey = '';
  let previousState;
  let previousActivity;
  let traceKey = '';

  function text(element, value) {
    if (element.textContent !== value) element.textContent = value;
  }

  function setUnavailable(button, unavailable) {
    const attribute = String(Boolean(unavailable));
    if (button.getAttribute('aria-disabled') !== attribute) button.setAttribute('aria-disabled', attribute);
  }

  function relatedEvents(state, scenario) {
    if (!scenario) return state.trace;
    const kinds = scenario === 'door' ? ['door'] : scenario === 'temperature'
      ? ['temperature', 'alarm', 'command', 'ack'] : ['command', 'ack'];
    return state.trace.filter(event => kinds.includes(event.kind) || event.stage === 'idle' || event.kind === 'fault');
  }

  function activeNodes(event) {
    switch (event?.stage) {
      case 'bluetooth': return event.from === 'uart' ? ['tx', 'bt'] : ['app', 'bt'];
      case 'gpio': return event.kind === 'door' ? ['device', 'gpio', 'cpu'] : ['cpu', 'gpio'];
      case 'local': return event.kind === 'temperature' ? ['compare', 'adc'] : ['device'];
      default: return stageNodes[event?.stage] ?? [];
    }
  }

  function renderEvent(event, scenario) {
    const rejected = event?.kind === 'fault' ? 'Diagnostic' : 'Ready';
    const key = event?.stage === 'gpio' && event.kind === 'command' ? 'Validated → GPIO' : stageNames[event?.stage] ?? rejected;
    const pin = event?.stage === 'gpio' && gpioNames[scenario] ? ' · ' + gpioNames[scenario] : '';
    const active = activeNodes(event);
    text(stageReadout, key.toUpperCase() + pin);
    text(eventReadout, event?.text ?? 'Waiting for a command or input change.');
    for (const button of nodeButtons) button.dataset.active = String(active.includes(button.dataset.xrayNode));
    schematic.dataset.signal = active.length ? 'active' : 'idle';
    const parseState = { uart: 'Reading bytes', parse: 'LF received', gpio: 'Dispatch', relay: 'Output applied', ack: 'Confirmed' };
    text(parser, parseState[event?.stage] ?? 'Awaiting LF');
  }

  function renderHistory(events) {
    const recent = events.slice(-5).reverse();
    const key = recent.map(event => event.id).join(':');
    if (traceKey === key) return;
    traceKey = key;
    const fragment = document.createDocumentFragment();
    for (const event of recent) {
      const row = document.createElement('li');
      const stamp = document.createElement('time');
      const label = document.createElement('strong');
      const detail = document.createElement('span');
      stamp.textContent = sim.formatClock(event.time);
      label.textContent = stageNames[event.stage] ?? event.stage;
      detail.textContent = event.text;
      row.dataset.stage = event.stage;
      row.append(stamp, label, detail);
      fragment.append(row);
    }
    history.replaceChildren(fragment);
  }

  function renderInspector(state) {
    const view = views[register];
    const entries = view.rows(state);
    const key = JSON.stringify([register, entries]);
    if (key === currentInspectorKey) return;
    const changedRegister = register !== inspectorTitle.dataset.register;
    currentInspectorKey = key;
    if (changedRegister) {
      inspectorTitle.dataset.register = register;
      text(inspectorTitle, view.title);
      text(inspectorCopy, view.copy);
      const source = document.createElement('code');
      source.textContent = view.source;
      inspectorSource.replaceChildren('Simulator source · ', source);
      for (const button of registerButtons) {
        button.setAttribute('aria-pressed', String((button.dataset.xrayRegister || button.dataset.xrayInspect) === register));
      }
    }
    const rows = document.createElement('dl');
    for (const [name, value] of entries) {
      const row = document.createElement('div');
      const title = document.createElement('dt');
      const detail = document.createElement('dd');
      row.className = 'xray-register-row';
      title.textContent = name;
      detail.textContent = value;
      row.append(title, detail);
      rows.append(row);
    }
    values.replaceChildren(rows);
  }

  function render(state) {
    if (previousState !== state) {
      previousState = state;
      previousActivity = null;
      currentInspectorKey = '';
      traceKey = '';
    }
    const scenario = knownScenarios.has(state.scenario) ? state.scenario : null;
    for (const button of scenarioButtons) {
      const selected = button.dataset.xrayScenario === scenario;
      if (button.getAttribute('aria-pressed') !== String(selected)) button.setAttribute('aria-pressed', String(selected));
    }
    text(time, sim.formatClock(state.clock));
    text(mode, !scenario ? 'LIVE OBSERVATION' : state.finished ? 'REPLAY COMPLETE' : state.paused ? 'CLOCK PAUSED' : 'TRACE PLAYING');
    text(playLabel, !scenario || state.step < 0 ? 'Play' : state.finished ? 'Replay' : state.paused ? 'Resume' : 'Playing');
    setUnavailable(controls.play, scenario && !state.paused);
    setUnavailable(controls.pause, !scenario || state.paused);
    setUnavailable(controls.previous, !scenario || (state.step < 0 && state.clock === 0));
    setUnavailable(controls.next, scenario && state.finished);
    setUnavailable(controls.reset, !scenario);
    if (speed.value !== String(state.speed)) speed.value = String(state.speed);

    const events = relatedEvents(state, scenario);
    const recent = events.at(-1) ?? state.activity;
    if (recent !== previousActivity) {
      previousActivity = recent;
      renderEvent(recent, scenario);
    }
    renderHistory(events);
    renderInspector(state);
  }

  function ensureScenario() {
    if (!knownScenarios.has(sim.state.scenario)) sim.selectScenario('lamp');
  }

  function stepTrace(advance, fallback) {
    if (!advance) {
      fallback();
      return;
    }
    const eventId = () => relatedEvents(sim.state, sim.state.scenario).at(-1)?.id;
    const original = eventId();
    do {
      const { clock, step } = sim.state;
      advance();
      if (sim.state.clock === clock && sim.state.step === step) break;
    } while (!sim.state.finished && eventId() === original);
  }

  for (const button of scenarioButtons) button.addEventListener('click', () => sim.selectScenario(button.dataset.xrayScenario));
  for (const button of registerButtons) button.addEventListener('click', () => {
    register = button.dataset.xrayRegister || button.dataset.xrayInspect;
    renderInspector(sim.state);
  });
  const actions = {
    play() { ensureScenario(); sim.play(); },
    pause() { sim.pause(); },
    previous() { stepTrace(sim.previousEvent, sim.previous); },
    next() { ensureScenario(); stepTrace(sim.stepEvent, sim.next); },
    reset() { sim.resetScenario(); },
  };
  for (const [action, run] of Object.entries(actions)) {
    controls[action].addEventListener('click', () => {
      if (controls[action].getAttribute('aria-disabled') !== 'true') run();
    });
  }
  speed.addEventListener('change', () => sim.setSpeed(Number(speed.value)));
  sim.subscribe(render);
})();
