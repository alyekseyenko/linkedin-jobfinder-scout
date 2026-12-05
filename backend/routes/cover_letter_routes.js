const express = require('express');
const router = express.Router();

const coverLetterService = require('../services/cover_letter_service');
const vectorEngine = require('../vector_engine');
const { validateBody } = require('../middleware/validation');
const {
    CoverLetterBriefSchema,
    CoverLetterGenerateSchema,
    CoverLetterLearnSchema,
    CoverLetterApproveSchema
} = require('../contracts/schemas');

function jobFromBody(body) {
    return {
        title: body.jobTitle,
        company: body.company,
        description: body.jobDescription,
        url: body.jobUrl || ''
    };
}

router.get('/api/cover-letter/context', (req, res) => {
    try {
        const context = coverLetterService.loadContext();
        res.json({ success: true, context, unverified: coverLetterService.unverifiedFacts(context) });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.put('/api/cover-letter/context', async (req, res) => {
    try {
        const valid = coverLetterService.validateContext(req.body?.context || req.body);
        const saved = coverLetterService.saveContext(valid);
        await coverLetterService.syncContextToMemory(saved);
        res.json({ success: true, context: saved, unverified: coverLetterService.unverifiedFacts(saved) });
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

router.post('/api/cover-letter/context/learn', validateBody(CoverLetterLearnSchema), async (req, res) => {
    try {
        const result = await coverLetterService.learnContext(req.validatedBody.text);
        res.json({ success: true, ...result });
    } catch (err) {
        console.error('[COVER LETTER] Learn failed:', err.message);
        res.status(500).json({ error: err.message });
    }
});

router.post('/api/cover-letter/brief', validateBody(CoverLetterBriefSchema), async (req, res) => {
    try {
        const body = req.validatedBody;
        const result = await coverLetterService.draftCompanyBrief(jobFromBody(body), {
            scoutNotes: body.scoutNotes
        });
        res.json({ success: true, ...result });
    } catch (err) {
        console.error('[COVER LETTER] Brief failed:', err.message);
        res.status(500).json({ error: err.message });
    }
});

router.post('/api/cover-letter/generate', validateBody(CoverLetterGenerateSchema), async (req, res) => {
    const body = req.validatedBody;
    try {
        const result = await coverLetterService.generateCoverLetter({
            job: jobFromBody(body),
            brief: body.brief,
            tailoredCv: body.tailoredCv,
            format: body.format,
            length: body.length,
            language: body.language,
            hiringManager: body.hiringManager
        });
        res.json({ success: true, ...result });
    } catch (err) {
        if (err.code === 'needs_input') {
            return res.status(422).json({ error: err.message, code: 'needs_input', missing: err.missing });
        }
        console.error('[COVER LETTER] Generate failed:', err.message);
        res.status(500).json({ error: err.message });
    }
});

router.post('/api/cover-letter/approve', validateBody(CoverLetterApproveSchema), async (req, res) => {
    const { jobTitle, company, text } = req.validatedBody;
    const saved = await vectorEngine.saveApprovedCoverLetter(text, jobTitle, company);
    res.json({ success: saved });
});

module.exports = router;
