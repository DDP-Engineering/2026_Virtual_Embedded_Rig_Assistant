/* libFuzzer harness for tlv_sum. */
#include <stddef.h>
#include <stdint.h>

int tlv_sum(const uint8_t *data, size_t size);

int LLVMFuzzerTestOneInput(const uint8_t *data, size_t size) {
  tlv_sum(data, size);
  return 0;
}
