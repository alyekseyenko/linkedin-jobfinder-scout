import { countPdfPages, loadPdfMake, normalizePdfText, resolveContactLinks, type AtsPdfCv } from './ats-pdf-export';
import type { CoverLetterBody } from './mcp-service';

type PdfContent = Record<string, unknown>;

export type CoverLetterPdfInput = {
  letter: CoverLetterBody;
  personalInfo: AtsPdfCv['personal_info'];
  targetRole: string;
  targetCompany: string;
  date?: Date;
};

function clean(text: string): string {
  return normalizePdfText(text || '').trim();
}

export function buildCoverLetterPdfDefinition(input: CoverLetterPdfInput): PdfContent {
  const pi = input.personalInfo || {};
  const name = clean(pi.name || input.letter.signature || 'Candidate');
  const content: PdfContent[] = [{ text: name, style: 'name' }];
  if (pi.title) content.push({ text: clean(pi.title), style: 'title' });

  const contact: Array<string | PdfContent> = [];
  const push = (bit: string | PdfContent) => {
    if (contact.length) contact.push('  |  ');
    contact.push(bit);
  };
  if (pi.location) push(clean(pi.location));
  if (pi.phone) push(clean(pi.phone));
  if (pi.email) push({ text: clean(pi.email), link: `mailto:${clean(pi.email)}`, style: 'link' });
  for (const link of resolveContactLinks(pi)) push({ text: link.label, link: link.href, style: 'link' });
  if (contact.length) content.push({ text: contact, style: 'contact' });

  const date = (input.date || new Date()).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });
  content.push({ text: date, style: 'meta', margin: [0, 18, 0, 2] });
  content.push({
    text: `Re: ${clean(input.targetRole)}${input.targetCompany ? ` at ${clean(input.targetCompany)}` : ''}`,
    style: 'subject'
  });
  content.push({ text: clean(input.letter.greeting), style: 'body', margin: [0, 14, 0, 8] });
  for (const p of input.letter.paragraphs) {
    content.push({ text: clean(p), style: 'body', margin: [0, 0, 0, 8] });
  }
  content.push({ text: clean(input.letter.closing), style: 'body', margin: [0, 6, 0, 2] });
  content.push({ text: clean(input.letter.signature || name), style: 'signature' });

  return {
    info: { title: `${name} Cover Letter`, author: name, subject: 'Cover letter', creator: 'Neural Scout CV Export' },
    pageSize: 'A4',
    pageMargins: [56, 48, 56, 48],
    defaultStyle: {
      font: 'Roboto',
      fontFeatures: { liga: false, clig: false, dlig: false },
      fontSize: 10.5,
      alignment: 'left',
      lineHeight: 1.35,
      color: '#1f2937'
    },
    styles: {
      name: { fontSize: 18, bold: true, color: '#111827', margin: [0, 0, 0, 3] },
      title: { fontSize: 10.5, bold: true, color: '#1f2937', margin: [0, 0, 0, 2] },
      contact: { fontSize: 9, color: '#6b7280', margin: [0, 2, 0, 0] },
      link: { color: '#0369a1', decoration: 'underline' },
      meta: { fontSize: 9.5, color: '#6b7280' },
      subject: { fontSize: 10.5, bold: true, color: '#111827' },
      body: { fontSize: 10.5, color: '#1f2937' },
      signature: { fontSize: 10.5, bold: true, color: '#111827' }
    },
    content
  };
}

export function buildCoverLetterFilename(name: string, role: string, company: string): string {
  const slug = (s: string, n: number) =>
    clean(s)
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, n);
  const parts = [slug(name, 40), 'Cover_Letter', slug(role, 28), slug(company, 24)].filter((p) => p.length > 1);
  return `${parts.join('_').slice(0, 110)}.pdf`;
}

export async function renderCoverLetterPdf(input: CoverLetterPdfInput): Promise<{ buffer: Uint8Array; pageCount: number }> {
  const api = await loadPdfMake();
  const buffer = await new Promise<Uint8Array>((resolve, reject) => {
    try {
      api.createPdf(buildCoverLetterPdfDefinition(input)).getBuffer((b) => resolve(b));
    } catch (err) {
      reject(err);
    }
  });
  return { buffer, pageCount: countPdfPages(buffer) };
}

export async function downloadCoverLetterPdf(input: CoverLetterPdfInput): Promise<void> {
  const api = await loadPdfMake();
  const filename = buildCoverLetterFilename(input.personalInfo?.name || 'Candidate', input.targetRole, input.targetCompany);
  api.createPdf(buildCoverLetterPdfDefinition(input)).download(filename);
}
