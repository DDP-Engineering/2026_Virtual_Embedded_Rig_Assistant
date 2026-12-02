"""Run the existing Pico tasks and send a counter on UART1 TX (GP4)."""

import asyncio
import time
import board
import busio
import digitalio
import microcontroller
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


async def send_hello():
    with busio.UART(tx=board.GP4, rx=None, baudrate=115200, bits=8, parity=None, stop=1) as uart:
        period_ns = 100_000_000
        deadline_ns = time.monotonic_ns()
        counter = 0
        while True:
            payload = f"hello vera {counter}\n".encode("ascii")
            written = uart.write(payload)
            if written != len(payload):
                raise RuntimeError(f"short UART write: {written}/{len(payload)}")
            print("UART1 TX:", repr(payload))
            counter += 1
            deadline_ns += period_ns
            now_ns = time.monotonic_ns()
            if deadline_ns <= now_ns:
                deadline_ns += ((now_ns - deadline_ns) // period_ns + 1) * period_ns
            while now_ns < deadline_ns:
                await asyncio.sleep((deadline_ns - now_ns) / 1_000_000_000)
                now_ns = time.monotonic_ns()


async def main():
    await asyncio.gather(blink_led(), report_temperature(), watch_button(), send_hello())


asyncio.run(main())
