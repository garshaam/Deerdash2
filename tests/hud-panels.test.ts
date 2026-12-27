import { describe, expect, it } from 'vitest';
import { panelHotkeyLabel, toggleCollapsed } from '../src/shared/hudFormat.ts';

describe('collapsible HUD panels', () => {
  it('prints the menu hotkey on the panel header', () => {
    expect(panelHotkeyLabel('Skills', 'K')).toBe('Skills [K]');
    expect(panelHotkeyLabel('Teams', 'T')).toBe('Teams [T]');
  });

  it('toggles a panel between expanded and collapsed', () => {
    expect(toggleCollapsed(false)).toBe(true);
    expect(toggleCollapsed(true)).toBe(false);
  });
});
