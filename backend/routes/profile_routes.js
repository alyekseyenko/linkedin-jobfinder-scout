// ============================================================
// 👤 PROFILE, CV & CANDIDATE IDENTITY ROUTES
// Handles CV uploads, portfolio parsing, bio generation, and identity
// ============================================================

const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const pdfParse = require('pdf-parse');
const mammoth = require('mammoth');
const axios = require('axios');
const cheerio = require('cheerio');

const knowledgeService = require('../services/knowledge_service');
const jobService = require('../services/job_service');
const aiService = require('../services/ai_service');
const vectorEngine = require('../vector_engine');
const mcpService = require('../services/mcp_service');
const vaultService = require('../services/vault_service');
const loggerService = require('../services/logger_service');
const telemetryService = require('../services/telemetry_service');
const aiEngineClient = require('../services/ai_engine_client');
const { buildCandidateDigest, buildAtsContextInsights } = require('../services/cv_digest_service');
const knowledgePyramidService = require('../services/knowledge_pyramid_service');
const { triggerPublicCvPublish } = require('../services/cv_public_publish_service');
const { validateBody } = require('../middleware/validation');
const { PortfolioAnalyzeSchema, CookieConfigSchema, CvTailorSchema, IngestProjectSchema, IngestExperienceSchema, IngestLessonSchema } = require('../contracts/schemas');

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024 }
});

// Helper: Scrape deep content from URL
async function scrapeUrlContent(url) {
    try {
        const response = await axios.get(url, { timeout: 10000, headers: { 'User-Agent': 'Mozilla/5.0' } });
        const $ = cheerio.load(response.data);
        $('script, style, nav, footer, iframe, noscript').remove();
        const text = $('body').text().replace(/\s+/g, ' ').trim();
        const links = [];

        const baseUrl = new URL(url);
        $('a[href]').each((_, el) => {
            try {
                const href = $(el).attr('href');
                const fullUrl = new URL(href, url);
                if (fullUrl.hostname === baseUrl.hostname) {
                    const pathname = fullUrl.pathname.toLowerCase();
                    const keywords = ['project', 'projeto', 'work', 'cert', 'portfolio', 'case-study', 'estudo', 'trabalho', 'formacao', 'skills', 'about'];
                    if (keywords.some(k => pathname.includes(k))) {
                        links.push(fullUrl.toString());
                    }
                }
            } catch (e) { }
        });

        return { text, links: [...new Set(links)].slice(0, 5) };
    } catch (error) {
        console.error(`[SCRAPE ERROR] ${url}:`, error.message);
        return { text: '', links: [] };
    }
}

// 1. Analyze Raw Portfolio Text
router.post('/api/analyze-portfolio', validateBody(PortfolioAnalyzeSchema), async (req, res) => {
    const { text } = req.validatedBody || req.body;
    const kb = knowledgeService.knowledgeBase;

    const extracted = knowledgeService.extractSkills(text, knowledgeService.MASTER_DICTIONARY);
    kb.skills = [...new Set([...(kb.skills || []), ...extracted])];
    kb.expertProfile = text;
    await knowledgeService.saveKBSilent();

    console.log(`[PORTFOLIO] Instant recognition: ${extracted.length} skills found. Moving to background synthesis...`);

    res.json({
        skills: extracted,
        suggestedKeywords: extracted.slice(0, 3).join(' ') || 'Software Engineer',
        status: 'processing_background'
    });

    (async () => {
        try {
            await vectorEngine.addInformation(text, 'Manual Portfolio Update');
            if (aiService.getGroqClient() || aiService.getGeminiModel()) {
                await aiService.synthesizeExpertIdentity(text, kb, knowledgeService.saveKB);
            }
            console.log('[PORTFOLIO] Background learning and synthesis complete.');
        } catch (bgErr) {
            console.error('[PORTFOLIO BG ERROR] Learning failed:', bgErr.message);
        }
    })();
});

// 2. Deep Learn from Web Portfolio URL
router.post('/api/learn-url', async (req, res) => {
    const { url } = req.body;
    if (!url) return res.status(400).json({ error: 'URL is required' });

    try {
        console.log(`[DEEP LEARN] Starting crawl for ${url}...`);
        const mainPage = await scrapeUrlContent(url);
        if (!mainPage.text) throw new Error('Could not read main page');

        let allText = `Main Page (${url}):\n${mainPage.text}\n\n`;
        const deepMatches = [];

        for (const deepUrl of mainPage.links) {
            try {
                console.log(`[DEEP LEARN] Visiting sub-page: ${deepUrl}`);
                const subPage = await scrapeUrlContent(deepUrl);
                if (subPage.text) {
                    allText += `Sub-page (${deepUrl}):\n${subPage.text.substring(0, 3000)}\n\n`;
                    deepMatches.push(deepUrl);
                }
            } catch (err) {
                console.warn(`[DEEP LEARN] Skipping ${deepUrl}: ${err.message}`);
            }
        }

        console.log(`[DEEP LEARN] Synthesis triggered for ${deepMatches.length + 1} pages total.`);

        await vectorEngine.addInformation(allText, `Web Study: ${url}`);

        const detected = knowledgeService.extractSkills(allText, knowledgeService.MASTER_DICTIONARY);
        const kb = knowledgeService.knowledgeBase;
        kb.skills = [...new Set([...(kb.skills || []), ...detected])];

        aiService.synthesizeExpertIdentity(allText, kb, knowledgeService.saveKB)
            .catch(e => console.error('[SYNTH] Background failed:', e.message));

        if (!kb.websites.includes(url)) {
            kb.websites.push(url);
        }
        await knowledgeService.saveKB();

        res.json({
            success: true,
            detectedSkills: detected,
            message: `Deep Learning complete. Explored ${deepMatches.length} sub-pages and identified ${detected.length} competencies.`
        });
    } catch (error) {
        console.error(`[DEEP LEARN ERROR] Failed:`, error.message);
        res.status(500).json({ error: 'Failed to perform deep crawl. Check URL accessibility.' });
    }
});

// 3. Upload and Parse CV (PDF/DOCX)
router.post('/api/upload-cv', upload.single('file'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

    try {
        let extractedText = '';
        const fileBuffer = req.file.buffer;
        const filename = req.file.originalname.toLowerCase();

        console.log(`[UPLOAD] Processing file: ${filename}`);

        try {
            if (filename.endsWith('.pdf')) {
                const data = await pdfParse(fileBuffer);
                extractedText = data.text;
            } else if (filename.endsWith('.docx')) {
                const result = await mammoth.extractRawText({ buffer: fileBuffer });
                extractedText = result.value;
            } else {
                extractedText = fileBuffer.toString('utf8');
            }
        } catch (e) {
            console.warn(`[INGESTION] Failed to parse ${filename}, skipping...`);
            extractedText = '';
        }

        if (!extractedText || !extractedText.trim()) {
            console.warn(`[UPLOAD WARNING] No text extracted from ${filename}. Node might be empty or scanned image.`);
            extractedText = `[Empty or Non-textual Node: ${filename}]`;
        }

        const detected = knowledgeService.extractSkills(extractedText, knowledgeService.MASTER_DICTIONARY);
        const kb = knowledgeService.knowledgeBase;
        kb.skills = [...new Set([...(kb.skills || []), ...detected])];
        kb.expertProfile = `Uploaded CV (${filename}):\n\n${extractedText}\n\n${kb.expertProfile}`.substring(0, 100000);

        await vectorEngine.addInformation(extractedText, `CV Upload: ${filename}`);

        // AI Structured CV Parsing & Identity Synthesis
        let parsedCV = null;
        if (extractedText.length > 50) {
            try {
                console.log(`[UPLOAD] Running AI Structured CV Parser on ${filename}...`);
                parsedCV = await aiService.parseStructuredCV(extractedText);
            } catch (parseErr) {
                console.warn(`[UPLOAD WARNING] AI structured parsing failed, continuing with basic extraction:`, parseErr.message);
            }
        }

        if (parsedCV) {
            const cvPath = path.join(__dirname, '..', 'user_cv.json');
            let existing = {};
            if (fs.existsSync(cvPath)) {
                try { existing = JSON.parse(fs.readFileSync(cvPath, 'utf8')); } catch (e) { existing = {}; }
            }
            parsedCV.projects = knowledgeService.mergeProjects(parsedCV.projects, existing.projects);
            if (!parsedCV.preferences && existing.preferences) parsedCV.preferences = existing.preferences;
            if (!parsedCV.screening && existing.screening) parsedCV.screening = existing.screening;
            fs.writeFileSync(cvPath, JSON.stringify(parsedCV, null, 2), 'utf8');
            console.log(`[UPLOAD] Updated user_cv.json with candidate: ${parsedCV.personal_info?.name}`);
            triggerPublicCvPublish();

            kb.identity = kb.identity || {};
            kb.identity.personal_info = parsedCV.personal_info;
            if (parsedCV.summary) kb.identity.summary = parsedCV.summary;
            if (parsedCV.personal_info?.title) kb.identity.industryNiche = parsedCV.personal_info.title;
            if (parsedCV.hard_skills?.length) {
                kb.identity.topSkills = parsedCV.hard_skills;
                kb.skills = [...new Set([...(kb.skills || []), ...parsedCV.hard_skills, ...detected])];
            }
            if (parsedCV.experience?.length) {
                kb.identity.experience = parsedCV.experience.map(e => ({
                    role: e.role,
                    company: e.company,
                    year: e.period,
                    description: Array.isArray(e.bullets) ? e.bullets.join('. ') : (e.bullets || '')
                }));
            }
            if (parsedCV.certifications?.length) {
                kb.identity.certifications = parsedCV.certifications.map(c => typeof c === 'string' ? { name: c, issuer: '' } : c);
            }
        }

        await knowledgeService.saveKB();
        await knowledgeService.seedCvIntoMemory();

        res.json({
            success: true,
            profile: parsedCV,
            detectedSkills: parsedCV ? parsedCV.hard_skills : detected,
            message: `CV de ${parsedCV?.personal_info?.name || filename} analisado e perfil atualizado com sucesso!`
        });
    } catch (error) {
        console.error(`[UPLOAD ERROR] Failed to process ${req.file.originalname}:`, error.message);
        res.status(500).json({ error: error.message });
    }
});

router.post('/api/cv/ingest-project', validateBody(IngestProjectSchema), async (req, res) => {
    try {
        const payload = req.validatedBody || req.body;
        const { project } = await knowledgeService.ingestStructuredProject(payload);
        triggerPublicCvPublish();
        res.json({
            success: true,
            project,
            message: `Projeto "${project.title}" gravado em user_cv.json, identity.relationalProjects e candidate_memory.`
        });
    } catch (error) {
        console.error('[INGEST PROJECT]', error.message);
        res.status(500).json({ error: error.message });
    }
});

router.post('/api/cv/ingest-experience', validateBody(IngestExperienceSchema), async (req, res) => {
    try {
        const payload = req.validatedBody || req.body;
        await knowledgeService.ingestExperienceBullet(payload);
        triggerPublicCvPublish();
        res.json({
            success: true,
            message: `Bullet adicionado a ${payload.company}.`
        });
    } catch (error) {
        console.error('[INGEST EXPERIENCE]', error.message);
        res.status(500).json({ error: error.message });
    }
});

router.post('/api/cv/ingest-text', validateBody(IngestLessonSchema), async (req, res) => {
    try {
        const { text, kind } = req.validatedBody || req.body;
        const result = await knowledgeService.ingestTeachText(text, kind || 'project_notes');
        triggerPublicCvPublish();
        res.json({
            success: true,
            ...result,
            message: 'Texto indexado na memória semântica.'
        });
    } catch (error) {
        console.error('[INGEST TEXT]', error.message);
        res.status(500).json({ error: error.message });
    }
});

// 4. Configure Groq API Key
router.post('/api/config/groq', async (req, res) => {
    const { apiKey } = req.body;
    if (!apiKey) return res.status(400).json({ error: 'API Key is required' });

    const kb = knowledgeService.knowledgeBase;
    kb.groqApiKey = apiKey;
    process.env.GROQ_API_KEY = apiKey;
    aiService.initAI({ groqApiKey: apiKey });
    await knowledgeService.saveKB();

    console.log('[CONFIG] Groq API Key updated and persisted');
    res.json({ success: true, message: 'Groq AI Engine initialized' });
});

// 5. Configure LinkedIn Cookie (Zero-Trust Session Vault)
router.post('/api/config/cookie', validateBody(CookieConfigSchema), (req, res) => {
    try {
        let { cookie, li_at } = req.validatedBody || req.body;
        let rawVal = cookie || li_at || '';

        if (rawVal.includes('li_at=')) {
            const match = rawVal.match(/li_at=([^;]+)/);
            if (match) rawVal = match[1];
        }
        rawVal = rawVal.trim().replace(/^"|"$/g, '');

        process.env.LI_AT = rawVal;
        process.env.LINKEDIN_COOKIE = `li_at=${rawVal}`;

        // 1. Vault Storage
        try {
            vaultService.storeSecret('li_at', rawVal);
            vaultService.storeSecret('linkedin_cookie', `li_at=${rawVal}`);
            loggerService.info('vault', 'LinkedIn session credentials safely encrypted in Zero-Trust Vault');
            telemetryService.emitSystemEvent('vault_updated', { credential: 'li_at' });
        } catch (vaultErr) {
            loggerService.error('vault', 'Failed to encrypt credentials in vault:', vaultErr);
        }

        // 2. Restart MCP Engine to reload credentials
        console.log('[CONFIG] Restarting LinkedIn Engine to apply new cookie credentials...');
        mcpService.restartLinkedInMCP();

        res.json({ success: true, message: 'LinkedIn Cookie updated, safely encrypted in vault, and engine reconnected.' });
    } catch (error) {
        console.error('[CONFIG ERROR]', error.message);
        res.status(500).json({ error: error.message });
    }
});

// 6. Get Expert Profile
router.get('/api/expert-profile', async (req, res) => {
    try {
        const freshData = await vectorEngine.getUserProfile();
        if (freshData && Object.keys(freshData).length > 0) {
            Object.assign(knowledgeService.knowledgeBase, freshData);
        }
        res.json(knowledgeService.knowledgeBase);
    } catch (e) {
        console.error('[API EXPERT-PROFILE GET ERROR]', e.message);
        res.json(knowledgeService.knowledgeBase);
    }
});

// 7. Generate Professional Bio
router.post('/api/generate-bio', async (req, res) => {
    if (!aiService.getGroqClient() && !aiService.getGeminiModel()) {
        return res.status(503).json({ error: 'AI Engines offline' });
    }

    console.log('[AI] Generating High-Impact Professional Bio...');
    const kb = knowledgeService.knowledgeBase;

    const prompt = `
        YOU ARE AN ELITE COPYWRITER SPECIALIZING IN PERSONAL BRANDING FOR TECH LEADERS (2026).
        Your task is to create an ultra-impactful professional summary in ENGLISH.
        
        IDENTITY DATA:
        ${JSON.stringify(kb.identity, null, 2)}
        
        INSTRUCTIONS:
        1. LANGUAGE: ENGLISH.
        2. TONE: Visionary, Premium, Highly Professional, and Result-Oriented.
        3. FOCUS: Fusion of Strategic Design (Digital Art) and Complex Automation (Agentic Workflows/AI).
        4. STRUCTURE: 2 short and powerful paragraphs.
        5. KEYWORDS: Creative Technologist, Solutions Architect, ROI, Scalability, Agentic Automation, Digital Art.
        
        Respond ONLY with the summary text in English. Do not include greetings or explanations.
    `;

    try {
        const bio = await aiService.getCombinedAICompletion(prompt, 'You are an elite professional branding architect.', false);
        res.json({ bio });
    } catch (error) {
        console.error('[AI ERROR] Bio generation failed:', error.message);
        res.status(500).json({ error: error.message });
    }
});

// 8. Fetch LinkedIn Profile (Sync "me")
router.get('/api/profile', async (req, res) => {
    try {
        console.log(`[PROFILE] Fetching profile for "me"`);
        const result = await mcpService.callEngine('get_person_profile', {
            linkedin_username: 'me',
            sections: 'experience,skills,education'
        });

        let data = result.content ? result.content[0].text : result;
        if (typeof data === 'string') {
            try { data = JSON.parse(data); } catch (e) { }
        }

        const userSkills = data.skills || [];
        const kb = knowledgeService.knowledgeBase;

        const expArray = Array.isArray(data.experience) ? data.experience : [];
        const experienceText = expArray.map(exp => `${exp.title || ''} em ${exp.company || ''}`).filter(t => t.trim().length > 5).join(', ');

        let profileParts = [];
        if (data.headline) profileParts.push(`Headline: ${data.headline}`);
        if (data.summary) profileParts.push(`Summary: ${data.summary}`);
        if (experienceText) profileParts.push(`Experience: ${experienceText}`);

        const fullProfileSummary = profileParts.join('\n');

        if (fullProfileSummary.trim()) {
            kb.expertProfile = `[LinkedIn Sync ${new Date().toLocaleDateString()}]:\n${fullProfileSummary}\n\n${kb.expertProfile}`.substring(0, 15000);
            await vectorEngine.addInformation(fullProfileSummary, 'LinkedIn Profile Sync');
            await knowledgeService.saveKB();

            if (aiService.getGroqClient()) {
                await aiService.synthesizeExpertIdentity(fullProfileSummary, kb, knowledgeService.saveKB);
            }
        }

        res.json({
            name: data.name || 'LinkedIn User',
            headline: data.headline || 'Professional',
            skills: userSkills,
            experience: data.experience || []
        });
    } catch (error) {
        console.error('[PROFILE ERROR]', error.message);
        res.status(503).json({ error: error.message });
    }
});

