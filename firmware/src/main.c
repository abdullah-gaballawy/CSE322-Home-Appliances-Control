
#include <stdint.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "tm4c123gh6pm.h"

/* ---------------- Pin & Protocol Definitions ----------------
- PA2 : Lamp Relay IN1 (output)
- PA3 : Plug Relay IN2 (output)
- PA4 : Magnetic Door Switch (input with pull-up; other wire to GND)
- PC4 : PIR HC-SR501 OUT (digital input: HIGH = motion)
- PC5 : LDR LM393 DO (digital input: polarity configurable via LDR_DARK_IS_LOW)
- PE3 : LM35 Analog Out -> AIN0 (10 mV / deg C)
- PB0 : U1Rx <- HC-05 TXD
- PB1 : U1Tx -> HC-05 RXD
- UART1: 9600 baud, 8-N-1, newline-terminated ASCII lines
- ---------------------------------------------------------- */

#define LAMP_PIN            (1U << 2)   // PA2 -> Relay IN1 (Lamp)
#define PLUG_PIN            (1U << 3)   // PA3 -> Relay IN2 (Plug)
#define DOOR_PIN            (1U << 4)   // PA4 -> Magnetic Door Switch

#define PIR_PIN             (1U << 4)   // PC4 -> PIR OUT
#define LDR_PIN             (1U << 5)   // PC5 -> LDR DO

#define RELAY_ACTIVE_LOW    1           // 1 = active-LOW (typical optocoupler relay), 0 = active-HIGH
#define LDR_DARK_IS_LOW     0           // 1 = LOW (0) means DARK; 0 = HIGH (1) means DARK
#define RX_BUF_SIZE         64
#define SYSTICK_CLOCK_HZ    16000000U


typedef enum {
    MODE_MANUAL = 0,
    MODE_AUTO   = 1
} lamp_mode_t;

static int         temp_limit_c = 30;         // Default temperature limit (°C)
static bool        lamp_on      = false;
static bool        plug_on      = false;
static bool        alarm_on     = false;
static lamp_mode_t lamp_mode    = MODE_AUTO;  // Start with automatic lighting enabled
static float       current_temp = 25.0f;
static volatile    uint32_t system_ms = 0;


/* ---------------- Relay Drive Helper ------------------------ */
static void Write_Relay_Pin(uint32_t pin_mask, bool on)
{
    bool drive_high = RELAY_ACTIVE_LOW ? (!on) : on;
    if (drive_high) {
        GPIO_PORTA_DATA_R |=  pin_mask;
    } else {
        GPIO_PORTA_DATA_R &= ~pin_mask;
    }
}

/* ---------------- Simple Delays (at 16 MHz) ---------------- */
/* ---------------- SysTick Hardware Timer ---------------- */

static void delay_ms(uint32_t ms)
{
    uint32_t start = system_ms;

    while ((uint32_t)(system_ms - start) < ms)
    {
        // Wait until the required time has passed
    }
}

/* ---------------- SysTick Timer Init ---------------- */
static void SysTick_Init(void)
{
    NVIC_ST_CTRL_R = 0;
    NVIC_ST_RELOAD_R = (SYSTICK_CLOCK_HZ / 1000U) - 1U;
    NVIC_ST_CURRENT_R = 0;

    system_ms = 0;

    NVIC_ST_CTRL_R = (1U << 2) | (1U << 1) | (1U << 0);
}
void SysTick_Handler(void)
{
    system_ms++;
}

/* ---------------- GPIO Init (Port A & Port C) --------------- */
static void GPIO_Init(void)
{
    // Enable clock for Port A (bit 0) and Port C (bit 2)
    SYSCTL_RCGCGPIO_R |= (1U << 0) | (1U << 2);
    while ((SYSCTL_PRGPIO_R & ((1U << 0) | (1U << 2))) != ((1U << 0) | (1U << 2))) {}

    // Port A: PA2 (Lamp out), PA3 (Plug out), PA4 (Door input w/ pull-up)
    GPIO_PORTA_DIR_R |= (LAMP_PIN | PLUG_PIN);
    GPIO_PORTA_DIR_R &= ~DOOR_PIN;
    GPIO_PORTA_PUR_R |= DOOR_PIN;
    GPIO_PORTA_DEN_R |= (LAMP_PIN | PLUG_PIN | DOOR_PIN);

    // Port C: PC4 (PIR input), PC5 (LDR DO input)
    GPIO_PORTC_DIR_R &= ~(PIR_PIN | LDR_PIN);
    GPIO_PORTC_DEN_R |=  (PIR_PIN | LDR_PIN);

    // Start with both relays OFF
    Write_Relay_Pin(LAMP_PIN, false);
    Write_Relay_Pin(PLUG_PIN, false);
}

