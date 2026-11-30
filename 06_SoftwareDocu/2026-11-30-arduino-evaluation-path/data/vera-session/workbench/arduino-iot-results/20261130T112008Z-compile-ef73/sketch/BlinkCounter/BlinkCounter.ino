constexpr unsigned long kPeriodMs = 1000;
constexpr unsigned long kLedOnMs = 100;

unsigned long cycleStartMs;
unsigned long counter = 0;
bool ledOn = false;
bool bannerPending = true;

void setup() {
  pinMode(LED_BUILTIN, OUTPUT);
  digitalWrite(LED_BUILTIN, LOW);
  Serial.begin(115200);
  cycleStartMs = millis();
}

void loop() {
  const unsigned long now = millis();

  if (!Serial) {
    bannerPending = true;
  }

  if (now - cycleStartMs >= kPeriodMs) {
    cycleStartMs += kPeriodMs;
    digitalWrite(LED_BUILTIN, HIGH);
    ledOn = true;
    ++counter;

    if (Serial) {
      if (bannerPending) {
        Serial.println(F("VERA-FIXTURE BlinkCounter 1.0"));
        bannerPending = false;
      }
      Serial.print(F("count="));
      Serial.println(counter);
    }
  }

  if (ledOn && now - cycleStartMs >= kLedOnMs) {
    digitalWrite(LED_BUILTIN, LOW);
    ledOn = false;
  }
}