// 9. Neural Synthesized CV
router.get('/api/cv/neural', (req, res) => {
    try {
        const cvPath = path.join(__dirname, '..', 'user_cv.json');
        const examplePath = path.join(__dirname, '..', 'user_cv.json.example');
        const activePath = fs.existsSync(cvPath) ? cvPath : (fs.existsSync(examplePath) ? examplePath : null);

        let masterProfile = {};
        if (activePath && fs.existsSync(activePath)) {
            masterProfile = JSON.parse(fs.readFileSync(activePath, 'utf8'));
        }

        const kb = knowledgeService.knowledgeBase;
        const neuralIdentity = kb.identity || {};

        // Merge skills accurately
        const cvHardSkills = Array.isArray(masterProfile.hard_skills)
            ? masterProfile.hard_skills
            : (typeof masterProfile.hard_skills === 'object' && masterProfile.hard_skills !== null)
                ? Object.values(masterProfile.hard_skills).flat()
                : [];

        const normalizedHardSkills = cvHardSkills.length > 0
            ? cvHardSkills
            : (neuralIdentity.topSkills && neuralIdentity.topSkills.length > 0
                ? neuralIdentity.topSkills
                : (kb.skills || []));

        const combinedProfile = {
            personal_info: {
                ...(neuralIdentity.personal_info || {}),
                ...(masterProfile.personal_info || {}),
                name: masterProfile.personal_info?.name || neuralIdentity.personal_info?.name || "Neural Scout Candidate",
                title: masterProfile.personal_info?.title || neuralIdentity.personal_info?.title || neuralIdentity.industryNiche || "Solutions Architect & Engineer",
                email: masterProfile.personal_info?.email || neuralIdentity.personal_info?.email || "candidate@example.com",
                location: masterProfile.personal_info?.location || neuralIdentity.personal_info?.location || "Remote",
                phone: masterProfile.personal_info?.phone || neuralIdentity.personal_info?.phone || "+123456789",
                website: masterProfile.personal_info?.website || neuralIdentity.personal_info?.website || "github.com"
            },
            summary: masterProfile.summary || neuralIdentity.summary || "",
            experience: (masterProfile.experience && masterProfile.experience.length > 0)
                ? masterProfile.experience
                : (neuralIdentity.experience && neuralIdentity.experience.length > 0
                    ? neuralIdentity.experience.map(exp => ({
                        company: exp.company,
                        role: exp.role,
                        period: exp.year,
                        bullets: Array.isArray(exp.description) ? exp.description : [exp.description]
                    }))
                    : []),
            hard_skills: normalizedHardSkills,
            certifications: masterProfile.certifications || neuralIdentity.certifications || [],
            education: masterProfile.education?.length ? masterProfile.education : (neuralIdentity.education || []),
            languages: masterProfile.languages?.length ? masterProfile.languages : (neuralIdentity.languages || []),
            soft_skills: masterProfile.soft_skills || neuralIdentity.softSkills || [],
            tech_philosophy: neuralIdentity.techPhilosophy || masterProfile.techPhilosophy || "",
            projects: knowledgeService.mergeProjects(masterProfile.projects, neuralIdentity.relationalProjects),
            books_read: masterProfile.books_read || neuralIdentity.booksRead || [],
            preferences: masterProfile.preferences || '',
            screening: masterProfile.screening || '',
            job_search: masterProfile.job_search || null,
            employer_context: masterProfile.employer_context || null,
            operational_metrics: masterProfile.operational_metrics || null
        };

        res.json({ success: true, profile: combinedProfile });
    } catch (error) {
        console.error('[CV API ERROR]', error.message);
        res.status(500).json({ error: 'Failed to retrieve neural CV.' });
    }
});

function sanitizeAtsText(value) {
    if (value == null) return '';
    if (typeof value !== 'string') return value;
    return value
        .replace(/\(?\s*~?[€$]\s*[\d.]+\s*k\s+dev\s+investment\s+at\s+[€$]\s*\d+(?:[.,]\d+)?\s*\/\s*h[^)]*\)?/gi, '')
        .replace(/\b(?:at\s+)?[€$]\s*\d+(?:[.,]\d+)?\s*\/\s*h(?:\s+internal\s+cost\s+basis)?/gi, '')
        .replace(/(\d)\s*[\u2014\u2013]\s*(\d)/g, '$1 - $2')
        .replace(/([A-Za-z]{3,9}\s+\d{4})\s*[\u2014\u2013]\s*(Present|[A-Za-z]{3,9}\s+\d{4})/g, '$1 - $2')
        .replace(/\u2014|\u2013/g, ',')
        .replace(/\s+/g, ' ')
        .trim();
}

/** Prefer full sentences over hard substring (avoids bullets ending mid-word or with ".."). */
function truncateAtSentence(text, maxLen = 280) {
    const t = sanitizeAtsText(text);
    if (!t || t.length <= maxLen) return t;
    const slice = t.slice(0, maxLen);
    const lastSentence = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('; '));
    if (lastSentence >= Math.floor(maxLen * 0.5)) {
        return slice.slice(0, lastSentence + 1).trim();
    }
    const lastSpace = slice.lastIndexOf(' ');
    const cut = lastSpace > 48 ? slice.slice(0, lastSpace) : slice;
    return cut.trim().replace(/[.,;:\s]+$/, '') + '.';
}

const ATS_BULLET_LABEL_PREFIX_RE =
    /^(?:Own HABITAI|Automation at scale|Business outcome[^:]*|Architecture & infra|Run the Innovation Hub|PHC read-replica[^:]*|Direct the \d+-project Innovation Hub):\s*/i;

function stripBulletLabelPrefix(text) {
    if (!text || typeof text !== 'string') return text;
    let t = text.trim();
    let prev = '';
    while (t !== prev) {
        prev = t;
        t = t.replace(ATS_BULLET_LABEL_PREFIX_RE, '').trim();
    }
    return t;
}

function polishBulletEnding(text) {
    let t = stripBulletLabelPrefix(sanitizeAtsText(text));
    if (!t) return '';
    t = t.replace(/(\.\.)+$/, '').replace(/…+$/g, '').trim();
    if (t && !/[.!?)]$/.test(t)) {
        t += '.';
    }
    return t;
}

/** Date ranges: keep readable hyphens (never comma between month and Present). */
function normalizeAtsPeriod(value) {
    if (value == null) return '';
    return String(value)
        .replace(/\u2014|\u2013/g, ' - ')
        .replace(/\s+to\s+/gi, ' - ')
        .replace(/\s*-\s*/g, ' - ')
        .replace(/\s+/g, ' ')
        .trim();
}

function experienceCompanyKey(name) {
    return (name || '')
        .toLowerCase()
        .replace(/estores\s*rainha|estoresrainha/g, 'habitarmos')
        .replace(/[^a-z0-9]/g, '');
}

const COMMON_HALLUCINATED_TOOLS = [
    { re: /\bamazon web services\b/gi, key: 'aws' },
    { re: /\baws\b/gi, key: 'aws' },
    { re: /\bmicrosoft azure\b/gi, key: 'azure' },
    { re: /\bazure\b/gi, key: 'azure' },
    { re: /\bkubernetes\b/gi, key: 'kubernetes' },
    { re: /\bk8s\b/gi, key: 'kubernetes' },
    { re: /\bterraform\b/gi, key: 'terraform' },
    { re: /\bansible\b/gi, key: 'ansible' },
    { re: /\bhelm\b/gi, key: 'helm' },
    { re: /\bpuppet\b/gi, key: 'puppet' },
    { re: /\bchef\b/gi, key: 'chef' },
    { re: /\bjenkins\b/gi, key: 'jenkins' },
    { re: /\bargocd\b/gi, key: 'argocd' },
    { re: /\bdatadog\b/gi, key: 'datadog' },
    { re: /\bsplunk\b/gi, key: 'splunk' }
];

function isHabitarmosCompany(name) {
    const k = experienceCompanyKey(name);
    return k.includes('habitarmos');
}

function companiesMatch(a, b) {
    const ak = experienceCompanyKey(a);
    const bk = experienceCompanyKey(b);
    if (!ak || !bk) return false;
    return ak === bk || ak.includes(bk) || bk.includes(ak);
}

function periodStart(period) {
    const p = normalizeAtsPeriod(period);
    const parts = p.split(' - ');
    return (parts[0] || p).trim();
}

const MONTH_TO_INDEX = {
    jan: 1,
    feb: 2,
    mar: 3,
    apr: 4,
    may: 5,
    jun: 6,
    jul: 7,
    aug: 8,
    sep: 9,
    oct: 10,
    nov: 11,
    dec: 12
};

/** Higher = more recent (Present = max). Used to sort career progression newest-first. */
function periodEndSortKey(period) {
    const p = normalizeAtsPeriod(period);
    const parts = p.split(' - ');
    const end = (parts[1] || parts[0] || '').trim();
    if (/present/i.test(end)) return 999912;
    const match = end.match(/([A-Za-z]{3,9})\s*(\d{4})/);
    if (match) {
        const m = MONTH_TO_INDEX[match[1].toLowerCase().slice(0, 3)] || 6;
        return parseInt(match[2], 10) * 12 + m;
    }
    const yearOnly = end.match(/(\d{4})/);
    if (yearOnly) return parseInt(yearOnly[1], 10) * 12 + 12;
    return 0;
}

function sortRoleTimelineDescending(steps) {
    return [...(steps || [])].sort((a, b) => periodEndSortKey(b.period) - periodEndSortKey(a.period));
}

function sortHabitarmosRolesByRecency(roles) {
    return [...(roles || [])].sort((a, b) => periodEndSortKey(b.period) - periodEndSortKey(a.period));
}

function meaningfulTokens(text) {
    const stop = new Set(['with', 'from', 'that', 'this', 'have', 'been', 'were', 'their', 'through', 'across', 'using', 'into']);
    return tokenizeForJdMatch(text).filter((t) => t.length > 3 && !stop.has(t));
}

function buildCompanyEvidenceCorpus(sourceEntries, projects, companyKey) {
    let text = '';
    (sourceEntries || []).forEach((e) => {
        text += ` ${(e.bullets || []).join(' ')} ${e.role || ''}`;
    });
    (projects || []).forEach((p) => {
        if (!companiesMatch(p.company, sourceEntries[0]?.company || '')) return;
        text += ` ${p.context || ''} ${(p.bullets || []).join(' ')} ${(p.edges_outcomes || p.outcomes || []).join(' ')}`;
    });
    return text.toLowerCase();
}

function bulletHasFactualOverlap(bullet, corpus) {
    if (!bullet || !corpus) return false;
    const tokens = meaningfulTokens(bullet);
    if (!tokens.length) return false;
    let hits = 0;
    for (const t of tokens) {
        if (corpus.includes(t)) hits++;
    }
    return hits >= 2;
}

const NON_PRODUCTION_CASE_STUDY_RE =
    /case study|not a live product|not deployed|not production|\bnot production saas\b|portfolio lab|alpha experiment|alpha test/i;

function isNonProductionCaseStudy(blob) {
    const text =
        typeof blob === 'string'
            ? blob
            : `${blob?.title || blob?.name || ''} ${blob?.context || ''} ${blob?.strategic_weight || ''} ${(blob?.bullets || []).join(' ')} ${(blob?.outcomes || blob?.edges_outcomes || []).join(' ')}`;
    return NON_PRODUCTION_CASE_STUDY_RE.test(text || '');
}

function jobExplicitlyNamesWork(jobText, blob) {
    const text = typeof blob === 'string' ? blob : `${blob?.title || blob?.name || ''}`;
    const names = text.match(/\bsentinel\b|\bpraxis\b/gi) || [];
    return names.some((name) => new RegExp(`\\b${name}\\b`, 'i').test(jobText || ''));
}

function rankBulletsForJob(bullets, jobText, limit = 4) {
    const unique = [];
    const seen = new Set();
    for (const b of bullets || []) {
        const line = guardEnglishField(b);
        if (!line || seen.has(line)) continue;
        if (isNonProductionCaseStudy(line) && !jobExplicitlyNamesWork(jobText, line)) continue;
        seen.add(line);
        unique.push(line);
    }
    return unique
        .sort((a, b) => {
            const jobDelta = jdOverlapScore(b, jobText) - jdOverlapScore(a, jobText);
            if (jobDelta !== 0) return jobDelta;
            return bulletImpactSignalScore(b) - bulletImpactSignalScore(a);
        })
        .slice(0, limit);
}

const HABITARMOS_BULLET_CAP = 6;
const OTHER_ROLE_BULLET_CAP = 3;
const OTHER_ROLE_LOW_IMPACT_CAP = 2;

function bulletImpactSignalScore(text) {
    const value = String(text || '');
    let score = 0;
    if (/\d+(?:[.,]\d+)?\s*%/.test(value)) score += 6;
    if (/\broi\b|\bhours?\b|h\/month|\bworkflows?\b|\brows\b|\bdistributors?\b/i.test(value)) score += 3;
    if (/\d/.test(value)) score += 1;
    return score;
}

function bulletJobImpactScore(bullet, jobText) {
    return jdOverlapScore(bullet, jobText) * 10 + bulletImpactSignalScore(bullet);
}

function medianNumber(values) {
    const nums = (values || []).filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
    if (!nums.length) return 0;
    const mid = Math.floor(nums.length / 2);
    return nums.length % 2 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
}

function habitarmosBulletsFromExperience(experience) {
    return (Array.isArray(experience) ? experience : [])
        .filter((e) => isHabitarmosCompany(e.company))
        .flatMap((e) => e.bullets || []);
}

function otherRoleBulletCap(bullets, jobText, habitarmosBullets) {
    const habScores = (habitarmosBullets || []).map((b) => bulletJobImpactScore(b, jobText));
    if (!habScores.length) return OTHER_ROLE_BULLET_CAP;
    const median = medianNumber(habScores);
    const best = Math.max(-1, ...(bullets || []).map((b) => bulletJobImpactScore(b, jobText)));
    return best < median ? OTHER_ROLE_LOW_IMPACT_CAP : OTHER_ROLE_BULLET_CAP;
}

function projectSlotCap(experience, rankedProjects, jobText) {
    const covered = new Set();
    habitarmosBulletsFromExperience(experience).forEach((b) => {
        bulletThemeIds(b).forEach((id) => covered.add(id));
    });
    const unusedHigh = (rankedProjects || []).some((p) => {
        const theme = projectThemeForRank(p);
        if (theme && covered.has(theme)) return false;
        return jdOverlapScore(p, jobText) >= 8;
    });
    return unusedHigh ? 3 : 2;
}

function collectFactualBulletsForCompany(sourceEntries, _projects, _companyLabel, jobText, limit = 12) {
    const bullets = (sourceEntries || []).flatMap((e) => e.bullets || []);
    return rankBulletsForJob(bullets, jobText, limit);
}

const BULLET_THEME_PATTERNS = [
    {
        id: 'leadership',
        re: /8\.7\s*M|3\.8\s*M|4\.4\s*M|\+130\s*%|~2x\s*nominal|commercial volume|growth not profit|net revenue|revenue with vat|incl\.\s*vat|since (i joined|july 2020)/i
    },
    { id: 'habitai', re: /\bhabitai\b/i },
    {
        id: 'phc',
        re: /\bphc\b|read[\s-]?replica|habitarmos-phc-replica|5m\+|5\.4m|obter_metrica|metricas\.yaml|semantic layer/i
    },
    { id: 'innovation', re: /innovation hub|55[\s-]?project/i },
    {
        id: 'field',
        re: /app-tecnicos|services-blinds|field[\s-]service|progressive web app|\b40 daily users\b|~20 people|technicians, warehouse, dispatch/i
    },
    { id: 'quoting', re: /orcamentos-ia|quoting (?:platform|core)|pricing tiers|price-list plug-ins/i },
    {
        id: 'observability',
        re: /risk radar|prometheus|grafana|\bloki\b|alertmanager|fleet observability/i
    },
    { id: 'n8n', re: /\bn8n\b|22\.5k/i },
    { id: 'zoho', re: /\bzohosync\b|\b(?:zoho\s+)?bigin\b/i },
    { id: 'alygen', re: /\balygen\b/i }
];

function primaryBulletTheme(text) {
    const ids = bulletThemeIds(text);
    return ids[0] || null;
}

function bulletThemeIds(text) {
    const value = text || '';
    const ids = [];
    for (const theme of BULLET_THEME_PATTERNS) {
        if (theme.re.test(value)) ids.push(theme.id);
    }
    if (
        ids.includes('phc') &&
        (ids.includes('leadership') || ids.includes('zoho')) &&
        !/read[\s-]?replica|habitarmos-phc-replica|5m\+|5\.4m|\bdbt\b|obter_metrica/i.test(value)
    ) {
        return ids.filter((id) => id !== 'phc');
    }
    return ids;
}

/** Replace AI bullets that mention several systems with one single-theme line from the factual pool. */
function defuseCompoundExperienceBullets(bullets, sourcePool, jobText) {
    const pool = rankBulletsForJob(sourcePool || [], jobText, 24);
    const out = [];
    for (const raw of bullets || []) {
        const b = guardEnglishField(raw);
        if (!b) continue;
        const themes = bulletThemeIds(b);
        if (themes.length <= 1) {
            if (!out.some((x) => areBulletsNearDuplicate(x, b))) out.push(b);
            continue;
        }
        const trimmed = trimBulletToDominantTheme(b, jobText);
        if (bulletThemeIds(trimmed).length <= 1 && trimmed.length >= 24) {
            if (!out.some((x) => areBulletsNearDuplicate(x, trimmed))) out.push(trimmed);
            continue;
        }
        let replacement = null;
        let bestScore = -1;
        const themesByJob = [...new Set(themes)].sort(
            (a, b) =>
                jdOverlapScore(
                    pool.find((p) => bulletThemeIds(p).length === 1 && bulletThemeIds(p)[0] === b) || '',
                    jobText
                ) -
                jdOverlapScore(
                    pool.find((p) => bulletThemeIds(p).length === 1 && bulletThemeIds(p)[0] === a) || '',
                    jobText
                )
        );
        for (const themeId of themesByJob) {
            for (const candidate of pool) {
                const cThemes = bulletThemeIds(candidate);
                if (cThemes.length !== 1 || cThemes[0] !== themeId) continue;
                if (out.some((x) => areBulletsNearDuplicate(x, candidate))) continue;
                const score = jdOverlapScore(candidate, jobText);
                if (score > bestScore) {
                    bestScore = score;
                    replacement = candidate;
                }
            }
            if (replacement) break;
        }
        const line = replacement || trimBulletToDominantTheme(b, jobText);
        if (!out.some((x) => areBulletsNearDuplicate(x, line))) out.push(line);
    }
    return out;
}

function trimBulletToDominantTheme(text, jobText) {
    const themes = bulletThemeIds(text);
    if (themes.length <= 1) return guardEnglishField(text);
    const keep = primaryBulletTheme(text) || themes[0];
    let out = String(text).trim();
    if (keep === 'habitai') {
        out = out
            .replace(/\s+across\s+PHC\b[^.]+/i, '')
            .replace(/\s+with\s+PHC\b[^.]+/i, '')
            .replace(/\s+on\s+PHC\b[^.]+/i, '')
            .replace(/\s+and\s+CRM\b[^.]+/i, '');
    } else if (keep === 'phc') {
        out = out.replace(/\bhabitai\b[^.]*?\s+(and|with)\s+/i, '');
    } else if (keep === 'innovation') {
        out = out.replace(/\b(habitai|phc)\b[^.]*?\s+(and|with)\s+/gi, '');
    }
    return polishBulletEnding(out.replace(/\s+/g, ' ').trim());
}

function projectThemeForRank(p) {
    const blob = `${p.title || p.name || ''} ${(p.outcomes || p.edges_outcomes || []).join(' ')} ${(p.context || '').slice(0, 220)}`;
    return primaryBulletTheme(blob);
}

