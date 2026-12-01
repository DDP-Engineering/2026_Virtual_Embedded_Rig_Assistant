/* Allocates 512 MiB for an input that starts with 'B'. */
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

int bomb(const uint8_t *data, size_t size) {
  if (size < 1 || data[0] != 'B') return 0;
  char *block = malloc((size_t)512 * 1024 * 1024);
  if (!block) return -1;
  memset(block, 1, (size_t)512 * 1024 * 1024);
  int first = block[0];
  free(block);
  return first;
}
