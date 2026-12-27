import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { localizeProgram, translatableStrings } from './translate.js';

const program = {
  id: 'xx-test-program',
  notes: ['A program note'],
  requirements: {
    ib: {
      summary: 'The university quote',
      source: 'https://example.edu/req',
      notes: ['A requirement note'],
      rules: { total: 30, check: ['An interview'], subjects: [{ subject: ['ib.physics'], level: 'HL', min: '6', note: 'A subject note' }] },
      alternatives: [{ label: 'Without Physics', rules: { total: 32, check: ['A portfolio'] } }],
    },
  },
  minimums: { 'a-level': { summary: 'Minimum quote', source: 'https://example.edu/min', rules: { check: ['A minimum check'] } } },
};

describe('translations', () => {
  it('finds every piece of our own wording, and no quotes', () => {
    const strings = translatableStrings(program);
    expect(strings).toEqual(expect.arrayContaining(['A program note', 'A requirement note', 'An interview', 'A subject note', 'Without Physics', 'A portfolio', 'A minimum check']));
    expect(strings).not.toContain('The university quote');
    expect(strings).not.toContain('Minimum quote');
  });

  it('translates notes and checks but leaves the quote as published', () => {
    const dict = { 'An interview': 'Una entrevista', 'A program note': 'Una nota', 'A minimum check': 'Un control' };
    const es = localizeProgram(program, dict) as typeof program;
    expect(es.requirements.ib.rules.check).toEqual(['Una entrevista']);
    expect(es.notes).toEqual(['Una nota']);
    expect(es.minimums['a-level'].rules.check).toEqual(['Un control']);
    expect(es.requirements.ib.summary).toBe('The university quote');
    expect(es.requirements.ib.notes).toEqual(['A requirement note']); // no entry: stays in English
    expect(program.requirements.ib.rules.check).toEqual(['An interview']); // the original isn't changed
  });

  it('keeps the Spanish file free of em dashes', () => {
    const text = readFileSync(new URL('../../data/translations/es.yaml', import.meta.url), 'utf8');
    const spanish = text.split('\n').filter((l) => l.trimStart().startsWith('es:'));
    expect(spanish.length).toBeGreaterThan(0);
    expect(spanish.filter((l) => l.includes('—'))).toEqual([]);
  });
});