function dedupeExperienceByTheme(bullets, jobText, max) {
    const ranked = rankBulletsForJob(bullets || [], jobText, 24);
    const kept = [];
    const themes = new Set();
    for (const bullet of ranked) {
        const theme = primaryBulletTheme(bullet);
        if (theme && themes.has(theme)) continue;
        if (theme) themes.add(theme);
        kept.push(bullet);
        if (kept.length >= max) break;
    }
    return kept;
}

function experienceBulletsFlat(tailored) {
    return (tailored.experience || []).flatMap((e) => e.bullets || []);
}

function projectOverlapsExperience(project, expBullets) {
    const expText = (expBullets || []).join(' ').toLowerCase();
    const name = sanitizeAtsText(project.name || '').toLowerCase();
    if (name.length > 4) {
        const slug = name.replace(/[^a-z0-9]/g, '').slice(0, 14);
        if (slug && expText.replace(/[^a-z0-9]/g, '').includes(slug)) return true;
    }
    const impact = project.impact || '';
    const tokens = meaningfulTokens(impact);
    if (tokens.length < 4) return false;
    const hits = tokens.filter((t) => expText.includes(t)).length;
    return hits / tokens.length >= 0.4;
}

function separateExperienceAndProjects(tailored, jobText = '', fullExperience = null) {
    const out = { ...tailored };
    if (Array.isArray(out.experience)) {
        out.experience = out.experience.map((exp) => {
            const isHab = isHabitarmosCompany(exp.company);
            const habBullets = isHab ? exp.bullets : habitarmosBulletsFromExperience(out.experience);
            const max = isHab
                ? HABITARMOS_BULLET_CAP
                : otherRoleBulletCap(exp.bullets, jobText, habBullets);
            const sourcePool = (fullExperience || [])
                .filter((e) => companiesMatch(e.company, exp.company))
                .flatMap((e) => e.bullets || []);
            let bullets = defuseCompoundExperienceBullets(exp.bullets, sourcePool, jobText);
            bullets = dedupeExperienceByTheme(bullets, jobText, max)
                .map((b) => polishBulletEnding(scrubRetiredPortfolioUrls(guardEnglishField(b))))
                .filter(Boolean);
            return { ...exp, bullets };
        });
    }
    const expBullets = experienceBulletsFlat(out);
    if (Array.isArray(out.selected_projects)) {
        out.selected_projects = out.selected_projects
            .filter((p) => p.name && p.impact && !projectOverlapsExperience(p, expBullets))
            .slice(0, projectSlotCap(out.experience, out.selected_projects, jobText));
    }
    return out;
}

function sanitizeOperationalMetricsForAts(operational_metrics) {
    if (!operational_metrics || typeof operational_metrics !== 'object') return null;
    const copy = { ...operational_metrics };
    delete copy.innovation_hub_roi_cost_basis;
    return copy;
}

function buildSupplementaryMentionsForJob(supplementary, jdText, limit = 3) {
    const entries = supplementary?.entries;
    if (!Array.isArray(entries) || !entries.length) return [];
    const jd = String(jdText || '').toLowerCase();
    return entries
        .map((entry) => {
            const org = String(entry.organization || '').toLowerCase();
            const tags = (entry.tags || []).map((t) => String(t).toLowerCase());
            const orgHit = org && jd.includes(org.split(' ')[0]);
            const tagHits = tags.filter((t) => t.length > 2 && jd.includes(t)).length;
            const blob = `${entry.summary_en || ''} ${tags.join(' ')}`;
            const score =
                (orgHit ? 25 : 0) +
                tagHits * 8 +
                jdOverlapScore({ title: entry.organization, context: blob }, jdText);
            return { entry, score };
        })
        .filter((row) => row.score >= 8)
        .sort((a, b) => b.score - a.score)
        .slice(0, limit)
        .map(({ entry }) => ({
            id: entry.id,
            type: entry.type,
            organization: entry.organization,
            period: entry.period,
            url: entry.url || null,
            summary_en: entry.summary_en,
            not_employment: true
        }));
}

function buildAtsTailorAnchors(operational_metrics, rankedProjects, roi_metrics) {
    const lines = [];
    const wfCount = operational_metrics?.production_workflows || operational_metrics?.n8n_production_workflows;
    if (wfCount) {
        const exec7d = operational_metrics.n8n_executions_last_7_days;
        const zohoMonth = operational_metrics.zoho_flow_executions_last_month;
        const parts = [`${wfCount} production workflows across n8n, Zoho Flow, and Make.com`];
        if (exec7d) parts.push(`~${exec7d.toLocaleString('en-US')} n8n runs/7d`);
        if (zohoMonth) parts.push(`~${zohoMonth.toLocaleString('en-US')} Zoho Flow runs/month`);
        lines.push(`Automation scale: ${parts.join('; ')}`);
    }
    const phcSnap = operational_metrics?.phc_replica_snapshot;
    if (operational_metrics?.phc_erp_sources?.length || phcSnap?.raw_rows_total) {
        const dbs = (operational_metrics.phc_erp_sources || [])
            .map((s) => `${s.database} (~${s.base_tables_count?.toLocaleString('en-US')} tables)`)
            .join(', ');
        const rowsM = phcSnap?.raw_rows_total
            ? `~${(phcSnap.raw_rows_total / 1e6).toFixed(2)}M rows`
            : null;
        const entityLine = phcSnap?.sync_entities_habitarmos
            ? `${phcSnap.sync_entities_habitarmos} HA + ${phcSnap.sync_entities_estores} ES sync entities`
            : null;
        const sizeGb = phcSnap?.database_size_gb ? `~${phcSnap.database_size_gb} GB Postgres` : null;
        const scale = [rowsM, sizeGb, entityLine].filter(Boolean).join(', ');
        const sem = phcSnap?.semantic_layer;
        const findings = (sem?.reconciliation_findings || []).filter(Boolean);
        const evalNote = sem?.eval_regression_questions
            ? `${sem.eval_regression_questions}-question metric regression eval`
            : sem?.eval_qa_gold_pass
              ? `${sem.eval_qa_gold_pass} metric Q&A eval`
              : 'metric regression eval';
        const semanticNote = sem?.dbt_models_habitarmos
            ? `; dbt semantic layer (HabitArmos ${sem.dbt_models_habitarmos} models / ${sem.dbt_tests_habitarmos ?? '?'} tests, Estores ${sem.dbt_models_estores ?? '?'} / ${sem.dbt_tests_estores ?? '?'}) with a catalog of official metrics reconciled against the ERP${findings.length ? ` (caught ${findings.join(' and ')})` : ''}, exposed to AI agents through a read-only MCP server with per-call audit logging and a ${evalNote} (accountant sign-off pending)`
            : '';
        const prefix = dbs
            ? `PHC ERP cloud read-replica (habitarmos-phc-replica): ${dbs}`
            : 'PHC ERP cloud read-replica (habitarmos-phc-replica)';
        lines.push(
            `${prefix}${scale ? ` (${scale})` : ''}; 15-min incremental sync, 99.1% success, ~12k weekly quality checks${semanticNote}`
        );
        lines.push(
            'Metabase BI (Docker, SSH tunnel to VPS): native-SQL dashboards on habitarmos_mart / estores_mart (Direção, Mercado & produto, Comercial & cobrança) for leadership self-serve analytics on the replica'
        );
    } else if (operational_metrics?.phc_erp_source?.database) {
        lines.push(
            `PHC ERP: ${operational_metrics.phc_erp_source.database} (~${operational_metrics.phc_erp_source.base_tables_count} tables)`
        );
    }
    if (operational_metrics?.bigin_crm_snapshot?.accounts) {
        const snap = operational_metrics.bigin_crm_snapshot;
        lines.push(
            `ZohoSync & Bigin EU CRM: 500+ distributor network (${snap.accounts} accounts, ${snap.contacts?.toLocaleString('en-US')} contacts, ~${snap.pipeline_records?.toLocaleString('en-US')} pipeline records)`
        );
    }
    const lfg = operational_metrics?.lfgbot_snapshot;
    if (lfg?.lfg_requests_created_7d) {
        const members = lfg.guild_members_approx ? `~${(lfg.guild_members_approx / 1000).toFixed(0)}k members` : 'Valorant PT guild';
        const peak = lfg.peak_online_approx ? `, ~${lfg.peak_online_approx.toLocaleString('en-US')} peak online` : '';
        lines.push(
            `LFG Valorant Discord (lfgbot): ${members}${peak}; ${lfg.lfg_requests_created_7d.toLocaleString('en-US')} structured LFG requests in 7d; ${(lfg.weekly_active_users_7d || lfg.lfg_requests_created_7d).toLocaleString('en-US')} weekly active users (production)`
        );
    }
    const rev = operational_metrics?.habitarmos_revenue_snapshot;
    if (rev?.trailing_12m_eur_m) {
        const fairJoin = rev.fair_comparisons_to_trailing_12m?.first_year_after_join_vs_trailing_12m;
        const realEst = fairJoin?.growth_percent_real_estimate ?? 60;
        lines.push(
            `HabitArmos PHC commercial volume: ~2x nominal (~+${realEst}% real terms) vs first year after joining (internal PHC figures; growth not profit).`
        );
    } else {
        lines.push(
            'HabitArmos PHC commercial volume ~2x nominal (~+60% real terms) vs first year after joining (internal figures; growth not profit).'
        );
    }
    lines.push(
        'Innovation Hub: 55-project portfolio, ~465h/month saved, ~2,890% modeled ROI on delivered automation'
    );
    if (roi_metrics?.portfolio_roi_percent && !lines.some((l) => l.includes('2,890%'))) {
        lines.push(`Innovation Hub portfolio ROI ~${roi_metrics.portfolio_roi_percent}% on delivered automation`);
    }
    (rankedProjects || []).slice(0, 6).forEach((p) => {
        const title = p.title || p.name;
        const hit = (p.outcomes || [])[0] || (p.bullets || [])[0] || (p.context || '').substring(0, 220);
        if (title && hit) lines.push(`${title}: ${hit}`);
    });
    return lines.filter(Boolean).slice(0, 12);
}

function buildRichProjectImpact(p, aiImpact = '', expTextLower = '') {
    const candidates = [
        aiImpact,
        ...(p.outcomes || []),
        ...(p.bullets || []),
        truncateAtSentence(p.context || '', 340)
    ]
        .map((c) => polishBulletEnding(scrubRetiredPortfolioUrls(guardEnglishField(c))))
        .filter(Boolean);

    let impactText = '';
    for (const c of candidates) {
        const prefix = c.slice(0, 64).toLowerCase();
        if (expTextLower && prefix.length > 35 && expTextLower.includes(prefix)) continue;
        impactText = c;
        break;
    }
    if (!impactText && candidates.length > 0) {
        impactText = candidates[0];
    }
    if (impactText.length > 280) {
        impactText = truncateAtSentence(impactText, 280);
    }
    const repoLink = sanitizeAtsText(p.link || (p.repository && p.repository.startsWith('http') ? p.repository : ''));
    if (repoLink && !impactText.toLowerCase().includes(repoLink.toLowerCase())) {
        impactText = `${impactText} (${repoLink})`;
    }
    return impactText;
}

const JOB_DOMAIN_PROJECT_PINS = [
    {
        job: /\b(prometheus|grafana|loki|observability|sre)\b|\bdevops\b/i,
        project: /risk radar|prometheus|grafana|loki/i
    }
];

function pinJobDomainProjects(out, rankedProjects, jobText, max, expTextLower) {
    for (const rule of JOB_DOMAIN_PROJECT_PINS) {
        if (!rule.job.test(jobText || '')) continue;
        if (out.some((p) => rule.project.test(`${p.name || ''} ${p.impact || ''}`))) continue;
        const hit = (rankedProjects || []).find((p) =>
            rule.project.test(
                `${p.title || p.name || ''} ${(p.outcomes || p.edges_outcomes || []).join(' ')} ${p.context || ''}`
            )
        );
        if (!hit) continue;
        const name = sanitizeAtsText(hit.title || hit.name || '');
        const impact = buildRichProjectImpact(hit, '', expTextLower);
        if (!name || !impact) continue;
        const card = { name, impact };
        const idx = out.findIndex((p) => p.name === name);
        if (idx >= 0) continue;
        if (out.length < max) out.push(card);
        else if (out.length) out[out.length - 1] = card;
    }
}

function ensureRankedProjectsOnCv(tailored, rankedProjects, max = 5, jobText = '') {
    const expThemes = new Set();
    experienceBulletsFlat(tailored).forEach((b) => {
        bulletThemeIds(b).forEach((id) => expThemes.add(id));
    });
    const ranked = [...(rankedProjects || [])]
        .sort((a, b) => {
            const scoreA = jdOverlapScore(a, jobText);
            const scoreB = jdOverlapScore(b, jobText);
            const themeA = projectThemeForRank(a);
            const themeB = projectThemeForRank(b);
            const bonusA = themeA && expThemes.has(themeA) ? -20 : 6;
            const bonusB = themeB && expThemes.has(themeB) ? -20 : 6;
            return scoreB + bonusB - (scoreA + bonusA);
        })
        .slice(0, max + 2);
    const fromAi = tailored.selected_projects || [];
    const expTextLower = (tailored.experience || [])
        .flatMap((e) => e.bullets || [])
        .join(' ')
        .toLowerCase();
    const out = [];
    for (const p of ranked) {
        const name = sanitizeAtsText(p.title || p.name || '');
        if (!name) continue;
        if (isNonProductionCaseStudy(p) && !jobExplicitlyNamesWork(jobText, p)) continue;
        const aiMatch = fromAi.find(
            (a) =>
                a.name &&
                (name.toLowerCase().includes(String(a.name).toLowerCase().slice(0, 20)) ||
                    String(a.name).toLowerCase().includes(name.toLowerCase().slice(0, 20)))
        );
        const impact = buildRichProjectImpact(p, aiMatch?.impact || '', expTextLower);
        if (!impact) continue;
        if (out.some((x) => x.name === name)) continue;
        const tech = Array.isArray(p.tech) ? p.tech.slice(0, 8).map(sanitizeAtsText).filter(Boolean) : [];
        const link = sanitizeAtsText(p.link || '');
        const period = normalizeAtsPeriod(p.period || '');
        const company = sanitizeAtsText(p.company || '');
        out.push({
            name,
            impact,
            ...(tech.length ? { tech } : {}),
            ...(link ? { link } : {}),
            ...(period ? { period } : {}),
            ...(company ? { company } : {})
        });
        if (out.length >= max) break;
    }
    pinJobDomainProjects(out, rankedProjects, jobText, max, expTextLower);
    for (const a of fromAi) {
        if (out.length >= max) break;
        const name = sanitizeAtsText(a.name || '');
        const impact = polishBulletEnding(scrubRetiredPortfolioUrls(guardEnglishField(a.impact || '')));
        if (!name || !impact || out.some((x) => x.name === name)) continue;
        out.push({ name, impact });
    }
    tailored.selected_projects = out.slice(0, max);
    return tailored;
}

function pickBestSourceBullet(sourceEntries, jobText, aiBullet = '') {
    const pool = (sourceEntries || []).flatMap((e) => (e.bullets || []).filter(Boolean));
    if (!pool.length) return guardEnglishField(aiBullet || '');
    let best = pool[0];
    let bestScore = -1;
    for (const b of pool) {
        let score = jdOverlapScore(b, jobText);
        const aiTokens = meaningfulTokens(aiBullet);
        aiTokens.forEach((t) => {
            if (b.toLowerCase().includes(t)) score += 2;
        });
        if (score > bestScore) {
            bestScore = score;
            best = b;
        }
    }
    return guardEnglishField(best);
}

function areBulletsNearDuplicate(a, b) {
    if (!a || !b) return false;
    const pair = `${a} ${b}`;
    if (
        (/\b40 daily users\b|~20 people/i.test(a)) &&
        (/\b40 daily users\b|~20 people/i.test(b)) &&
        /twenty crm|dexie|progressive web|field[\s-]service|app-tecnicos/i.test(pair)
    ) {
        return true;
    }
    const na = a.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
    const nb = b.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
    if (na === nb) return true;
    if (na.length > 40 && nb.length > 40 && (na.slice(0, 48) === nb.slice(0, 48))) return true;
    const tokA = meaningfulTokens(a);
    const tokB = new Set(meaningfulTokens(b));
    if (tokA.length < 4 || tokB.size < 4) return false;
    const shared = tokA.filter((t) => tokB.has(t)).length;
    return shared / Math.min(tokA.length, tokB.size) >= 0.78;
}

/** Numbers >= 10 (not years) that a bullet claims; used to catch metrics borrowed from another employer. */
function extractClaimedMetricNumbers(text) {
    const nums = String(text || '')
        .replace(/(\d),(\d{3})/g, '$1$2')
        .match(/\d+(?:\.\d+)?/g) || [];
    return [
        ...new Set(
            nums.filter((n) => {
                const v = parseFloat(n);
                return Number.isFinite(v) && v >= 10 && !/^(19|20)\d{2}$/.test(n);
            })
        )
    ];
}

function bulletHasForeignMetrics(bullet, corpus) {
    if (!bullet || !corpus) return false;
    const normCorpus = String(corpus).replace(/(\d),(\d{3})/g, '$1$2');
    return extractClaimedMetricNumbers(bullet).some(
        (n) => !new RegExp(`(^|[^0-9.])${n.replace('.', '\\.')}(?![0-9])`).test(normCorpus)
    );
}

function isRichPhcSemanticBullet(text) {
    return /semantic layer|metrics? catalog|metric regression|obter_metrica|metricas\.yaml/i.test(text || '');
}

function isShallowPhcReplicaBullet(text) {
    const t = text || '';
    if (isRichPhcSemanticBullet(t) || textHasHabitarmosRevenueFact(t)) return false;
    return /habitarmos-phc-replica|read[\s-]?replica|\bdbt marts?\b|replica[^.]{0,80}5M\+|5M\+[^.]{0,40}rows/i.test(t);
}

/** Plain-language semantic-layer bullet built only from operational_metrics (no file paths or tool identifiers). */
function buildPhcSemanticBulletFromMetrics(phcSnap) {
    const sem = phcSnap?.semantic_layer;
    if (!sem?.dbt_models_habitarmos) return null;
    let counts = `${sem.dbt_models_habitarmos} models/${sem.dbt_tests_habitarmos ?? '?'} tests for HabitArmos`;
    if (sem.dbt_models_estores) counts += `, ${sem.dbt_models_estores}/${sem.dbt_tests_estores ?? '?'} for Estores`;
    let first = `Built a dbt semantic layer (${counts}) with a catalog of official metrics reconciled against the ERP`;
    const findings = (sem.reconciliation_findings || []).filter(Boolean);
    if (findings.length) first += `; caught ${findings.join(' and ')}`;
    const evalPart = sem.eval_regression_questions
        ? ` and a ${sem.eval_regression_questions}-question metric regression eval`
        : sem.eval_qa_gold_pass
          ? ` and a ${sem.eval_qa_gold_pass} metric Q&A eval`
          : '';
    const signOff = /pending/i.test(sem.metrics_accountant_validation || '') ? ' (accountant sign-off pending)' : '';
    return polishBulletEnding(
        `${first}. Exposed it to AI agents through a read-only MCP server with per-call audit logging${evalPart}${signOff}.`
    );
}

