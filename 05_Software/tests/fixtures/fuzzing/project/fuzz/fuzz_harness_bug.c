/* The defect is in the harness itself: a null write for an input that starts with 'H'. */
#include <stddef.h>
#include <stdint.h>

int tlv_sum(const uint8_t *data, size_t size);

int LLVMFuzzerTestOneInput(const uint8_t *data, size_t size) {
  if (size > 0 && data[0] == 'H') {
    volatile int *nothing = NULL;
    *nothing = 1;
  }
  return tlv_sum(data, size) < 0;
}
