const { test, describe } = require('node:test');
const assert = require('node:assert');

const svc = require('../services/portfolio_archive_service');

describe('Portfolio archive (optional layer)', () => {
    test('jobWantsPortfolioArchive is false for Senior PM data roles', () => {
        assert.strictEqual(
            svc.jobWantsPortfolioArchive('Senior Product Manager', 'Store intelligence APIs data platform ERP'),
            false
        );
        assert.strictEqual(
            svc.jobWantsPortfolioArchive('Senior Product Manager', 'product design systems and design portfolio review'),
            true
        );
    });

    test('jobWantsPortfolioArchive is true for creative technologist roles', () => {
        assert.strictEqual(
            svc.jobWantsPortfolioArchive('Creative Technologist', 'generative art p5js interactive installations'),
            true
        );
    });

    test('itemsForSync excludes duplicate_of_current_cv bucket', () => {
        const items = svc.itemsForSync();
        assert.ok(items.length > 0);
        assert.ok(!items.some((i) => i.bucket === 'duplicate_of_current_cv'));
    });

    test('buildMemoryChunk marks optional archive context', () => {
        const chunk = svc.buildMemoryChunk({
            bucket: 'creative_archive_unique',
            tags: ['generative'],
            title: 'M0NK',
            date: '2025',
            url: 'https://example.com',
            use_when_jd: ['creative technologist']
        });
        assert.match(chunk, /optional angle/i);
        assert.match(chunk, /M0NK/);
    });

    test('searchForJob returns disabled without creative JD', async () => {
        const out = await svc.searchForJob('RevOps Engineer', 'HubSpot Salesforce pipelines', 3, {
            searchCandidateMemory: async () => []
        });
        assert.strictEqual(out.enabled, false);
        assert.deepStrictEqual(out.hits, []);
    });
});
