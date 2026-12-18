"""Restore and verify the original signed Android APK from repository parts."""
import argparse
import hashlib
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent

def assemble(output=None):
    manifest = json.loads((HERE / "manifest.json").read_text())
    output = Path(output) if output else HERE / manifest["filename"]
    output.parent.mkdir(parents=True, exist_ok=True)
    partial = output.with_name(output.name + ".partial")
    digest = hashlib.sha256()
    size = 0
    try:
        with partial.open("wb") as target:
            for part in manifest["parts"]:
                data = (HERE / "parts" / part["name"]).read_bytes()
                if len(data) != part["size"] or hashlib.sha256(data).hexdigest() != part["sha256"]:
                    raise ValueError("Corrupt APK part: " + part["name"])
                target.write(data)
                digest.update(data)
                size += len(data)
        if size != manifest["size"] or digest.hexdigest() != manifest["sha256"]:
            raise ValueError("Reassembled APK does not match original")
        partial.replace(output)
    finally:
        partial.unlink(missing_ok=True)
    print(f"Verified original APK: {output}")
    return output

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path)
    assemble(parser.parse_args().output)
