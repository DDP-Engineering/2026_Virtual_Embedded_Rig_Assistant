#include <Arduino.h>
#include <BLE.h>
#include <esp_mac.h>

namespace {
constexpr char kName[] = "VERA-ESP32";
constexpr uint8_t kLedPin = 2;  // Active-high, confirmed for this board.
constexpr uint32_t kCounterPeriodMs = 1000;
const BLEUUID kControlService("8c519d00-55cb-4b9c-9ca2-4e814613b6f0");
const BLEUUID kCounterUuid("8c519d01-55cb-4b9c-9ca2-4e814613b6f0");
const BLEUUID kLedUuid("8c519d02-55cb-4b9c-9ca2-4e814613b6f0");
const BLEUUID kDeviceInfoService("180A");
const BLEUUID kSerialUuid("2A25");

BLECharacteristic counterCharacteristic;
uint32_t counter = 0;
uint32_t lastTickMs = 0;
bool ready = false;

bool checkStatus(const char *operation, BTStatus status) {
  if (status) return true;
  Serial.printf("%s failed: %s\n", operation, status.toString());
  return false;
}

void publishCounter(bool notifySubscribers) {
  const uint8_t value[] = {
    static_cast<uint8_t>(counter), static_cast<uint8_t>(counter >> 8),
    static_cast<uint8_t>(counter >> 16), static_cast<uint8_t>(counter >> 24)
  };
  counterCharacteristic.setValue(value, sizeof(value));
  if (notifySubscribers && counterCharacteristic.getSubscribedCount() > 0) {
    counterCharacteristic.notify();
  }
}
}  // namespace

void setup() {
  pinMode(kLedPin, OUTPUT);
  digitalWrite(kLedPin, LOW);
  Serial.begin(115200);
  delay(1000);  // Give the post-upload serial monitor time to open.
  Serial.println("VERA-ESP32 firmware 1.0");

  uint8_t baseMac[6];
  if (esp_efuse_mac_get_default(baseMac) != ESP_OK) {
    Serial.println("Could not read the factory MAC for the serial number");
    return;
  }
  char serialNumber[13];
  snprintf(serialNumber, sizeof(serialNumber), "%02X%02X%02X%02X%02X%02X",
           static_cast<unsigned>(baseMac[0]), static_cast<unsigned>(baseMac[1]),
           static_cast<unsigned>(baseMac[2]), static_cast<unsigned>(baseMac[3]),
           static_cast<unsigned>(baseMac[4]), static_cast<unsigned>(baseMac[5]));

  if (!checkStatus("BLE init", BLE.begin(kName))) return;
  Serial.printf("BLE address: %s\n", BLE.getAddress().toString().c_str());
  Serial.printf("Serial number: %s\n", serialNumber);

  BLEServer server = BLE.createServer();
  if (!server) {
    Serial.println("Could not create the GATT server");
    return;
  }
  BLEService control = server.createService(kControlService);
  BLEService info = server.createService(kDeviceInfoService);
  if (!control || !info) {
    Serial.println("Could not create the GATT services");
    return;
  }

  counterCharacteristic = control.createCharacteristic(
      kCounterUuid, BLEProperty::Read | BLEProperty::Notify, BLEPermission::ReadOpen);
  BLECharacteristic led = control.createCharacteristic(
      kLedUuid, BLEProperty::Write, BLEPermission::WriteOpen);
  BLECharacteristic serial = info.createCharacteristic(
      kSerialUuid, BLEProperty::Read, BLEPermission::ReadOpen);
  if (!counterCharacteristic || !led || !serial) {
    Serial.println("Could not create the GATT characteristics");
    return;
  }
  publishCounter(false);
  serial.setValue(reinterpret_cast<const uint8_t *>(serialNumber), sizeof(serialNumber) - 1);
  led.onWrite([](BLECharacteristic &characteristic, const BLEConnInfo &) {
    size_t length = 0;
    const uint8_t *data = characteristic.getValue(&length);
    if (data && length == 1 && data[0] <= 1) {
      const bool on = data[0] == 1;
      digitalWrite(kLedPin, on ? HIGH : LOW);
      Serial.println(on ? "BLE LED write: ON (GPIO2 HIGH)"
                        : "BLE LED write: OFF (GPIO2 LOW)");
    }
  });

  if (!checkStatus("GATT server start", server.start())) return;
  BLEAdvertising advertising = BLE.getAdvertising();
  advertising.setName(kName);
  if (!checkStatus("Advertising start", advertising.start())) return;
  lastTickMs = millis();
  ready = true;
  Serial.println("Advertising as VERA-ESP32");
  Serial.println("Counter: 1 Hz; LED: GPIO2 active-high (off)");
}

void loop() {
  if (ready) {
    const uint32_t now = millis();
    const uint32_t ticks = (now - lastTickMs) / kCounterPeriodMs;
    if (ticks > 0) {
      lastTickMs += ticks * kCounterPeriodMs;
      counter += ticks;
      publishCounter(true);
    }
  }
  delay(1);
}
