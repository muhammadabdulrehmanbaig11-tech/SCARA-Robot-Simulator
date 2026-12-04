/** Original, independent Nano/Web Serial add-on for Skipper Chen's simulator. */
export function setupNano({getPose, setTarget, setHeight, setControlMode, pickObject, releaseObject, stopMotion}) {
  const root = document.createElement('section');
  root.className = 'nano-addon';
  root.innerHTML = `<div class="nano-heading"><strong>ARDUINO NANO · USB CONTROL</strong><span id="nanoStatus" role="status">Disconnected</span></div>
  <div class="nano-actions"><button type="button" id="nanoConnect" class="secondary">Connect Nano</button><button type="button" id="nanoDisconnect" class="secondary" disabled>Disconnect</button></div>
  <div class="nano-actions" role="group" aria-label="Nano movement mode"><button type="button" id="nanoXY" class="secondary" aria-pressed="true">XY movement</button><button type="button" id="nanoZ" class="secondary" aria-pressed="false">Z movement</button></div>
  <label class="nano-slider">Joystick sensitivity <output id="nanoSensitivityValue">35%</output><input id="nanoSensitivity" type="range" min="5" max="100" value="35" step="5"></label>
  <div class="nano-readings"><span>X <b id="nanoX">—</b></span><span>Y <b id="nanoY">—</b></span><span>SW <b id="nanoSW">—</b></span><span>B1 <b id="nanoB1">—</b></span><span>B2 <b id="nanoB2">—</b></span></div>
  <p id="nanoDiagnostic" class="nano-help" aria-live="polite">Serial diagnostics: waiting to connect</p>
  <p class="nano-help">Joystick: XY movement · Press SW once to toggle XY/Z · In Z mode, forward raises and backward lowers · B1: pick / close · B2: release / open. Keep joystick centred during connection. Chrome or Edge on HTTPS/localhost.</p>`;
  const aside = document.querySelector('aside.controls');
  if (!aside) throw new Error('Original controls sidebar not found');
  aside.append(root);
  const el = id => root.querySelector('#' + id);
  let port = null, reader = null, closing = false, connected = false;
  let movementMode = "XY", prevB1 = false, prevB2 = false, prevSW = false, armed = false, moving = false;
  let lastPacket = 0, lastTick = 0, lastB1 = -Infinity, lastB2 = -Infinity, lastToggle = -Infinity;
  let neutralX = 512, neutralY = 512, samples = 0;
  let lastX = 512, lastY = 512;
  let accumulatedX = 0, accumulatedY = 0, accumulatedZ = 0;
  let buffered = '';
  let rxBytes = 0, validPackets = 0, invalidLines = 0, lastError = '';
  const diagnostic = message => { el('nanoDiagnostic').textContent = message; };
  const updateDiagnostics = () => diagnostic(`Bytes: ${rxBytes} · Valid packets: ${validPackets} · Rejected lines: ${invalidLines}${lastError ? ' · ' + lastError : ''}`);
  const status = (message, error = false) => { el('nanoStatus').textContent = message; el('nanoStatus').style.color = error ? '#ff8d88' : ''; };
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const deadzone = n => Math.abs(n) < 0.15 ? 0 : Math.sign(n) * (Math.abs(n) - 0.15) / 0.85;
  const axis = (raw, center) => deadzone(clamp((raw - center) / 511, -1, 1));
  el('nanoSensitivity').addEventListener('input', () => { el('nanoSensitivityValue').textContent = el('nanoSensitivity').value + '%'; });
  function changeMode(next) {
    movementMode = next;
    accumulatedX = accumulatedY = accumulatedZ = 0;
    if (moving) stopMotion();
    moving = false;
    el('nanoXY').setAttribute('aria-pressed', String(next === 'XY'));
    el('nanoZ').setAttribute('aria-pressed', String(next === 'Z'));
    setControlMode(next);
  }
  el('nanoXY').onclick = () => changeMode('XY');
  el('nanoZ').onclick = () => changeMode('Z');
  function haltManual() {
    if (moving) stopMotion();
    moving = false;
    accumulatedX = accumulatedY = accumulatedZ = 0;
  }
  function packet(data) {
    if (!data || !Number.isFinite(data.x) || !Number.isFinite(data.y)) return;
    const x = clamp(Math.round(data.x), 0, 1023), y = clamp(Math.round(data.y), 0, 1023);
    const b1 = data.b1 === 1 || data.b1 === true;
    const b2 = data.b2 === 1 || data.b2 === true;
    const sw = data.sw === 1 || data.sw === true;
    lastPacket = performance.now();
    validPackets++;
    if (el('nanoStatus').textContent === 'No serial data' || el('nanoStatus').textContent.startsWith('Invalid serial')) status(samples < 20 ? 'Connected · calibrating neutral' : 'Connected');
    if (validPackets % 10 === 1) updateDiagnostics();
    if (samples < 20 && !b1 && !b2 && !sw) { neutralX = (neutralX * samples + x) / (samples + 1); neutralY = (neutralY * samples + y) / (samples + 1); samples++; }
    lastX = x; lastY = y;
    el('nanoX').textContent = x; el('nanoY').textContent = y;
    el('nanoB1').textContent = Number(b1); el('nanoB2').textContent = Number(b2); el('nanoSW').textContent = Number(sw);
    const now = performance.now();
    // Require a released packet after calibration or a serial interruption.
    if (samples >= 20 && !armed && !b1 && !b2 && !sw) armed = true;
    if (armed) {
      if (sw && !prevSW && now - lastToggle > 220) { lastToggle = now; changeMode(movementMode === 'XY' ? 'Z' : 'XY'); }
      if (b1 && !b2 && !prevB1 && now - lastB1 > 220) { lastB1 = now; haltManual(); pickObject(); }
      if (b2 && !b1 && !prevB2 && now - lastB2 > 220) { lastB2 = now; haltManual(); releaseObject(); }
    }
    prevB1 = b1; prevB2 = b2; prevSW = sw;
  }
  async function readLoop() {
    const decoder = new TextDecoder();
    try {
      while (port && !closing) {
        reader = port.readable.getReader();
        try {
          while (!closing) {
            const {value, done} = await reader.read();
            if (done) break;
            rxBytes += value.byteLength;
            buffered += decoder.decode(value, {stream:true});
            if (buffered.length > 4096) { buffered = ''; invalidLines++; lastError = 'Input buffer exceeded 4096 characters'; updateDiagnostics(); }
            let idx;
            while ((idx = buffered.indexOf('\n')) !== -1) {
              const line = buffered.slice(0, idx).trim(); buffered = buffered.slice(idx + 1);
              if (line) {
                try {
                  const data = JSON.parse(line);
                  if (!data || !Number.isFinite(data.x) || !Number.isFinite(data.y)) throw new Error('x/y missing or nonnumeric');
                  packet(data);
                } catch (err) {
                  invalidLines++; lastError = `Last rejected line: ${line.slice(0, 80)} (${err.message})`;
                  status('Invalid serial data', true); updateDiagnostics();
                }
              }
            }
          }
        } finally { reader.releaseLock(); reader = null; }
        if (!port.readable) break;
      }
    } catch (err) { if (!closing) { lastError = 'Serial read error: ' + err.message; updateDiagnostics(); status(lastError, true); } }
    finally { haltManual(); armed = false; connected = false; el('nanoConnect').disabled = false; el('nanoDisconnect').disabled = true; if (!closing && !lastError) status('Disconnected'); }
  }
  async function disconnect() {
    closing = true; connected = false; haltManual(); armed = false;
    try { if (reader) await reader.cancel(); } catch (_) {}
    // Wait for reader.releaseLock() before closing the port.
    for (let i = 0; reader && i < 50; i++) await new Promise(r => setTimeout(r, 10));
    try { if (port) await port.close(); } catch (_) {}
    port = null; closing = false; buffered = ''; prevB1 = prevB2 = prevSW = false;
    el('nanoConnect').disabled = false; el('nanoDisconnect').disabled = true; status('Disconnected');
  }
  el('nanoConnect').onclick = async () => {
    if (!('serial' in navigator)) { status('Web Serial unavailable: use Chrome/Edge on HTTPS or localhost', true); return; }
    try {
      port = await navigator.serial.requestPort();
      await port.open({baudRate:9600});
      closing = false; connected = true; samples = 0; neutralX = neutralY = 512; armed = false; prevB1 = prevB2 = prevSW = false; lastB1 = lastB2 = lastToggle = -Infinity; changeMode("XY");
      rxBytes = validPackets = invalidLines = 0; lastError = ''; buffered = ''; updateDiagnostics();
      lastPacket = performance.now(); lastTick = lastPacket;
      el('nanoConnect').disabled = true; el('nanoDisconnect').disabled = false;
      status('Connected · calibrating neutral');
      void readLoop();
    } catch (err) { port = null; connected = false; status('Connection failed: ' + err.message, true); }
  };
  el('nanoDisconnect').onclick = () => { void disconnect(); };
  navigator.serial?.addEventListener('disconnect', () => { if (port) void disconnect(); });
  function tick(now) {
    requestAnimationFrame(tick);
    if (!connected) { lastTick = now; return; }
    if (now - lastPacket > 500) {
      haltManual(); armed = false;
      if (el('nanoStatus').textContent !== 'No serial data') { status('No serial data', true); updateDiagnostics(); }
      lastTick = now; return;
    }
    if (samples >= 20 && el('nanoStatus').textContent === 'Connected · calibrating neutral') status('Connected');
    if (!armed || samples < 20) { lastTick = now; return; }
    const dt = clamp((now - (lastTick || now)) / 1000, 0, .05); lastTick = now;
    const speed = Number(el('nanoSensitivity').value) / 100;
    const dx = axis(lastX, neutralX), dy = -axis(lastY, neutralY);
    if (movementMode === 'Z') {
      if (!dy) { haltManual(); return; }
      moving = true;
      accumulatedZ += dy * 65 * speed * dt;
      if (Math.abs(accumulatedZ) >= .4) {
        const pose = getPose();
        setHeight(clamp(pose.height + accumulatedZ, 12, 100));
        accumulatedZ = 0;
      }
      return;
    }
    if (!dx && !dy) { haltManual(); return; }
    moving = true;
    const magnitude = Math.max(1, Math.hypot(dx,dy));
    accumulatedX += dx / magnitude * 160 * speed * dt;
    accumulatedY += dy / magnitude * 160 * speed * dt;
    if (Math.hypot(accumulatedX, accumulatedY) >= .45) {
      const pose = getPose();
      setTarget(pose.x + accumulatedX, pose.y + accumulatedY);
      accumulatedX = accumulatedY = 0;
    }
  }
  requestAnimationFrame(tick);
}
