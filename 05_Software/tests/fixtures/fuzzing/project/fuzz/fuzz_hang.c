#include <stddef.h>
#include <stdint.h>

void spin(const uint8_t *data, size_t size);

int LLVMFuzzerTestOneInput(const uint8_t *data, size_t size) {
  spin(data, size);
  return 0;
}