const JOB_NEEDS_DATA_LAYER_RE =
    /\b(ai|ml|llm|genai|agents?|agentic|mcp|rag|data|analytics|dbt|sql|postgres(?:ql)?|erp|etl|elt|warehouse|bi|automation|integrations?|backend|platform)\b/i;

function ensurePhcSemanticBulletOnCv(tailored, operationalMetrics, jdText = '') {
    if (jdText && !JOB_NEEDS_DATA_LAYER_RE.test(jdText)) return tailored;
    const canonical = buildPhcSemanticBulletFromMetrics(operationalMetrics?.phc_replica_snapshot);
    if (!canonical) return tailored;
    const out = { ...tailored };
    let placed = false;
    out.experience = (out.experience || []).map((exp) => {
        if (placed || !isHabitarmosCompany(exp.company)) return exp;
        const bullets = [...(exp.bullets || [])];
        const idx = bullets.findIndex((b) => isRichPhcSemanticBullet(b) || isShallowPhcReplicaBullet(b));
        if (idx >= 0) bullets[idx] = canonical;
        else bullets.splice(Math.min(1, bullets.length), 0, canonical);
        placed = true;
        return {
            ...exp,
            bullets: bullets
                .filter((b, i) => b === canonical ? bullets.indexOf(canonical) === i : !isRichPhcSemanticBullet(b))
                .slice(0, HABITARMOS_BULLET_CAP)
        };
    });
    return out;
}

const DEFAULT_SKILLS_ONLY_IF_JOB_MENTIONS = ['CrewAI', 'Qdrant', 'ColPali'];

/** Drop skills the candidate marked as "only when the job asks" unless the job description names them. */
function filterDefensibleHardSkills(skills, jdText, gatedSkills) {
    const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const gated = (Array.isArray(gatedSkills) && gatedSkills.length ? gatedSkills : DEFAULT_SKILLS_ONLY_IF_JOB_MENTIONS)
        .map(norm)
        .filter(Boolean);
    const jd = norm(jdText);
    return (skills || []).filter((skill) => {
        const key = norm(skill);
        if (!key) return false;
        const gate = gated.find((g) => key.includes(g));
        return !gate || jd.includes(gate);
    });
}

function filterDefensibleSkillsOnCv(tailored, jdText, gatedSkills) {
    const out = { ...tailored, hard_skills: filterDefensibleHardSkills(tailored.hard_skills, jdText, gatedSkills) };
    if (out.core_competencies && typeof out.core_competencies === 'object') {
        out.core_competencies = Object.fromEntries(
            Object.entries(out.core_competencies).map(([k, v]) => [
                k,
                Array.isArray(v) ? filterDefensibleHardSkills(v, jdText, gatedSkills) : v
            ])
        );
    }
    return out;
}

const SUMMARY_GROWTH_RE =
    /commercial volume|\b(?:revenue|turnover|sales)\b[^.;]{0,30}EUR\s*\d|\b(?:revenue|turnover|sales)\b[^.;]{0,60}\b(?:grow|grew|growth|increase|doubl|\d+(?:\.\d+)?\s*[x×](?![a-z]))|\b(?:doubl\w*|\d+(?:\.\d+)?\s*[x×](?![a-z])|grew|growth)[^.;]{0,60}\b(?:revenue|turnover|sales|commercial)\b/i;
const SUMMARY_GROWTH_CLAUSE_RE =
    /\s*,?\s*(?:and\s+)?(?:supported|drove|contributed to|enabled|helped(?:\s+drive)?)\s+[^.;]*?(?:commercial volume|revenue|turnover)[^.;]*/gi;

/** Company growth is contestable as a personal claim: keep it out of the summary (the experience bullet carries it). */
function stripCompanyGrowthFromSummary(summary) {
    if (!summary) return summary;
    const kept = [];
    for (const part of String(summary).split(/(?<=[.;])\s+/)) {
        if (!SUMMARY_GROWTH_RE.test(part) || /overstat|reconcil|currency/i.test(part)) {
            kept.push(part);
            continue;
        }
        const trimmed = part.replace(SUMMARY_GROWTH_CLAUSE_RE, '').trim();
        if (trimmed && !SUMMARY_GROWTH_RE.test(trimmed) && trimmed.split(/\s+/).length >= 5) {
            kept.push(/[.;!?]$/.test(trimmed) ? trimmed : `${trimmed}.`);
        }
    }
    return kept.join(' ').trim().replace(/;$/, '.');
}

function applyInterviewHonestLanguage(tailored) {
    const fix = (text) => {
        if (!text || typeof text !== 'string') return text;
        let t = text;
        t = t.replace(
            /\bautonomous agents?\b/gi,
            'AI agents via read-only MCP tools (audit-logged)'
        );
        t = t.replace(
            /\bevaluation and observability pipelines?\b/gi,
            'data-quality monitoring and alerting pipelines'
        );
        t = t.replace(/\bevaluation layers?\b/gi, 'governed data foundations');
        t = t.replace(/\bhabitarmos-phc-replica\b/gi, 'the PHC ERP cloud read replica');
        t = t.replace(/\b(?:semantic\/)?metricas\.yaml\b/gi, 'official metrics catalog');
        t = t.replace(/\b(?:read-only\s+)?MCP\s+obter_metrica\b/gi, 'read-only MCP metric server');
        t = t.replace(/\bobter_metrica\b/gi, 'MCP metric server');
        t = t.replace(/\bthe the PHC\b/gi, 'the PHC');
        t = t.replace(
            /\b(?:robust\s+|rigorous\s+|comprehensive\s+)?(?:LLM\s+|AI\s+)?evaluation frameworks?\b/gi,
            'an evaluation suite for governed metrics'
        );
        t = t.replace(/\b(an?|the)\s+an evaluation suite\b/gi, 'an evaluation suite');
        t = t.replace(
            /\bcomprehensive evaluation\b/gi,
            'production data-quality monitoring'
        );
        t = t.replace(
            /\bbuilding production LLM agents?\b/gi,
            'building production AI agents with read-only MCP tools'
        );
        t = t.replace(
            /\bproduction[\s-]grade LLM[\s-]powered agents?\b/gi,
            'production AI agents with read-only MCP tools'
        );
        t = t.replace(
            /\bproduction LLM agents?\b/gi,
            'production AI agents via read-only MCP tools (audit-logged)'
        );
        t = t.replace(
            /\btool-calling(?: architectures)? over (?:CRM and )?ERP(?: databases?| data)?\b/gi,
            'read-only MCP access to governed CRM and ERP marts'
        );
        return polishBulletEnding(scrubRetiredPortfolioUrls(guardEnglishField(t)));
    };
    const out = { ...tailored };
    out.summary = stripCompanyGrowthFromSummary(fix(out.summary))
        .replace(/[^.]*\bearly-stage (?:environments?|startups?|companies)\b[^.]*\.\s*/gi, '')
        .trim();
    out.target_headline = fix(out.target_headline);
    out.experience = (out.experience || []).map((exp) => {
        const isHab = isHabitarmosCompany(exp.company);
        let growthPlaced = false;
        const bullets = [];
        for (const b of (exp.bullets || []).map(fix).filter(Boolean)) {
            if (isHab && textHasHabitarmosRevenueFact(b)) {
                if (growthPlaced) continue;
                growthPlaced = true;
                bullets.push(HABITARMOS_REVENUE_FACT);
            } else {
                bullets.push(b);
            }
        }
        return { ...exp, bullets };
    });
    if (Array.isArray(out.selected_projects)) {
        out.selected_projects = out.selected_projects.map((p) => ({
            ...p,
            impact: fix(p.impact)
        }));
    }
    return out;
}

const WEAK_ALYGEN_FILLER_BULLET_RE =
    /\b(resilient local-first|robust automated testing|automated testing suites|local-first application architectures|vitest and pytest ci)\b/i;

function isAlygenFreelanceEntry(company) {
    return /alygen/i.test(company || '') && /freelance|b2b practice/i.test(company || '');
}

function masterLongTermClientBullet(sourceExperience) {
    for (const exp of sourceExperience || []) {
        if (!isAlygenFreelanceEntry(exp.company)) continue;
        const hit = (exp.bullets || []).find((b) => /long-term (?:e-commerce|client)/i.test(b));
        if (hit) return polishBulletEnding(scrubRetiredPortfolioUrls(guardEnglishField(hit)));
    }
    return null;
}

/** Keep the long-term client line and drop generic stack filler on the ALYGEN freelance entry. */
function ensureFreelanceAlygenBulletsOnCv(tailored, sourceExperience, jobText) {
    const clientBullet = masterLongTermClientBullet(sourceExperience);
    if (!clientBullet) return tailored;
    const out = { ...tailored };
    out.experience = (out.experience || []).map((exp) => {
        if (!isAlygenFreelanceEntry(exp.company)) return exp;
        const pool = (sourceExperience || [])
            .filter((e) => isAlygenFreelanceEntry(e.company))
            .flatMap((e) => e.bullets || []);
        // The master entry is curated to the cap; AI rewrites only drop facts (e.g. the €20k+ closed work).
        if (pool.length && pool.length <= OTHER_ROLE_BULLET_CAP) {
            const curated = pool
                .map((b) => polishBulletEnding(scrubRetiredPortfolioUrls(guardEnglishField(b))))
                .filter(Boolean);
            return { ...exp, bullets: curated };
        }
        let bullets = (exp.bullets || [])
            .map((b) => polishBulletEnding(scrubRetiredPortfolioUrls(guardEnglishField(b))))
            .filter((b) => b && !WEAK_ALYGEN_FILLER_BULLET_RE.test(b));
        if (!bullets.some((b) => /long-term (?:e-commerce|client)/i.test(b))) {
            bullets.push(clientBullet);
        }
        const ranked = rankBulletsForJob([...new Set([...pool, ...bullets])], jobText, 8);
        const kept = [];
        const themes = new Set();
        for (const bullet of ranked) {
            if (kept.some((x) => areBulletsNearDuplicate(x, bullet))) continue;
            const theme = primaryBulletTheme(bullet) || 'misc';
            if (theme !== 'misc' && themes.has(theme)) continue;
            if (theme !== 'misc') themes.add(theme);
            kept.push(bullet);
            if (kept.length >= OTHER_ROLE_BULLET_CAP) break;
        }
        if (!kept.some((b) => /long-term (?:e-commerce|client)/i.test(b))) {
            kept.splice(Math.max(0, kept.length - 1), 1, clientBullet);
        }
        return { ...exp, bullets: kept.slice(0, OTHER_ROLE_BULLET_CAP) };
    });
    return out;
}

function dedupeNearDuplicateExperienceBullets(bullets) {
    const kept = [];
    for (const bullet of bullets || []) {
        if (!bullet) continue;
        if (kept.some((existing) => areBulletsNearDuplicate(existing, bullet))) continue;
        kept.push(bullet);
    }
    return kept;
}

function finalizeTailoredExperience(tailored, sourceExperience, jobText) {
    const out = { ...tailored };
    out.experience = (out.experience || []).map((exp) => {
        const isHab = isHabitarmosCompany(exp.company);
        const cap = isHab ? HABITARMOS_BULLET_CAP : OTHER_ROLE_BULLET_CAP;
        let bullets = dedupeNearDuplicateExperienceBullets(exp.bullets || []);
        bullets = dedupeExperienceByTheme(bullets, jobText, cap);
        return { ...exp, bullets };
    });
    return ensureFreelanceAlygenBulletsOnCv(out, sourceExperience, jobText);
}

function upgradeWeakAiBulletWithMaster(bullet, sourcePool, jobText) {
    const cleaned = polishBulletEnding(scrubRetiredPortfolioUrls(guardEnglishField(bullet)));
    if (!cleaned || !Array.isArray(sourcePool) || !sourcePool.length) return cleaned;
    const themes = bulletThemeIds(cleaned);
    if (themes.length !== 1) return cleaned;
    const theme = themes[0];
    if (theme === 'phc' && isShallowPhcReplicaBullet(cleaned)) {
        const richMaster = sourcePool
            .map((s) => polishBulletEnding(scrubRetiredPortfolioUrls(guardEnglishField(s))))
            .find(isRichPhcSemanticBullet);
        if (richMaster) return richMaster;
    }
    const masterCandidates = sourcePool
        .map((s) => polishBulletEnding(scrubRetiredPortfolioUrls(guardEnglishField(s))))
        .filter((s) => {
            const st = bulletThemeIds(s);
            return st.length === 1 && st[0] === theme;
        });
    if (!masterCandidates.length) return cleaned;
    const bestMaster = masterCandidates.sort(
        (a, b) => bulletJobImpactScore(b, jobText) - bulletJobImpactScore(a, jobText)
    )[0];
    const aiMetricScore = bulletImpactSignalScore(cleaned);
    const masterMetricScore = bulletImpactSignalScore(bestMaster);
    const aiJd = jdOverlapScore(cleaned, jobText);
    const masterJd = jdOverlapScore(bestMaster, jobText);
    if (aiMetricScore < masterMetricScore && aiJd <= masterJd + 3) {
        return bestMaster;
    }
    if (cleaned.length < 95 && bestMaster.length >= 130 && aiJd <= masterJd) {
        return bestMaster;
    }
    return cleaned;
}

/** extraCorpusFor(company) adds company-scoped evidence (e.g. operational metrics) that may back numeric claims. */
function groundExperienceBullets(experience, fullExperience, projects, jobText, extraCorpusFor = null) {
    return (experience || []).map((exp) => {
        const isHab = isHabitarmosCompany(exp.company);
        const targetCount = isHab ? HABITARMOS_BULLET_CAP : OTHER_ROLE_BULLET_CAP;
        const minCount = isHab ? 4 : 2;
        const sources = (fullExperience || []).filter((e) => companiesMatch(e.company, exp.company));
        const sourcePool = sources.flatMap((e) => e.bullets || []);
        const extra = typeof extraCorpusFor === 'function' ? String(extraCorpusFor(exp.company) || '') : '';
        const corpus = `${buildCompanyEvidenceCorpus(sources, projects, experienceCompanyKey(exp.company))} ${extra.toLowerCase()}`;
        const grounded = [];

        const pushUnique = (line) => {
            const cleaned = upgradeWeakAiBulletWithMaster(line, sourcePool, jobText);
            if (!cleaned) return false;
            if (grounded.some((existing) => areBulletsNearDuplicate(existing, cleaned))) return false;
            grounded.push(cleaned);
            return true;
        };

        for (const b of exp.bullets || []) {
            const cleaned = guardEnglishField(b);
            if (!cleaned) continue;
            if (bulletHasFactualOverlap(cleaned, corpus) && !bulletHasForeignMetrics(cleaned, corpus)) {
                pushUnique(cleaned);
            } else {
                const replacement = pickBestSourceBullet(sources, jobText, cleaned);
                if (replacement) pushUnique(replacement);
            }
        }

        if (isHab || grounded.length < minCount) {
            const ranked = collectFactualBulletsForCompany(sources, projects, exp.company, jobText, 16);
            for (const line of ranked) {
                if (grounded.length >= targetCount + 4) break;
                pushUnique(line);
            }
        }

        const defused = defuseCompoundExperienceBullets(grounded, sourcePool, jobText);
        return {
            ...exp,
            bullets: dedupeExperienceByTheme(defused, jobText, targetCount).slice(0, targetCount)
        };
    });
}

function consolidateHabitarmosInExperience(tailoredExperience, fullExperience, projects, jobText, maxSlots = 3) {
    const habitarmosRoles = sortHabitarmosRolesByRecency(
        (fullExperience || []).filter((e) => isHabitarmosCompany(e.company))
    );
    if (habitarmosRoles.length < 2) return tailoredExperience;

    const newest = habitarmosRoles[0];
    const oldest = habitarmosRoles[habitarmosRoles.length - 1];
    const roleTimeline = sortRoleTimelineDescending(
        habitarmosRoles.map((e) => ({
            role: e.role,
            period: normalizeAtsPeriod(e.period)
        }))
    );
    const spanPeriod = `${periodStart(oldest.period)} - Present`;

    const aiHabBullets = (tailoredExperience || [])
        .filter((e) => isHabitarmosCompany(e.company))
        .flatMap((e) => e.bullets || []);
    const habSourcePool = habitarmosRoles.flatMap((e) => e.bullets || []);

    const corpus = buildCompanyEvidenceCorpus(habitarmosRoles, projects, experienceCompanyKey(newest.company));
    const mergedBullets = [];
    const pushUnique = (line) => {
        const cleaned = upgradeWeakAiBulletWithMaster(line, habSourcePool, jobText);
        if (!cleaned) return;
        if (mergedBullets.some((existing) => areBulletsNearDuplicate(existing, cleaned))) return;
        mergedBullets.push(cleaned);
    };

    for (const b of aiHabBullets) {
        if (bulletHasFactualOverlap(b, corpus)) {
            pushUnique(b);
        }
    }

    const poolBullets = collectFactualBulletsForCompany(
        habitarmosRoles,
        projects,
        newest.company,
        jobText
    );
    for (const b of poolBullets) {
        if (mergedBullets.length >= 12) break;
        pushUnique(b);
    }

    const consolidated = {
        company: newest.company,
        role: newest.role,
        period: spanPeriod,
        role_timeline: roleTimeline,
        bullets: dedupeExperienceByTheme(
            defuseCompoundExperienceBullets(
                mergedBullets,
                habitarmosRoles.flatMap((e) => e.bullets || []),
                jobText
            ),
            jobText,
            HABITARMOS_BULLET_CAP
        )
    };

    const others = (tailoredExperience || []).filter((e) => !isHabitarmosCompany(e.company));
    for (const sourceOther of fullExperience || []) {
        if (others.length >= maxSlots - 1) break;
        if (isHabitarmosCompany(sourceOther.company)) continue;
        if (others.some((o) => companiesMatch(o.company, sourceOther.company))) continue;
        others.push({
            company: sourceOther.company,
            role: sourceOther.role,
            period: normalizeAtsPeriod(sourceOther.period),
            bullets: rankBulletsForJob(sourceOther.bullets || [], jobText, 3)
        });
    }

    return [consolidated, ...others].slice(0, maxSlots);
}

