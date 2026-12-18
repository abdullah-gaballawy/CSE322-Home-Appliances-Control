"""Generate deterministic UART fixtures from the supplied reference C.
Run from the project root with Python 3.10+ and GCC, e.g.
python tool/firmware_oracle.py --cc gcc
No cross compiler, Tiva headers, SDK or GPIO needed for this host test.
"""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT.parents[1] / "firmware" / "src" / "main.c"
DEST = ROOT / "test" / "fixtures" / "uart.json"
# Each row specifies a host action, never an extra command on the wire.
STEPS = [
    ("command", "STATUS?"),
    ("motion", True), ("dark", True),
    ("command", "LAMP:0"), ("command", "STATUS?"),
    ("dark", False), ("dark", True), ("command", "STATUS?"),
    ("command", "LAMP:1"), ("motion", False),
    ("command", "MODE:AUTO"), ("command", "PLUG:1"),
    ("command", "MODE:MANUAL"), ("command", "MODE:MANUAL"),
    ("command", "LAMP:1"), ("command", "PLUG:0"),
    ("command", "LIMIT:28"), ("sample", 28.0), ("sample", 28.01),
    ("sample", 32.0), ("command", "LIMIT:35"), ("command", "STATUS?"),
    ("sample", 35.0), ("door", True), ("command", "STATUS?"), ("door", False),
    ("command", "MODE:AUTO"), ("motion", True), ("command", "LAMP:1"),
    ("dark", False), ("command", "STATUS?"), ("command", "MODE:AUTO"),
    ("command", "LIMIT:-1"), ("sample", 0.0), ("command", "STATUS?"),
]

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cc", default="gcc")
    args = parser.parse_args()
    raw = SOURCE.read_bytes()
    c = raw.decode("utf-8-sig").replace("\r\n", "\n")

    def part(start, end):
        i = c.index(start)
        return c[i:c.index(end, i + 1)]

    # Keep the original globals, setters, relay polarity, input helpers,
    # auto rule, status, parser and temperature/alarm event calculation.
    src = part("#include <stdint.h>", '#include "tm4c123gh6pm.h"')
    src += part("#define LAMP_PIN", "/* ---------------- Relay Drive Helper")
    src += """
    static uint32_t GPIO_PORTA_DATA_R, GPIO_PORTC_DATA_R, NVIC_ST_CTRL_R, NVIC_ST_CURRENT_R, NVIC_ST_RELOAD_R;
    static float sample;
    static float Read_Temp_C(void) { return sample; }
    static void UART1_WriteString(const char *s) { fputs(s, stdout); }
    """
    src += part("static void Write_Relay_Pin", "/* ---------------- GPIO Init")
    src += part("static void Set_Lamp", "/* ---------------- Main Loop")
    src += "\nstatic void sample_once(void) {\n"
    src += part("current_temp = Read_Temp_C();", "        }\n\n        delay_ms(10);")
    src += "\n}\nint main(void) {\n"
    for idx, (kind, val) in enumerate(STEPS):
        src += 'puts("#");\n'
        if kind == "command":
            src += f'char command{idx}[] = {json.dumps(val)};\n'
            src += f'Handle_Line(command{idx}, Is_Dark(), Is_Motion_Detected());\n'
        elif kind == "sample":
            src += f"sample = {val}f; sample_once();\n"
        elif kind == "door":
            src += f'GPIO_PORTA_DATA_R {"|=" if val else "&= ~"} DOOR_PIN;\n'
            src += part('UART1_WriteString(door_open ?', ';').replace("door_open", "Is_Door_Open()") + ";\n"
        else:
            pin, getter = ("PIR_PIN", "Is_Motion_Detected()") if kind == "motion" else ("LDR_PIN", "Is_Dark()")
            src += f'GPIO_PORTC_DATA_R {"|=" if val else "&= ~"} {pin};\n'
            src += part(f'UART1_WriteString({kind} ?', ';').replace(kind, getter) + ";\n"
            src += 'Apply_Auto_Lighting(Is_Dark(), Is_Motion_Detected());\n'
        src += 'if (!!(GPIO_PORTA_DATA_R & LAMP_PIN) == lamp_on) return 10;\n'
        # Relay writes would both be OFF at the end of the real GPIO_Init.
    src = src.replace("int main(void) {", "int main(void) { Set_Lamp(false); Set_Plug(false);")
    src += "return 0; }\n"
    with tempfile.TemporaryDirectory() as temp:
        host, binary = Path(temp) / "host.c", Path(temp) / "host.exe"
        host.write_text(src, encoding="utf-8")
        subprocess.run([args.cc, "-std=c11", str(host), "-o", str(binary)], check=True)
        output = subprocess.check_output([str(binary)], text=True)
    blocks = output.split("#\n")[1:]
    assert len(blocks) == len(STEPS)
    rows = [{"kind": k, "value": v, "rx": block.splitlines()}
            for (k, v), block in zip(STEPS, blocks)]
    doc = {"firmware_sha256": hashlib.sha256(raw).hexdigest(), "steps": rows}
    DEST.parent.mkdir(parents=True, exist_ok=True)
    DEST.write_text(json.dumps(doc, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {len(rows)} steps and {sum(len(x['rx']) for x in rows)} frames to {DEST}")

if __name__ == "__main__":
    main()
