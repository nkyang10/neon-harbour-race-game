# Hong Kong facade generation

`generate_hong_kong_facades.py` creates three original deterministic facade designs and their linear roughness/bump maps. The source art includes weathered concrete, irregular window frames, balconies, AC units, pipes, shopfronts, and restrained neon. It does not overwrite the pre-existing city assets.

The LAN ComfyUI server was checked before generation. It has CUDA but no installed compatible text-to-image checkpoint/diffusion model, so the script uses original procedural source art and only local `LoadImage`, `ImageAddNoise`, `ImageSharpen`, and `SaveImage` nodes for finishing. No cloud/API nodes are queued. If finishing fails, the deterministic source remains usable.

Regenerate with the bundled Python environment:

```sh
/Users/mark/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/python/bin/python3 building-generation/generate_hong_kong_facades.py
```

Use `--skip-comfyui` for a no-job render. `manifest.json` records seeds, prompt IDs, job status, output paths, and reference URLs.

References used for the design:

- https://unsplash.com/photos/colorful-residential-buildings-in-hong-kong-uf5c3K8PUo4
- https://unsplash.com/photos/dense-apartment-buildings-in-hong-kong-vuw4Jdq1-PQ
- https://www.discoverhongkong.com/eng/arts/discover-hong-kong-iconic-neon-signs.html

Runtime textures are 1024px color maps with 512px data maps. `World.ts` reuses three materials and instanced street details; low quality hides the added detail meshes and medium quality retains shopfronts while hiding AC/balcony details.
