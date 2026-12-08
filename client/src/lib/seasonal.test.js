import { getSeasonalPreference, setSeasonalPreference, resolveSeason } from './seasonal';

// Date locale : getMonth()/getDate() lisent le fuseau de la machine, donc on construit la date de la même façon
const on = (month, day) => new Date(2026, month - 1, day, 12);

describe('resolveSeason', () => {
  it.each([
    ['1 Dec', on(12, 1), 'christmas'],
    ['25 Dec', on(12, 25), 'christmas'],
    ['31 Dec', on(12, 31), 'christmas'],
    ['1 Jan', on(1, 1), 'christmas'],
    ['5 Jan', on(1, 5), 'christmas'],
    ['6 Jan', on(1, 6), null],
    ['30 Nov', on(11, 30), null],
    ['19 Mar', on(3, 19), null],
    ['20 Mar', on(3, 20), 'spring'],
    ['15 Apr', on(4, 15), 'spring'],
    ['31 May', on(5, 31), 'spring'],
    ['20 Jun', on(6, 20), 'spring'],
    ['21 Jun', on(6, 21), null],
    ['15 Aug', on(8, 15), null],
  ])('auto on %s -> %p', (_label, date, expected) => {
    expect(resolveSeason('auto', date)).toBe(expected);
  });

  it('turns every theme off with "off", whatever the date', () => {
    expect(resolveSeason('off', on(12, 25))).toBeNull();
    expect(resolveSeason('off', on(4, 15))).toBeNull();
  });

  it('forces the chosen season outside its dates', () => {
    expect(resolveSeason('christmas', on(7, 14))).toBe('christmas');
    expect(resolveSeason('spring', on(12, 25))).toBe('spring');
  });

  it('falls back to the automatic season for an unknown preference', () => {
    expect(resolveSeason('valeur-inconnue', on(12, 25))).toBe('christmas');
  });
});

describe('seasonal preference storage', () => {
  beforeEach(() => localStorage.clear());

  it('defaults to "off" in the browser when nothing is stored', () => {
    expect(getSeasonalPreference()).toBe('off');
  });

  it('stores and reads back the chosen preference', () => {
    setSeasonalPreference('spring');

    expect(localStorage.getItem('seasonal-preference')).toBe('spring');
    expect(getSeasonalPreference()).toBe('spring');
  });
});