/* ---------------- UART1 Init on PB0/PB1 @ 9600 baud -------- */
// For 16 MHz clock & 9600 baud: BRD = 16,000,000 / (16 * 9600) = 104.1667
// IBRD = 104, FBRD = round(0.1667 * 64) = 11
static void UART1_Init(void)
{
    SYSCTL_RCGCUART_R |= (1U << 1);              // Enable UART1 clock
    SYSCTL_RCGCGPIO_R |= (1U << 1);              // Enable Port B clock
    while ((SYSCTL_PRUART_R & (1U << 1)) == 0) {}
    while ((SYSCTL_PRGPIO_R & (1U << 1)) == 0) {}

    GPIO_PORTB_AFSEL_R |= (1U << 1) | (1U << 0);        // PB0, PB1 alternate function
    GPIO_PORTB_PCTL_R  &= ~((0xFU << 0) | (0xFU << 4));
    GPIO_PORTB_PCTL_R  |=  (0x1U << 0) | (0x1U << 4);  // U1Rx on PB0, U1Tx on PB1
    GPIO_PORTB_DEN_R   |= (1U << 1) | (1U << 0);

    UART1_CTL_R  &= ~UART_CTL_UARTEN;            // Disable UART1 during setup
    UART1_IBRD_R  = 104;
    UART1_FBRD_R  = 11;
    UART1_LCRH_R  = UART_LCRH_WLEN_8 | UART_LCRH_FEN; // 8-bit, FIFO enabled
    UART1_CTL_R   = UART_CTL_UARTEN | UART_CTL_TXE | UART_CTL_RXE;
}

static void UART1_WriteChar(char c)
{
    while ((UART1_FR_R & UART_FR_TXFF) != 0) {} // Wait while TX FIFO full
    UART1_DR_R = (uint32_t)c;
}

static void UART1_WriteString(const char *s)
{
    while (*s) {
        UART1_WriteChar(*s++);
    }
}

static bool UART1_CharAvailable(void)
{
    return ((UART1_FR_R & UART_FR_RXFE) == 0);
}

static char UART1_ReadChar(void)
{
    while (!UART1_CharAvailable()) {}
    return (char)(UART1_DR_R & 0xFFU);
}

/* ---------------- ADC0 SS3 Init on PE3 (AIN0) -------------- */
static void ADC0_Init_PE3(void)
{
    SYSCTL_RCGCADC_R  |= (1U << 0);              // Enable ADC0 clock
    SYSCTL_RCGCGPIO_R |= (1U << 4);              // Enable Port E clock
    while ((SYSCTL_PRADC_R  & (1U << 0)) == 0) {}
    while ((SYSCTL_PRGPIO_R & (1U << 4)) == 0) {}

    GPIO_PORTE_DIR_R   &= ~(1U << 3);            // PE3 input
    GPIO_PORTE_AFSEL_R |=  (1U << 3);            // Alternate function (analog)
    GPIO_PORTE_DEN_R   &= ~(1U << 3);            // Disable digital function on PE3
    GPIO_PORTE_AMSEL_R |=  (1U << 3);            // Enable analog isolation on PE3

    ADC0_ACTSS_R &= ~ADC_ACTSS_ASEN3;            // Disable SS3 during config
    ADC0_EMUX_R  &= ~ADC_EMUX_EM3_M;             // Processor trigger
    ADC0_SSMUX3_R = 0;                           // Channel AIN0 (PE3)
    ADC0_SSCTL3_R = ADC_SSCTL3_IE0 | ADC_SSCTL3_END0; // 1 sample, end & flag
    ADC0_ACTSS_R |= ADC_ACTSS_ASEN3;             // Enable SS3
}

