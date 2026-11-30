// Leonardo probe for VERA's arduino-cli plugin: blinks the built-in LED and prints a counter once a second.
const char *const BANNER = "LEO-PROBE v1";
unsigned long count = 0;

void setup() {
  pinMode(LED_BUILTIN, OUTPUT);
  Serial.begin(115200);
}

void loop() {
  digitalWrite(LED_BUILTIN, count % 2 ? HIGH : LOW);
  Serial.print(BANNER);
  Serial.print(" count=");
  Serial.println(count++);
  delay(1000);
}
