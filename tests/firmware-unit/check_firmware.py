"""Exercise final firmware functions on a host C compiler."""
import argparse
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
FLUTTER = ROOT / "mobile-app/flutter"
def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cc", default="gcc")
    args = parser.parse_args()
    fixture = FLUTTER / "test/fixtures/uart.json"
    expected = fixture.read_bytes()
    try:
        subprocess.run([sys.executable, str(FLUTTER / "tool/firmware_oracle.py"), "--cc", args.cc], check=True)
        if fixture.read_bytes() != expected:
            raise AssertionError("UART fixture mismatch")
    finally:
        fixture.write_bytes(expected)
    s = (ROOT / "firmware/src/main.c").read_text()
    def part(a, b):
        return s[s.index(a):s.index(b, s.index(a) + 1)]
    c = part("#include <stdint.h>", '#include "tm4c123gh6pm.h"')
    c += "\n#include <assert.h>\nstatic uint32_t GPIO_PORTA_DATA_R,GPIO_PORTC_DATA_R,NVIC_ST_CTRL_R,NVIC_ST_RELOAD_R,NVIC_ST_CURRENT_R;\nstatic void UART1_WriteString(const char*s){(void)s;}\n"
    c += part("#define LAMP_PIN", "/* ---------------- GPIO Init")
    c += part("static void Set_Lamp", "/* ---------------- Main Loop")
    c += r"""
int main(void) {
    SysTick_Init();
    assert(NVIC_ST_RELOAD_R == 15999U && NVIC_ST_CTRL_R == 7);
    for (int i = 0; i < 1000; ++i) SysTick_Handler();
    assert(system_ms == 1000U);
    system_ms = 0xffffff00U;
    uint32_t last_temp_read = system_ms;
    for (int i = 1; i <= 1000; ++i) {
        SysTick_Handler();
        assert(((uint32_t)(system_ms - last_temp_read) >= 1000U) == (i == 1000));
    }
    for (int i = 0; i < 4; ++i) {
        Set_Lamp(false);
        GPIO_PORTC_DATA_R = ((i&1)?PIR_PIN:0) | ((i&2)?LDR_PIN:0);
        Apply_Auto_Lighting(Is_Dark(), Is_Motion_Detected());
        assert(lamp_on == (i == 3));
        assert(!!(GPIO_PORTA_DATA_R & LAMP_PIN) == !lamp_on);
    }
    char off[] = "LAMP:0", resume[] = "MODE:AUTO";
    Handle_Line(off, true, true);
    Apply_Auto_Lighting(true, true);
    assert(lamp_mode == MODE_MANUAL && !lamp_on);
    Handle_Line(resume, true, true);
    assert(lamp_mode == MODE_AUTO && lamp_on);
    puts("SysTick, rollover, auto lighting and manual override passed");
    return 0;
}
"""
    # Check the interval expression is still present in the supplied main loop.
    assert "(uint32_t)(system_ms - last_temp_read) >= 1000U" in s
    with tempfile.TemporaryDirectory() as temp:
        source = Path(temp) / "host.c"
        binary = Path(temp) / "host.exe"
        source.write_text(c)
        subprocess.run([args.cc, "-std=c11", str(source), "-o", str(binary)], check=True)
        subprocess.run([str(binary)], check=True)
    print("All host firmware checks passed")

if __name__ == "__main__":
    main()
