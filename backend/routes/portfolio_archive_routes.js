const express = require('express');
const router = express.Router();
const portfolioArchiveService = require('../services/portfolio_archive_service');

router.get('/api/portfolio-archive/status', (req, res) => {
    try {
        const archive = portfolioArchiveService.loadArchive();
        res.json({
            success: true,
            archive_file: portfolioArchiveService.ARCHIVE_FILE,
            vector_source: portfolioArchiveService.VECTOR_SOURCE,
            sync_buckets: [...portfolioArchiveService.SYNC_BUCKETS],
            stats: archive.stats,
            items_total: (archive.items || []).length,
            items_for_sync: portfolioArchiveService.itemsForSync(archive).length
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

router.post('/api/portfolio-archive/sync', async (req, res) => {
    try {
        const result = await portfolioArchiveService.syncArchiveToVector();
        res.json({ success: true, ...result });
    } catch (err) {
        console.error('[PORTFOLIO ARCHIVE] Sync failed:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

module.exports = router;
