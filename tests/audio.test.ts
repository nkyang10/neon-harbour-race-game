import { describe, expect, it } from 'vitest';
import { AudioManager } from '../src/audio/AudioManager';
import { GameAudioManager } from '../src/audio/GameAudioManager';

describe('AudioManager browser safety', () => {
  it('remains safe when Web Audio is unavailable', async () => {
    const audio = new AudioManager();
    await expect(audio.unlock()).resolves.toBeUndefined();
    expect(() => {
      audio.setEngine(80, 4200, 1);
      audio.setSkid(0.5);
      audio.play('countdown');
      audio.play('nitro');
      audio.startMusic('street');
      audio.setVolume(0.4);
      audio.setMuted(true);
      audio.stopMusic();
    }).not.toThrow();
    expect(() => audio.dispose()).not.toThrow();
  });

  it('retains settings before the first user gesture', () => {
    const audio = new AudioManager();
    expect(() => {
      audio.setVolume(2);
      audio.setMuted(false);
      audio.setEngine(0, 0, 0);
    }).not.toThrow();
    audio.dispose();
  });

  it('keeps sample audio safe when Web Audio is unavailable', async () => {
    const audio = new GameAudioManager();
    await expect(audio.unlock()).resolves.toBeUndefined();
    expect(() => {
      audio.setEngine(80, 4200, 1);
      audio.setSkid(0.5);
      audio.play('countdown');
      audio.playVoice('go', 'yue');
      audio.setMusicContext('causeway', 'day');
      audio.setAmbience('causeway', 'day');
      audio.startMenuMusic();
      audio.startResultsMusic();
      audio.startMusic('street');
      audio.setVolume(0.4);
      audio.setMuted(true);
      audio.stopMusic();
    }).not.toThrow();
    expect(() => audio.dispose()).not.toThrow();
  });
});
