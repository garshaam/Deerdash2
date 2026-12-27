import { describe, expect, it } from 'vitest';
import { teamPanelHoldRender } from '../src/shared/hudFormat.ts';

describe('team panel refresh', () => {
  it('holds the create form only while the name field is focused and the player has no team', () => {
    expect(teamPanelHoldRender(true, null)).toBe(true);
    expect(teamPanelHoldRender(true, 'team-1')).toBe(false);
    expect(teamPanelHoldRender(false, null)).toBe(false);
    expect(teamPanelHoldRender(false, 'team-1')).toBe(false);
  });
});
