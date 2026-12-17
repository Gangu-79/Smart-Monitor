#include <Arduino.h>
#include <BLEDevice.h>
#include <BLE2902.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <OneWire.h>
#include <DallasTemperature.h>

// Keep in sync with SERVICE_UUID and TELEMETRY_UUID in app.js.
static const char *DEVICE_NAME = "SmartMonitor";
static const char *SERVICE_UUID = "7c4a1000-8d3f-4b9a-a8e2-5c7f2b1d0001";
static const char *TELEMETRY_UUID = "7c4a1001-8d3f-4b9a-a8e2-5c7f2b1d0001";

static const uint8_t ONE_WIRE_PIN = 4;
static const uint8_t VOLTAGE_ADC_PIN = 34;  // ADC1 input-only pin on the classic ESP32.
static const float DIVIDER_TOP_OHMS = 100000.0f;
static const float DIVIDER_BOTTOM_OHMS = 15000.0f;
static const float DIVIDER_RATIO =
    (DIVIDER_TOP_OHMS + DIVIDER_BOTTOM_OHMS) / DIVIDER_BOTTOM_OHMS;
static const float VOLTAGE_MAX_INPUT = 20.0f;
static const uint32_t ADC_NEAR_FULL_SCALE_MILLIVOLTS = 3050;
static const uint32_t SAMPLE_INTERVAL_MS = 1000;

OneWire oneWire(ONE_WIRE_PIN);
DallasTemperature temperatureSensor(&oneWire);
BLECharacteristic *telemetryCharacteristic = nullptr;
uint32_t lastSampleAt = 0;

String jsonNumberOrNull(float value, uint8_t decimalPlaces) {
  if (!isfinite(value)) {
    return "null";
  }
  return String(value, decimalPlaces);
}

void publishTelemetry() {
  temperatureSensor.requestTemperatures();
  const float temperatureC = temperatureSensor.getTempCByIndex(0);
  const bool temperatureOk =
      isfinite(temperatureC) && temperatureC != DEVICE_DISCONNECTED_C;

  const uint32_t pinMillivolts = analogReadMilliVolts(VOLTAGE_ADC_PIN);
  const float voltageV = (pinMillivolts / 1000.0f) * DIVIDER_RATIO;
  const bool voltageOk = isfinite(voltageV) &&
      voltageV <= VOLTAGE_MAX_INPUT &&
      pinMillivolts < ADC_NEAR_FULL_SCALE_MILLIVOLTS;

  String packet = "{\"temperatureC\":";
  packet += jsonNumberOrNull(temperatureOk ? temperatureC : NAN, 2);
  packet += ",\"voltageV\":";
  packet += jsonNumberOrNull(voltageOk ? voltageV : NAN, 2);
  packet += ",\"temperatureError\":";
  packet += temperatureOk ? "null" : "\"DS18B20 unavailable\"";
  packet += ",\"voltageError\":";
  packet += voltageOk ? "null" : "\"Voltage input out of range\"";
  packet += "}";

  telemetryCharacteristic->setValue(packet.c_str());
  telemetryCharacteristic->notify();
}

void setup() {
  Serial.begin(115200);
  temperatureSensor.begin();
  analogReadResolution(12);
  analogSetPinAttenuation(VOLTAGE_ADC_PIN, ADC_11db);

  BLEDevice::init(DEVICE_NAME);
  BLEServer *server = BLEDevice::createServer();
  BLEService *service = server->createService(SERVICE_UUID);
  telemetryCharacteristic = service->createCharacteristic(
      TELEMETRY_UUID,
      BLECharacteristic::PROPERTY_READ | BLECharacteristic::PROPERTY_NOTIFY);
  telemetryCharacteristic->addDescriptor(new BLE2902());
  telemetryCharacteristic->setValue(
      "{\"temperatureC\":null,\"voltageV\":null,"
      "\"temperatureError\":\"Waiting for first sample\","
      "\"voltageError\":\"Waiting for first sample\"}");
  service->start();

  BLEAdvertising *advertising = BLEDevice::getAdvertising();
  advertising->addServiceUUID(SERVICE_UUID);
  advertising->setScanResponse(true);
  BLEDevice::startAdvertising();
  Serial.println("SmartMonitor BLE advertising started.");
}

void loop() {
  const uint32_t now = millis();
  if (now - lastSampleAt >= SAMPLE_INTERVAL_MS) {
    lastSampleAt = now;
    publishTelemetry();
  }
  delay(10);
}