function buildAllowedTechTerms(combinedProfile) {
    const terms = new Set();
    (combinedProfile.hard_skills || []).forEach((s) => {
        const low = String(s).toLowerCase().trim();
        if (low) terms.add(low);
    });
    (combinedProfile.projects || []).forEach((p) => {
        flattenProjectTech(p).forEach((t) => terms.add(String(t).toLowerCase()));
        (p.edges_skills || []).forEach((t) => terms.add(String(t).toLowerCase()));
    });
    (combinedProfile.soft_skills || []).forEach((s) => terms.add(String(s).toLowerCase()));
    if (terms.has('google cloud platform (gcp)')) terms.add('gcp');
    if (terms.has('google cloud platform (gcp)')) terms.add('google cloud');
    return terms;
}

function termIsAllowed(key, allowedTerms) {
    if (allowedTerms.has(key)) return true;
    for (const t of allowedTerms) {
        if (t.includes(key) || key.includes(t)) return true;
    }
    return false;
}

function stripUnauthorizedClaimsFromText(text, allowedTerms) {
    if (!text || typeof text !== 'string') return text;
    let out = text;
    for (const { re, key } of COMMON_HALLUCINATED_TOOLS) {
        if (!termIsAllowed(key, allowedTerms)) {
            out = out.replace(re, '');
        }
    }
    return out.replace(/\s+/g, ' ').replace(/\s+,/g, ',').trim();
}

function stripUnauthorizedClaimsFromCv(tailored, combinedProfile) {
    const allowed = buildAllowedTechTerms(combinedProfile);
    const out = { ...tailored };
    out.summary = stripUnauthorizedClaimsFromText(out.summary, allowed);
    out.target_headline = stripUnauthorizedClaimsFromText(out.target_headline, allowed);
    out.hard_skills = (out.hard_skills || []).filter((skill) => {
        const low = String(skill).toLowerCase();
        for (const { key } of COMMON_HALLUCINATED_TOOLS) {
            if (low.includes(key) && !termIsAllowed(key, allowed)) return false;
        }
        return true;
    });
    out.experience = (out.experience || []).map((exp) => ({
        ...exp,
        bullets: (exp.bullets || []).map((b) => stripUnauthorizedClaimsFromText(b, allowed)).filter(Boolean)
    }));
    out.selected_projects = (out.selected_projects || []).map((p) => ({
        ...p,
        name: stripUnauthorizedClaimsFromText(p.name, allowed),
        impact: stripUnauthorizedClaimsFromText(p.impact, allowed)
    })).filter((p) => p.name && p.impact);
    if (Array.isArray(out.keywords_used)) {
        out.keywords_used = out.keywords_used.filter((kw) => {
            const cleaned = stripUnauthorizedClaimsFromText(String(kw), allowed);
            return cleaned && cleaned.length >= 2;
        });
    }
    if (out.core_competencies && typeof out.core_competencies === 'object') {
        for (const key of Object.keys(out.core_competencies)) {
            if (Array.isArray(out.core_competencies[key])) {
                out.core_competencies[key] = out.core_competencies[key]
                    .map((s) => stripUnauthorizedClaimsFromText(s, allowed))
                    .filter(Boolean);
            }
        }
    }
    return out;
}

function alignExperienceWithSource(aiExperience, sourceExperience) {
    const sources = Array.isArray(sourceExperience) ? sourceExperience : [];
    const used = new Set();
    return (aiExperience || []).map((exp) => {
        const ck = experienceCompanyKey(exp.company);
        const roleWords = (exp.role || '').toLowerCase().split(/\s+/).filter((w) => w.length > 3);
        let bestIdx = -1;
        let bestScore = 0;
        sources.forEach((s, idx) => {
            if (used.has(idx)) return;
            const sk = experienceCompanyKey(s.company);
            if (!sk || !ck) return;
            if (sk !== ck && !sk.includes(ck) && !ck.includes(sk)) return;
            const sr = (s.role || '').toLowerCase();
            let score = 1;
            roleWords.forEach((w) => {
                if (sr.includes(w)) score += 2;
            });
            if (score > bestScore) {
                bestScore = score;
                bestIdx = idx;
            }
        });
        const period = normalizeAtsPeriod(exp.period);
        if (bestIdx >= 0) {
            used.add(bestIdx);
            const match = sources[bestIdx];
            return {
                ...exp,
                company: match.company,
                role: match.role,
                period: normalizeAtsPeriod(match.period),
                bullets: (exp.bullets || []).slice(0, 6)
            };
        }
        return { ...exp, period, bullets: (exp.bullets || []).slice(0, 6) };
    });
}

function normalizeAtsEducationLine(entry) {
    if (typeof entry === 'string') return sanitizeAtsText(entry);
    if (!entry || typeof entry !== 'object') return '';
    const degree = entry.degree || entry.title || '';
    const institution = entry.institution || entry.school || '';
    const details = entry.details || entry.period || entry.year || '';
    const line = [degree, institution].filter(Boolean).join(', ');
    const detailText = String(details || '')
        .replace(/(\d{4})\s*,\s*(\d{4})/g, '$1 - $2')
        .replace(/\s+to\s+/gi, ' - ');
    return sanitizeAtsText(detailText ? `${line} (${detailText})` : line);
}

function normalizeAtsCertLine(entry) {
    if (typeof entry === 'string') return sanitizeAtsText(entry);
    if (!entry || typeof entry !== 'object') return '';
    const name = entry.name || entry.title || entry.certification || '';
    const issuer = entry.issuer || entry.organization || '';
    const year = entry.year || entry.date || '';
    return sanitizeAtsText([name, issuer, year].filter(Boolean).join(', '));
}

const PT_LEAK_PATTERN = /\b(não|nao|como|para|gestão|gestao|empresa|vaga|oportunidade|experiência|experiencia|desenvolvimento|automação|automacao|sistemas|utilizador|equipa|comercial|obra|distribuidor|formação|formacao|certificação|certificacao)\b/i;

function looksLikePortuguese(text) {
    if (!text || typeof text !== 'string') return false;
    return PT_LEAK_PATTERN.test(text);
}

function guardEnglishField(text) {
    const cleaned = sanitizeAtsText(text);
    if (!cleaned) return '';
    if (looksLikePortuguese(cleaned)) return '';
    return cleaned;
}

function tokenizeForJdMatch(text) {
    return (text || '')
        .toLowerCase()
        .replace(/[^a-z0-9+#./\s-]/g, ' ')
        .split(/\s+/)
        .filter((t) => t.length > 2);
}

const ATS_DOMAIN_CLUSTERS = [
    {
        jobTerms: ['llm', 'agent', 'agentic', 'langgraph', 'crewai', 'rag', 'vector', 'pgvector', 'qdrant', 'embedding', 'generative', 'genai', 'mcp', 'prompt', 'openai', 'gemini', 'groq', 'vertex'],
        projectTerms: ['langgraph', 'crewai', 'mcp', 'qdrant', 'pgvector', 'docling', 'colpali', 'vertex', 'agent', 'rag', 'semantic']
    },
    {
        jobTerms: ['data', 'etl', 'elt', 'warehouse', 'dbt', 'sql', 'postgres', 'postgresql', 'pipeline', 'erp', 'crm', 'sync', 'replica', 'analytics', 'bi', 'looker', 'metabase', 'schema', 'dashboard'],
        projectTerms: ['phc', 'dbt', 'elt', 'replica', 'sql server', 'postgresql', 'jsonb', 'bigin', 'twenty', 'looker', 'metabase', 'habitarmos_mart', 'reconciliation', 'watermark']
    },
    {
        jobTerms: ['n8n', 'make.com', 'make', 'zapier', 'integromat', 'workflow', 'automation', 'webhook', 'low-code', 'ipaas'],
        projectTerms: ['n8n', 'make.com', 'zoho flow', 'workflow', 'control tower', '22.5k']
    },
    {
        jobTerms: ['react', 'next', 'nextjs', 'typescript', 'frontend', 'fullstack', 'full-stack', 'pwa', 'node', 'express', 'fastapi', 'api', 'graphql', 'ui', 'ux', 'tailwind', 'web'],
        projectTerms: ['next.js', 'react', 'typescript', 'fastapi', 'pwa', 'dexie', 'graphql', 'tailwind', 'node.js', 'express', 'vite']
    },
    {
        jobTerms: ['devops', 'sre', 'observability', 'prometheus', 'grafana', 'loki', 'docker', 'linux', 'cloud', 'monitoring', 'alerting', 'telemetry', 'opentelemetry', 'ci/cd', 'infra'],
        projectTerms: ['prometheus', 'promql', 'grafana', 'loki', 'logql', 'alertmanager', 'cadvisor', 'docker compose', 'hetzner', 'opentelemetry', 'risk_score']
    },
    {
        jobTerms: ['discord', 'community', 'bot', 'oauth', 'gamification', 'real-time', 'realtime', 'websocket', 'social'],
        projectTerms: ['lfgbot', 'lfg', 'discord', 'valorant', 'gamification', 'leaderboard', 'oauth2 discord']
    },
    {
        jobTerms: ['lead', 'principal', 'staff', 'architect', 'transformation', 'director', 'head', 'manager', 'finops', 'roi', 'roadmap', 'stakeholder', 'scrum', 'agile', 'pmo', 'strategy', 'operations'],
        projectTerms: ['innovation hub', 'roi', 'finops', 'control tower', 'owner', 'coaching', 'portfolio', 'turnaround', 'cockpit']
    }
];

function jdOverlapScore(blob, jobText) {
    const jobTokens = tokenizeForJdMatch(jobText);
    if (!jobTokens.length) return 0;
    const blobStr = typeof blob === 'string' ? blob : JSON.stringify(blob);
    const blobLower = blobStr.toLowerCase();
    const jobLower = (jobText || '').toLowerCase();
    const blobTokens = tokenizeForJdMatch(blobStr);
    const uniqueMatchedJobTokens = new Set();
    let totalHits = 0;
    for (const t of blobTokens) {
        for (const jt of jobTokens) {
            if (jt === t || (t.length >= 4 && jt.length >= 4 && (jt.includes(t) || t.includes(jt)))) {
                uniqueMatchedJobTokens.add(jt);
                totalHits++;
                break;
            }
        }
    }
    let domainBonus = 0;
    for (const cluster of ATS_DOMAIN_CLUSTERS) {
        const jobHits = cluster.jobTerms.filter((t) => jobLower.includes(t)).length;
        if (!jobHits) continue;
        const projHits = cluster.projectTerms.filter((t) => blobLower.includes(t)).length;
        if (projHits > 0) domainBonus += Math.min(18, jobHits * 2 + projHits * 2);
    }
    return uniqueMatchedJobTokens.size * 3 + Math.min(20, totalHits) + domainBonus;
}

function flattenProjectTech(project) {
    const out = [];
    if (Array.isArray(project.technologies)) out.push(...project.technologies);
    if (Array.isArray(project.tech_stack)) out.push(...project.tech_stack);
    if (project.tech_stack && typeof project.tech_stack === 'object' && !Array.isArray(project.tech_stack)) {
        Object.values(project.tech_stack).forEach((v) => {
            if (Array.isArray(v)) out.push(...v);
            else if (typeof v === 'string') out.push(v);
        });
    }
    if (Array.isArray(project.edges_skills)) out.push(...project.edges_skills);
    const unique = [];
    const seen = new Set();
    for (const item of out) {
        const s = String(item).trim();
        if (!s) continue;
        const key = s.toLowerCase();
        if (!seen.has(key)) {
            seen.add(key);
            unique.push(s);
        }
    }
    return unique.slice(0, 24);
}

function mapProjectForAtsSource(p) {
    return {
        id: p.id || '',
        title: p.title || p.name,
        company: p.company,
        period: p.period || '',
        link: p.link || '',
        repository: p.repository || '',
        context: sanitizeAtsText((p.context || p.description || '').substring(0, 520)),
        modules: Array.isArray(p.modules) ? p.modules.slice(0, 6).map(sanitizeAtsText) : [],
        bullets: (p.bullets || p.implementation_highlights || []).slice(0, 6).map(sanitizeAtsText),
        outcomes: (p.edges_outcomes || p.outcomes || []).slice(0, 6).map(sanitizeAtsText),
        tech: flattenProjectTech(p),
        edges_skills: (p.edges_skills || []).slice(0, 12).map(sanitizeAtsText)
    };
}

function rankCertificationsForJob(certifications, jobText, limit = 8) {
    const list = (certifications || []).map(normalizeAtsCertLine).filter(Boolean);
    return list
        .map((c, idx) => ({ line: c, score: jdOverlapScore(c, jobText) * 10 - idx }))
        .sort((a, b) => b.score - a.score)
        .slice(0, limit)
        .map((x) => x.line);
}

function rankSkillsForJob(skills, jobText, limit = 24) {
    const unique = [];
    const seen = new Set();
    for (const s of skills || []) {
        const clean = sanitizeAtsText(s);
        if (!clean) continue;
        const low = clean.toLowerCase();
        if (seen.has(low)) continue;
        seen.add(low);
        unique.push(clean);
    }
    return unique
        .map((s, idx) => ({ skill: s, score: jdOverlapScore(s, jobText) * 15 - idx }))
        .sort((a, b) => b.score - a.score)
        .slice(0, limit)
        .map((x) => x.skill);
}

function buildAtsVectorSearchQuery(jobTitle = '', jobDescription = '') {
    const title = sanitizeAtsText(jobTitle);
    const desc = sanitizeAtsText(jobDescription).slice(0, 4200);
    return [title, desc].filter(Boolean).join('\n\n');
}

function dedupeMemoryFragments(fragments) {
    const out = [];
    const seen = new Set();
    for (const m of fragments || []) {
        const text = sanitizeAtsText(m.text || '');
        if (text.length < 24) continue;
        const key = text.toLowerCase().replace(/\s+/g, ' ').slice(0, 160);
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ ...m, text });
    }
    return out.sort((a, b) => (b.similarity || 0) - (a.similarity || 0));
}

async function fetchAtsMemoryFragments(jobTitle, jobDescription, digest = null) {
    const portfolioArchiveService = require('../services/portfolio_archive_service');
    const memoryOpts = { excludeSourcePrefixes: [portfolioArchiveService.VECTOR_SOURCE] };
    const primaryQuery = buildAtsVectorSearchQuery(jobTitle, jobDescription);
    const batches = [];
    try {
        batches.push(await vectorEngine.searchCandidateMemory(primaryQuery, 18, memoryOpts));
    } catch (err) {
        console.warn('[ATS TAILOR] Primary memory search failed:', err.message);
    }
    const projectTitles = (digest?.projects || [])
        .slice(0, 4)
        .map((p) => p.title || p.name)
        .filter(Boolean);
    if (projectTitles.length) {
        const secondaryQuery = `${jobTitle || ''} ${projectTitles.join(' ')}`.trim();
        try {
            batches.push(await vectorEngine.searchCandidateMemory(secondaryQuery, 10, memoryOpts));
        } catch (err) {
            console.warn('[ATS TAILOR] Secondary memory search failed:', err.message);
        }
    }
    let merged = dedupeMemoryFragments(batches.flat());
    try {
        const arch = await portfolioArchiveService.searchForJob(jobTitle, jobDescription, 5);
        if (arch.enabled && arch.hits?.length) {
            merged = dedupeMemoryFragments([...merged, ...arch.hits]);
        }
    } catch (err) {
        console.warn('[ATS TAILOR] Portfolio archive search skipped:', err.message);
    }
    return merged.slice(0, 14);
}

function buildMemoryEvidenceForAts(memoryFragments, limit = 10) {
    return dedupeMemoryFragments(memoryFragments)
        .slice(0, limit)
        .map((m, i) => {
            const snippet = guardEnglishField(m.text || '').slice(0, 680);
            const src = sanitizeAtsText(m.source || 'candidate_memory');
            const sim = typeof m.similarity === 'number' ? Math.round(m.similarity * 100) : null;
            return sim != null
                ? `[${i + 1}] (${src}, ~${sim}% match) ${snippet}`
                : `[${i + 1}] (${src}) ${snippet}`;
        })
        .filter(Boolean);
}

function formatMemoryBlockForTailorPrompt(memoryFragments, maxItems = 10, maxCharsPerItem = 720) {
    const items = dedupeMemoryFragments(memoryFragments).slice(0, maxItems);
    if (!items.length) {
        return '(No additional memory fragments found; using CV and identity only.)';
    }
    return items
        .map((m, i) => {
            const src = sanitizeAtsText(m.source || 'candidate_memory');
            const sim =
                typeof m.similarity === 'number'
                    ? `, relevance ~${Math.min(99, Math.max(0, Math.round(m.similarity * 100)))}%`
                    : '';
            return `[${i + 1}] (${src}${sim}): ${guardEnglishField(m.text || '').substring(0, maxCharsPerItem)}`;
        })
        .join('\n\n');
}

function buildAtsSourcePayload(combinedProfile, neuralIdentity, masterProfile, jobContext = {}) {
    const jdText = `${jobContext.jobTitle || ''} ${jobContext.jobDescription || ''}`;
    const priorityBoost = { flagship: 15, high: 10, portfolio: 4 };

    const rankedProjects = (combinedProfile.projects || [])
        .filter((p) => p && p.portfolio_priority !== 'low')
        .filter((p) => !isNonProductionCaseStudy(p) || jobExplicitlyNamesWork(jdText, p))
        .sort((a, b) => {
            const scoreA = jdOverlapScore(a, jdText) + (priorityBoost[a.portfolio_priority] || 0);
            const scoreB = jdOverlapScore(b, jdText) + (priorityBoost[b.portfolio_priority] || 0);
            return scoreB - scoreA;
        })
        .slice(0, 8)
        .map(mapProjectForAtsSource);

    const rankedExperience = (combinedProfile.experience || [])
        .sort((a, b) => {
            const blobA = `${a.role} ${a.company} ${(a.bullets || []).join(' ')}`;
            const blobB = `${b.role} ${b.company} ${(b.bullets || []).join(' ')}`;
            return jdOverlapScore(blobB, jdText) - jdOverlapScore(blobA, jdText);
        })
        .slice(0, 5)
        .map((exp) => ({
            company: exp.company,
            role: exp.role,
            period: exp.period,
            location: exp.location,
            bullets: rankBulletsForJob(exp.bullets || [], jdText, 7).map(sanitizeAtsText)
        }));

    const operational_metrics = sanitizeOperationalMetricsForAts(
        masterProfile?.operational_metrics ||
            neuralIdentity.operational_metrics ||
            null
    );
    const dev_tooling = masterProfile?.dev_tooling || null;

    let tailor_anchors = buildAtsTailorAnchors(
        operational_metrics,
        rankedProjects,
        neuralIdentity.roi_metrics || null
    );
    const supplementary_mentions = buildSupplementaryMentionsForJob(
        masterProfile?.supplementary_profile,
        jdText,
        3
    );
    supplementary_mentions.forEach((m) => {
        tailor_anchors.push(`Supplementary (not employment): ${m.organization} (${m.period}) — ${m.summary_en}`);
    });
    tailor_anchors = tailor_anchors.filter(Boolean).slice(0, 14);
    const memory_evidence = buildMemoryEvidenceForAts(jobContext.memoryFragments || [], 10);

    return {
        personal_info: combinedProfile.personal_info,
        summary: sanitizeAtsText((combinedProfile.summary || '').substring(0, 900)),
        experience: rankedExperience,
        hard_skills: rankSkillsForJob(combinedProfile.hard_skills || [], jdText, 48),
        soft_skills: combinedProfile.soft_skills,
        education: combinedProfile.education,
        certifications: rankCertificationsForJob(combinedProfile.certifications || [], jdText, 10),
        languages: combinedProfile.languages || [],
        projects: rankedProjects,
        operational_metrics,
        dev_tooling,
        roi_metrics: neuralIdentity.roi_metrics || null,
        tech_philosophy: neuralIdentity.techPhilosophy || null,
        tailor_anchors,
        supplementary_mentions,
        memory_evidence
    };
}

