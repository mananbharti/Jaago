import { describe, it, expect } from 'vitest';
import { strictSummary } from '../src/lib/strict';

describe('strict mode wording', () => {
  const base = { available: true, on: false, locked: false, hasUpcoming: true, nextAt: 1 };
  it('explains how to start', () => {
    expect(strictSummary(base, '7:00 AM tomorrow')).toMatch(/Turn it on/);
    expect(strictSummary({ ...base, hasUpcoming: false }, null)).toMatch(/Set an alarm first/);
  });
  it('says when it is locked and that it ends by itself', () => {
    expect(strictSummary({ ...base, on: true, locked: true }, '7:00 AM tomorrow')).toBe('On and locked until your 7:00 AM tomorrow alarm is done.');
    expect(strictSummary({ ...base, on: true }, '7:00 AM tomorrow')).toMatch(/switches itself off when no alarms are left/);
  });
});
