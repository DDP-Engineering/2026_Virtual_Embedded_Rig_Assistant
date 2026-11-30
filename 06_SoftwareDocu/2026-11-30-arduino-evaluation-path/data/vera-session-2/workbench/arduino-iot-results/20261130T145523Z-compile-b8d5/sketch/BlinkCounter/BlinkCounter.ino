// One full blink and one USB serial counter line per second.
const unsigned long halfPeriodMs = 500;
unsigned long lastToggleMs;
unsigned long counter = 0;
bool ledOn = false;

void setup() {
  pinMode(LED_BUILTIN, OUTPUT);
  digitalWrite(LED_BUILTIN, LOW);
  Serial.begin(115200);
  const unsigned long serialWaitStart = millis();
  while (!Serial && millis() - serialWaitStart < 4000UL) {
    // Allow the USB serial monitor to connect, but run without it too.
  }
  if (Serial) {
    Serial.println(F("VERA-FIXTURE BlinkCounter 1.0"));
  }
  lastToggleMs = millis();
  ledOn = true;
  digitalWrite(LED_BUILTIN, HIGH);
}

void loop() {
  const unsigned long now = millis();
  if (now - lastToggleMs < halfPeriodMs) {
    return;
  }
  lastToggleMs += halfPeriodMs;
  ledOn = !ledOn;
  digitalWrite(LED_BUILTIN, ledOn ? HIGH : LOW);

  if (ledOn) {
    undefinedBlinkHook();
    ++counter;
    if (Serial) {
      Serial.print(F("count="));
      Serial.print(counter);
      Serial.print(F(" uptime_ms="));
      Serial.println(now);
    }
  }
}
