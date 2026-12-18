"""Prepare a portable project archive. Supply the final demo video with --demo."""
import argparse
from pathlib import Path
import subprocess
import sys
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--demo", type=Path, help="Final real-prototype demo video")
    parser.add_argument("--output", type=Path, default=ROOT / "dist/Smart_Home_Project_Files.zip")
    args = parser.parse_args()
    if args.demo and not args.demo.is_file():
        parser.error("Demo video not found")
    output = args.output.resolve()
    output.parent.mkdir(parents=True, exist_ok=True)
    excluded = {".dart_tool", ".gradle", "build", "__pycache__", ".idea", ".git", "node_modules"}
    with tempfile.TemporaryDirectory() as temp:
        apk = Path(temp) / "app-release.apk"
        subprocess.run([sys.executable, str(ROOT / "mobile-app/apk/assemble.py"), "--output", str(apk)], check=True)
        with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as z:
            for directory in ("firmware", "mobile-app/flutter", "hardware", "docs", "tests"):
                for path in sorted((ROOT / directory).rglob("*")):
                    if path.is_file() and not excluded.intersection(path.parts) and path.name not in {"local.properties", ".gitkeep"} and path.suffix not in {".apk", ".jks", ".keystore"}:
                        z.write(path, path.relative_to(ROOT).as_posix())
            z.writestr("README.md", """# Smart Home — CSE322 / CSE411s

- Embedded firmware: firmware/src/main.c
- Original Android APK: mobile-app/app-release.apk
- Editable Flutter project: mobile-app/flutter/
- Technical report: docs/report/Smart_Home_Engineering_Report.pdf
- Wiring: hardware/diagrams/
- Prototype photos: hardware/photos/
- Team: docs/team-contributions.md
- Demo folder: https://drive.google.com/drive/folders/10W4H6WyWrKPGD2rnA7UsaC-kctTIzkHy

Include the final live prototype video before submission.
""")
            z.write(apk, "mobile-app/app-release.apk")
            z.write(ROOT / "mobile-app/apk/manifest.json", "mobile-app/apk-sha256.json")
            if args.demo:
                z.write(args.demo, "demo/" + args.demo.name)
    print("Archive:", output)
    if not args.demo:
        print("Add the final live demo video using --demo before course submission.")

if __name__ == "__main__":
    main()
