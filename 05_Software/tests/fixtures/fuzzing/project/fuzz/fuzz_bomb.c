#include <stddef.h>
#include <stdint.h>

int bomb(const uint8_t *data, size_t size);

int LLVMFuzzerTestOneInput(const uint8_t *data, size_t size) {
  bomb(data, size);
  return 0;
}
