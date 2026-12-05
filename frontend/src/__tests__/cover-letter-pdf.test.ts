import { describe, it, expect } from 'vitest';
import {
  buildCoverLetterFilename,
  buildCoverLetterPdfDefinition,
  renderCoverLetterPdf
} from '../lib/cover-letter-pdf';

const input = {
  letter: {
    greeting: 'Dear Acme team,',
    paragraphs: ['Acme is building the GTM layer I want to work on — at scale.', 'I am available to talk.'],
    closing: 'Kind regards,',
    signature: 'Vadym Alyekseyenko'
  },
  personalInfo: {
    name: 'Vadym Alyekseyenko',
    email: 'vadym@example.com',
    location: 'Leiria, Portugal',
    website: 'https://www.linkedin.com/in/example'
  },
  targetRole: 'RevOps Engineer',
  targetCompany: 'Acme',
  date: new Date('2026-10-22T10:00:00Z')
};

function flatten(node: unknown): string {
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(flatten).join('');
  if (node && typeof node === 'object') {
    const n = node as Record<string, unknown>;
    return flatten(n.text ?? '') + flatten(n.content ?? '');
  }
  return '';
}

describe('cover letter PDF', () => {
  it('builds header, subject, paragraphs and signature without dashes or ligatures', () => {
    const def = buildCoverLetterPdfDefinition(input) as Record<string, any>;
    const text = flatten(def.content);
    expect(text).toContain('Vadym Alyekseyenko');
    expect(text).toContain('Re: RevOps Engineer at Acme');
    expect(text).toContain('22 October 2026');
    expect(text).toContain('Dear Acme team,');
    expect(text).not.toMatch(/[\u2014\u2013]/);
    expect(def.defaultStyle.fontFeatures).toEqual({ liga: false, clig: false, dlig: false });
  });

  it('names the file after candidate, role and company', () => {
    expect(buildCoverLetterFilename('Vadym Alyekseyenko', 'RevOps Engineer', 'Acme')).toBe(
      'Vadym_Alyekseyenko_Cover_Letter_RevOps_Engineer_Acme.pdf'
    );
  });

  it('renders a one-page PDF', async () => {
    const { buffer, pageCount } = await renderCoverLetterPdf(input);
    expect(buffer.byteLength).toBeGreaterThan(1000);
    expect(pageCount).toBe(1);
  }, 30000);
});