/** Keep Groq on-demand TPM within safe bounds while sending rich project & role evidence. */
function stringifyAtsSourceForTailorPrompt(atsSource, maxChars = 11500) {
    const compact = {
        personal_info: atsSource.personal_info,
        summary: atsSource.summary,
        experience: (atsSource.experience || []).map((e) => ({
            company: e.company,
            role: e.role,
            period: e.period,
            bullets: (e.bullets || []).slice(0, 6)
        })),
        hard_skills: (atsSource.hard_skills || []).slice(0, 32),
        education: atsSource.education,
        certifications: (atsSource.certifications || []).slice(0, 8),
        languages: atsSource.languages || [],
        projects: (atsSource.projects || []).slice(0, 6).map((p) => ({
            title: p.title,
            company: p.company,
            period: p.period,
            link: p.link || p.repository || '',
            context: (p.context || '').substring(0, 340),
            outcomes: (p.outcomes || []).slice(0, 4),
            bullets: (p.bullets || []).slice(0, 3),
            tech: (p.tech || []).slice(0, 10)
        })),
        operational_metrics: atsSource.operational_metrics,
        tailor_anchors: atsSource.tailor_anchors,
        supplementary_mentions: (atsSource.supplementary_mentions || []).slice(0, 3),
        memory_evidence: (atsSource.memory_evidence || []).slice(0, 8)
    };
    let json = JSON.stringify(compact);
    if (json.length > maxChars) {
        compact.projects = (compact.projects || []).slice(0, 5);
        compact.hard_skills = (compact.hard_skills || []).slice(0, 24);
        json = JSON.stringify(compact);
    }
    if (json.length > maxChars) return json.substring(0, maxChars);
    return json;
}

const RETIRED_PORTFOLIO_HOST_RE = /alyekseyenko\.ovh/i;
const GITHUB_PORTFOLIO_URL = 'https://github.com/alyekseyenko';
const DEFAULT_PUBLIC_PROFILE_URL = 'https://www.linkedin.com/in/vadym-alyekseyenko-0113b11b0/';

function scrubRetiredPortfolioUrls(text) {
    if (!text || typeof text !== 'string') return text;
    let t = text;
    t = t.replace(/https?:\/\/(?:www\.)?alyekseyenko\.ovh[^\s,;)]*/gi, GITHUB_PORTFOLIO_URL);
    t = t.replace(/alyekseyenko\.ovh[^\s,;)]*/gi, 'github.com/alyekseyenko');
    t = t.replace(/\(portfolio:\s*alyekseyenko\.ovh\)/gi, '(production at HABITARMOS)');
    t = t.replace(/published on alyekseyenko\.ovh[^:]*:/gi, 'Portfolio case study:');
    t = t.replace(/\bon my site\b/gi, 'in open-source portfolio');
    return t.replace(/\s+/g, ' ').trim();
}

function normalizePublicWebsite(url) {
    const u = String(url || '').trim();
    if (!u || RETIRED_PORTFOLIO_HOST_RE.test(u)) return DEFAULT_PUBLIC_PROFILE_URL;
    return u;
}

const GENERIC_WRONG_HEADLINE_RE =
    /^(principal\s+engineer|principal\s+ai\s+engineer|lead\s+product\s+engineer|principal\s+product\s+engineer)\b/i;

function applyCanonicalCandidateTitle(tailored, combinedProfile) {
    const canonical =
        sanitizeAtsText(combinedProfile?.personal_info?.title || '').trim() ||
        sanitizeAtsText(combinedProfile?.experience?.[0]?.role || '').trim();
    if (!canonical) return tailored;

    const out = { ...tailored };
    out.personal_info = { ...(out.personal_info || {}), title: canonical };

    let headline = sanitizeAtsText(out.target_headline || '').trim();
    const headlineLooksGeneric =
        !headline ||
        GENERIC_WRONG_HEADLINE_RE.test(headline) ||
        (/^principal\b/i.test(headline) && !/digital transformation/i.test(headline));

    if (headlineLooksGeneric) {
        headline = canonical;
    }

    out.target_headline = headline;

    if (out.summary) {
        out.summary = out.summary
            .replace(/^Principal engineer\b/i, 'Digital transformation lead')
            .replace(/^Principal Engineer\b/, 'Digital transformation lead');
    }

    if (Array.isArray(out.experience)) {
        const sourceRoles = new Map(
            (combinedProfile.experience || []).map((e) => [
                sanitizeAtsText(e.company || '').toLowerCase(),
                sanitizeAtsText(e.role || '')
            ])
        );
        out.experience = out.experience.map((exp) => {
            const key = sanitizeAtsText(exp.company || '').toLowerCase();
            const sourceRole = sourceRoles.get(key);
            if (!sourceRole) return exp;
            const role = sanitizeAtsText(exp.role || '');
            if (GENERIC_WRONG_HEADLINE_RE.test(role) || /^principal engineer$/i.test(role)) {
                return { ...exp, role: sourceRole };
            }
            return exp;
        });
    }

    return out;
}

const HABITARMOS_REVENUE_FACT =
    'Contributed to owner-partner digital programs (CRM, automation, field systems) while HabitArmos PHC commercial volume grew ~2x nominal (~+60% in real terms) vs the first year after joining (internal figures; growth not profit).';

/** @deprecated Use HABITARMOS_REVENUE_FACT — kept for test/import compatibility */
const HABITARMOS_PROFIT_FACT = HABITARMOS_REVENUE_FACT;

function textHasHabitarmosRevenueFact(text) {
    const value = String(text || '');
    if (/~2x\s*nominal|commercial volume.*growth not profit/i.test(value)) return true;
    return (
        /\b(3\.8|4\.4|8\.7)\b/.test(value) &&
        /revenue|PHC/i.test(value) &&
        (/EUR|not audited|VAT/i.test(value) || /doubl|2x/i.test(value))
    );
}

function textHasProfitFact(text) {
    return textHasHabitarmosRevenueFact(text);
}

function ensureHabitarmosProfitFact(tailored) {
    const out = { ...tailored };
    const summary = polishBulletEnding(String(out.summary || '').trim());
    const summaryHasGrowth = textHasHabitarmosRevenueFact(summary);
    out.summary = summary;
    if (Array.isArray(out.experience)) {
        const habBullets = out.experience
            .filter((exp) => /habitarmos|estoresrainha/i.test(exp.company || ''))
            .flatMap((exp) => exp.bullets || []);
        const growthAlreadyInCv =
            summaryHasGrowth || habBullets.some(textHasHabitarmosRevenueFact);
        out.experience = out.experience.map((exp) => {
            if (!/habitarmos|estoresrainha/i.test(exp.company || '')) return exp;
            const bullets = Array.isArray(exp.bullets) ? exp.bullets : [];
            if (growthAlreadyInCv || bullets.some(textHasHabitarmosRevenueFact)) return exp;
            return { ...exp, bullets: [HABITARMOS_REVENUE_FACT, ...bullets].slice(0, HABITARMOS_BULLET_CAP) };
        });
    }
    return out;
}

const JOB_NEEDS_WORDPRESS_RE = /\bwordpress\b|\bwoocommerce\b|\bwoo\s*commerce\b/i;

function reframeWordPressInAtsText(text, jobText = '') {
    if (!text || typeof text !== 'string') return text;
    if (JOB_NEEDS_WORDPRESS_RE.test(jobText || '')) return text;
    let out = text;
    out = out.replace(/\bWordPress\s*\/\s*WooCommerce\b/gi, 'custom PHP plugins and e-commerce integrations');
    out = out.replace(/\bWordPress\s*\+\s*custom\s+plugins\b/gi, 'CMS with custom PHP plugins');
    out = out.replace(/\bWordPress\s+plugin\s+development\b/gi, 'custom PHP plugins and CMS extensions');
    out = out.replace(/\bWordPress\s+properties\b/gi, 'CMS-backed corporate web properties');
    out = out.replace(/\bWordPress\s+sites\b/gi, 'CMS-backed corporate sites');
    out = out.replace(/\(\s*WordPress\s*\)/gi, '(CMS, custom PHP)');
    out = out.replace(/\bWordPress\s*\/\s*WooCommerce\b/gi, 'custom PHP and e-commerce stack');
    out = out.replace(/\bWooCommerce\b/gi, 'custom e-commerce integrations');
    out = out.replace(/\bWordPress\b/gi, 'CMS-backed web (custom PHP)');
    return out.replace(/\s+/g, ' ').replace(/\s+,/g, ',').trim();
}

function optimizeWordPressSkillsForAts(skills, jobText = '') {
    const list = (skills || []).map(sanitizeAtsText).filter(Boolean);
    if (JOB_NEEDS_WORDPRESS_RE.test(jobText || '')) return list;
    const out = [];
    const seen = new Set();
    let droppedWpSkill = false;
    for (const skill of list) {
        const low = skill.toLowerCase();
        if (low === 'wordpress' || low === 'wordpress plugin development') {
            droppedWpSkill = true;
            continue;
        }
        if (low === 'woocommerce' && !/\be-?commerce|shop|retail|storefront\b/i.test(jobText || '')) {
            droppedWpSkill = true;
            continue;
        }
        if (seen.has(low)) continue;
        seen.add(low);
        out.push(skill);
    }
    if (droppedWpSkill && !out.some((s) => /PHP custom plugins|cms extension/i.test(s))) {
        const phpIdx = out.findIndex((s) => /^php$/i.test(s.trim()));
        const line = 'PHP custom plugins & CMS extensions';
        if (phpIdx >= 0) out.splice(phpIdx + 1, 0, line);
        else out.push(line);
    }
    return out.slice(0, 24);
}

function applyWordPressAtsFraming(tailored, jobText = '') {
    if (JOB_NEEDS_WORDPRESS_RE.test(jobText || '')) return tailored;
    const out = { ...tailored };
    const reframe = (t) => polishBulletEnding(reframeWordPressInAtsText(t, jobText));
    out.summary = reframe(out.summary || '');
    out.target_headline = reframe(out.target_headline || '');
    out.fit_notes = reframe(out.fit_notes || '');
    out.hard_skills = optimizeWordPressSkillsForAts(out.hard_skills, jobText);
    out.keywords_used = (out.keywords_used || []).map((k) => reframeWordPressInAtsText(k, jobText)).filter(Boolean);
    out.experience = (out.experience || []).map((exp) => ({
        ...exp,
        bullets: (exp.bullets || []).map(reframe).filter(Boolean)
    }));
    if (Array.isArray(out.selected_projects)) {
        out.selected_projects = out.selected_projects.map((p) => ({
            ...p,
            name: reframeWordPressInAtsText(p.name || '', jobText),
            impact: reframe(p.impact || '')
        }));
    }
    if (out.core_competencies && typeof out.core_competencies === 'object') {
        for (const key of Object.keys(out.core_competencies)) {
            if (Array.isArray(out.core_competencies[key])) {
                out.core_competencies[key] = out.core_competencies[key].map(reframe).filter(Boolean);
            }
        }
    }
    return out;
}

function applyAtsSanitization(tailored) {
    const out = { ...tailored };
    if (out.personal_info && typeof out.personal_info === 'object') {
        out.personal_info = {
            ...out.personal_info,
            website: normalizePublicWebsite(out.personal_info.website)
        };
    }
    out.summary = scrubRetiredPortfolioUrls(guardEnglishField(out.summary || ''));
    out.target_headline = scrubRetiredPortfolioUrls(guardEnglishField(out.target_headline || ''));
    out.fit_notes = scrubRetiredPortfolioUrls(guardEnglishField(out.fit_notes || ''));
    out.hard_skills = (out.hard_skills || []).map(sanitizeAtsText).filter(Boolean);
    out.keywords_used = (out.keywords_used || []).map(sanitizeAtsText).filter(Boolean);
    out.experience = (out.experience || []).map((exp) => ({
        ...exp,
        company: sanitizeAtsText(exp.company || ''),
        role: sanitizeAtsText(exp.role || ''),
        period: normalizeAtsPeriod(exp.period || ''),
        role_timeline: Array.isArray(exp.role_timeline)
            ? sortRoleTimelineDescending(
                exp.role_timeline.map((rt) => ({
                    role: sanitizeAtsText(rt.role || ''),
                    period: normalizeAtsPeriod(rt.period || '')
                }))
            )
            : undefined,
        bullets: (exp.bullets || [])
            .map((b) => polishBulletEnding(scrubRetiredPortfolioUrls(guardEnglishField(b))))
            .filter(Boolean)
    }));
    out.education = (out.education || []).map(normalizeAtsEducationLine).filter(Boolean);
    out.certifications = (out.certifications || []).map(normalizeAtsCertLine).filter(Boolean);
    out.languages = (out.languages || []).map(sanitizeAtsText).filter(Boolean);
    if (out.core_competencies && typeof out.core_competencies === 'object') {
        for (const key of Object.keys(out.core_competencies)) {
            const list = out.core_competencies[key];
            if (Array.isArray(list)) {
                out.core_competencies[key] = list.map(guardEnglishField).filter(Boolean);
            }
        }
    }
    if (Array.isArray(out.selected_projects)) {
        out.selected_projects = out.selected_projects.map((p) => ({
            name: sanitizeAtsText(p.name || p.title || ''),
            impact: polishBulletEnding(
                scrubRetiredPortfolioUrls(guardEnglishField(p.impact || p.one_liner || ''))
            ),
            ...(Array.isArray(p.tech) && p.tech.length
                ? { tech: p.tech.map(sanitizeAtsText).filter(Boolean).slice(0, 8) }
                : {}),
            ...(p.link ? { link: sanitizeAtsText(p.link) } : {}),
            ...(p.period ? { period: normalizeAtsPeriod(p.period) } : {}),
            ...(p.company ? { company: sanitizeAtsText(p.company) } : {})
        })).filter((p) => p.name);
    }
    return out;
}

function loadMasterProfileBundle() {
    const cvPath = path.join(__dirname, '..', 'user_cv.json');
    const examplePath = path.join(__dirname, '..', 'user_cv.json.example');
    const activePath = fs.existsSync(cvPath) ? cvPath : (fs.existsSync(examplePath) ? examplePath : null);

    let masterProfile = {};
    if (activePath) {
        masterProfile = JSON.parse(fs.readFileSync(activePath, 'utf8'));
    }

    const kb = knowledgeService.knowledgeBase;
    const neuralIdentity = kb.identity || {};

    const cvHardSkills = Array.isArray(masterProfile.hard_skills)
        ? masterProfile.hard_skills
        : (typeof masterProfile.hard_skills === 'object' && masterProfile.hard_skills !== null)
            ? Object.values(masterProfile.hard_skills).flat()
            : [];

    const normalizedHardSkills = cvHardSkills.length > 0
        ? cvHardSkills
        : (neuralIdentity.topSkills?.length ? neuralIdentity.topSkills : (kb.skills || []));

    const combinedProfile = {
        personal_info: {
            ...(neuralIdentity.personal_info || {}),
            ...(masterProfile.personal_info || {}),
            name: masterProfile.personal_info?.name || neuralIdentity.personal_info?.name || 'Candidate',
            title: masterProfile.personal_info?.title || neuralIdentity.personal_info?.title || neuralIdentity.industryNiche || 'Professional',
            email: masterProfile.personal_info?.email || neuralIdentity.personal_info?.email || '',
            location: masterProfile.personal_info?.location || neuralIdentity.personal_info?.location || '',
            phone: masterProfile.personal_info?.phone || neuralIdentity.personal_info?.phone || '',
            website: normalizePublicWebsite(
                masterProfile.personal_info?.website || neuralIdentity.personal_info?.website || ''
            )
        },
        summary: masterProfile.summary || neuralIdentity.summary || '',
        experience: (masterProfile.experience?.length)
            ? masterProfile.experience
            : (neuralIdentity.experience || []).map(exp => ({
                company: exp.company,
                role: exp.role,
                period: exp.year || exp.period,
                bullets: Array.isArray(exp.description) ? exp.description : [exp.description].filter(Boolean)
            })),
        hard_skills: normalizedHardSkills,
        certifications: masterProfile.certifications || neuralIdentity.certifications || [],
        education: masterProfile.education?.length ? masterProfile.education : (neuralIdentity.education || []),
        languages: masterProfile.languages?.length ? masterProfile.languages : (neuralIdentity.languages || []),
        soft_skills: masterProfile.soft_skills || neuralIdentity.softSkills || [],
        projects: knowledgeService.mergeProjects(masterProfile.projects, neuralIdentity.relationalProjects),
        books_read: masterProfile.books_read || neuralIdentity.booksRead || [],
        operational_metrics: masterProfile.operational_metrics || neuralIdentity.operational_metrics,
        dev_tooling: masterProfile.dev_tooling
    };

    return { masterProfile, neuralIdentity, combinedProfile };
}

function admissionChanceMeta(percent) {
    const score = Math.min(98, Math.max(5, Math.round(percent)));
    let level = 'low';
    let label_pt = 'Chance baixa';
    let label_en = 'Low chance';
    if (score >= 80) {
        level = 'high';
        label_pt = 'Chance alta';
        label_en = 'High chance';
    } else if (score >= 65) {
        level = 'good';
        label_pt = 'Boa chance';
        label_en = 'Good chance';
    } else if (score >= 45) {
        level = 'moderate';
        label_pt = 'Chance moderada';
        label_en = 'Moderate chance';
    }
    return { level, label_pt, label_en };
}

