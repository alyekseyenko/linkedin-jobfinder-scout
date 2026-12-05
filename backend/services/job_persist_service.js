// Persist job scans to Postgres, knowledge pyramid, and deep-analysis queue.

const vectorEngine = require('../vector_engine');
const knowledgeService = require('./knowledge_service');
const knowledgePyramidService = require('./knowledge_pyramid_service');
const queueService = require('./queue_service');
const { MIN_MATCH_SCORE } = require('./match_threshold');

/**
 * @param {object} opts
 * @param {string} opts.source - job_hunt | autopilot
 * @param {string} [opts.pyramidSource] - ingestJobFit source (defaults to opts.source)
 */
async function persistScannedJob({
    jobId,
    finalTitle,
    finalCompany,
    location,
    description,
    analysis,
    url,
    source = 'job_hunt',
    pyramidSource
}) {
    const score = analysis.score || 0;
    const matched = analysis.matched || [];
    const missing = analysis.missing || [];
    const status = score >= MIN_MATCH_SCORE ? 'discovered' : 'scanned';
    const fitSource = pyramidSource || source;

    await vectorEngine
        .dbQuery(
            `INSERT INTO jobs (linkedin_id, title, company, location, description, match_score, status, url, matched_skills, skills_gaps, source, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW())
             ON CONFLICT (linkedin_id) DO UPDATE SET
               title = EXCLUDED.title,
               company = EXCLUDED.company,
               location = COALESCE(EXCLUDED.location, jobs.location),
               description = CASE
                 WHEN LENGTH(COALESCE(EXCLUDED.description, '')) > LENGTH(COALESCE(jobs.description, ''))
                 THEN EXCLUDED.description ELSE jobs.description END,
               match_score = EXCLUDED.match_score,
               status = CASE
                 WHEN jobs.status IN ('interested', 'applied', 'offer', 'rejected', 'archived') THEN jobs.status
                 WHEN EXCLUDED.match_score >= $12 THEN 'discovered'
                 ELSE COALESCE(jobs.status, 'scanned')
               END,
               url = EXCLUDED.url,
               matched_skills = EXCLUDED.matched_skills,
               skills_gaps = EXCLUDED.skills_gaps,
               source = COALESCE(jobs.source, EXCLUDED.source),
               updated_at = NOW()`,
            [
                jobId,
                finalTitle,
                finalCompany,
                location,
                description,
                score,
                status,
                url,
                matched,
                missing,
                source,
                MIN_MATCH_SCORE
            ]
        )
        .catch((e) => console.warn('[JOBS] persist failed:', e.message));

    knowledgePyramidService
        .ingestJobFit({
            matched,
            gaps: missing,
            jobTitle: finalTitle,
            company: finalCompany,
            source: fitSource
        })
        .catch((e) => console.warn('[PYRAMID] job ingest:', e.message));

    try {
        const { rows } = await vectorEngine.dbQuery(
            'SELECT deep_intelligence_pack FROM jobs WHERE linkedin_id = $1',
            [jobId]
        );
        const hasDeep = rows?.[0]?.deep_intelligence_pack;
        if (!hasDeep && description && description.length > 80) {
            const kb = knowledgeService.knowledgeBase;
            await queueService.enqueue(
                'deep_analysis',
                {
                    jobId: jobId.toString(),
                    description,
                    extractedTitle: finalTitle,
                    finalCompany,
                    kb
                },
                { idempotencyKey: `analyze-${jobId}` }
            );
        }
    } catch (_) {
        /* queue optional */
    }

    return { status, score };
}

module.exports = { persistScannedJob };
