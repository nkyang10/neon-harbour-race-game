import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const infoPlist = readFileSync(new URL('../ios/App/App/Info.plist', import.meta.url), 'utf8');
const gameUI = readFileSync(new URL('../src/ui/GameUI.ts', import.meta.url), 'utf8');

interface CssRule {
  selector: string;
  body: string;
}

const COMPACT_LANDSCAPE = '(orientation: landscape) and (max-height: 600px)';

const stripComments = (source: string): string => source.replace(/\/\*[\s\S]*?\*\//g, '');

function extractRules(source: string): CssRule[] {
  const rules: CssRule[] = [];
  const pattern = /([^{}]+)\{([^{}]*)\}/g;
  const cleaned = stripComments(source);
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(cleaned)) !== null) {
    rules.push({ selector: match[1].trim(), body: match[2].trim() });
  }
  return rules;
}

function selectorList(rule: CssRule): string[] {
  return rule.selector.split(',').map((part) => part.trim());
}

function rulesFor(source: string, selector: string): CssRule[] {
  return extractRules(source).filter((rule) => selectorList(rule).includes(selector));
}

function ruleBody(source: string, selector: string): string {
  return rulesFor(source, selector)[0]?.body ?? '';
}

/** Extracts the contents of a top-level `@media <query> { ... }` block. */
function mediaBlock(query: string): string {
  const cleaned = stripComments(css);
  const marker = `@media ${query} {`;
  const start = cleaned.indexOf(marker);
  if (start < 0) return '';
  let depth = 0;
  for (let index = start + marker.length - 1; index < cleaned.length; index += 1) {
    if (cleaned[index] === '{') depth += 1;
    else if (cleaned[index] === '}') {
      depth -= 1;
      if (depth === 0) return cleaned.slice(start + marker.length, index);
    }
  }
  return '';
}

