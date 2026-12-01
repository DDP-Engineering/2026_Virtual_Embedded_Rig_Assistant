/* Depends on an MCU: a device header and a register write. Never built for the host. */
#include <stdint.h>
#include "stm32f4xx.h"

void uart_send(uint8_t value) {
  *(volatile uint32_t *)0x40011004 = value;
  __asm volatile("nop");
}