function keywordOverlapMeta(percent) {
    const score = Math.min(98, Math.max(5, Math.round(percent)));
    let level = 'low';
    let label_en = 'Limited keyword fit';
    let label_pt = 'Pouca sobreposição';
    if (score >= 80) {
        level = 'high';
        label_en = 'Strong keyword fit';
        label_pt = 'Forte sobreposição';
    } else if (score >= 65) {
        level = 'good';
        label_en = 'Solid keyword fit';
        label_pt = 'Boa sobreposição';
    } else if (score >= 45) {
        level = 'moderate';
        label_en = 'Partial keyword fit';
        label_pt = 'Sobreposição parcial';
    }
    return { level, label_en, label_pt, overlap_label_en: 'Keyword overlap' };
}

async function resolveAtsJobInput(validatedBody) {
    const body = validatedBody || {};
    const pastedDescription = (body.jobDescription || '').trim();
    const jobUrl = (body.jobUrl || '').trim();
    const overrideTitle = (body.jobTitle || '').trim();
    const overrideCompany = (body.company || '').trim();

    if (jobUrl) {
        try {
            const resolved = await jobService.resolveJobPostingFromUrl(jobUrl);
            const description =
                pastedDescription.length >= 10 ? pastedDescription : resolved.description;
            return {
                jobDescription: description,
                title: overrideTitle || resolved.title || 'Target Role',
                companyName: overrideCompany || resolved.company || 'Target Company',
                jobUrl: resolved.url || jobUrl,
                job_resolution: {
                    source: resolved.source,
                    location: resolved.location || '',
                    fetched_from_url: true
                }
            };
        } catch (urlErr) {
            if (pastedDescription.length >= 10) {
                console.warn('[ATS TAILOR] Job URL fetch failed, using pasted description:', urlErr.message);
                return {
                    jobDescription: pastedDescription,
                    title: overrideTitle || 'Target Role',
                    companyName: overrideCompany || 'Target Company',
                    jobUrl,
                    job_resolution: {
                        source: 'pasted_fallback',
                        location: '',
                        fetched_from_url: false,
                        url_error: urlErr.message
                    }
                };
            }
            throw urlErr;
        }
    }

    return {
        jobDescription: pastedDescription,
        title: overrideTitle || 'Target Role',
        companyName: overrideCompany || 'Target Company',
        jobUrl: null,
        job_resolution: null
    };
}

async function runAtsAgentBriefing(jobData, combinedProfile, neuralIdentity, candidateDigest, correlationId) {
    const profileBrief = [
        combinedProfile.summary || '',
        '',
        'CANDIDATE_FACT_DIGEST (facts only):',
        JSON.stringify(candidateDigest).substring(0, 14000)
    ].join('\n');
    const skills = [
        ...(combinedProfile.hard_skills || []),
        ...(neuralIdentity.topSkills || []),
        ...(knowledgeService.getAggregateUserSkills() || [])
    ];
    const resp = await aiEngineClient.atsBriefing(
        jobData,
        profileBrief,
        skills,
        candidateDigest,
        correlationId
    );
    if (!resp.success || !resp.data) return null;
    return resp.data;
}

const ATS_SKILL_KEYWORD_PATTERNS = [
    ['mcp', /\bmodel context protocol\b|\bmcp\b/i],
    ['python', /\bpython\b/i],
    ['fastapi', /\bfastapi\b/i],
    ['typescript', /\btypescript\b/i],
    ['react', /\breact\b/i],
    ['nextjs', /\bnext\.?js\b/i],
    ['postgresql', /\bpostgres(?:ql)?\b/i],
    ['pgvector', /\bpgvector\b/i],
    ['dbt', /\bdbt\b/i],
    ['n8n', /\bn8n\b/i],
    ['make.com', /\bmake\.com\b|\bintegromat\b/i],
    ['metabase', /\bmetabase\b/i],
    ['docker', /\bdocker\b/i],
    ['langgraph', /\blanggraph\b/i],
    ['tailwind', /\btailwind\b/i],
    ['zoho', /\bzoho\b/i],
    ['twenty', /\btwenty\s*crm\b/i],
    ['ci/cd', /\bci\/?cd\b/i],
    ['playwright', /\bplaywright\b/i],
    ['kubernetes', /\bkubernetes\b|\bk8s\b/i],
    ['redis', /\bredis\b/i],
    ['graphql', /\bgraphql\b/i]
];

