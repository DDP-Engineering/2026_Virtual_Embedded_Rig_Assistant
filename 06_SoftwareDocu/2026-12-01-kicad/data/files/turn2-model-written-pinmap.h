#ifndef ROYALBLUE54L_FEATHER_PINMAP_H
#define ROYALBLUE54L_FEATHER_PINMAP_H

/* RoyalBlue54L-Feather: U1 (BM15x nRF54L15 module).
 * Source: RoyalBlue54L-Feather.kicad_pro, U1 schematic netlist.
 * Each row is X(signal, port, pin, module_pad, kicad_net).
 * Port and pin are separate GPIO numbers, not an SDK-specific encoding.
 * Signal is a C identifier; kicad_net is the exact netlist string.
 * Wiring only: this does not imply a pin is free for general-purpose use.
 * Power, ground, reset and dedicated SWD pins are not GPIO rows.
 */
#define ROYALBLUE54L_FEATHER_GPIO_MAP(X) \
    X(D11,        0,  0, "J4", "/Connectors/DIG.D11") \
    X(D6,         0,  1, "K4", "/Connectors/DIG.D6") \
    X(NPM1300_INT,0,  2, "K2", "/nPM1300/NPM1300.INT") \
    X(NPM1300_SCL,0,  3, "J2", "/nPM1300/NPM1300.SCL") \
    X(NPM1300_SDA,0,  4, "H2", "/nPM1300/NPM1300.SDA") \
    X(XL1,        1,  0, "D8", "Net-(U1-P1.00{slash}XL1)") \
    X(XL2,        1,  1, "C9", "Net-(U1-P1.01{slash}XL2)") \
    X(NFC1,       1,  2, "D9", "Net-(J6-Pin_2)") \
    X(NFC2,       1,  3, "E8", "Net-(J6-Pin_4)") \
    X(A0,         1,  4, "E9", "/Connectors/ANALOG.A0") \
    X(A1,         1,  5, "F8", "/Connectors/ANALOG.A1") \
    X(A2,         1,  6, "F9", "/Connectors/ANALOG.A2") \
    X(A3,         1,  7, "G9", "/Connectors/ANALOG.A3") \
    X(I2C_SCL,    1,  8, "G8", "/Connectors/I2C.SCL") \
    X(UART_RX,    1,  9, "A3", "/Connectors/UART.RX") \
    X(UART_TX,    1, 10, "B2", "/Connectors/UART.TX") \
    X(I2C_SDA,    1, 11, "B3", "/Connectors/I2C.SDA") \
    X(A4,         1, 12, "B4", "/Connectors/ANALOG.A4") \
    X(A5,         1, 13, "B5", "/Connectors/ANALOG.A5") \
    X(D5,         1, 14, "B6", "/Connectors/DIG.D5") \
    X(D3_FLASH,   2,  0, "H9", "/nRF54L15/D3_FLASH") \
    X(SPI_SCK,    2,  1, "J9", "/Connectors/SPI.SCK") \
    X(SPI_MOSI,   2,  2, "J8", "/Connectors/SPI.MOSI") \
    X(D2_FLASH,   2,  3, "J7", "/nRF54L15/D2_FLASH") \
    X(SPI_MISO,   2,  4, "K9", "/Connectors/SPI.MISO") \
    X(CS_FLASH,   2,  5, "K8", "/nRF54L15/~{CS}_FLASH") \
    X(D1_ANODE,   2,  6, "K7", "Net-(D1-A)") \
    X(D13,        2,  7, "J6", "/Connectors/DIG.D13") \
    X(D10,        2,  8, "K6", "/Connectors/DIG.D10") \
    X(D12,        2,  9, "J5", "/Connectors/DIG.D12") \
    X(D9,         2, 10, "K5", "/Connectors/DIG.D9")

/* Named constants for firmware; e.g. RB54L_I2C_SDA_PORT and
 * RB54L_I2C_SDA_PIN. Use your SDK's port/pin conversion if needed.
 */
#define RB54L_DECLARE_GPIO(signal, port, pin, pad, net) \
    RB54L_##signal##_PORT = (port), RB54L_##signal##_PIN = (pin),
enum {
    ROYALBLUE54L_FEATHER_GPIO_MAP(RB54L_DECLARE_GPIO)
};
#undef RB54L_DECLARE_GPIO

#endif /* ROYALBLUE54L_FEATHER_PINMAP_H */
