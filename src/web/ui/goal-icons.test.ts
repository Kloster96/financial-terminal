import { describe, expect, it } from 'vitest';
import { GOAL_ICON_KEYS } from '../../shared/goals';
import { DEFAULT_GOAL_ICON, GOAL_ICONS, goalIcon } from './goal-icons';

describe('goal icons', () => {
  it('maps every shared icon key to a Lucide component', () => {
    expect(Object.keys(GOAL_ICONS).sort()).toEqual([...GOAL_ICON_KEYS].sort());
    for (const key of GOAL_ICON_KEYS) {
      expect(GOAL_ICONS[key], key).toBeDefined();
      expect(['function', 'object']).toContain(typeof GOAL_ICONS[key]);
    }
  });

  it('falls back to the target icon for missing or unknown keys', () => {
    expect(goalIcon(null)).toBe(DEFAULT_GOAL_ICON);
    expect(goalIcon('rocket')).toBe(DEFAULT_GOAL_ICON);
    expect(goalIcon('car')).toBe(GOAL_ICONS.car);
  });
});
