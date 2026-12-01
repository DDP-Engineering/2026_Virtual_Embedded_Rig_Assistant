/* The same TLV checksum with the length checked against the buffer. */
#include <stddef.h>
#include <stdint.h>

int tlv_sum(const uint8_t *data, size_t size) {
  int sum = 0;
  size_t i = 0;
  while (i + 2 <= size) {
    size_t len = data[i + 1];
    if (i + 2 + len > size) return -1;
    for (size_t k = 0; k < len; k++) sum += data[i + 2 + k];
    i += 2 + len;
  }
  return sum;
}
