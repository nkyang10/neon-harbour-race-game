#!/usr/bin/env python3
"""Generate and process Stable Audio Open ambience, vehicle, SFX, and UI assets."""

from __future__ import annotations

import json
import urllib.error
import urllib.request
import wave
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
GENERATION = ROOT / 'audio-generation'
MANIFEST = GENERATION / 'ASSET_MANIFEST.json'
RAW = GENERATION / 'raw' / 'stable'
OUTPUT = ROOT / 'public' / 'audio'
URL = 'http://192.168.1.162:8890/sao'


def read_wav(path: Path) -> tuple[np.ndarray, int, int]:
    with wave.open(str(path), 'rb') as source:
        channels = source.getnchannels()
        rate = source.getframerate()
        width = source.getsampwidth()
        frames = source.readframes(source.getnframes())
    if width != 2:
        raise ValueError(f'expected Int16 WAV, got sample width {width}')
    audio = np.frombuffer(frames, dtype='<i2').astype(np.float32) / 32768
    return audio.reshape(-1, channels), rate, channels


def write_wav(path: Path, audio: np.ndarray, rate: int) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    pcm = (np.clip(audio, -1, 1) * 32767).astype('<i2')
    with wave.open(str(path), 'wb') as target:
        target.setnchannels(audio.shape[1])
        target.setsampwidth(2)
        target.setframerate(rate)
        target.writeframes(pcm.tobytes())


def process_audio(raw: Path, target: Path, seconds: float, loop: bool) -> None:
    audio, rate, _ = read_wav(raw)
    target_frames = max(1, int(seconds * rate))
    if loop:
        fade_frames = min(int(0.35 * rate), target_frames // 4)
        needed = target_frames + fade_frames
        if len(audio) < needed:
            padding = np.zeros((needed - len(audio), audio.shape[1]), dtype=np.float32)
            audio = np.concatenate([audio, padding], axis=0)
        segment = audio[:needed]
        head = segment[:fade_frames]
        tail = segment[target_frames:needed]
        phase = np.linspace(0, np.pi / 2, fade_frames, dtype=np.float32)[:, None]
        blend = tail * np.cos(phase) + head * np.sin(phase)
        audio = np.concatenate([blend, segment[fade_frames:target_frames]], axis=0)
    else:
        if len(audio) < target_frames:
            padding = np.zeros((target_frames - len(audio), audio.shape[1]), dtype=np.float32)
            audio = np.concatenate([audio, padding], axis=0)
        audio = audio[:target_frames].copy()
        fade_frames = min(int(0.01 * rate), target_frames // 10)
        if fade_frames > 0:
            ramp = np.linspace(0, 1, fade_frames, dtype=np.float32)[:, None]
            audio[:fade_frames] *= ramp
            audio[-fade_frames:] *= ramp[::-1]
    peak = float(np.max(np.abs(audio))) if audio.size else 0
    if peak > 0:
        audio *= min(1.0, 0.89 / peak)
    write_wav(target, audio, rate)
    print('saved', target, 'seconds', round(len(audio) / rate, 3), 'bytes', target.stat().st_size, flush=True)


def generate(asset: dict, index: int) -> Path:
    asset_id = asset['id']
    raw = RAW / f'{asset_id}.wav'
    payload = {'prompt': asset['prompt'], 'seconds': asset['seconds'], 'seed': 100 + index}
    request = urllib.request.Request(
        URL,
        data=json.dumps(payload).encode(),
        headers={'Content-Type': 'application/json'},
        method='POST',
    )
    with urllib.request.urlopen(request, timeout=420) as response:
        data = response.read()
    raw.parent.mkdir(parents=True, exist_ok=True)
    raw.write_bytes(data)
    target = OUTPUT / f'{asset_id}.wav'
    process_audio(raw, target, float(asset['seconds']), bool(asset.get('loop')))
    return target


def main() -> int:
    manifest = json.loads(MANIFEST.read_text())
    assets = [asset for asset in manifest['assets'] if asset.get('category') in {'ambience', 'vehicle', 'sfx', 'ui'}]
    OUTPUT.mkdir(parents=True, exist_ok=True)
    failures = 0
    with ThreadPoolExecutor(max_workers=2) as executor:
        futures = {executor.submit(generate, asset, index): asset['id'] for index, asset in enumerate(assets)}
        for future in as_completed(futures):
            asset_id = futures[future]
            try:
                future.result()
            except Exception as exc:
                failures += 1
                print('FAILED', asset_id, type(exc).__name__, str(exc), flush=True)
    return 1 if failures else 0


if __name__ == '__main__':
    raise SystemExit(main())
