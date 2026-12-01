"""Run the Pico bench tasks and scan GP4/GP5 I2C once per second."""

import asyncio
import time
from array import array
import board
import digitalio
import microcontroller
import rp2pio
from adafruit_debouncer import Debouncer


async def blink_led():
    with digitalio.DigitalInOut(board.LED) as led:
        led.switch_to_output(value=False)
        try:
            while True:
                led.value = not led.value
                await asyncio.sleep(0.5)
        finally:
            led.value = False


async def report_temperature():
    while True:
        print(f"RP2040 temperature: {microcontroller.cpu.temperature:.2f} C")
        await asyncio.sleep(2.0)


async def watch_button():
    with digitalio.DigitalInOut(board.GP15) as button:
        button.switch_to_input(pull=digitalio.Pull.UP)
        debouncer = Debouncer(button, interval=0.02)
        while True:
            debouncer.update()
            if debouncer.fell:
                print("pressed")
            await asyncio.sleep(0.005)


# RP2040 PIO, .side_set 1 pindirs (SCL). SET/OUT pindirs control SDA.
# Output values are fixed at zero: direction 1 drives low, 0 releases to pull-up.
# Tested on an otherwise empty bus; this program does not handle clock stretching.
PIO_PROBE = array("H", [
    0x80A0,  #  0: pull block       side 0     ; idle, both released
    0xE981,  #  1: set pindirs, 1   side 0 [9] ; START
    0xF927,  #  2: set x, 7         side 1 [9]
    0x7981,  #  3: out pindirs, 1   side 1 [9] ; data setup, 10 low cycles
    0x0943,  #  4: jmp x--, 3      side 0 [9] ; 10 high cycles (8 bits)
    0xF980,  #  5: set pindirs, 0   side 1 [9] ; release SDA for ACK
    0xA442,  #  6: nop              side 0 [4]
    0x4401,  #  7: in pins, 1       side 0 [4] ; sample ACK mid-high
    0xA942 | 0x1000,  # 8: nop      side 1 [9] ; lower SCL before SDA
    0xF981,  #  9: set pindirs, 1   side 1 [9]
    0xA942,  # 10: nop              side 0 [9] ; raise SCL before STOP
    0xE980,  # 11: set pindirs, 0   side 0 [9] ; STOP
    0x8020,  # 12: push block       side 0     ; return SDA sample
])


async def scan_i2c():
    tx = array("I", [0])
    rx = array("I", [0])
    with rp2pio.StateMachine(
        PIO_PROBE, frequency=2_000_000,  # 20 cycles per 100 kHz SCL bit
        first_out_pin=board.GP4, initial_out_pin_direction=0,
        first_set_pin=board.GP4, set_pin_count=1, initial_set_pin_direction=0,
        first_in_pin=board.GP4, in_pin_count=2, pull_in_pin_up=0b11,
        first_sideset_pin=board.GP5, sideset_pin_count=1, sideset_pindirs=True,
        initial_sideset_pin_state=0, initial_sideset_pin_direction=0,
        out_shift_right=False, in_shift_right=False, wait_for_txstall=False,
    ) as i2c:
        period_ns = 1_000_000_000
        deadline_ns = time.monotonic_ns()
        counter = 0
        while True:
            addresses = []
            for address in range(0x08, 0x78):
                tx[0] = ((address << 1) ^ 0xFF) << 24  # inverted write byte, MSB first
                i2c.write(tx)
                i2c.readinto(rx)
                if not (rx[0] & 1):
                    addresses.append(address)
            print(f"I2C scan {counter} ACK:", [f"0x{address:02X}" for address in addresses])
            counter += 1
            deadline_ns += period_ns
            now_ns = time.monotonic_ns()
            if deadline_ns <= now_ns:
                deadline_ns += ((now_ns - deadline_ns) // period_ns + 1) * period_ns
            while now_ns < deadline_ns:
                await asyncio.sleep((deadline_ns - now_ns) / 1_000_000_000)
                now_ns = time.monotonic_ns()


async def main():
    await asyncio.gather(blink_led(), report_temperature(), watch_button(), scan_i2c())


asyncio.run(main())
