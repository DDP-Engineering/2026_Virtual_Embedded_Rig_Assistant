"""Run the Pico bench tasks with hardware PWM on GP5 instead of the I2C scan."""

import asyncio
import board
import digitalio
import microcontroller
import pwmio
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


async def main():
    with pwmio.PWMOut(board.GP5, frequency=1000, duty_cycle=16384):
        print("GP5 PWM active: target 1000 Hz, 25% duty")
        await asyncio.gather(blink_led(), report_temperature(), watch_button())


asyncio.run(main())
