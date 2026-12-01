/* Planted defects for the firmware-static-analysis tests; ../../README.md lists the expected checks. */
#include "fw_libc.h"

struct frame {
  uint8_t len;
  uint8_t data[8];
};

int frame_checksum(struct frame *f, const uint8_t *in) {
  uint8_t *tmp = malloc(f->len);
  if (!tmp) return -1;
  memcpy(tmp, in, f->len);
  free(tmp);
  return tmp[0]; /* PLANT use after free */
}

void frame_log(void) {
  char *line = malloc(16);
  if (line) line[0] = 0;
} /* PLANT leak */

int frame_len(const struct frame *f) {
  if (f) return f->len;
  return f->len; /* PLANT null dereference */
}

#ifdef CONFIG_RX_DOUBLE_FREE
void frame_release(struct frame *f) {
  free(f);
  free(f); /* PLANT double free, only with CONFIG_RX_DOUBLE_FREE */
}
#endif

void frame_name(char *out) {
  strcpy(out, "frame"); /* PLANT unbounded copy, security profile */
}

int frame_flag;

void frame_mark(size_t n) {
  if (n > 8); /* PLANT stray semicolon, engine fix */
    frame_flag = 1;
}
