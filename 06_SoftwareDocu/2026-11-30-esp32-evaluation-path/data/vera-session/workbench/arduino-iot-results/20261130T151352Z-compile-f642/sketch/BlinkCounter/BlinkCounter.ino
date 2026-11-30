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
  Serial.println("BlinkCounter v1");
}

void loop() {
  digitalWrite(kLedPin, HIGH);
  Serial.print("count=");
  Serial.println(++counter);
  delay(kHalfPeriodMs);
  digitalWrite(kLedPin, LOW);
  delay(kHalfPeriodMs);
}
