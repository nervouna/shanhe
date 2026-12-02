import { afterEach, describe, expect, it } from 'vitest';
import { setLanguage } from '../shared/i18n.ts';
import { portKindName, rejectText } from './names.ts';

afterEach(() => {
  setLanguage('zh');
});

describe('portKindName', () => {
  it('names the three kinds of port, and nothing for a city that is none', () => {
    expect(portKindName(null)).toBeNull();
    // by the sea or with the sea in reach: both are sea ports
    expect(portKindName('coast')).toBe('海港');
    expect(portKindName('sea')).toBe('海港');
    expect(portKindName('river')).toBe('河港');
    expect(portKindName('lake')).toBe('湖港');
    setLanguage('en');
    expect([portKindName('coast'), portKindName('river'), portKindName('lake')]).toEqual(['Sea port', 'River port', 'Lake harbour']);
  });
});

describe('the reasons about water', () => {
  it('tell a ship that needs a way to the sea from a harbour that needs any water', () => {
    // a harbour goes up by the sea, up a river and on a lake; ships only where the water leads to the sea
    expect(rejectText('needsCoast')).toContain('湖');
    expect(rejectText('needsPort')).toContain('出海');
    expect(rejectText('needsPort')).not.toBe(rejectText('needsCoast'));
    setLanguage('en');
    expect(rejectText('needsCoast')).toBe('Needs water: the sea, a waterway to it or a lake');
    expect(rejectText('needsPort')).toBe('Needs a port with a way to the sea');
    expect(rejectText('noSettleSite')).toBe('No free city site a settler could reach');
  });
});
