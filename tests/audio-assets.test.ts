import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

interface AudioAsset {
  id: string;
  category: string;
}

const manifest = JSON.parse(readFileSync(new URL('../audio-generation/ASSET_MANIFEST.json', import.meta.url), 'utf8')) as {
  assets: AudioAsset[];
};

describe('professional game audio assets', () => {
  it('includes every music, ambience, vehicle, SFX, UI, and voice asset', () => {
    for (const asset of manifest.assets) {
      const extension = asset.category === 'music' ? 'mp3' : 'wav';
      const path = new URL(`../public/audio/${asset.id}.${extension}`, import.meta.url);
      expect(existsSync(path), `missing ${asset.id}`).toBe(true);
      expect(statSync(path).size, `empty ${asset.id}`).toBeGreaterThan(1000);
    }
  });

  it('uses RIFF WAV headers for loop and voice assets', () => {
    for (const asset of manifest.assets) {
      if (asset.category === 'music') continue;
      const path = new URL(`../public/audio/${asset.id}.wav`, import.meta.url);
      const header = readFileSync(path).subarray(0, 12).toString('ascii');
      expect(header.startsWith('RIFF')).toBe(true);
      expect(header.endsWith('WAVE')).toBe(true);
    }
  });
});
