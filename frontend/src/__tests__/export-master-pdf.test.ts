import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fitCvToTwoPages } from '../lib/ats-pdf-export';
import { buildMasterImpactCv } from '../lib/master-cv';

const CV_SOURCE = path.resolve(__dirname, '../../../backend/user_cv.json');
const DEFAULT_OUT = path.resolve(
  __dirname,
  '../../../../rrrrr/tre/public/Vadym_Alyekseyenko_CV.pdf',
);

describe('export master PDF to CV site', () => {
  it('writes Vadym_Alyekseyenko_CV.pdf when CV_EXPORT_PATH is set', async () => {
    const dest = process.env.CV_EXPORT_PATH?.trim() || DEFAULT_OUT;
    if (!fs.existsSync(CV_SOURCE)) return;

    const rawCv = JSON.parse(fs.readFileSync(CV_SOURCE, 'utf8'));
    const master = buildMasterImpactCv(rawCv);
    const fitted = await fitCvToTwoPages(master);

    expect(fitted.pageCount).toBeLessThanOrEqual(2);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, Buffer.from(fitted.buffer));

    const expBlob = (fitted.cv.experience || []).flatMap((e) => e.bullets || []).join(' ');
    expect(expBlob).toMatch(/sole|465h|€40k|~40 people/i);
    expect(fitted.cv.summary).toMatch(/sole technology owner/i);
    expect(fs.existsSync(dest)).toBe(true);
  });
});