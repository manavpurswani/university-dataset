import { describe, expect, it } from 'vitest';
import { csvCell } from './pages';

describe('cohort CSV cells', () => {
  it('quotes commas and stops formulas from running', () => {
    expect(csvCell('Ana, B')).toBe('"Ana, B"');
    expect(csvCell('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"');
    expect(csvCell('-2')).toBe("'-2");
    expect(csvCell(3)).toBe('3');
  });
});
