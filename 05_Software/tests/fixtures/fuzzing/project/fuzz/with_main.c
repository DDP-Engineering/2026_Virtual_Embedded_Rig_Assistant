#include <stddef.h>
#include <stdint.h>

int LLVMFuzzerTestOneInput(const uint8_t *data, size_t size) { return (int)(size && data[0]); }

int main(void) { return 0; }
