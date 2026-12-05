#!/usr/bin/env node
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const fs = require('fs');
const path = require('path');
const vectorEngine = require('../vector_engine');
const knowledgeService = require('../services/knowledge_service');

async function main() {
    const summaryPath = path.join(__dirname, '..', 'data', 'project_knowledge', 'casa-home-os.summary.md');
    const summary = fs.readFileSync(summaryPath, 'utf8');

    JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'user_cv.json'), 'utf8'));

    await vectorEngine.initVectorEngine();

    await vectorEngine.addInformation(
        summary,
        'Project knowledge: casa-home-os'
    );

    const links = [
        'TRANSFER: Casa home OS → HABITAI: one control plane (measure→decide→act), not a pile of tools. Instrument before claiming euros.',
        'TRANSFER: Casa home OS → PHC cloud replica: previously blind source (unmetered PV / unqueried ERP) gets a meter and reconciliation before KPIs.',
        'TRANSFER: Casa home OS → Container Risk Radar: 24/7 Docker Compose, healthchecks, restart after power loss, constrained RAM — ops muscle on a different fleet.',
        'TRANSFER: Casa home OS → app-tecnicos: if users do not adopt, the service does not exist. Household apps and field PWA share that bar.',
        'TRANSFER: Casa home OS → Innovation Hub: more containers ≠ more senior; close the loop and prove impact.',
        'TRANSFER: Casa home OS → LinkedIn Jobfinder Scout: vector memory stores curated senior facts, not LAN IPs, shop SKUs, or family runbooks.'
    ];
    for (const chunk of links) {
        await vectorEngine.addInformation(chunk, 'Project knowledge: casa-home-os transfers');
    }

    await vectorEngine.addInformation(
        'DEPLOYMENT FACT (casa_home_os): The entire home OS (Home Assistant, AdGuard, Mealie, Paperless-ngx, Immich, Jellyfin) runs on one personal 24/7 Linux server with Docker Compose. HA uses host network. Shared RAM and blast radius are intentional. This is not the HabitArmos Hetzner Linux fleet.',
        'Project knowledge: casa-home-os linux host'
    );

    await knowledgeService.seedCvIntoMemory();
    await knowledgeService.saveKBSilent();

    console.log('[INGEST CASA] Indexed summary + 6 transfer chunks + CV re-seed (includes casa_home_os).');
    process.exit(0);
}

main().catch((e) => {
    console.error('[INGEST CASA] Failed:', e.message);
    process.exit(1);
});
