#include <stddef.h>
#include <stdint.h>

void uart_send(uint8_t value);

int LLVMFuzzerTestOneInput(const uint8_t *data, size_t size) {
  if (size) uart_send(data[0]);
  return 0;
}
