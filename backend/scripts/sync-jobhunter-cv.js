#!/usr/bin/env node
/**
 * Re-seed neural memory from user_cv.json, refresh public site JSON, export 2-page master PDF.
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..', '..');
const treRoot = process.env.CV_SITE_ROOT || path.join('C:', 'Users', 'habit', 'Desktop', 'rrrrr', 'tre');
const pdfOut =
  process.env.CV_EXPORT_PATH ||
  path.join(treRoot, 'public', 'Vadym_Alyekseyenko_CV.pdf');

async function main() {
  const knowledgeService = require('../services/knowledge_service');
  const vectorEngine = require('../vector_engine');

  if (!fs.existsSync(path.join(__dirname, '..', 'user_cv.json'))) {
    console.error('[sync-jobhunter-cv] backend/user_cv.json not found');
    process.exit(1);
  }

  await vectorEngine.initVectorEngine();
  await knowledgeService.seedCvIntoMemory();
  await knowledgeService.saveKBSilent();
  console.log('[sync-jobhunter-cv] CV auto-seed + knowledge_base sync done.');

  const conhecimento = path.join(__dirname, '..', 'data', 'conhecimento-vadym.md');
  if (fs.existsSync(conhecimento)) {
    const pitch = fs.readFileSync(conhecimento, 'utf8').slice(0, 12000);
    await vectorEngine.addInformation(
      `Public CV pitch and senior framing (conhecimento-vadym.md excerpt):\n${pitch}`,
      'Project knowledge: public-cv-pitch',
    );
    console.log('[sync-jobhunter-cv] Indexed conhecimento-vadym.md pitch excerpt.');
  }

  const curate = spawnSync(process.execPath, ['scripts/curate-public-cv.mjs'], {
    cwd: treRoot,
    stdio: 'inherit',
    env: { ...process.env, CV_SOURCE: path.join(__dirname, '..', 'user_cv.json') },
  });
  if (curate.status !== 0) {
    console.error('[sync-jobhunter-cv] curate-public-cv failed');
    process.exit(curate.status ?? 1);
  }

  const frontend = path.join(root, 'frontend');
  const vitest = spawnSync(
    'npx',
    ['vitest', 'run', 'src/__tests__/export-master-pdf.test.ts'],
    {
      cwd: frontend,
      stdio: 'inherit',
      env: { ...process.env, CV_EXPORT_PATH: pdfOut },
      shell: true,
    },
  );
  if (vitest.status !== 0) {
    console.error('[sync-jobhunter-cv] master PDF export failed');
    process.exit(vitest.status ?? 1);
  }
  console.log('[sync-jobhunter-cv] Wrote', pdfOut);
  console.log('[sync-jobhunter-cv] Done. Push cv repo if public/ or cv.generated.json changed.');
}

main().catch((err) => {
  console.error('[sync-jobhunter-cv]', err.message);
  process.exit(1);
});