#!/usr/bin/env python3
"""Generate one isolated neon street-prop reference and local Hunyuan3D GLB.

This reuses the validated local-only functions in generate_traffic_3d.py. It
does not use cloud/API generation nodes or external billing.
"""

from __future__ import annotations

import argparse

from generate_traffic_3d import (
    DEFAULT_URL,
    ROOT,
    asset,
    run_pipeline,
)


CITY_MODEL_DIR = ROOT / "public" / "models" / "city"
CITY_REFERENCE_DIR = ROOT / "public" / "assets" / "realistic" / "city" / "props"
CITY_MANIFEST = CITY_MODEL_DIR / "city_prop_3d_manifest.json"

CITY_ASSET = asset(
    "neon_lantern",
    CITY_REFERENCE_DIR / "neon_lantern_reference.png",
    CITY_MODEL_DIR / "neon_lantern.glb",
    "neon_lantern",
    "Photorealistic studio product shot of one generic Hong Kong-style neon "
    "street lantern post, entire object fully visible and centered, dark metal "
    "post with one warm glowing red lantern and a subtle cyan neon accent "
    "strip, plain uniform charcoal seamless background, soft even studio "
    "lighting, clean isolated object, no environment, no people, no text, no "
    "letters, no numbers, no logos, no brand marks, no watermark",
    824678,
    824678,
    "city_prop_3d",
)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default=DEFAULT_URL)
    parser.add_argument("--only", choices=("all", "reference", "mesh"), default="all")
    parser.add_argument("--timeout", type=float, default=3600)
    args = parser.parse_args()
    return run_pipeline([CITY_ASSET], CITY_MANIFEST, args.url, args.only, args.timeout)


if __name__ == "__main__":
    raise SystemExit(main())
