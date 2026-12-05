// ============================================================
// 📐 KNOWLEDGE PYRAMID API
// ============================================================

const express = require('express');
const router = express.Router();
const pyramid = require('../services/knowledge_pyramid_service');

router.get('/api/knowledge-pyramid', async (req, res) => {
    try {
        const sync = req.query.sync === '1' || req.query.sync === 'true';
        let stats = null;
        if (sync) {
            try {
                stats = await pyramid.syncFromProfile();
            } catch (syncErr) {
                stats = { upserted: 0, error: syncErr.message };
            }
        }
        const data = await pyramid.getPyramid();
        res.json({ success: true, stats, ...data });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

router.post('/api/knowledge-pyramid/sync', async (req, res) => {
    try {
        let stats;
        try {
            stats = await pyramid.syncFromProfile();
        } catch (syncErr) {
            stats = { upserted: 0, error: syncErr.message };
        }
        const data = await pyramid.getPyramid();
        res.json({ success: true, stats, ...data });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

router.patch('/api/knowledge-pyramid/:id', async (req, res) => {
    try {
        const { tier } = req.body || {};
        if (!tier) return res.status(400).json({ error: 'tier required' });
        const updated = await pyramid.setUserTier(parseInt(req.params.id, 10), tier, true);
        if (!updated) return res.status(404).json({ error: 'Item not found' });
        res.json({ success: true, item: updated });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

router.post('/api/knowledge-pyramid/items', async (req, res) => {
    try {
        const { label, tier, evidence } = req.body || {};
        if (!label) return res.status(400).json({ error: 'label required' });
        const item = await pyramid.addManualItem(label, tier, evidence);
        res.json({ success: true, item });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

module.exports = router;
