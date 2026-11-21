#include <stdint.h>
#include "tm4c123gh6pm.h"
#include "tm4c_macros.h"

int main(void) {
    uint8_t prev_sw1_pressed = 0U;
    uint8_t prev_sw2_pressed = 0U;

    /* ========================================================================
     * 1. Configure System Clock to 80 MHz (16 MHz Main Oscillator + PLL)
     * ======================================================================== */
    SET_BIT(SYSCTL_RCC2_R, SYSCTL_RCC2_USERCC2);
    SET_BIT(SYSCTL_RCC2_R, SYSCTL_RCC2_BYPASS2);

    WRITE_FIELD(SYSCTL_RCC_R, SYSCTL_RCC_XTAL_M, SYSCTL_RCC_XTAL_S, XTAL_16MHZ_CODE);
    CLEAR_BIT(SYSCTL_RCC2_R, SYSCTL_RCC2_OSCSRC2_M | SYSCTL_RCC2_PWRDN2);

    SET_BIT(SYSCTL_RCC2_R, SYSCTL_RCC2_DIV400);
    WRITE_FIELD(SYSCTL_RCC2_R, SYSCTL_RCC2_SYSDIV2_M, SYSCTL_RCC2_SYSDIV2_S, PLL_DIV_80MHZ);

#if (SIMULATOR_MODE == 0U)
    while (READ_BIT(SYSCTL_RIS_R, SYSCTL_RIS_PLLLRIS) == 0U) {}
#endif

    CLEAR_BIT(SYSCTL_RCC2_R, SYSCTL_RCC2_BYPASS2);

    /* ========================================================================
     * 2. Configure Port F (PF1-PF3 LED outputs, PF4 & PF0 switch inputs)
     * ======================================================================== */
    SET_BIT(SYSCTL_RCGCGPIO_R, RCGC_GPIO_PORTF);
#if (SIMULATOR_MODE == 0U)
    while (READ_BIT(SYSCTL_PRGPIO_R, RCGC_GPIO_PORTF) == 0U) {}
#endif

    GPIO_PORTF_LOCK_R = GPIO_UNLOCK_CODE;
    SET_BIT(GPIO_PORTF_CR_R, PORTF_ALL_PINS);

    CLEAR_BIT(GPIO_PORTF_AMSEL_R, PORTF_ALL_PINS);
    CLEAR_BIT(GPIO_PORTF_AFSEL_R, PORTF_ALL_PINS);
    CLEAR_BIT(GPIO_PORTF_PCTL_R,
              GPIO_PCTL_PF0_M | GPIO_PCTL_PF1_M | GPIO_PCTL_PF2_M |
              GPIO_PCTL_PF3_M | GPIO_PCTL_PF4_M);

    SET_BIT(GPIO_PORTF_DIR_R, PORTF_LEDS);
    CLEAR_BIT(GPIO_PORTF_DIR_R, PORTF_SWITCHES);

    SET_BIT(GPIO_PORTF_PUR_R, PORTF_SWITCHES);
    SET_BIT(GPIO_PORTF_DEN_R, PORTF_ALL_PINS);

    /* ========================================================================
     * 3. Configure UART0 on PA0/PA1 at 115200 Baud (80 MHz SysClk)
     * ======================================================================== */
    SET_BIT(SYSCTL_RCGCUART_R, RCGC_UART0);
    SET_BIT(SYSCTL_RCGCGPIO_R, RCGC_GPIO_PORTA);
#if (SIMULATOR_MODE == 0U)
    while (READ_BIT(SYSCTL_PRUART_R, RCGC_UART0) == 0U) {}
    while (READ_BIT(SYSCTL_PRGPIO_R, RCGC_GPIO_PORTA) == 0U) {}
#endif

    CLEAR_BIT(UART0_CTL_R, UART_CTL_UARTEN);
    UART0_IBRD_R = UART0_IBRD_115200;
    UART0_FBRD_R = UART0_FBRD_115200;
    UART0_LCRH_R = UART0_LCRH_8N1_FIFO;
    UART0_CC_R   = UART0_CC_CS_SYSCLK;

    SET_BIT(GPIO_PORTA_AFSEL_R, UART0_PINS_MASK);
    WRITE_FIELD(GPIO_PORTA_PCTL_R, UART0_PCTL_MASK, 0U, UART0_PCTL_ENABLE);
    SET_BIT(GPIO_PORTA_DEN_R, UART0_PINS_MASK);
    CLEAR_BIT(GPIO_PORTA_AMSEL_R, UART0_PINS_MASK);

    SET_BIT(UART0_CTL_R, UART0_CTL_ENABLE_ALL);

    /* Send startup string: "TM4C123GH6PM Ready\r\n" */
    {
        const char *msg = "TM4C123GH6PM Ready\r\n";
        while (*msg != '\0') {
#if (SIMULATOR_MODE == 0U)
            while (READ_BIT(UART0_FR_R, UART_FR_TXFF) != 0U) {}
#endif
            UART0_DR_R = (uint32_t)(*msg++);
        }
    }

    /* ========================================================================
     * 4. Main Superloop
     * ======================================================================== */
    while (1) {
        uint8_t cur_sw1_pressed = (READ_BIT(GPIO_PORTF_DATA_R, PF4_SW1) == 0U) ? 1U : 0U;
        uint8_t cur_sw2_pressed = (READ_BIT(GPIO_PORTF_DATA_R, PF0_SW2) == 0U) ? 1U : 0U;

        if ((cur_sw1_pressed == 1U) && (prev_sw1_pressed == 0U)) {
            const char *msg = "SW1 pressed\r\n";
            TOGGLE_BIT(GPIO_PORTF_DATA_R, PF3_GREEN_LED);
            while (*msg != '\0') {
#if (SIMULATOR_MODE == 0U)
                while (READ_BIT(UART0_FR_R, UART_FR_TXFF) != 0U) {}
#endif
                UART0_DR_R = (uint32_t)(*msg++);
            }
        }

        if ((cur_sw2_pressed == 1U) && (prev_sw2_pressed == 0U)) {
            const char *msg = "SW2 pressed\r\n";
            TOGGLE_BIT(GPIO_PORTF_DATA_R, PF2_BLUE_LED);
            while (*msg != '\0') {
#if (SIMULATOR_MODE == 0U)
                while (READ_BIT(UART0_FR_R, UART_FR_TXFF) != 0U) {}
#endif
                UART0_DR_R = (uint32_t)(*msg++);
            }
        }

        prev_sw1_pressed = cur_sw1_pressed;
        prev_sw2_pressed = cur_sw2_pressed;
    }
}