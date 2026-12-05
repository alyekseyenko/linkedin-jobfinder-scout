// ============================================================
// Mantém o Desktop Companion (porta 3009) sempre disponível no Windows
// + renovação automática da sessão LinkedIn quando configurado no .env
// ============================================================

const http = require('http');
const path = require('path');
const { spawn } = require('child_process');
const { loadEnvFiles, getLoginCredentials, BACKEND_URL } = require('./linkedin_session_flow');

loadEnvFiles();

const PORT = 3009;
const CHECK_MS = 8000;
const SESSION_CHECK_MS = Math.max(
    30 * 60 * 1000,
    (parseFloat(process.env.LINKEDIN_AUTO_REFRESH_HOURS || '6') || 6) * 60 * 60 * 1000
);
const COMPANION_SCRIPT = path.join(__dirname, 'desktop_companion.js');

let child = null;
let starting = false;
let lastSessionRefresh = 0;
let sessionRefreshInFlight = false;

function healthCheck() {
    return new Promise((resolve) => {
        const req = http.get(`http://127.0.0.1:${PORT}/health`, (res) => {
            resolve(res.statusCode === 200);
        });
        req.on('error', () => resolve(false));
        req.setTimeout(2500, () => {
            req.destroy();
            resolve(false);
        });
    });
}

function spawnCompanion() {
    if (starting || (child && child.exitCode === null)) return;
    starting = true;
    console.log(`[WATCHDOG] A arrancar companion na porta ${PORT}…`);

    child = spawn(process.execPath, [COMPANION_SCRIPT], {
        stdio: 'inherit',
        cwd: path.join(__dirname, '..'),
        env: process.env
    });

    child.on('exit', (code) => {
        starting = false;
        child = null;
        if (code === 0) {
            console.log('[WATCHDOG] Companion terminou (porta provavelmente já em uso — OK).');
        } else {
            console.log(`[WATCHDOG] Companion saiu com código ${code}; nova tentativa em ${CHECK_MS / 1000}s.`);
        }
    });

    child.on('error', (err) => {
        starting = false;
        child = null;
        console.error('[WATCHDOG] Erro ao spawn:', err.message);
    });
}

function fetchSessionHealth() {
    return new Promise((resolve) => {
        const req = http.get(`${BACKEND_URL}/api/auth/linkedin/session-health`, (res) => {
            let body = '';
            res.on('data', (c) => (body += c));
            res.on('end', () => {
                try {
                    resolve(JSON.parse(body));
                } catch {
                    resolve({ healthy: false });
                }
            });
        });
        req.on('error', () => resolve({ healthy: false }));
        req.setTimeout(15000, () => {
            req.destroy();
            resolve({ healthy: false });
        });
    });
}

function postLoginAuto() {
    return new Promise((resolve) => {
        const req = http.request(
            `http://127.0.0.1:${PORT}/login-auto`,
            { method: 'POST', headers: { 'Content-Type': 'application/json' } },
            (res) => {
                let body = '';
                res.on('data', (c) => (body += c));
                res.on('end', () => {
                    try {
                        resolve(JSON.parse(body));
                    } catch {
                        resolve({ success: false });
                    }
                });
            }
        );
        req.on('error', (e) => resolve({ success: false, message: e.message }));
        req.write('{}');
        req.end();
    });
}

async function maybeRefreshSession() {
    if (!getLoginCredentials()) return;
    if (sessionRefreshInFlight) return;
    if (Date.now() - lastSessionRefresh < SESSION_CHECK_MS) return;

    const health = await fetchSessionHealth();
    lastSessionRefresh = Date.now();

    if (health.healthy) return;

    console.log('[WATCHDOG] Sessão LinkedIn desatualizada — login automático…');
    sessionRefreshInFlight = true;
    try {
        const ok = await healthCheck();
        if (!ok) spawnCompanion();
        await new Promise((r) => setTimeout(r, 3000));
        const res = await postLoginAuto();
        console.log('[WATCHDOG] Auto-refresh:', res.message || res.success);
    } finally {
        sessionRefreshInFlight = false;
    }
}

async function tick() {
    const ok = await healthCheck();
    if (!ok) spawnCompanion();
    else await maybeRefreshSession();
}

console.log('====================================================');
console.log('🛡️  NEURAL COMPANION WATCHDOG — porta', PORT);
if (getLoginCredentials()) {
    console.log('   Auto-refresh LinkedIn: ON (credenciais no .env)');
} else {
    console.log('   Auto-refresh: OFF — define LINKEDIN_LOGIN_EMAIL/PASSWORD no .env');
}
console.log('====================================================');

tick();
setInterval(tick, CHECK_MS);

process.on('SIGINT', () => {
    if (child) child.kill();
    process.exit(0);
});
