---
name: sigrok-decode
description: Decode saved srzip captures with sigrok UART, I2C, SPI, CAN, 1-Wire or the DDP Ethernet decoder stack, and measure frequency, duty cycle, pulse widths and edge delays.
---

Use `sigrok-cli -i <workbench-file.sr> --show` to inspect the file. Use
`-P <decoder> --show` to discover the decoder's channels, options and
annotation classes. Neither touches a device. Select the actual channels and
protocol settings from the capture and the target configuration. These
example channel names and UART baud rate must be replaced as appropriate:

```text
sigrok-cli -i captures/logic.sr -P uart:rx=D0:baudrate=115200 -A uart=rx-data
sigrok-cli -i captures/logic.sr -P i2c:scl=D1:sda=D2 -A i2c=address-write:data-write
```

Separate several annotation classes with `:` (`-A uart=rx-data:rx-warnings`).
Use a comma-separated decoder chain for stacked protocols. Inspect `-L`
for the installed decoders before relying on the DDP networking chain
(`ethernet`, `arp`, `ipv4`, `udp` and related decoders). An upstream
installation can have fewer decoders. If the list is truncated, use
`-P <decoder> --show` or check the full log in Runs. For long traces narrow the annotation
classes or inspect the saved run log. Summarize decoded frames and errors,
state uncertain channel mappings or timing, and cite the source capture.
Keep offline runs to file input and decoder options.

Measure timing with decoders, not with a script over an exported file. Each
prints one value per cycle or edge; capture about a hundred cycles to keep the
output short, then report the spread:

```text
sigrok-cli -i captures/pwm.sr -P pwm:data=D2 -A pwm=frequency:duty-cycle
sigrok-cli -i captures/i2c.sr -P timing:data=D1:edge=rising -A timing=time
sigrok-cli -i captures/two-pins.sr -P jitter:clk=D0:sig=D2 -A jitter=jitter
sigrok-cli -i captures/logic.sr -P counter:data=D3 -A counter=edge_count
```

`pwm` gives each period's frequency and duty cycle, `timing` the time between
edges (a clock's period and frequency), `jitter` the delay from each `clk`
edge to the next `sig` edge, and `counter` the number of edges. When a decode
finds nothing, capture every input and compare the edge counts to find the
channel that carries the signal before blaming the target.
