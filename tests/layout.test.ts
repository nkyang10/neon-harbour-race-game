import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const infoPlist = readFileSync(new URL('../ios/App/App/Info.plist', import.meta.url), 'utf8');
const gameUI = readFileSync(new URL('../src/ui/GameUI.ts', import.meta.url), 'utf8');

describe('full-screen game layout', () => {
  it('makes the WebGL canvas fill the viewport', () => {
    const canvasRule = css.match(/#game-canvas\s*\{([^}]*)\}/s)?.[1] ?? '';
    expect(canvasRule).toContain('position: fixed');
    expect(canvasRule).toContain('width: 100%');
    expect(canvasRule).toContain('height: 100%');
  });

  it('provides a dark startup background before JavaScript loads', () => {
    expect(html).toContain('background: #050812');
    expect(html).toContain('#loading-screen');
    expect(css).toContain('#loading-screen');
  });

  it('locks the native wrapper to full-screen landscape', () => {
    expect(infoPlist).toContain('UIRequiresFullScreen');
    expect(infoPlist).toContain('UIStatusBarHidden');
    expect(infoPlist).not.toContain('UIInterfaceOrientationPortrait</string>');
    expect(infoPlist).toContain('UIInterfaceOrientationLandscapeLeft');
  });

  it('provides a compact horizontal start-screen layout', () => {
    expect(css).toContain('@media (orientation: landscape) and (max-height: 600px)');
    expect(css).toContain('grid-template-columns: minmax(0, 1fr) minmax(300px, 0.9fr)');
    expect(html).toContain('viewport-fit=cover');
  });

  it('uses gyro steering without on-screen arrow controls', () => {
    expect(gameUI).not.toContain('data-touch="steer"');
    expect(gameUI).not.toContain('Steer left');
    expect(gameUI).not.toContain('Steer right');
    expect(gameUI).toContain('data-touch="throttle"');
  });

  it('allows simultaneous touch pointers while suppressing drag-generated clicks', () => {
    expect(gameUI).toContain('this.activeTouches.has(event.pointerId)');
    expect(gameUI).not.toContain('this.activeTouches.size > 0');
    expect(gameUI).toContain('handlePointerMove');
    expect(gameUI).toContain('suppressClickUntil');
    expect(gameUI).toContain('releasePointerCapture');
  });

  it('keeps the HUD pause button available in short landscape viewports', () => {
    const compact = css.match(/@media \(orientation: landscape\) and \(max-height: 600px\) \{([\s\S]*?)\n\}\n\n@media/)?.[1] ?? '';
    expect(compact).toContain('grid-template-columns: 1fr auto auto');
    expect(compact).toContain('.nh-icon-button { display: grid;');
    expect(compact).not.toContain('.nh-icon-button { display: none; }');
  });

  it('honors iOS safe-area insets for HUD and touch controls', () => {
    expect(css).toContain('env(safe-area-inset-left');
    expect(css).toContain('env(safe-area-inset-bottom');
    expect(css).toContain('var(--nh-safe-left)');
    expect(css).toContain('var(--nh-safe-bottom)');
  });

  it('declares motion permission text for iOS gyro access', () => {
    expect(infoPlist).toContain('<key>NSMotionUsageDescription</key>');
    expect(infoPlist).toContain('steer your car');
  });

  it('offers selectable cars and characters in the menu', () => {
    expect(gameUI).toContain('data-car=');
    expect(gameUI).toContain('onCarChange');
    expect(gameUI).toContain('CAR_OPTIONS');
  });

  it('points the turn indicator in the same direction as the steering input', () => {
    expect(gameUI).toMatch(/nh-turn-cue--right', steer > 0\.25/);
    expect(gameUI).toMatch(/nh-turn-cue--left', steer < -0\.25/);
    expect(css).toMatch(/\.nh-turn-cue--right[^}]*scaleX\(-1\)/s);
  });
});
