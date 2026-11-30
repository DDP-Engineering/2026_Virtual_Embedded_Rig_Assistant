// The generic ESP32 Dev Module variant may not define LED_BUILTIN.
// The DOIT ESP32 DevKit V1 reference wiring uses GPIO2:
// https://www.circuitstate.com/pinouts/doit-esp32-devkit-v1-wifi-development-board-pinout-diagram-and-reference/
#ifdef LED_BUILTIN
constexpr uint8_t kLedPin = LED_BUILTIN;
#else
constexpr uint8_t kLedPin = 2;
#endif

constexpr unsigned long kPeriodMs = 1000;
constexpr unsigned long kHalfPeriodMs = kPeriodMs / 2;
unsigned long counter = 0;

void setup() {
  pinMode(kLedPin, OUTPUT);
  Serial.begin(115200);
  Serial.println("BlinkCounter v2");
}

void loop() {
  intentionallyUndefined();
  digitalWrite(kLedPin, HIGH);
  const unsigned long uptimeMs = millis();
  Serial.print("count=");
  Serial.print(++counter);
  Serial.print(" uptime_ms=");
  Serial.println(uptimeMs);
  delay(kHalfPeriodMs);
  digitalWrite(kLedPin, LOW);
  delay(kHalfPeriodMs);
}
