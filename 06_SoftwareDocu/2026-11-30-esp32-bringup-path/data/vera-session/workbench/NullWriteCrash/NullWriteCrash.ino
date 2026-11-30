// Deliberate ESP32 panic test. Do not deploy as application firmware.
static volatile uint32_t *volatile crashTarget = nullptr;

static __attribute__((noinline)) void writeThroughNull() {
  *crashTarget = 0x12345678u;
}

void setup() {
  const unsigned long started = millis();
  Serial.begin(115200);
  Serial.println("NullWriteCrash v1: deliberate null write in 3000 ms");
  Serial.flush();
  while (millis() - started < 3000UL) {
    delay(1);
  }
  writeThroughNull();
}

void loop() {
  delay(1000);
}
