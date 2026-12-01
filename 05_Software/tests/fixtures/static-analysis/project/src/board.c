/* Needs boards/a on the include path: without it the unit cannot be parsed. */
#include "fw_board.h"

int board_leds(void) { return BOARD_LEDS; }
