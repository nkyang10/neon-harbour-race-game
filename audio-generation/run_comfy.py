#!/usr/bin/env python3
"""Queue a ComfyUI API workflow and download its audio outputs."""

from __future__ import annotations

import argparse
import http.client
import json
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument('workflow', type=Path)
    parser.add_argument('output_dir', type=Path)
    parser.add_argument('--url', default='http://192.168.1.162:8188')
    parser.add_argument('--timeout', type=int, default=600)
    parser.add_argument('--poll-interval', type=float, default=2)
    return parser.parse_args()


def find_files(value: Any) -> list[dict[str, Any]]:
    found: list[dict[str, Any]] = []
    if isinstance(value, dict):
        if 'filename' in value:
            found.append(value)
        for child in value.values():
            found.extend(find_files(child))
    elif isinstance(value, list):
        for child in value:
            found.extend(find_files(child))
    return found


def safe_output_name(raw: Any, index: int) -> str:
    """Return one safe filename component for a reported ComfyUI output."""
    text = str(raw or '').replace('\\', '/')
    name = text.rsplit('/', 1)[-1]
    if name in ('', '.', '..') or '\x00' in name:
        return f'audio-{index}'
    return name


def unique_target_name(name: str, used: set[str]) -> str:
    """Pick a name not already used in this run so duplicate basenames survive."""
    candidate = name
    stem, suffix = Path(name).stem, Path(name).suffix
    counter = 1
    while candidate in used:
        candidate = f'{stem}-{counter}{suffix}'
        counter += 1
    used.add(candidate)
    return candidate


def main() -> int:
    args = parse_args()
    base = args.url.rstrip('/')
    workflow = json.loads(args.workflow.read_text())
    args.output_dir.mkdir(parents=True, exist_ok=True)
    request = urllib.request.Request(
        base + '/api/prompt',
        data=json.dumps({'prompt': workflow, 'client_id': 'neon-harbour-audio'}).encode(),
        headers={'Content-Type': 'application/json'},
        method='POST',
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            result = json.load(response)
    except urllib.error.HTTPError as exc:
        print('QUEUE ERROR', exc.code, exc.read().decode('utf-8', 'replace')[:4000])
        return 1
    except (urllib.error.URLError, TimeoutError, ValueError) as exc:
        print('QUEUE ERROR', exc)
        return 1

    prompt_id = result.get('prompt_id')
    print('queued', prompt_id, 'node_errors', result.get('node_errors'), flush=True)
    if not prompt_id:
        return 1

    deadline = time.monotonic() + args.timeout
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(base + '/api/history/' + prompt_id, timeout=30) as response:
                history = json.load(response)
            if not isinstance(history, dict):
                raise ValueError('history response is not a JSON object')
        except (
            urllib.error.HTTPError,
            urllib.error.URLError,
            TimeoutError,
            ValueError,
            http.client.HTTPException,
            OSError,
        ) as exc:
            print('POLL ERROR', exc, flush=True)
            time.sleep(args.poll_interval)
            continue
        item = history.get(prompt_id)
        if item:
            status = item.get('status', {})
            state = status.get('status_str')
            if state == 'error':
                for message in status.get('messages', [])[-3:]:
                    if message[0] == 'execution_error':
                        details = message[1]
                        print('EXECUTION ERROR', details.get('node_id'), details.get('node_type'), details.get('exception_message'))
                return 1
            if status.get('completed'):
                (args.output_dir / 'history.json').write_text(json.dumps(item, indent=2, ensure_ascii=False))
                files = find_files(item.get('outputs', {}))
                if not files:
                    print('No output files found', flush=True)
                    return 1
                used = {'history.json'}
                for index, output in enumerate(files):
                    query = urllib.parse.urlencode({
                        'filename': output['filename'],
                        'subfolder': output.get('subfolder', ''),
                        'type': output.get('type', 'output'),
                    })
                    # ComfyUI reports filenames; never let one escape the output directory,
                    # and never let two outputs in different subfolders overwrite each other.
                    safe_name = safe_output_name(output.get('filename'), index)
                    target_name = unique_target_name(safe_name, used)
                    target = args.output_dir / target_name
                    try:
                        with urllib.request.urlopen(base + '/api/view?' + query, timeout=120) as response:
                            target.write_bytes(response.read())
                    except (
                        urllib.error.HTTPError,
                        urllib.error.URLError,
                        TimeoutError,
                        ValueError,
                        http.client.HTTPException,
                        OSError,
                    ) as exc:
                        print('DOWNLOAD ERROR', target_name, exc, flush=True)
                        return 3
                    print('downloaded', target, target.stat().st_size, flush=True)
                return 0
        time.sleep(args.poll_interval)
    print('TIMEOUT', prompt_id)
    return 2


if __name__ == '__main__':
    raise SystemExit(main())