static float Read_Temp_C(void)
{
    ADC0_PSSI_R |= ADC_PSSI_SS3;                 // Start SS3 conversion
    while ((ADC0_RIS_R & ADC_RIS_INR3) == 0) {}  // Wait until done
    uint32_t raw = ADC0_SSFIFO3_R & 0xFFFU;      // 12-bit result (0..4095)
    ADC0_ISC_R = ADC_ISC_IN3;                    // Clear completion flag

    // LM35 outputs 10 mV/°C (0.01 V/°C); 3.3 V ADC reference
    float voltage = ((float)raw * 3.3f) / 4095.0f;
    return voltage * 100.0f;
}

/* ---------------- Actuator & Sensor Helpers ---------------- */
static void Set_Lamp(bool on)
{
    lamp_on = on;
    Write_Relay_Pin(LAMP_PIN, on);
}

static void Set_Plug(bool on)
{
    plug_on = on;
    Write_Relay_Pin(PLUG_PIN, on);
}

static bool Is_Door_Open(void)
{
    // With pull-up on PA4 and other wire to GND:
    // Magnet near (closed) -> pulls pin LOW (0)
    // Magnet away (open)   -> pull-up keeps pin HIGH (1)
    return ((GPIO_PORTA_DATA_R & DOOR_PIN) != 0);
}

static bool Is_Motion_Detected(void)
{
    return ((GPIO_PORTC_DATA_R & PIR_PIN) != 0);
}

static bool Is_Dark(void)
{
    bool pin_high = ((GPIO_PORTC_DATA_R & LDR_PIN) != 0);
    return LDR_DARK_IS_LOW ? (!pin_high) : pin_high;
}

static void Apply_Auto_Lighting(bool dark, bool motion)
{
    if (lamp_mode != MODE_AUTO) {
        return;
    }

    bool desired_lamp = (dark && motion);
    if (desired_lamp != lamp_on) {
        Set_Lamp(desired_lamp);
        UART1_WriteString(lamp_on ? "LAMP:1\n" : "LAMP:0\n");
    }
}

static void Send_Status(bool dark, bool motion)
{
    char buf[128];
    snprintf(buf, sizeof(buf),
             "MODE:%s,LAMP:%d,PLUG:%d,DOOR:%s,PIR:%d,LDR:%s,TEMP:%.1f,LIMIT:%d,ALARM:%d\n",
             (lamp_mode == MODE_AUTO) ? "AUTO" : "MANUAL",
             lamp_on ? 1 : 0,
             plug_on ? 1 : 0,
             Is_Door_Open() ? "OPEN" : "CLOSED",
             motion ? 1 : 0,
             dark ? "DARK" : "BRIGHT",
             current_temp,
             temp_limit_c,
             alarm_on ? 1 : 0);
    UART1_WriteString(buf);
}

/* ---------------- Command Parser --------------------------- */
static void Handle_Line(char *line, bool dark, bool motion)
{
    // Strip trailing '\r' or '\n'
    size_t len = strlen(line);
    while (len > 0 && (line[len - 1] == '\r' || line[len - 1] == '\n')) {
        line[--len] = '\0';
    }
    if (len == 0) {
        return;
    }

    if (strcmp(line, "LAMP:1") == 0) {
        // Explicit app commands take priority over automatic lighting.
        if (lamp_mode != MODE_MANUAL) {
            lamp_mode = MODE_MANUAL;
            UART1_WriteString("ACK:MODE:MANUAL\n");
        }
        Set_Lamp(true);
        UART1_WriteString("ACK:LAMP:1\n");
    } else if (strcmp(line, "LAMP:0") == 0) {
        // Explicit app commands take priority over automatic lighting.
        if (lamp_mode != MODE_MANUAL) {
            lamp_mode = MODE_MANUAL;
            UART1_WriteString("ACK:MODE:MANUAL\n");
        }
        Set_Lamp(false);
        UART1_WriteString("ACK:LAMP:0\n");
    } else if (strcmp(line, "PLUG:1") == 0) {
        Set_Plug(true);
        UART1_WriteString("ACK:PLUG:1\n");
    } else if (strcmp(line, "PLUG:0") == 0) {
        Set_Plug(false);
        UART1_WriteString("ACK:PLUG:0\n");
    } else if (strcmp(line, "MODE:AUTO") == 0) {
        lamp_mode = MODE_AUTO;
        UART1_WriteString("ACK:MODE:AUTO\n");
        Apply_Auto_Lighting(dark, motion);
    } else if (strcmp(line, "MODE:MANUAL") == 0) {
        lamp_mode = MODE_MANUAL;
        UART1_WriteString("ACK:MODE:MANUAL\n");
    } else if (strncmp(line, "LIMIT:", 6) == 0) {
        int val = atoi(line + 6);
        temp_limit_c = val;
        char ack[32];
        snprintf(ack, sizeof(ack), "ACK:LIMIT:%d\n", temp_limit_c);
        UART1_WriteString(ack);
    } else if (strcmp(line, "STATUS?") == 0) {
        Send_Status(dark, motion);
    }
}

