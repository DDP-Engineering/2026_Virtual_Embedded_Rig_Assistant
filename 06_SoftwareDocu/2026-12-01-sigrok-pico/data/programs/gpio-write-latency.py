import time

import board
import digitalio

PERIOD_NS = 10_000_000


def run():
    with digitalio.DigitalInOut(board.GP4) as gp4, digitalio.DigitalInOut(board.GP5) as gp5:
        gp4.switch_to_output(value=False)
        gp5.switch_to_output(value=False)
        print("GPIO write benchmark: GP4 then GP5, 10 ms period")
        now = time.monotonic_ns
        deadline = now()
        while True:
            while now() < deadline:
                pass
            gp4.value = True
            gp5.value = True
            gp4.value = False
            gp5.value = False
            deadline += PERIOD_NS
            current = now()
            if current >= deadline:
                deadline += ((current - deadline) // PERIOD_NS + 1) * PERIOD_NS


run()
