import { cn } from './cn';

describe('cn', () => {
  it('joins the truthy class names', () => {
    expect(cn('a', 'b')).toBe('a b');
  });

  it.each([[false], [null], [undefined], [0], ['']])('drops %p', (falsy) => {
    expect(cn('a', falsy, 'b')).toBe('a b');
  });

  it('supports the conditional form', () => {
    expect(cn('base', true && 'on', false && 'off')).toBe('base on');
  });

  it('flattens nested arrays at any depth', () => {
    expect(cn('a', ['b', ['c', [false, 'd']]])).toBe('a b c d');
  });

  it('collapses runs of whitespace, including newlines, and trims', () => {
    expect(cn('  a   b ', '\n c\t')).toBe('a b c');
  });

  it('returns an empty string when nothing is left', () => {
    expect(cn()).toBe('');
    expect(cn(false, null)).toBe('');
  });
});