/* ---------------- Main Loop -------------------------------- */
int main(void)
{
    GPIO_Init();
    UART1_Init();
    ADC0_Init_PE3();
    SysTick_Init();

    char rx_buf[RX_BUF_SIZE];
    uint32_t rx_idx = 0;

    bool prev_door_open = Is_Door_Open();
    bool prev_motion    = Is_Motion_Detected();
    bool prev_dark      = Is_Dark();

    UART1_WriteString(prev_door_open ? "DOOR:OPEN\n" : "DOOR:CLOSED\n");
    UART1_WriteString(prev_motion ? "PIR:1\n" : "PIR:0\n");
    UART1_WriteString(prev_dark ? "LDR:DARK\n" : "LDR:BRIGHT\n");

    Apply_Auto_Lighting(prev_dark, prev_motion);

    uint32_t last_temp_read = 0;

    while (1) {
        bool door_open = Is_Door_Open();
        bool motion    = Is_Motion_Detected();
        bool dark      = Is_Dark();

        // 1. Poll incoming UART1 bytes from HC-05
        while (UART1_CharAvailable()) {
            char c = UART1_ReadChar();
            if (c == '\n') {
                rx_buf[rx_idx] = '\0';
                Handle_Line(rx_buf, dark, motion);
                rx_idx = 0;
            } else if (c != '\r' && rx_idx < (RX_BUF_SIZE - 1)) {
                rx_buf[rx_idx++] = c;
            }
        }

        // 2. Check door state change
        if (door_open != prev_door_open) {
            delay_ms(30); // Simple debounce
            door_open = Is_Door_Open();
            if (door_open != prev_door_open) {
                prev_door_open = door_open;
                UART1_WriteString(door_open ? "DOOR:OPEN\n" : "DOOR:CLOSED\n");
            }
        }

        // 3. Check PIR motion change
        if (motion != prev_motion) {
            delay_ms(20);
            motion = Is_Motion_Detected();
            if (motion != prev_motion) {
                prev_motion = motion;
                UART1_WriteString(motion ? "PIR:1\n" : "PIR:0\n");
            }
        }

        // 4. Check LDR light change
        if (dark != prev_dark) {
            delay_ms(20);
            dark = Is_Dark();
            if (dark != prev_dark) {
                prev_dark = dark;
                UART1_WriteString(dark ? "LDR:DARK\n" : "LDR:BRIGHT\n");
            }
        }

        // 5. Auto lighting control (DARK AND MOTION)
        Apply_Auto_Lighting(dark, motion);

        // 6. Every ~1 second: read LM35, check alarm, send TEMP and ALARM updates
        if ((uint32_t)(system_ms - last_temp_read) >= 1000U)
        {
            last_temp_read = system_ms;

            current_temp = Read_Temp_C();

            char t_msg[32];
            snprintf(t_msg, sizeof(t_msg), "TEMP:%.1f\n", current_temp);
            UART1_WriteString(t_msg);

            bool new_alarm = (current_temp > (float)temp_limit_c);

            if (new_alarm != alarm_on) {
                alarm_on = new_alarm;
                UART1_WriteString(alarm_on ? "ALARM:1\n" : "ALARM:0\n");
            }
        }

        delay_ms(10);
    }
}
