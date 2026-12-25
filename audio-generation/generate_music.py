#!/usr/bin/env python3
"""Generate the manifest's instrumental music tracks with local ACE-Step 1.5."""

from __future__ import annotations

import json
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GENERATION = ROOT / 'audio-generation'
MANIFEST = GENERATION / 'ASSET_MANIFEST.json'
OUTPUT = ROOT / 'public' / 'audio'
RUNNER = GENERATION / 'run_comfy.py'

BPM = {
    'music_menu': 100,
    'music_race_night': 128,
    'music_race_day': 124,
    'music_results': 90,
}
KEYS = {
    'music_menu': 'A minor',
    'music_race_night': 'A minor',
    'music_race_day': 'C major',
    'music_results': 'E minor',
}


def workflow_for(asset: dict, seed: int) -> dict:
    asset_id = asset['id']
    seconds = asset['seconds']
    return {
        '1': {'class_type': 'UNETLoader', 'inputs': {'unet_name': 'acestep_v1.5_turbo.safetensors', 'weight_dtype': 'default'}},
        '2': {'class_type': 'DualCLIPLoader', 'inputs': {'clip_name1': 'qwen_0.6b_ace15.safetensors', 'clip_name2': 'qwen_1.7b_ace15.safetensors', 'type': 'ace'}},
        '3': {'class_type': 'VAELoader', 'inputs': {'vae_name': 'ace_1.5_vae.safetensors'}},
        '4': {'class_type': 'TextEncodeAceStepAudio1.5', 'inputs': {
            'clip': ['2', 0], 'tags': asset['prompt'], 'lyrics': '', 'seed': seed,
            'bpm': BPM[asset_id], 'duration': seconds, 'timesignature': '4', 'language': 'en',
            'keyscale': KEYS[asset_id], 'generate_audio_codes': True, 'cfg_scale': 2.0,
            'temperature': 0.85, 'top_p': 0.9, 'top_k': 0, 'min_p': 0.0,
        }},
        '5': {'class_type': 'EmptyAceStep1.5LatentAudio', 'inputs': {'seconds': seconds, 'batch_size': 1}},
        '6': {'class_type': 'ModelSamplingAuraFlow', 'inputs': {'model': ['1', 0], 'shift': 3.0}},
        '7': {'class_type': 'ConditioningZeroOut', 'inputs': {'conditioning': ['4', 0]}},
        '8': {'class_type': 'KSampler', 'inputs': {
            'model': ['6', 0], 'seed': seed, 'steps': 8, 'cfg': 1.0,
            'sampler_name': 'euler', 'scheduler': 'simple', 'positive': ['4', 0],
            'negative': ['7', 0], 'latent_image': ['5', 0], 'denoise': 1.0,
        }},
        '9': {'class_type': 'VAEDecodeAudio', 'inputs': {'samples': ['8', 0], 'vae': ['3', 0]}},
        '10': {'class_type': 'SaveAudioMP3', 'inputs': {'audio': ['9', 0], 'filename_prefix': f'audio/{asset_id}', 'quality': '320k'}},
    }


def main() -> int:
    manifest = json.loads(MANIFEST.read_text())
    OUTPUT.mkdir(parents=True, exist_ok=True)
    workflows = GENERATION / 'workflows'
    workflows.mkdir(exist_ok=True)
    failures = 0
    music = [asset for asset in manifest['assets'] if asset.get('category') == 'music']
    for index, asset in enumerate(music):
        asset_id = asset['id']
        print('GENERATING', asset_id, flush=True)
        workflow_path = workflows / f'{asset_id}.json'
        workflow_path.write_text(json.dumps(workflow_for(asset, 42 + index), indent=2))
        output_dir = GENERATION / 'raw' / asset_id
        result = subprocess.run([
            sys.executable, str(RUNNER), str(workflow_path), str(output_dir), '--timeout', '900',
        ])
        if result.returncode != 0:
            failures += 1
            continue
        candidates = sorted(output_dir.rglob('*.mp3'))
        if not candidates:
            print('NO MP3 OUTPUT', asset_id, flush=True)
            failures += 1
            continue
        target = OUTPUT / f'{asset_id}.mp3'
        shutil.copyfile(candidates[0], target)
        print('saved', target, target.stat().st_size, flush=True)
    return 1 if failures else 0


if __name__ == '__main__':
    raise SystemExit(main())
