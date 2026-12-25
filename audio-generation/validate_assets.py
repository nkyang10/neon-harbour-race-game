#!/usr/bin/env python3
"""Validate generated game audio files and report their durations."""

from __future__ import annotations

import json
import subprocess
import wave
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MANIFEST = ROOT / 'audio-generation' / 'ASSET_MANIFEST.json'
OUTPUT = ROOT / 'public' / 'audio'


def expected_path(asset: dict) -> Path:
    extension = 'mp3' if asset.get('category') == 'music' else 'wav'
    return OUTPUT / f"{asset['id']}.{extension}"


def main() -> int:
    manifest = json.loads(MANIFEST.read_text())
    failures = 0
    total_bytes = 0
    total_seconds = 0.0
    for asset in manifest['assets']:
        path = expected_path(asset)
        if not path.is_file() or path.stat().st_size == 0:
            print('MISSING', path)
            failures += 1
            continue
        try:
            if path.suffix == '.wav':
                with wave.open(str(path), 'rb') as source:
                    seconds = source.getnframes() / source.getframerate()
                    if source.getnchannels() < 1 or source.getframerate() < 8000 or seconds <= 0:
                        raise ValueError('invalid WAV format')
            else:
                result = subprocess.run(['afinfo', str(path)], capture_output=True, text=True, timeout=30)
                if result.returncode != 0:
                    raise ValueError(result.stderr.strip() or 'afinfo failed')
                duration_line = next(line for line in result.stdout.splitlines() if 'estimated duration' in line)
                seconds = float(duration_line.split(':', 1)[1].strip().split()[0])
            total_bytes += path.stat().st_size
            total_seconds += seconds
            print('OK', path.name, f'{seconds:.2f}s', path.stat().st_size)
        except Exception as exc:
            failures += 1
            print('INVALID', path, type(exc).__name__, str(exc))
    print(f'Validated {len(manifest["assets"]) - failures}/{len(manifest["assets"])} assets; {total_bytes / 1024 / 1024:.1f} MiB, {total_seconds:.1f}s total audio')
    return 1 if failures else 0


if __name__ == '__main__':
    raise SystemExit(main())
