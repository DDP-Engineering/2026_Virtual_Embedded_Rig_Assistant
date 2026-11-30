constexpr int kLedPin = 2;
constexpr unsigned long kBaud = 115200;
constexpr unsigned long kPeriodMs = 1000;

unsigned long count = 0;
unsigned long lastTick = 0;
char command[16];
size_t commandLength = 0;
bool lineTooLong = false;

void printCount() {
  Serial.print("count=");
  Serial.println(count);
}

void handleCommand() {
  command[commandLength] = '\0';
  if (strcmp(command, "led on") == 0) {
    digitalWrite(kLedPin, HIGH);
    Serial.println("LED: ON");
  } else if (strcmp(command, "led off") == 0) {
    digitalWrite(kLedPin, LOW);
    Serial.println("LED OFF");
  } else if (strcmp(command, "count?") == 0) {
    printCount();
  }
}

void setup() {
  pinMode(kLedPin, OUTPUT);
  digitalWrite(kLedPin, LOW);
  Serial.begin(kBaud);
  Serial.println("READY");
  lastTick = millis();
}

void loop() {
  const unsigned long elapsed = millis() - lastTick;
  if (elapsed >= kPeriodMs) {
    const unsigned long ticks = elapsed / kPeriodMs;
    lastTick += ticks * kPeriodMs;
    count += ticks;
    printCount();
  }

  // Bound work per pass so continuous input cannot starve the timer.
  for (size_t i = 0; i < sizeof(command) && Serial.available() > 0; ++i) {
    const int ch = Serial.read();
    if (ch == '\r' || ch == '\n') {
      if (!lineTooLong && commandLength != 0) {
        handleCommand();
      }
      commandLength = 0;
      lineTooLong = false;
    } else if (ch >= 0 && !lineTooLong) {
      if (ch == 0 || commandLength == sizeof(command) - 1) {
        lineTooLong = true;
      } else {
        command[commandLength++] = static_cast<char>(ch);
      }
    }
  }
}