function tokenizeAtsSkillKeywords(skill) {
    const tokens = new Set();
    const raw = String(skill || '');
    for (const [key, re] of ATS_SKILL_KEYWORD_PATTERNS) {
        if (re.test(raw)) tokens.add(key);
    }
    raw
        .toLowerCase()
        .split(/\s*(?:&|,|\|| and )\s*/)
        .forEach((part) => {
            const p = part.replace(/[()]/g, ' ').replace(/[^a-z0-9.+#-]/g, ' ').trim();
            if (p.length >= 3 && !/^(and|the|for|with)$/.test(p)) tokens.add(p);
        });
    if (!tokens.size) {
        const fallback = raw.toLowerCase().replace(/\s+/g, ' ').trim();
        if (fallback) tokens.add(fallback);
    }
    return tokens;
}

function atsSkillTokensOverlap(a, b) {
    for (const x of a) {
        if (b.has(x)) return true;
        for (const y of b) {
            if (x.includes(y) || y.includes(x)) return true;
        }
    }
    return false;
}

function atsSkillTokenSubset(sub, sup) {
    if (!sub.size) return false;
    return [...sub].every((t) => sup.has(t) || [...sup].some((s) => s.includes(t) || t.includes(s)));
}

/** Drop skills that repeat the same tech (e.g. "MCP & Orchestration" + "Model Context Protocol (MCP)"). */
function dedupeOverlappingHardSkills(skills, max = 24) {
    const list = (skills || []).map((s) => sanitizeAtsText(s)).filter(Boolean);
    const kept = [];
    const tokenSets = [];

    for (const skill of list) {
        const ts = tokenizeAtsSkillKeywords(skill);
        const norm = skill.toLowerCase().replace(/\s+/g, ' ');
        let merged = false;

        for (let i = 0; i < kept.length; i++) {
            const kt = tokenSets[i];
            const kn = kept[i].toLowerCase().replace(/\s+/g, ' ');
            if (norm === kn || kn.includes(norm) || norm.includes(kn)) {
                if (skill.length > kept[i].length) {
                    kept[i] = skill;
                    tokenSets[i] = ts;
                }
                merged = true;
                break;
            }
            if (!atsSkillTokensOverlap(ts, kt)) continue;

            const newSubset = atsSkillTokenSubset(ts, kt);
            const oldSubset = atsSkillTokenSubset(kt, ts);
            if (newSubset && !oldSubset) {
                merged = true;
                break;
            }
            if (oldSubset && !newSubset) {
                kept[i] = skill;
                tokenSets[i] = ts;
                merged = true;
                break;
            }
            if (newSubset && oldSubset) {
                if (skill.length > kept[i].length) {
                    kept[i] = skill;
                    tokenSets[i] = ts;
                }
                merged = true;
                break;
            }
        }
        if (!merged) {
            kept.push(skill);
            tokenSets.push(ts);
        }
    }
    return kept.slice(0, max);
}

/** Blend job-matched capability phrases (AI) with concrete tool skills (master CV). */
function mergeAtsHardSkills(aiSkills, rankedToolSkills, max = 24) {
    const ai = (aiSkills || []).map(sanitizeAtsText).filter(Boolean);
    const tools = (rankedToolSkills || []).map(sanitizeAtsText).filter(Boolean);
    const isCapabilityPhrase = (s) =>
        s.length > 34 ||
        /(&|orchestration|observability|evaluation|structured outputs|tool calling|agentic)/i.test(s);
    const capabilities = ai.filter(isCapabilityPhrase);
    const aiTools = ai.filter((s) => !isCapabilityPhrase(s));
    const out = [];
    const seen = new Set();
    const push = (s) => {
        const k = s.toLowerCase();
        if (!s || seen.has(k)) return;
        seen.add(k);
        out.push(s);
    };
    for (const s of capabilities) push(s);
    for (const s of aiTools) push(s);
    for (const s of tools) push(s);
    return dedupeOverlappingHardSkills(out, max);
}

function buildAtsEnsembleRefinePrompt({ title, companyName, jobDescription, atsSource, draftAi, heuristicFit }) {
    const draftBundle = {
        target_headline: draftAi.target_headline,
        summary: draftAi.summary,
        experience: draftAi.experience,
        selected_projects: draftAi.selected_projects,
        hard_skills: draftAi.hard_skills,
        keywords_used: draftAi.keywords_used
    };
    return `
You are a senior ATS editor. Merge the DRAFT CV (strong factual bullets) with TARGET JOB language using CANDIDATE SOURCE only.

TARGET JOB: ${title} @ ${companyName}
DESCRIPTION (excerpt):
${jobDescription.substring(0, 3200)}

CANDIDATE SOURCE (facts only):
${stringifyAtsSourceForTailorPrompt(atsSource).substring(0, 12000)}

DRAFT CV JSON (improve; fix duplicates and weak lines):
${JSON.stringify(draftBundle).substring(0, 14000)}

RULES:
1. personal_info.title and each experience role/period must stay verbatim from CANDIDATE SOURCE.
2. summary + target_headline: mirror TARGET JOB (agents, MCP, eval, production scale) using metrics from SOURCE/DRAFT only.
3. experience bullets: one theme each; remove near-duplicates (e.g. two bullets about the same 15k-customer CRM turnaround); keep bullets with the richest metrics from DRAFT when factual.
4. hard_skills: 12-16 entries max, each naming a distinct technology or theme—never list the same tool twice (e.g. do not pair "Model Context Protocol (MCP) & Agent Orchestration" with a separate "Model Context Protocol (MCP)" or "Python" line when Python already appears in a longer phrase).
5. Never invent employers, dates, honors (e.g. Top Graduate), or metrics not in SOURCE.
6. Keep the PHC semantic-layer bullet rich but in plain language (dbt model/test counts, catalog of official metrics reconciled against the ERP, reconciliation findings from SOURCE, read-only MCP server with audit logging, metric regression eval size from SOURCE). No file paths or code identifiers. No "autonomous agents in production"; use MCP tools language. Rename monitoring to data-quality alerting, not LLM eval; say "evaluation suite for governed metrics", never "evaluation frameworks". Never put company revenue/volume growth in the summary.
7. selected_projects: 2-3 entries aligned with the job.
8. Return ONLY valid JSON with fields: personal_info, target_headline, summary, core_competencies, experience, selected_projects, hard_skills, education, certifications, languages, keywords_used, fit_notes, admission_chance_percent, chance_rationale.

Heuristic calibration: ${heuristicFit.score}/100.
`;
}

async function requestAtsTailorAiJson(aiService, mainPrompt, refineContext) {
    const system = 'You write ATS resumes. Output ONLY valid JSON. All string values must be professional English.';
    const ensemble =
        String(process.env.ATS_TAILOR_ENSEMBLE || '').toLowerCase() === 'true' && Boolean(process.env.GEMINI_API_KEY);
    if (!ensemble) {
        return aiService.getCombinedAICompletion(mainPrompt, system, true, { preferGemini: true });
    }
    console.log('[ATS TAILOR] Ensemble: Groq draft → Gemini refine');
    let draftRaw;
    try {
        draftRaw = await aiService.getCombinedAICompletion(mainPrompt, system, true, { groqOnly: true });
    } catch (draftErr) {
        console.warn('[ATS TAILOR] Groq-only draft failed:', draftErr.message);
        draftRaw = await aiService.getCombinedAICompletion(mainPrompt, system, true, { preferGroq: true });
    }
    let draftAi = {};
    try {
        const m = draftRaw.match(/\{[\s\S]*\}/);
        draftAi = JSON.parse(m ? m[0] : draftRaw);
    } catch {
        return draftRaw;
    }
    const refinePrompt = buildAtsEnsembleRefinePrompt({ ...refineContext, draftAi });
    try {
        return await aiService.getCombinedAICompletion(refinePrompt, system, true, { geminiOnly: true });
    } catch (refineErr) {
        console.warn('[ATS TAILOR] Gemini refine failed, using Groq draft:', refineErr.message);
        return draftRaw;
    }
}

// 9a. One-page ATS CV from job URL and/or pasted description (+ Scout/Strategist briefing)
router.post('/api/cv/tailor', validateBody(CvTailorSchema), async (req, res) => {
    try {
        const resolvedInput = await resolveAtsJobInput(req.validatedBody || req.body);
        const jobDescription = resolvedInput.jobDescription;
        const title = resolvedInput.title;
        const companyName = resolvedInput.companyName;

        if (!jobDescription || jobDescription.trim().length < 10) {
            return res.status(400).json({ error: 'Job description is too short after URL resolution.' });
        }

        console.log(
            `[ATS TAILOR] Generating one-page CV for ${title} @ ${companyName}` +
                (resolvedInput.job_resolution ? ` (from ${resolvedInput.job_resolution.source})` : '')
        );

        const { combinedProfile, neuralIdentity, masterProfile } = loadMasterProfileBundle();

        const candidateDigest = buildCandidateDigest({
            jobDescription,
            jobTitle: title
        });

        let memoryFragments = [];
        try {
            memoryFragments = await fetchAtsMemoryFragments(title, jobDescription, candidateDigest);
        } catch (memErr) {
            console.warn('[ATS TAILOR] Memory search skipped:', memErr.message);
        }

        const memoryBlock = formatMemoryBlockForTailorPrompt(memoryFragments, 10, 720);
        const portfolioArchiveService = require('../services/portfolio_archive_service');
        const portfolioArchiveMode = portfolioArchiveService.jobWantsPortfolioArchive(title, jobDescription);

        const atsSource = buildAtsSourcePayload(combinedProfile, neuralIdentity, masterProfile, {
            jobDescription,
            jobTitle: title,
            memoryFragments
        });
        const rankedProjectsForCv = atsSource.projects || [];
        const contextInsights = buildAtsContextInsights(
            { jobDescription, jobTitle: title },
            memoryFragments,
            candidateDigest
        );

        let agentBriefing = null;
        try {
            agentBriefing = await runAtsAgentBriefing(
                {
                    title,
                    company: companyName,
                    description: jobDescription,
                    location: resolvedInput.job_resolution?.location || '',
                    url: resolvedInput.jobUrl || ''
                },
                combinedProfile,
                neuralIdentity,
                candidateDigest,
                req.correlationId
            );
        } catch (briefErr) {
            console.warn('[ATS TAILOR] Agent briefing skipped:', briefErr.message);
        }

        const agentBriefingBlock = agentBriefing
            ? `
AGENT BRIEFING (Scout + Strategist — emphasis only; never invent facts beyond CANDIDATE SOURCE):
SCOUT REPORT:
${(agentBriefing.scout_report || '').substring(0, 1600)}

STRATEGY ALIGNMENT:
${(agentBriefing.strategy_analysis || '').substring(0, 1600)}
`
            : '(Agent briefing unavailable — using CV source and memory only.)';

        const candidateForMatch = {
            title: title || combinedProfile.personal_info?.title || 'Professional',
            skills: [
                ...(combinedProfile.hard_skills || []),
                ...(neuralIdentity.topSkills || []),
                ...(knowledgeService.getAggregateUserSkills() || []),
                ...(candidateDigest.hard_skills || []),
                ...(candidateDigest.top_project_skills || [])
            ]
        };
        const heuristicFit = jobService.calculateMatchAnalysis(jobDescription, title, candidateForMatch);

        const prompt = `
You are a senior technical recruiter and ATS resume writer.
Produce a high-impact 1-to-2 page ATS resume tailored to the job below.

TARGET JOB:
Title: ${title}
Company: ${companyName}
Description:
${jobDescription.substring(0, 4800)}

CANDIDATE SOURCE (facts only; do not invent):
${stringifyAtsSourceForTailorPrompt(atsSource)}

RELEVANT MEMORY (use only if consistent with candidate source):
${memoryBlock}
${
    portfolioArchiveMode
        ? `
PORTFOLIO ARCHIVE (optional — older creative/web portfolio; NOT current employment; at most one extra line in summary or one selected_project; never duplicate HABITARMOS metrics):
Fragments tagged "${portfolioArchiveService.VECTOR_SOURCE}" in RELEVANT MEMORY above.`
        : ''
}

${agentBriefingBlock}

WRITING RULES:
1. FACTS: Never invent employers, titles, dates, degrees, certifications, or metrics. If a metric is not in the source, omit it.
2. LANGUAGE: Write every field in professional English (US). Translate Portuguese source material; do not output Portuguese in the JSON.
3. TONE: Calm, specific, executive and recruiter-ready. No hype, no superlatives (avoid: elite, world-class, cutting-edge, rockstar, ninja, passionate). No marketing slogans.
4. PUNCTUATION: No em dashes in prose. For period fields use ASCII hyphens only (example: Jan 2024 - Dec 2025).
5. ATS & METRICS: Mirror exact job phrases where truthful. Each bullet: Action verb + headline metric + system/scope + business/technical outcome. Preserve the rich, concrete metrics from CANDIDATE SOURCE (80+ production workflows, ~22.5k n8n runs/7d, 5M+ PHC replica rows across 24+22 tables / ~8.9 GB PostgreSQL / dbt semantic layer model and test counts / metric regression eval size, 500+ distributor ZohoSync network, 40-user field PWA, 55-project Innovation Hub saving ~465h/month, €20k+ ALYGEN closed deals across 6,000+ audits). Each metric belongs to the employer or project it comes from in SOURCE; never move a number from one company to another. HabitArmos commercial volume growth (~2x nominal, ~+60% real, internal figures, growth not profit) goes in at most one HabitArmos experience bullet phrased as "contributed to ... while volume grew"—never in the summary, never as audited profit. No colon-label prefixes (e.g. "Own HABITAI:"). Every bullet must be a complete sentence ending with a period; never truncate with ".." or "…".
6. SELECTION: Use roles from CANDIDATE SOURCE experience (pre-ranked). Do not invent Scrum-only titles if the source title is engineering or transformation lead.
7. DATES AND TITLES: personal_info.title and each experience role MUST stay verbatim from CANDIDATE SOURCE, including the HABITARMOS career progression. target_headline is the only title that adapts to THIS vacancy: stay close to Digital Transformation Lead and AI/Automation Engineer, and lean the wording toward the job (example: "Digital Transformation Lead, AI Automation" or "AI Automation Engineer and Digital Transformation Lead"). Never replace it with a different profession such as Principal Engineer, Product Manager, or Lead Product Engineer.
8. STRUCTURE (MAX 2 PAGES): Summary 65-95 words with 3+ concrete metrics; 3-4 roles from source. HABITARMOS/ESTORESRAINHA gets up to 6 bullets when they carry the strongest metrics (PHC revenue, workflows, replica rows, hours, ROI), one theme each. Other roles get at most 3 bullets, or 2 when they are weaker than the HABITARMOS lines. selected_projects: 2 when experience already covers those systems, 3 when a high-match system is still unused (especially observability/Risk Radar for DevOps or SRE jobs, PHC replica for data jobs, field PWA for operations jobs). 18-24 job-matched hard_skills from SOURCE only; relevant certifications (up to 8); and spoken languages.
9. EXPERIENCE vs PROJECTS (CRITICAL): Do NOT mix multiple systems in one experience bullet. Each experience bullet = one theme (leadership/ROI, HABITAI platform, PHC replica, Innovation Hub, field PWA, automation scale, or ALYGEN). Put deep architecture detail in selected_projects, not in experience bullets. Never prefix experience bullets with project names like "HABITAI:" or "PHC ERP:".
10. JOB MATCH: Prioritize bullets and projects whose stack and outcomes overlap the TARGET JOB description. selected_projects must be different flagship systems not already explained in experience bullets (one concise sentence each, stack + one metric). Prefer production systems (HABITAI, PHC replica, Innovation Hub, field operations, Alygen CRM revenue) over portfolio case studies that were not shipped (SENTINEL, Praxis). Mention SENTINEL or Praxis only when the TARGET JOB names that project.
11. WORDPRESS FRAMING: Do not repeat the word "WordPress" across summary, experience, skills, and projects. Unless the TARGET JOB explicitly asks for WordPress/WooCommerce, describe that work as custom PHP plugins, CMS-backed corporate properties, or e-commerce integrations—never imply a different stack (no Next.js/React where the source was CMS). When the job requires WordPress/WooCommerce, use those terms clearly for ATS match and lead with measurable impact (plugins shipped, SEO, e-commerce revenue, automation).
12. DATA SOURCES: CANDIDATE SOURCE includes user_cv.json + knowledge-base projects, operational_metrics, tailor_anchors, supplementary_mentions (optional—not employment), and memory_evidence from PostgreSQL pgvector (candidate_memory). RELEVANT MEMORY adds more fragments from the same store. Use memory_evidence and anchors for high-impact metrics when they match the TARGET JOB; never invent facts.
13. SUPPLEMENTARY PROFILE: supplementary_mentions (e.g. MetaSmile hiring process, ESAD guest teaching) are factual context only—never list as experience roles or employment dates. Mention at most one line in summary or education when the TARGET JOB strongly overlaps (healthtech/dental AI, teaching/mentoring, or the organization by name).
14. PHC SEMANTIC LAYER (MANDATORY when job touches AI/data/ERP): Include one HABITARMOS bullet with the semantic-layer story from CANDIDATE SOURCE or tailor_anchors in plain language—dbt model/test counts, catalog of official metrics reconciled against the ERP, the reconciliation findings it caught, a read-only MCP server with per-call audit logging, and the metric regression eval size. Never write file paths, YAML names, or function identifiers. Do not reduce this to "dbt marts" alone.
15. HONEST PRODUCTION LANGUAGE: Do not claim autonomous LLM agents in production unless SOURCE says so. Use "MCP read-only tools for AI agents" or "CRM and automations consume governed marts." Call Discord/n8n/12k checks "data-quality monitoring and alerting," not "LLM evaluation pipelines." Say "evaluation suite for governed metrics", never "robust evaluation frameworks".
16. HARD SKILLS: Copy only tools that appear in CANDIDATE SOURCE hard_skills or project tech. Never add Ansible, Kubernetes, Terraform, AWS, Azure, Helm, Jenkins, Datadog, or any other tool absent from SOURCE, even when the job lists it. Missing tools belong in fit_notes, not on the CV. Skills in ats_preferences.skills_only_if_job_mentions appear only when the TARGET JOB names them.
17. COMMERCIAL GROWTH: Company volume growth is contributed-to, never owned: "contributed to ... while volume grew"—never "led", "drove" or "supported a 2x increase", and never in the summary.
18. EMPLOYER FRAMING: Describe each employer exactly as CANDIDATE SOURCE frames it. A freelance practice or trading name is not a founded startup: never write "Founder", "Founded", "co-founder" or "startup" unless SOURCE uses that word for that entry.

Return ONLY valid JSON:
{
  "personal_info": { "name": "...", "title": "copy verbatim from CANDIDATE SOURCE personal_info.title", "email": "...", "phone": "...", "location": "...", "website": "..." },
  "target_headline": "one line under the name, adapted to this job but still recognizably a Digital Transformation Lead and AI/Automation Engineer",
  "summary": "...",
  "core_competencies": {
    "leadership_and_delivery": ["..."],
    "technical": ["..."],
    "platforms_and_tools": ["..."]
  },
  "experience": [{ "company": "...", "role": "...", "period": "...", "bullets": ["..."] }],
  "selected_projects": [{ "name": "...", "impact": "1-2 factual sentences with metrics and stack" }],
  "hard_skills": ["..."],
  "education": ["Degree, Institution (year)"],
  "certifications": ["Name, Issuer (year)"],
  "languages": ["Language (proficiency)"],
  "keywords_used": ["10-16 exact job phrases reflected in the CV"],
  "fit_notes": "2-3 sentences in English for the candidate on what was emphasized",
  "admission_chance_percent": 0,
  "chance_rationale": "1-2 sentences in English on realistic ATS + recruiter screen odds (not an offer guarantee)"
}

Set admission_chance_percent honestly (0-100). Heuristic calibration: ${heuristicFit.score}/100.
`;

        const raw = await requestAtsTailorAiJson(aiService, prompt, {
            title,
            companyName,
            jobDescription,
            atsSource,
            heuristicFit
        });
        const jsonMatch = raw.match(/\{[\s\S]*\}/);
        const cleanedJson = jsonMatch ? jsonMatch[0] : raw;
        let aiResult = {};
        try {
            aiResult = JSON.parse(cleanedJson);
        } catch (parseErr) {
            console.error('[ATS TAILOR] JSON parse failed:', parseErr.message);
            return res.status(502).json({ error: 'AI returned invalid JSON for tailored CV.' });
        }

        const jdText = `${title} ${jobDescription}`;
        const fallbackSkills = rankSkillsForJob(combinedProfile.hard_skills || [], jdText, 24);
        const aiSkills = Array.isArray(aiResult.hard_skills) ? aiResult.hard_skills : [];
        const mergedSkills = mergeAtsHardSkills(aiSkills, fallbackSkills, 24);

        const rankedCerts = rankCertificationsForJob(combinedProfile.certifications || [], jdText, 8);
        const aiCerts = (Array.isArray(aiResult.certifications) ? aiResult.certifications : [])
            .map(normalizeAtsCertLine)
            .filter(Boolean);
        const mergedCerts = [...new Set([...aiCerts, ...rankedCerts])].slice(0, 8);

        let tailored = {
            personal_info: {
                ...combinedProfile.personal_info,
                ...(aiResult.personal_info || {}),
                title: combinedProfile.personal_info.title
            },
            target_headline: aiResult.target_headline || '',
            summary: aiResult.summary || '',
            core_competencies: aiResult.core_competencies || null,
            experience: (Array.isArray(aiResult.experience) ? aiResult.experience : []).slice(0, 4).map(exp => ({
                ...exp,
                bullets: (exp.bullets || []).slice(0, HABITARMOS_BULLET_CAP)
            })),
            selected_projects: Array.isArray(aiResult.selected_projects) ? aiResult.selected_projects.slice(0, 5) : [],
            hard_skills: mergedSkills,
            education: (Array.isArray(aiResult.education) && aiResult.education.length
                ? aiResult.education
                : combinedProfile.education || []),
            certifications: mergedCerts.length ? mergedCerts : rankedCerts,
            languages: (Array.isArray(aiResult.languages) && aiResult.languages.length
                ? aiResult.languages
                : combinedProfile.languages || []),
            keywords_used: Array.isArray(aiResult.keywords_used) ? aiResult.keywords_used : [],
            fit_notes: aiResult.fit_notes || ''
        };
        tailored.experience = alignExperienceWithSource(tailored.experience, combinedProfile.experience);
        tailored.experience = consolidateHabitarmosInExperience(
            tailored.experience,
            combinedProfile.experience,
            combinedProfile.projects,
            jdText,
            3
        );
        const operationalMetricsCorpus = JSON.stringify(atsSource.operational_metrics || {});
        tailored.experience = groundExperienceBullets(
            tailored.experience,
            combinedProfile.experience,
            combinedProfile.projects,
            jdText,
            (company) => (isHabitarmosCompany(company) ? operationalMetricsCorpus : '')
        );
        tailored = ensurePhcSemanticBulletOnCv(tailored, atsSource.operational_metrics, jdText);
        tailored = applyInterviewHonestLanguage(tailored);
        tailored = applyAtsSanitization(tailored);
        tailored = applyCanonicalCandidateTitle(tailored, combinedProfile);
        tailored = ensureHabitarmosProfitFact(tailored);
        tailored = stripUnauthorizedClaimsFromCv(tailored, combinedProfile);
        ensureRankedProjectsOnCv(
            tailored,
            rankedProjectsForCv,
            projectSlotCap(tailored.experience, rankedProjectsForCv, jdText),
            jdText
        );
        tailored = separateExperienceAndProjects(tailored, jobDescription, combinedProfile.experience);
        tailored = applyWordPressAtsFraming(tailored, jdText);
        tailored = ensurePhcSemanticBulletOnCv(tailored, atsSource.operational_metrics, jdText);
        tailored = applyInterviewHonestLanguage(tailored);
        tailored = filterDefensibleSkillsOnCv(
            tailored,
            jdText,
            masterProfile?.ats_preferences?.skills_only_if_job_mentions
        );
        tailored = finalizeTailoredExperience(tailored, combinedProfile.experience, jdText);
        tailored = applyInterviewHonestLanguage(tailored);
        tailored.hard_skills = dedupeOverlappingHardSkills(tailored.hard_skills, 18);

        const keywordOverlap = Math.min(98, Math.max(5, heuristicFit.score));
        const overlapMeta = keywordOverlapMeta(keywordOverlap);

        const fit_assessment = {
            admission_chance_percent: keywordOverlap,
            match_score: heuristicFit.score,
            keyword_overlap_only: true,
            level: overlapMeta.level,
            label_pt: overlapMeta.label_pt,
            label_en: overlapMeta.label_en,
            overlap_label_en: overlapMeta.overlap_label_en,
            matched_skills: heuristicFit.matched || [],
            skills_gaps: heuristicFit.missing || [],
            work_area: heuristicFit.workArea,
            breakdown: heuristicFit.breakdown,
            chance_rationale: guardEnglishField(aiResult.chance_rationale || aiResult.fit_notes || ''),
            disclaimer_pt: 'Sobreposição de palavras-chave com a descrição da vaga. Não é o score do ATS da empresa nem probabilidade de entrevista.',
            disclaimer_en: 'Keyword overlap with the job description only. Not the employer ATS score and not an interview probability.'
        };

        knowledgePyramidService
            .ingestJobFit({
                matched: heuristicFit.matched || [],
                gaps: heuristicFit.missing || [],
                jobTitle: title,
                company: companyName,
                source: 'ats_tailor'
            })
            .catch((e) => console.warn('[PYRAMID]', e.message));

        res.json({
            success: true,
            tailored_cv: tailored,
            fit_assessment,
            context_insights: contextInsights,
            target: { jobTitle: title, company: companyName, jobUrl: resolvedInput.jobUrl || undefined },
            job_resolution: resolvedInput.job_resolution,
            agent_trace: agentBriefing?.agent_trace || [],
            job_context: {
                title,
                company: companyName,
                description: jobDescription,
                jobUrl: resolvedInput.jobUrl || null
            }
        });
    } catch (error) {
        console.error('[ATS TAILOR ERROR]', error.message);
        const msg = error.message || 'Failed to tailor ATS CV.';
        const aiDown =
            /unavailable|quota-limited|rate limit|503|model_not_found|All AI engines/i.test(msg);
        const status = aiDown ? 503 : msg.includes('HTTP 429') ? 429 : 500;
        res.status(status).json({
            error: msg,
            code: aiDown ? 'AI_UNAVAILABLE' : status === 429 ? 'JOB_URL_RATE_LIMIT' : 'TAILOR_FAILED'
        });
    }
});

// 9b. Direct CV / Profile Update
router.post('/api/cv/update', async (req, res) => {
    try {
        const updated = req.body;
        if (!updated) return res.status(400).json({ error: 'No data provided' });

        const cvPath = path.join(__dirname, '..', 'user_cv.json');
        let current = {};
        if (fs.existsSync(cvPath)) {
            try { current = JSON.parse(fs.readFileSync(cvPath, 'utf8')); } catch (e) { }
        }

        const merged = {
            ...current,
            ...updated,
            personal_info: {
                ...(current.personal_info || {}),
                ...(updated.personal_info || {})
            }
        };

        fs.writeFileSync(cvPath, JSON.stringify(merged, null, 2), 'utf8');
        console.log(`[PROFILE] Directly updated profile for: ${merged.personal_info?.name}`);
        triggerPublicCvPublish();

        // Sync with knowledgeBase
        const kb = knowledgeService.knowledgeBase;
        kb.identity = kb.identity || {};
        if (merged.personal_info) kb.identity.personal_info = merged.personal_info;
        if (merged.summary) kb.identity.summary = merged.summary;
        if (merged.personal_info?.title) kb.identity.industryNiche = merged.personal_info.title;
        if (merged.hard_skills) {
            const skillsArr = Array.isArray(merged.hard_skills) ? merged.hard_skills : Object.values(merged.hard_skills).flat();
            kb.identity.topSkills = skillsArr;
            kb.skills = [...new Set([...(kb.skills || []), ...skillsArr])];
        }
        if (merged.experience) {
            kb.identity.experience = merged.experience.map(e => ({
                role: e.role,
                company: e.company,
                year: e.period,
                description: Array.isArray(e.bullets) ? e.bullets.join('. ') : (e.bullets || '')
            }));
        }
        if (merged.projects) {
            kb.identity.relationalProjects = merged.projects;
        }

        await knowledgeService.saveKB();
        await knowledgeService.seedCvIntoMemory();

        res.json({ success: true, profile: merged, message: 'Perfil atualizado com sucesso!' });
    } catch (e) {
        console.error('[CV UPDATE ERROR]', e.message);
        res.status(500).json({ error: e.message });
    }
});

// 10. Memory Graph (Nodes & Edges)
router.get('/api/memory/graph', async (req, res) => {
    try {
        const cvPath = path.join(__dirname, '..', 'user_cv.json');
        let cv = {};
        if (fs.existsSync(cvPath)) {
            try { cv = JSON.parse(fs.readFileSync(cvPath, 'utf8')); } catch (e) { }
        }

        const candidateName = cv.personal_info?.name || 'Candidato Master';
        const candidateTitle = cv.personal_info?.title || 'Engineer';

        const nodes = [
            { id: 'c1', label: `${candidateName} (${candidateTitle})`, type: 'candidate' }
        ];
        const edges = [];

        let skillIdx = 1;
        if (cv.hard_skills && typeof cv.hard_skills === 'object') {
            for (const [cat, skillList] of Object.entries(cv.hard_skills)) {
                const list = Array.isArray(skillList) ? skillList : [String(skillList)];
                for (const sk of list) {
                    const skId = `s_${skillIdx++}`;
                    nodes.push({ id: skId, label: sk, type: 'skill', category: cat });
                    edges.push({ from: 'c1', to: skId, relation: 'DOMINA' });
                }
            }
        }

        let expIdx = 1;
        if (cv.experience && Array.isArray(cv.experience)) {
            for (const exp of cv.experience) {
                const expId = `e_${expIdx++}`;
                nodes.push({ id: expId, label: `${exp.company} (${exp.role})`, type: 'experience' });
                edges.push({ from: 'c1', to: expId, relation: 'TRABALHOU' });
            }
        }

        try {
            const { rows } = await vectorEngine.dbQuery(
                `SELECT content, source FROM candidate_memory WHERE source LIKE 'Winning Pitch%' LIMIT 5`
            );
            let pitchIdx = 1;
            for (const r of rows) {
                const pId = `w_${pitchIdx++}`;
                nodes.push({ id: pId, label: r.source.replace('Winning Pitch:', 'Pitch Vencedor:'), type: 'winning_pitch' });
                edges.push({ from: 'c1', to: pId, relation: 'PITCH_VENCEDOR' });
            }
        } catch (e) {
            console.warn('[GRAPH API] Pitch fetch failed:', e.message);
        }

        res.json({ nodes, edges });
    } catch (error) {
        console.error('[GRAPH API ERROR]', error.message);
        res.status(500).json({ error: error.message });
    }
});

// 11. LinkedIn Diagnostic Probe
router.get('/api/diagnostic/linkedin', async (req, res) => {
    try {
        console.log('[DIAGNOSTIC] Testing LinkedIn Connectivity...');
        await mcpService.callEngine('search_jobs', { keywords: 'React', location: 'Portugal' });
        res.json({
            success: true,
            status: 'connected',
            message: 'LinkedIn Engine online and accepting requests.'
        });
    } catch (error) {
        console.error('[DIAGNOSTIC ERROR]', error.message);
        res.json({
            success: false,
            status: 'expired',
            message: 'LinkedIn Session Expired or Network Error. Please update LINKEDIN_COOKIE.'
        });
    }
});

router._atsInternals = {
    buildAtsSourcePayload,
    buildAtsTailorAnchors,
    consolidateHabitarmosInExperience,
    groundExperienceBullets,
    ensureRankedProjectsOnCv,
    separateExperienceAndProjects,
    dedupeExperienceByTheme,
    otherRoleBulletCap,
    projectSlotCap,
    defuseCompoundExperienceBullets,
    stripUnauthorizedClaimsFromCv,
    applyAtsSanitization,
    applyCanonicalCandidateTitle,
    ensureHabitarmosProfitFact,
    applyWordPressAtsFraming,
    reframeWordPressInAtsText,
    optimizeWordPressSkillsForAts,
    fetchAtsMemoryFragments,
    dedupeMemoryFragments,
    buildMemoryEvidenceForAts,
    stringifyAtsSourceForTailorPrompt,
    sanitizeOperationalMetricsForAts,
    sanitizeAtsText,
    bulletThemeIds,
    sortRoleTimelineDescending,
    periodEndSortKey,
    buildSupplementaryMentionsForJob,
    jdOverlapScore,
    mergeAtsHardSkills,
    dedupeOverlappingHardSkills,
    buildAtsEnsembleRefinePrompt,
    ensurePhcSemanticBulletOnCv,
    applyInterviewHonestLanguage,
    finalizeTailoredExperience,
    ensureFreelanceAlygenBulletsOnCv,
    filterDefensibleHardSkills,
    isShallowPhcReplicaBullet,
    buildPhcSemanticBulletFromMetrics,
    filterDefensibleSkillsOnCv,
    stripCompanyGrowthFromSummary,
    bulletHasForeignMetrics,
    extractClaimedMetricNumbers,
    HABITARMOS_REVENUE_FACT
};

module.exports = router;
