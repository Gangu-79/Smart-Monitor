import bluetooth
import struct
import time
from machine import ADC, Pin
from micropython import const
from ds18x20 import DS18X20
from onewire import OneWire


DEVICE_NAME = "SmartMonitor"
SERVICE_UUID = bluetooth.UUID("7c4a1000-8d3f-4b9a-a8e2-5c7f2b1d0001")
TELEMETRY_UUID = bluetooth.UUID("7c4a1001-8d3f-4b9a-a8e2-5c7f2b1d0001")

ONE_WIRE_PIN = const(4)
VOLTAGE_ADC_PIN = const(34)
DIVIDER_TOP_OHMS = 100000
DIVIDER_BOTTOM_OHMS = 15000
DIVIDER_RATIO = (DIVIDER_TOP_OHMS + DIVIDER_BOTTOM_OHMS) / DIVIDER_BOTTOM_OHMS
VOLTAGE_MAX = 20.0
ADC_NEAR_FULL_SCALE_UV = 3050000
SAMPLE_INTERVAL_MS = const(1000)
TEMPERATURE_ERROR = const(0x01)
VOLTAGE_ERROR = const(0x02)
INVALID_TEMPERATURE = -32768
INVALID_VOLTAGE = 65535

IRQ_CENTRAL_CONNECT = const(1)
IRQ_CENTRAL_DISCONNECT = const(2)
FLAG_READ = const(0x0002)
FLAG_NOTIFY = const(0x0010)

one_wire = OneWire(Pin(ONE_WIRE_PIN))
temperature_sensor = DS18X20(one_wire)
voltage_adc = ADC(Pin(VOLTAGE_ADC_PIN), atten=ADC.ATTN_11DB)
ble = bluetooth.BLE()
connections = set()


def advertising_payload():
    name = DEVICE_NAME.encode()
    service_uuid = bytes(SERVICE_UUID)
    flags = struct.pack("BB", 2, 0x01) + b"\x06"
    service = struct.pack("BB", len(service_uuid) + 1, 0x07) + service_uuid
    name_response = struct.pack("BB", len(name) + 1, 0x09) + name
    return flags + service, name_response


def ble_irq(event, data):
    if event == IRQ_CENTRAL_CONNECT:
        connection_handle, _, _ = data
        connections.add(connection_handle)
        print("Bluetooth central connected.")
    elif event == IRQ_CENTRAL_DISCONNECT:
        connection_handle, _, _ = data
        connections.discard(connection_handle)
        print("Bluetooth central disconnected.")
        ble.gap_advertise(100000, adv_data=advertisement, resp_data=name_response)


def read_temperature():
    sensors = temperature_sensor.scan()
    if not sensors:
        raise OSError("DS18B20 not found on GPIO 4")
    temperature_sensor.convert_temp()
    time.sleep_ms(750)
    value = temperature_sensor.read_temp(sensors[0])
    if value is None or value < -55 or value > 125:
        raise OSError("DS18B20 returned an invalid reading")
    return int(round(value * 100))


def read_voltage():
    pin_voltage_uv = voltage_adc.read_uv()
    voltage = (pin_voltage_uv / 1000000) * DIVIDER_RATIO
    if pin_voltage_uv >= ADC_NEAR_FULL_SCALE_UV or voltage > VOLTAGE_MAX:
        raise OSError("Voltage exceeds the configured 0-20 V range")
    return int(round(voltage * 1000))


def sample_sensors():
    status = 0
    try:
        temperature = read_temperature()
    except Exception as error:
        print("Temperature sensor error:", error)
        temperature = INVALID_TEMPERATURE
        status |= TEMPERATURE_ERROR

    try:
        voltage = read_voltage()
    except (OSError, ValueError, AttributeError) as error:
        print("Voltage sensor error:", error)
        voltage = INVALID_VOLTAGE
        status |= VOLTAGE_ERROR

    return struct.pack("<hHB", temperature, voltage, status)


def setup_ble():
    global advertisement, name_response, telemetry_handle

    ble.active(True)
    ble.config(gap_name=DEVICE_NAME)
    ble.irq(ble_irq)
    service = (
        SERVICE_UUID,
        ((TELEMETRY_UUID, FLAG_READ | FLAG_NOTIFY),),
    )
    ((telemetry_handle,),) = ble.gatts_register_services((service,))
    ble.gatts_write(telemetry_handle, struct.pack("<hHB", INVALID_TEMPERATURE, INVALID_VOLTAGE, 0x03))
    advertisement, name_response = advertising_payload()
    ble.gap_advertise(100000, adv_data=advertisement, resp_data=name_response)
    print("SmartMonitor BLE advertising started.")


setup_ble()

while True:
    started_at = time.ticks_ms()
    packet = sample_sensors()
    ble.gatts_write(telemetry_handle, packet)
    for connection_handle in tuple(connections):
        try:
            ble.gatts_notify(connection_handle, telemetry_handle, packet)
        except OSError as error:
            print("BLE notification failed:", error)
            connections.discard(connection_handle)

    elapsed = time.ticks_diff(time.ticks_ms(), started_at)
    if elapsed < SAMPLE_INTERVAL_MS:
        time.sleep_ms(SAMPLE_INTERVAL_MS - elapsed)
