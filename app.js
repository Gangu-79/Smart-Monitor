"use strict";

const SERVICE_UUID = "7c4a1000-8d3f-4b9a-a8e2-5c7f2b1d0001";
const TELEMETRY_UUID = "7c4a1001-8d3f-4b9a-a8e2-5c7f2b1d0001";
const DEMO_INTERVAL_MS = 2000;

const elements = {
  demoModeButton: document.querySelector("#demo-mode-button"),
  bluetoothModeButton: document.querySelector("#bluetooth-mode-button"),
  temperatureValue: document.querySelector("#temperature-value"),
  voltageValue: document.querySelector("#voltage-value"),
  temperatureNote: document.querySelector("#temperature-note"),
  voltageNote: document.querySelector("#voltage-note"),
  temperatureUpdated: document.querySelector("#temperature-updated"),
  voltageUpdated: document.querySelector("#voltage-updated"),
  temperatureIndicator: document.querySelector("#temperature-indicator"),
  voltageIndicator: document.querySelector("#voltage-indicator"),
  connectionState: document.querySelector("#connection-state"),
  connectionStateText: document.querySelector("#connection-state-text"),
  connectionDescription: document.querySelector("#connection-description"),
  connectionHint: document.querySelector("#connection-hint"),
  connectionError: document.querySelector("#connection-error"),
  scanButton: document.querySelector("#scan-button"),
  disconnectButton: document.querySelector("#disconnect-button")
};

let mode = "demo";
let demoTimer = null;
let demoTemperature = 23.4;
let demoVoltage = 12.18;
let bluetoothDevice = null;
let telemetryCharacteristic = null;
let isConnecting = false;
let connectionRevision = 0;

function setConnectionState(state, label) {
  elements.connectionState.classList.toggle("is-connected", state === "connected");
  elements.connectionState.classList.toggle("is-error", state === "error");
  elements.connectionStateText.textContent = label;
}

function clearConnectionError() {
  elements.connectionError.hidden = true;
  elements.connectionError.textContent = "";
}

function showConnectionError(message) {
  elements.connectionError.textContent = message;
  elements.connectionError.hidden = false;
  setConnectionState("error", "Connection issue");
}

function getBluetoothUnavailableMessage() {
  if (!window.isSecureContext) {
    return "Web Bluetooth requires a secure page. Open this site on localhost or deploy it over HTTPS.";
  }
  if (!navigator.bluetooth) {
    return "Web Bluetooth is not available in this browser. Try Chrome on Android or desktop.";
  }
  return null;
}

function showTelemetryError(message) {
  elements.connectionError.textContent = message;
  elements.connectionError.hidden = false;
  const isConnected = bluetoothDevice && bluetoothDevice.gatt && bluetoothDevice.gatt.connected;
  setConnectionState(isConnected ? "connected" : "error", isConnected ? "Connected" : "Connection issue");
}

function setMetric(metric, value, error, updatedAt) {
  const isTemperature = metric === "temperature";
  const valueElement = isTemperature ? elements.temperatureValue : elements.voltageValue;
  const noteElement = isTemperature ? elements.temperatureNote : elements.voltageNote;
  const indicatorElement = isTemperature ? elements.temperatureIndicator : elements.voltageIndicator;
  const updatedElement = isTemperature ? elements.temperatureUpdated : elements.voltageUpdated;
  const unit = isTemperature ? "°C" : "V";

  valueElement.replaceChildren();
  if (typeof value === "number" && Number.isFinite(value) && !error) {
    valueElement.append(document.createTextNode(value.toFixed(isTemperature ? 1 : 2)));
    const unitElement = document.createElement("span");
    unitElement.textContent = unit;
    valueElement.append(unitElement);
    noteElement.textContent = mode === "demo" ? "Sample reading · updates automatically" : "Sensor reading";
    noteElement.classList.remove("is-error");
    indicatorElement.classList.add("is-ok");
    indicatorElement.classList.remove("is-error");
    updatedElement.textContent = updatedAt || "Just now";
    return;
  }

  valueElement.append(document.createTextNode("--"));
  const unitElement = document.createElement("span");
  unitElement.textContent = unit;
  valueElement.append(unitElement);
  noteElement.textContent = error || "Waiting for readings";
  noteElement.classList.toggle("is-error", Boolean(error));
  indicatorElement.classList.toggle("is-ok", false);
  indicatorElement.classList.toggle("is-error", Boolean(error));
  updatedElement.textContent = error ? "Unavailable" : "—";
}

function resetReadings() {
  setMetric("temperature", null, null);
  setMetric("voltage", null, null);
}

