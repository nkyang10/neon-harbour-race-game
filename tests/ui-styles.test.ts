// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const css = readFileSync(resolve(process.cwd(), 'src/styles.css'), 'utf8');

function mountUi(markup: string): { root: HTMLDivElement; cleanup: () => void } {
  const style = document.createElement('style');
  style.textContent = css;
  const root = document.createElement('div');
  root.className = 'nh-ui';
  root.innerHTML = markup;
  document.head.append(style);
  document.body.append(root);
  return {
    root,
    cleanup: () => {
      root.remove();
      style.remove();
    },
  };
}

afterEach(() => {
  document.head.replaceChildren();
  document.body.replaceChildren();
});

describe('GameUI button typography cascade', () => {
  it('applies authored sizes and weights to buttons instead of resetting them', () => {
    const { root, cleanup } = mountUi(`
      <button class="nh-touch__button nh-touch__button--go" type="button">GO</button>
      <button class="nh-touch__button nh-touch__button--small" type="button">BRAKE</button>
      <button class="nh-touch__button nh-touch__button--nitro" type="button">NITRO</button>
      <button class="nh-primary" type="button">RESUME</button>
      <button class="nh-mute" type="button">SOUND ON</button>
    `);
    try {
      // Mobile pedal labels are compact, bold, and must not overflow their circles.
      const go = root.querySelector<HTMLElement>('.nh-touch__button--go');
      const brake = root.querySelector<HTMLElement>('.nh-touch__button--small');
      const nitro = root.querySelector<HTMLElement>('.nh-touch__button--nitro');
      const primary = root.querySelector<HTMLElement>('.nh-primary');
      const mute = root.querySelector<HTMLElement>('.nh-mute');
      expect(go && brake && nitro && primary && mute).not.toBeNull();
      if (!go || !brake || !nitro || !primary || !mute) return;

      expect(getComputedStyle(go).fontSize).toBe('13px');
      expect(getComputedStyle(go).fontWeight).toBe('900');
      expect(getComputedStyle(brake).fontSize).toBe('7px');
      expect(getComputedStyle(brake).fontWeight).toBe('800');
      expect(getComputedStyle(nitro).fontSize).toBe('7px');
      expect(getComputedStyle(nitro).fontWeight).toBe('900');
      expect(getComputedStyle(primary).fontSize).toBe('11px');
      expect(getComputedStyle(primary).fontWeight).toBe('850');
      expect(getComputedStyle(mute).fontSize).toBe('9px');
      expect(getComputedStyle(mute).fontWeight).toBe('800');
      // Buttons still inherit the interface font family.
      expect(getComputedStyle(go).fontFamily).toContain('Inter');
    } finally {
      cleanup();
    }
  });

  it('keeps inputs, selects and summaries inheriting the interface font', () => {
    const { root, cleanup } = mountUi(`
      <input type="range" />
      <select><option>HIGH</option></select>
      <details><summary>CONTROLS</summary></details>
    `);
    root.style.fontSize = '20px';
    root.style.fontWeight = '600';
    try {
      const input = root.querySelector<HTMLInputElement>('input');
      const select = root.querySelector<HTMLSelectElement>('select');
      const summary = root.querySelector<HTMLElement>('summary');
      expect(input && select && summary).not.toBeNull();
      if (!input || !select || !summary) return;

      expect(getComputedStyle(input).fontSize).toBe('20px');
      expect(getComputedStyle(input).fontFamily).toContain('Inter');
      expect(getComputedStyle(select).fontSize).toBe('20px');
      expect(getComputedStyle(select).fontWeight).toBe('600');
      expect(getComputedStyle(summary).fontSize).toBe('20px');
      expect(getComputedStyle(summary).fontWeight).toBe('600');
    } finally {
      cleanup();
    }
  });
});
