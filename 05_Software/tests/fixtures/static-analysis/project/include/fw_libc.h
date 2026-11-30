/* A self-contained subset of the C library, so the fixture parses for any target without a toolchain. */
#ifndef FW_LIBC_H
#define FW_LIBC_H
#ifdef __cplusplus
extern "C" {
#endif
typedef __SIZE_TYPE__ size_t;
typedef unsigned char uint8_t;
void *malloc(size_t size);
void free(void *pointer);
void *memcpy(void *destination, const void *source, size_t size);
void *memset(void *destination, int value, size_t size);
char *strcpy(char *destination, const char *source);
#ifdef __cplusplus
}
#endif
#endif
