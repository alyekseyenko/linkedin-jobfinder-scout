#!/usr/bin/env node
/**
 * Runs tre/scripts/publish-cv.mjs on the host (Windows path).
 * Set CV_PUBLISH_SCRIPT in Job Hunter .env — same path backend uses after CV ingest.
 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const defaultScript = path.join(
    'C:',
    'Users',
    'habit',
    'Desktop',
    'rrrrr',
    'tre',
    'scripts',
    'publish-cv.mjs'
);

const script = process.env.CV_PUBLISH_SCRIPT || defaultScript;

if (!fs.existsSync(script)) {
    console.error('[publish-public-cv] Script not found:', script);
    console.error('Set CV_PUBLISH_SCRIPT to tre/scripts/publish-cv.mjs');
    process.exit(1);
}

const child = spawn(process.execPath, [script], {
    stdio: 'inherit',
    env: process.env,
    cwd: path.dirname(path.dirname(script))
});

child.on('exit', (code) => process.exit(code ?? 0));
