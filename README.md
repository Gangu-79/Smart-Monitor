# Smart Monitor

A responsive three-feature dashboard for live temperature and voltage readings from an ESP32 over Bluetooth Low Energy (BLE). It runs immediately in Demo Mode and can switch to a real ESP32 connection without showing sample values in hardware mode.

## Features

- **Temperature monitoring:** live Celsius readings and DS18B20 sensor error messages.
- **Voltage monitoring:** live voltage readings and input error messages.
- **Bluetooth connection:** discover and connect to a device named `SmartMonitor`, display connection state, and disconnect.
- **Demo Mode:** clearly labeled sample readings update automatically every two seconds.

## Run locally

Web Bluetooth requires a secure context. `http://localhost` is considered secure by supported browsers.

1. Open a terminal in this project folder.
2. Start a local static web server. For example, with Python:

   ```powershell
   py -m http.server 8000
   ```

3. Open `http://localhost:8000` in Chrome.
4. The dashboard starts in Demo Mode. Select **Real Bluetooth** to connect to hardware.

You can also use another static server, provided it serves the project files and the page is opened at `localhost`.

## Real Bluetooth mode (MicroPython)

The ESP32 firmware is Python (`firmware/SmartMonitor/main.py`); no Arduino or C++ sketch is used.

1. Install a current MicroPython firmware image for your ESP32 and connect its USB serial port. Follow the [MicroPython ESP32 setup guide](https://docs.micropython.org/en/latest/esp32/tutorial/intro.html).
2. Install `mpremote` on your computer: `py -m pip install mpremote`.
3. Install the MicroPython OneWire and DS18x20 drivers on the board:

   ```powershell
   mpremote mip install github:micropython/micropython-lib/micropython/drivers/bus/onewire/onewire.py
   mpremote mip install github:micropython/micropython-lib/micropython/drivers/sensor/ds18x20/ds18x20.py
   ```

4. Copy the firmware to the board and reset it:

   ```powershell
   mpremote fs cp firmware/SmartMonitor/main.py :main.py
   mpremote reset
   ```

5. Wire the sensors as described below. Keep the ESP32 powered and nearby. In Chrome, choose **Real Bluetooth** → **Scan Bluetooth device**. Select **SmartMonitor** in the device picker and allow the Bluetooth connection.
6. To end the session, select **Disconnect**.

The installed `onewire` module uses the `_onewire` support module provided by compatible ESP32 MicroPython builds. If it cannot be imported, use an ESP32 MicroPython build that includes `_onewire`. The firmware prints sensor and BLE errors to its serial REPL and sends sensor-error flags to the dashboard.

Supported browsers must implement Web Bluetooth: current Chrome on Android and desktop Chrome are typical choices. Web Bluetooth is not available in every browser or on every platform, and requires localhost or HTTPS. The device picker is provided by the browser; this page does not perform background or unrestricted Bluetooth scans.

## BLE protocol

The firmware and website share these UUIDs:

| BLE item | UUID |
| --- | --- |
| Primary service | `7c4a1000-8d3f-4b9a-a8e2-5c7f2b1d0001` |
| Telemetry characteristic | `7c4a1001-8d3f-4b9a-a8e2-5c7f2b1d0001` |

The characteristic supports **Read** and **Notify**. The MicroPython firmware sends a compact five-byte packet, which fits within the default BLE notification size:

| Bytes | Meaning |
| --- | --- |
| 0–1 | Signed little-endian temperature in hundredths of °C; `-32768` means unavailable |
| 2–3 | Unsigned little-endian voltage in millivolts; `65535` means unavailable |
| 4 | Status bits: bit 0 is DS18B20 error; bit 1 is voltage input error |

Notifications are sent about once per second. The dashboard also accepts JSON telemetry from older firmware:

```json
{
  "temperatureC": 23.5,
  "voltageV": 12.18,
  "temperatureError": null,
  "voltageError": null
}
```

Unavailable values in the JSON format are `null` and have a corresponding non-empty error string. The device advertises as `SmartMonitor`.

## Sensor wiring and voltage safety

### DS18B20

- Sensor data → ESP32 GPIO 4.
- Add a **4.7 kΩ pull-up resistor** between data and 3.3 V.
- Sensor VDD → 3.3 V; GND → ESP32 GND. Check the sensor pinout before wiring.

### Voltage measurement

The example MicroPython firmware uses a resistor divider and the classic ESP32's ADC1 GPIO 34:

- Measured positive input → **100 kΩ** resistor → GPIO 34.
- GPIO 34 → **15 kΩ** resistor → common ground.
- Measured source negative → common ground shared with ESP32.
- A **100 nF capacitor** from GPIO 34 to ground can help stabilize ADC readings.

This divider reduces the input by about 7.67×. The example firmware is intended for a measured input of **0–20 V maximum**; it reports an error above that range and when the ADC approaches its upper measurement limit. Verify resistor tolerances, board limits, and wiring for your specific hardware. Calibrate readings against a trusted multimeter because ESP32 ADC accuracy varies by board.

**Never connect battery voltage directly to an ESP32 pin.** A divider can still expose the pin to damaging voltage if miswired or used above its rated range. Disconnect power before wiring, check the divider output with a multimeter before connecting GPIO 34, and use suitable isolation/protection and a properly rated sensor for higher voltages or hazardous sources. Do not measure mains voltage with this circuit.

With a simple divider, an input reading of 0 V may be a valid measurement and cannot reliably be distinguished from an absent sensor. Verify the sensor wiring if a zero value is unexpected.

## HTTPS deployment

For deployment, serve the site over **HTTPS**. Browsers block Web Bluetooth on ordinary non-localhost HTTP origins. A TLS-enabled static host is suitable; no backend is required. After deployment, open the secure URL in a supported browser and grant Bluetooth access when prompted.

## Project files

- `index.html` — dashboard layout and accessible controls.
- `styles.css` — responsive visual design.
- `app.js` — demo readings, mode switching, Web Bluetooth, and telemetry handling.
- `firmware/SmartMonitor/main.py` — matching ESP32 MicroPython firmware.
