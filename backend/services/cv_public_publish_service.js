// Triggers public CV site rebuild on the host (see tre/scripts/publish-cv.mjs).
const { spawn } = require('child_process');
const fs = require('fs');

function triggerPublicCvPublish() {
    const script = process.env.CV_PUBLISH_SCRIPT;
    if (!script) return;
    if (!fs.existsSync(script)) {
        console.warn('[CV PUBLIC] CV_PUBLISH_SCRIPT not found:', script);
        return;
    }
    try {
        spawn(process.execPath, [script], {
            detached: true,
            stdio: 'ignore',
            windowsHide: true,
        }).unref();
        console.log('[CV PUBLIC] Triggered publish:', script);
    } catch (err) {
        console.warn('[CV PUBLIC] Publish spawn failed:', err.message);
    }
}

module.exports = { triggerPublicCvPublish };