describe('full-screen game layout', () => {
  it('makes the WebGL canvas fill the viewport', () => {
    const canvasRule = ruleBody(css, '#game-canvas');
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
    expect(css).toContain(`@media ${COMPACT_LANDSCAPE}`);
    const compact = mediaBlock(COMPACT_LANDSCAPE);
    expect(ruleBody(compact, '.nh-menu__grid')).toContain('grid-template-columns: minmax(0, 1fr) minmax(300px, 0.9fr)');
    expect(html).toContain('viewport-fit=cover');
  });

  it('uses gyro steering without on-screen arrow controls or dead steer touch branches', () => {
    expect(gameUI).not.toContain('data-touch="steer"');
    expect(gameUI).not.toContain('Steer left');
    expect(gameUI).not.toContain('Steer right');
    expect(gameUI).toContain('data-touch="throttle"');
    expect(gameUI).not.toContain("value === 'steer'");
    expect(gameUI).not.toContain("control === 'steer'");
    expect(gameUI).not.toContain('dataset.direction');
    const activeTouch = gameUI.match(/interface ActiveTouch \{([^}]*)\}/)?.[1] ?? '';
    expect(activeTouch).not.toBe('');
    expect(activeTouch).not.toContain('number | boolean');
    expect(activeTouch).not.toContain('value:');
  });

  it('keeps touch pointers independent and suppresses drag-generated clicks per pointer', () => {
    expect(gameUI).toContain('this.activeTouches.has(event.pointerId)');
    expect(gameUI).not.toContain('this.activeTouches.size > 0');
    expect(gameUI).not.toContain('suppressClickUntil');
    expect(gameUI).toContain('handlePointerMove');
    expect(gameUI).toContain('draggedPointers');
    expect(gameUI).toContain('releasedPointers');
    expect(gameUI).toContain('shouldSuppressDragClick');
    expect(gameUI).toContain('releasePointerCapture');
  });

  it('keeps the HUD pause button available in short landscape viewports', () => {
    const compact = mediaBlock(COMPACT_LANDSCAPE);
    expect(ruleBody(compact, '.nh-hud__top')).toContain('grid-template-columns: 1fr auto auto');
    expect(ruleBody(compact, '.nh-icon-button')).toContain('display: grid');
    expect(ruleBody(compact, '.nh-icon-button')).not.toContain('display: none');
  });

  it('places the compact-landscape minimap below the raised top bar', () => {
    const compact = mediaBlock(COMPACT_LANDSCAPE);
    const hudLeft = ruleBody(compact, '.nh-hud__left');
    expect(hudLeft).toContain('top: calc(56px + var(--nh-safe-top))');
    expect(hudLeft).toContain('left: calc(10px + var(--nh-safe-left))');
  });

  it('positions the gear badge against its HUD card without double safe-area offsets', () => {
    const gearRules = rulesFor(css, '.nh-gear');
    expect(gearRules.length).toBeGreaterThanOrEqual(3);
    gearRules.forEach((rule) => {
      expect(rule.body).not.toContain('--nh-safe');
    });
    const card = ruleBody(css, '.nh-hud__right');
    expect(card).toContain('right: calc(14px + var(--nh-safe-right))');
    expect(card).toContain('bottom: calc(14px + var(--nh-safe-bottom))');
  });

  it('honors iOS safe-area insets for HUD and touch controls', () => {
    expect(css).toContain('env(safe-area-inset-left');
    expect(css).toContain('env(safe-area-inset-bottom');
    expect(css).toContain('var(--nh-safe-left)');
    expect(css).toContain('var(--nh-safe-bottom)');
  });

  it('keeps button typography rules effective while inputs, selects and summaries inherit', () => {
    const rules = extractRules(css);
    const inheritShorthand = rules.filter((rule) => /\bfont\s*:\s*inherit\b/.test(rule.body));
    expect(inheritShorthand.length).toBeGreaterThan(0);
    const inheritSelectors = inheritShorthand.flatMap(selectorList);
    expect(inheritSelectors).toContain('.nh-ui input');
    expect(inheritSelectors).toContain('.nh-ui select');
    expect(inheritSelectors).toContain('.nh-ui summary');
    expect(inheritSelectors).not.toContain('.nh-ui button');

    const buttonReset = rulesFor(css, '.nh-ui button').find((rule) => /font-family\s*:\s*inherit/.test(rule.body));
    expect(buttonReset).toBeDefined();
    expect(buttonReset?.body ?? '').not.toMatch(/\bfont\s*:/);
    expect(buttonReset?.body ?? '').toContain('pointer-events: auto');

    // The component declarations the old shorthand used to defeat stay intact.
    expect(ruleBody(css, '.nh-primary')).toMatch(/font-size:\s*11px/);
    expect(ruleBody(css, '.nh-primary')).toMatch(/font-weight:\s*850/);
    expect(ruleBody(css, '.nh-touch__button')).toMatch(/font-size:\s*8px/);
    expect(ruleBody(css, '.nh-touch__button--small')).toMatch(/font-size:\s*7px/);
    expect(ruleBody(css, '.nh-touch__button--go')).toMatch(/font-size:\s*13px/);
    expect(ruleBody(css, '.nh-touch__button--go')).toMatch(/font-weight:\s*900/);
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

  it('points the turn cue in the direction of the physical steering input', () => {
    // Steering convention: +1 steers screen-left, -1 steers screen-right.
    expect(gameUI).toContain('const turnLeft = steer > 0.25');
    expect(gameUI).toContain('const turnRight = steer < -0.25');
    expect(gameUI).toMatch(/nh-turn-cue--left', turnLeft/);
    expect(gameUI).toMatch(/nh-turn-cue--right', turnRight/);
    // The base arrow points right; only the screen-left cue mirrors it.
    expect(gameUI).toContain('turn_arrow_right.png');
    expect(ruleBody(css, '.nh-turn-cue--left')).toContain('scaleX(-1)');
    expect(ruleBody(css, '.nh-turn-cue--right')).not.toContain('scaleX(-1)');
  });
});