function updateReadings(telemetry) {
  if (!telemetry || typeof telemetry !== "object" || Array.isArray(telemetry)) {
    throw new Error("The device sent an invalid telemetry packet.");
  }

  const temperature = telemetry.temperatureC;
  const voltage = telemetry.voltageV;
  const temperatureError = typeof telemetry.temperatureError === "string" && telemetry.temperatureError
    ? telemetry.temperatureError
    : null;
  const voltageError = typeof telemetry.voltageError === "string" && telemetry.voltageError
    ? telemetry.voltageError
    : null;

  setMetric("temperature", temperature, temperatureError);
  setMetric("voltage", voltage, voltageError);
  if (mode === "real") {
    clearConnectionError();
    setConnectionState("connected", "Connected");
  }
}

function renderDemoReadings() {
  demoTemperature += (Math.random() - 0.49) * 0.24;
  demoVoltage += (Math.random() - 0.5) * 0.08;
  demoTemperature = Math.max(20, Math.min(27, demoTemperature));
  demoVoltage = Math.max(11.5, Math.min(12.8, demoVoltage));
  setMetric("temperature", demoTemperature, null);
  setMetric("voltage", demoVoltage, null);
}

function stopDemo() {
  if (demoTimer !== null) {
    window.clearInterval(demoTimer);
    demoTimer = null;
  }
}

function startDemo() {
  stopDemo();
  mode = "demo";
  connectionRevision += 1;
  if (telemetryCharacteristic) {
    telemetryCharacteristic.removeEventListener("characteristicvaluechanged", onTelemetryChanged);
  }
  if (bluetoothDevice) {
    bluetoothDevice.removeEventListener("gattserverdisconnected", onDisconnected);
    if (bluetoothDevice.gatt && bluetoothDevice.gatt.connected) {
      bluetoothDevice.gatt.disconnect();
    }
  }
  elements.scanButton.disabled = false;
  elements.scanButton.innerHTML = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m7 7 10 10-5 4V3l5 4L7 17" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg> Scan Bluetooth device';
  bluetoothDevice = null;
  telemetryCharacteristic = null;
  elements.demoModeButton.classList.add("is-selected");
  elements.demoModeButton.setAttribute("aria-pressed", "true");
  elements.bluetoothModeButton.classList.remove("is-selected");
  elements.bluetoothModeButton.setAttribute("aria-pressed", "false");
  elements.scanButton.hidden = true;
  elements.disconnectButton.hidden = true;
  elements.connectionHint.textContent = "Switch to Real Bluetooth to connect your ESP32.";
  elements.connectionDescription.textContent = "Your dashboard is running with sample readings.";
  setConnectionState("demo", "Demo mode");
  clearConnectionError();
  renderDemoReadings();
  demoTimer = window.setInterval(renderDemoReadings, DEMO_INTERVAL_MS);
}

function startRealMode() {
  if (mode === "real") {
    return;
  }
  stopDemo();
  mode = "real";
  connectionRevision += 1;
  elements.demoModeButton.classList.remove("is-selected");
  elements.demoModeButton.setAttribute("aria-pressed", "false");
  elements.bluetoothModeButton.classList.add("is-selected");
  elements.bluetoothModeButton.setAttribute("aria-pressed", "true");
  elements.scanButton.hidden = false;
  elements.disconnectButton.hidden = true;
  elements.connectionDescription.textContent = "Connect to your SmartMonitor ESP32 to see live sensor data.";
  clearConnectionError();
  resetReadings();

  const bluetoothUnavailableMessage = getBluetoothUnavailableMessage();
  if (bluetoothUnavailableMessage) {
    setConnectionState("error", "Bluetooth unavailable");
    elements.connectionHint.textContent = bluetoothUnavailableMessage;
    return;
  }

  setConnectionState("disconnected", "Disconnected");
  elements.connectionHint.textContent = "Select your SmartMonitor from the Bluetooth device picker.";
}

function formatBluetoothError(error) {
  if (error && error.name === "NotFoundError") {
    return "No device selected. Choose SmartMonitor in the device picker to connect.";
  }
  if (error && error.name === "SecurityError") {
    return "Bluetooth requires a secure page. Open this site on localhost or deploy it over HTTPS.";
  }
  if (error && error.name === "NotAllowedError") {
    return "Bluetooth access was not allowed. Check browser permissions and try again.";
  }
  if (error && error.name === "NetworkError") {
    return "Could not connect to SmartMonitor. Make sure the ESP32 is powered on and nearby.";
  }
  return error && error.message
    ? "Bluetooth error: " + error.message
    : "Unable to connect to SmartMonitor. Check that the device is nearby and try again.";
}

