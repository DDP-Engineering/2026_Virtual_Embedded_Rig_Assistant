/* Pin map of U1 (BM15x) in hardware/royalblue54L_feather_rev2/RoyalBlue54L-Feather, from KiCad's netlist by kicad-tool. Regenerate, do not edit.
   <NAME>_PORT and <NAME>_PIN are numbers: P1.09 is port 1 pin 9, PA5 port 0 (A) pin 5, GPIO5 port 0 pin 5. */
#ifndef PINMAP_U1_H
#define PINMAP_U1_H

#define UART_RX_PORT 1
#define UART_RX_PIN 9  /* P1.09, pin A3, net /Connectors/UART.RX */
#define UART_TX_PORT 1
#define UART_TX_PIN 10  /* P1.10, pin B2, net /Connectors/UART.TX */
#define I2C_SDA_PORT 1
#define I2C_SDA_PIN 11  /* P1.11, pin B3, net /Connectors/I2C.SDA */
#define ANALOG_A4_PORT 1
#define ANALOG_A4_PIN 12  /* P1.12, pin B4, net /Connectors/ANALOG.A4 */
#define ANALOG_A5_PORT 1
#define ANALOG_A5_PIN 13  /* P1.13, pin B5, net /Connectors/ANALOG.A5 */
#define DIG_D5_PORT 1
#define DIG_D5_PIN 14  /* P1.14, pin B6, net /Connectors/DIG.D5 */
#define XL2_PORT 1
#define XL2_PIN 1  /* P1.01, pin C9, net Net-(U1-P1.01{slash}XL2) */
#define XL1_PORT 1
#define XL1_PIN 0  /* P1.00, pin D8, net Net-(U1-P1.00{slash}XL1) */
#define NFC1_PORT 1
#define NFC1_PIN 2  /* P1.02, pin D9, net Net-(J6-Pin_2) */
#define NFC2_PORT 1
#define NFC2_PIN 3  /* P1.03, pin E8, net Net-(J6-Pin_4) */
#define ANALOG_A0_PORT 1
#define ANALOG_A0_PIN 4  /* P1.04, pin E9, net /Connectors/ANALOG.A0 */
#define ANALOG_A1_PORT 1
#define ANALOG_A1_PIN 5  /* P1.05, pin F8, net /Connectors/ANALOG.A1 */
#define ANALOG_A2_PORT 1
#define ANALOG_A2_PIN 6  /* P1.06, pin F9, net /Connectors/ANALOG.A2 */
#define I2C_SCL_PORT 1
#define I2C_SCL_PIN 8  /* P1.08, pin G8, net /Connectors/I2C.SCL */
#define ANALOG_A3_PORT 1
#define ANALOG_A3_PIN 7  /* P1.07, pin G9, net /Connectors/ANALOG.A3 */
#define NPM1300_SDA_PORT 0
#define NPM1300_SDA_PIN 4  /* P0.04, pin H2, net /nPM1300/NPM1300.SDA */
#define D3_FLASH_PORT 2
#define D3_FLASH_PIN 0  /* P2.00, pin H9, net /nRF54L15/D3_FLASH */
#define NPM1300_SCL_PORT 0
#define NPM1300_SCL_PIN 3  /* P0.03, pin J2, net /nPM1300/NPM1300.SCL */
#define DIG_D11_PORT 0
#define DIG_D11_PIN 0  /* P0.00, pin J4, net /Connectors/DIG.D11 */
#define DIG_D12_PORT 2
#define DIG_D12_PIN 9  /* P2.09, pin J5, net /Connectors/DIG.D12 */
#define DIG_D13_PORT 2
#define DIG_D13_PIN 7  /* P2.07, pin J6, net /Connectors/DIG.D13 */
#define D2_FLASH_PORT 2
#define D2_FLASH_PIN 3  /* P2.03, pin J7, net /nRF54L15/D2_FLASH */
#define SPI_MOSI_PORT 2
#define SPI_MOSI_PIN 2  /* P2.02, pin J8, net /Connectors/SPI.MOSI */
#define SPI_SCK_PORT 2
#define SPI_SCK_PIN 1  /* P2.01, pin J9, net /Connectors/SPI.SCK */
#define NPM1300_INT_PORT 0
#define NPM1300_INT_PIN 2  /* P0.02, pin K2, net /nPM1300/NPM1300.INT */
#define DIG_D6_PORT 0
#define DIG_D6_PIN 1  /* P0.01, pin K4, net /Connectors/DIG.D6 */
#define DIG_D9_PORT 2
#define DIG_D9_PIN 10  /* P2.10, pin K5, net /Connectors/DIG.D9 */
#define DIG_D10_PORT 2
#define DIG_D10_PIN 8  /* P2.08, pin K6, net /Connectors/DIG.D10 */
#define P2_06_PORT 2
#define P2_06_PIN 6  /* P2.06, pin K7, net Net-(D1-A) */
#define CS_FLASH_PORT 2
#define CS_FLASH_PIN 5  /* P2.05, pin K8, net /nRF54L15/~{CS}_FLASH */
#define SPI_MISO_PORT 2
#define SPI_MISO_PIN 4  /* P2.04, pin K9, net /Connectors/SPI.MISO */

/* Signal pins that are not GPIO:
   ~{RESET}: pin G2, net /Debugger/SWD_TRG.~{RESET}
   SWDIO: pin J3, net /Debugger/SWD_TRG.SWDIO
   SWDCLK: pin K3, net /Debugger/SWD_TRG.SWDCLK
*/

#endif /* PINMAP_U1_H */
