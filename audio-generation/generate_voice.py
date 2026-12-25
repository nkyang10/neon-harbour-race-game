#!/usr/bin/env python3
"""Generate and trim English/Cantonese voice lines with local canto-tts."""

from __future__ import annotations

import json
import subprocess
import urllib.error
import urllib.request
import wave
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
GENERATION = ROOT / 'audio-generation'
MANIFEST = GENERATION / 'ASSET_MANIFEST.json'
RAW = GENERATION / 'raw' / 'voice'
OUTPUT = ROOT / 'public' / 'audio'
URL = 'http://192.168.1.162:8881/v1/audio/speech'


def read_wav(path: Path) -> tuple[np.ndarray, int]:
    with wave.open(str(path), 'rb') as source:
        channels = source.getnchannels()
        rate = source.getframerate()
        width = source.getsampwidth()
        frames = source.readframes(source.getnframes())
    if width != 2:
        raise ValueError(f'expected Int16 WAV, got {width}')
    audio = np.frombuffer(frames, dtype='<i2').astype(np.float32) / 32768
    return audio.reshape(-1, channels), rate


def write_wav(path: Path, audio: np.ndarray, rate: int) -> None:
    pcm = (np.clip(audio, -1, 1) * 32767).astype('<i2')
    with wave.open(str(path), 'wb') as target:
        target.setnchannels(audio.shape[1])
        target.setsampwidth(2)
        target.setframerate(rate)
        target.writeframes(pcm.tobytes())


def trim_voice(raw: Path, target: Path) -> None:
    resampled = raw.with_suffix('.44100.wav')
    subprocess.run(['afconvert', str(raw), '-d', 'LEI16@44100', str(resampled)], check=True, capture_output=True)
    audio, rate = read_wav(resampled)
    peak = float(np.max(np.abs(audio))) if audio.size else 0
    if peak > 0:
        active = np.flatnonzero(np.max(np.abs(audio), axis=1) > max(0.0005, peak * 0.015))
        if active.size:
            start = max(0, int(active[0]) - int(0.05 * rate))
            end = min(len(audio), int(active[-1]) + int(0.15 * rate))
            audio = audio[start:end]
    if audio.size:
        peak = float(np.max(np.abs(audio)))
        if peak > 0:
            audio *= min(1.0, 0.89 / peak)
    write_wav(target, audio, rate)
    print('saved', target, 'seconds', round(len(audio) / rate, 3), 'bytes', target.stat().st_size, flush=True)


def main() -> int:
    manifest = json.loads(MANIFEST.read_text())
    RAW.mkdir(parents=True, exist_ok=True)
    OUTPUT.mkdir(parents=True, exist_ok=True)
    failures = 0
    for asset in manifest['assets']:
        if asset.get('category') != 'voice':
            continue
        language = asset.get('language', 'en')
        payload = {
            'model': 'edge-tts',
            'voice': 'english' if language == 'en' else 'yue',
            'input': asset['text'],
            'response_format': 'wav',
        }
        request = urllib.request.Request(
            URL,
            data=json.dumps(payload, ensure_ascii=False).encode(),
            headers={'Content-Type': 'application/json'},
            method='POST',
        )
        raw = RAW / f"{asset['id']}.wav"
        try:
            with urllib.request.urlopen(request, timeout=90) as response:
                data = response.read()
                if not data or 'audio' not in (response.headers.get('Content-Type') or ''):
                    raise ValueError('empty or non-audio response')
            raw.write_bytes(data)
            trim_voice(raw, OUTPUT / f"{asset['id']}.wav")
        except (urllib.error.HTTPError, urllib.error.URLError, ValueError, subprocess.CalledProcessError) as exc:
            failures += 1
            print('FAILED', asset['id'], exc, flush=True)
    return 1 if failures else 0


if __name__ == '__main__':
    raise SystemExit(main())