function decodeTelemetry(event) {
  const value = event.target.value;
  if (!value) {
    throw new Error("The device sent an empty telemetry packet.");
  }
  const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  if (bytes.length === 5 && bytes[0] !== 0x7b) {
    const packet = new DataView(value.buffer, value.byteOffset, value.byteLength);
    const temperatureRaw = packet.getInt16(0, true);
    const voltageRaw = packet.getUint16(2, true);
    const status = packet.getUint8(4);
    if (status & ~0x03) {
      throw new Error("The ESP32 sent telemetry with unknown sensor status flags.");
    }

    updateReadings({
      temperatureC: temperatureRaw === -32768 ? null : temperatureRaw / 100,
      voltageV: voltageRaw === 65535 ? null : voltageRaw / 1000,
      temperatureError: status & 0x01 ? "DS18B20 unavailable" : null,
      voltageError: status & 0x02 ? "Voltage input out of range" : null
    });
    return;
  }

  const json = new TextDecoder().decode(bytes);
  updateReadings(JSON.parse(json));
}

function onDisconnected() {
  if (mode !== "real") {
    return;
  }
  telemetryCharacteristic = null;
  bluetoothDevice = null;
  elements.disconnectButton.hidden = true;
  elements.scanButton.hidden = false;
  elements.connectionDescription.textContent = "The ESP32 connection ended. Reconnect to resume live readings.";
  elements.connectionHint.textContent = "Select SmartMonitor to reconnect.";
  setConnectionState("disconnected", "Disconnected");
  clearConnectionError();
  resetReadings();
}

async function connectToDevice() {
  if (isConnecting) {
    return;
  }
  const bluetoothUnavailableMessage = getBluetoothUnavailableMessage();
  if (bluetoothUnavailableMessage) {
    showConnectionError(bluetoothUnavailableMessage);
    return;
  }

  isConnecting = true;
  const attemptRevision = connectionRevision;
  elements.scanButton.disabled = true;
  elements.scanButton.textContent = "Connecting…";
  clearConnectionError();
  setConnectionState("disconnected", "Connecting");

  try {
    const device = await navigator.bluetooth.requestDevice({
      filters: [{ services: [SERVICE_UUID] }]
    });
    if (attemptRevision !== connectionRevision || mode !== "real") {
      return;
    }
    bluetoothDevice = device;
    device.addEventListener("gattserverdisconnected", onDisconnected);
    const server = await device.gatt.connect();
    if (attemptRevision !== connectionRevision || mode !== "real") {
      device.gatt.disconnect();
      return;
    }
    const service = await server.getPrimaryService(SERVICE_UUID);
    if (attemptRevision !== connectionRevision || mode !== "real") {
      device.gatt.disconnect();
      return;
    }
    telemetryCharacteristic = await service.getCharacteristic(TELEMETRY_UUID);
    telemetryCharacteristic.addEventListener("characteristicvaluechanged", onTelemetryChanged);
    await telemetryCharacteristic.startNotifications();
    if (attemptRevision !== connectionRevision || mode !== "real") {
      device.gatt.disconnect();
      return;
    }
    setConnectionState("connected", "Connected");
    elements.connectionDescription.textContent = "Receiving live sensor data from " + (device.name || "SmartMonitor") + ".";
    elements.connectionHint.textContent = "Readings update automatically from your ESP32.";
    elements.scanButton.hidden = true;
    elements.disconnectButton.hidden = false;

    const initialValue = await telemetryCharacteristic.readValue();
    if (initialValue.byteLength > 0) {
      decodeTelemetry({ target: { value: initialValue } });
    }
  } catch (error) {
    if (attemptRevision !== connectionRevision || mode !== "real") {
      return;
    }
    if (bluetoothDevice && bluetoothDevice.gatt && bluetoothDevice.gatt.connected) {
      bluetoothDevice.gatt.disconnect();
    }
    bluetoothDevice = null;
    telemetryCharacteristic = null;
    resetReadings();
    elements.connectionDescription.textContent = "Connect to your SmartMonitor ESP32 to see live sensor data.";
    elements.connectionHint.textContent = "Select your SmartMonitor from the Bluetooth device picker.";
    showConnectionError(formatBluetoothError(error));
  } finally {
    isConnecting = false;
    elements.scanButton.disabled = false;
    elements.scanButton.innerHTML = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m7 7 10 10-5 4V3l5 4L7 17" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg> Scan Bluetooth device';
  }
}

function onTelemetryChanged(event) {
  try {
    decodeTelemetry(event);
  } catch (error) {
    showTelemetryError(error instanceof SyntaxError
      ? "The ESP32 sent telemetry in an invalid format. Check that its firmware matches this dashboard."
      : error.message);
  }
}

function disconnectDevice() {
  if (bluetoothDevice && bluetoothDevice.gatt && bluetoothDevice.gatt.connected) {
    bluetoothDevice.gatt.disconnect();
    return;
  }
  onDisconnected();
}

elements.demoModeButton.addEventListener("click", startDemo);
elements.bluetoothModeButton.addEventListener("click", startRealMode);
elements.scanButton.addEventListener("click", connectToDevice);
elements.disconnectButton.addEventListener("click", disconnectDevice);
startDemo();
