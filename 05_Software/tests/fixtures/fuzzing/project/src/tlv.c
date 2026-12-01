/* A TLV checksum with a planted defect: the length byte is trusted (out-of-bounds read at line 9). */
#include <stddef.h>
#include <stdint.h>

int tlv_sum(const uint8_t *data, size_t size) {
  int sum = 0;
  size_t i = 0;
  while (i + 2 <= size) {
    for (uint8_t k = 0; k < data[i + 1]; k++) sum += data[i + 2 + k];
    i += 2 + (size_t)data[i + 1];
  }
  return sum;
}
