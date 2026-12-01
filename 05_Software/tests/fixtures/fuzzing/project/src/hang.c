/* Never returns for an input that starts with "LOOP". */
#include <stddef.h>
#include <stdint.h>

volatile unsigned spin_counter; /* unsigned: wrapping is defined, so only the hang remains */

void spin(const uint8_t *data, size_t size) {
  if (size >= 4 && data[0] == 'L' && data[1] == 'O' && data[2] == 'O' && data[3] == 'P')
    for (;;) spin_counter++;
}
