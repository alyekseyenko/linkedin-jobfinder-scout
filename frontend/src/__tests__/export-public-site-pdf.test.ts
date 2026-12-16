// @vitest-environment node
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildPublicSiteCv,
  defaultPublicCvPaths,
  fitPublicSitePdf
} from '../lib/public-site-pdf';

const treRoot =
  process.env.CV_SITE_ROOT?.trim() ||
  path.resolve(__dirname, '../../../../rrrrr/tre');

const paths = defaultPublicCvPaths(treRoot);
const dest = process.env.CV_PUBLIC_PDF_PATH?.trim();
const load = () => JSON.parse(fs.readFileSync(paths.json, 'utf8')) as Parameters<typeof buildPublicSiteCv>[0];
const portraitFor = (photo: string) => process.env.CV_PORTRAIT_PATH?.trim() ||
  (photo ? path.join(treRoot, 'public', photo) : paths.portrait);

describe.skipIf(!dest && !fs.existsSync(paths.json))('public site PDF', () => {
  it('refreshes the public facts, even when their order changes', () => {
    const data = load();
    data.highlights.unshift({ label: 'Other', value: 'Other' }, { label: 'Production workflows', value: 123 });
    data.experience[0].role = 'Updated role';
    data.projects.reverse();
    expect(buildPublicSiteCv(data).systems[0].text).toMatch(/LLM only calls tools|pricing engine/i);
    data.certifications.push({ name: 'New qualification', issued: '2099' });
    const cv = buildPublicSiteCv(data);
    expect(cv.roles[0].role).toBe('Updated role');
    expect(cv.metrics.map(m => String(m.value))).toEqual([
      expect.stringMatching(/120/),
      expect.stringMatching(/1 min/),
      expect.stringMatching(/€30k/)
    ]);
    expect(cv.metrics.some(m => m.value === 123)).toBe(false);
    expect(cv.certifications[0].name).toBe('New qualification');
    expect(cv.cases.length).toBe(3);
    expect(cv.systems.length).toBe(4);
    expect(cv.systems.map(s => s.title)).toEqual([
      'Quoting architecture',
      'Offline sync & access',
      'Data platform',
      'AI boundaries'
    ]);
    expect(cv.cases.every(c => !c.outcome.includes('→'))).toBe(true);
    expect(cv.leadership).toMatch(/55\+ projects/);
    expect(cv.leadership).toMatch(/workflows, not the model/);
    expect(cv.leadership).toMatch(/brainstorm/i);
    expect(cv.leadership).toMatch(/Trello/);
    expect(cv.leadership).toMatch(/CEO and I choose/);
    expect(cv.leadership).not.toMatch(/\b2\b|two people|~40 staff/i);
    expect(cv.leadership).not.toContain('~~');
    expect(cv.noteSummary).toMatch(/Google Cloud Vertex AI/);
    expect(cv.noteSummary).toMatch(/75 seconds to 20/);
    expect(cv.noteSummary).toMatch(/Stored once for every admin/);
    expect(cv.finops).toMatch(/5 to 6 intakes a day/);
    expect(cv.finops).toMatch(/cannot delete it/);
    expect(cv.finops).toMatch(/120 field jobs/);
    expect(cv.finops).toMatch(/ESTORESRAINHA/);
    expect(cv.finops).toMatch(/GDPR: audit logs, prompts not stored/);
    expect(cv.finops).toMatch(/Flash Lite/);
    expect(cv.finops).toMatch(/LiteLLM/);
    expect(cv.finops).toMatch(/€0\.02/);
    expect(cv.finops).not.toMatch(/€5 to €15/);
    expect(cv.leadership).not.toMatch(/junior developers/i);
    const decisions = new Set(cv.systems.map(s => s.text));
    expect(cv.cases.every(c => !decisions.has(c.text))).toBe(true);
  });

  it('fits a longer profile without truncating the primary cases', async () => {
    const data = load();
    data.experience.unshift({ ...data.experience[0], role: 'Additional role with a longer title for layout verification' });
    const cv = buildPublicSiteCv(data);
    cv.cases[0].text += ' Longer descriptions are measured before publication.'.repeat(6);
    const result = await fitPublicSitePdf(cv, portraitFor(cv.person.photo));
    expect(result.pageCount).toBe(2);
    expect(result.fits.every(f => f.size >= 10.3)).toBe(true);
  }, 20000);

  it('balances both pages and exports only on explicit request', async () => {
    const data = load();
    const cv = buildPublicSiteCv(data);
    const result = await fitPublicSitePdf(cv, portraitFor(cv.person.photo));
    expect(result.pageCount).toBe(2);
    expect(result.ends.map(e => e.pageNumber)).toEqual([1, 2]);
    expect(result.ends.every(e => e.top > 690 && e.top < 787)).toBe(true);
    expect(result.fits[0].trim).toBeLessThan(2);
    if (dest) {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, result.buffer);
    }
  }, 20000);
});