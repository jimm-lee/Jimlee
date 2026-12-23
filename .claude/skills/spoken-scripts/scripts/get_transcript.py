#!/usr/bin/env python3
"""Save a video's English captions as timestamped text. Usage: get_transcript.py <url> <output-folder>"""
import json
import subprocess
import sys
from pathlib import Path

BLOCK_SECONDS = 30
TIMEOUT_SECONDS = 90


def to_text(events):
    """Join caption events into blocks, each starting with its [m:ss] time."""
    blocks, block_start = [], None
    for event in events:
        text = "".join(seg.get("utf8", "") for seg in event.get("segs") or []).strip()
        if not text:
            continue
        seconds = event["tStartMs"] // 1000
        if block_start is None or seconds - block_start >= BLOCK_SECONDS:
            block_start = seconds
            blocks = [*blocks, f"[{seconds // 60}:{seconds % 60:02d}]"]
        blocks = [*blocks[:-1], f"{blocks[-1]} {text}"]
    return "\n".join(blocks)


def main():
    if len(sys.argv) != 3 or not sys.argv[1].startswith("https://"):
        sys.exit(__doc__)
    url, folder = sys.argv[1], Path(sys.argv[2])
    folder.mkdir(parents=True, exist_ok=True)
    command = [
        sys.executable, "-m", "yt_dlp", "--no-playlist", "--skip-download", "--write-subs", "--write-auto-subs",
        "--sub-langs", "en", "--sub-format", "json3", "-o", str(folder / "%(id)s"), "--", url,
    ]
    try:
        result = subprocess.run(command, capture_output=True, text=True, timeout=TIMEOUT_SECONDS)
    except subprocess.TimeoutExpired:
        sys.exit(f"Timed out after {TIMEOUT_SECONDS} seconds.")
    if result.returncode:
        sys.exit(f"Could not get captions. If it asks for a sign-in, stop and ask James.\n{result.stderr[-600:]}")
    files = sorted(folder.glob("*.json3"))
    if not files:
        sys.exit("The video has no English captions.")
    for file in files:
        output = file.with_suffix(".txt")
        output.write_text(to_text(json.loads(file.read_text(encoding="utf-8")).get("events", [])), encoding="utf-8")
        print(output)


if __name__ == "__main__":
    main()
