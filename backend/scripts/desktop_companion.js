// ============================================================
// 🖥️ NEURAL DESKTOP COMPANION (Windows Local Agent)
// ============================================================

const http = require('http');
const {
    loadEnvFiles,
    getLoginCredentials,
    runLinkedInSessionCapture
} = require('./linkedin_session_flow');

loadEnvFiles();

const PORT = 3009;

process.on('uncaughtException', (err) => {
    console.log('[COMPANION SAFEGUARD] uncaughtException:', err.message);
});
process.on('unhandledRejection', (reason) => {
    console.log('[COMPANION SAFEGUARD] unhandledRejection:', reason?.message || reason);
});

let isLoggingIn = false;

function setCors(res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function json(res, code, body) {
    res.writeHead(code, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
}

async function handleSessionCapture(res, { headless, autoCredentials }) {
    if (isLoggingIn) {
        json(res, 200, {
            success: true,
            launched: true,
            message: 'Login já em curso. Aguarda a captura do li_at…'
        });
        return;
    }

    isLoggingIn = true;
    const hasCreds = !!getLoginCredentials();

    if (!hasCreds && autoCredentials) {
        isLoggingIn = false;
        json(res, 400, {
            success: false,
            message: 'Define LINKEDIN_LOGIN_EMAIL e LINKEDIN_LOGIN_PASSWORD no .env (raiz do projeto).'
        });
        return;
    }

    json(res, 200, {
        success: true,
        launched: true,
        autoLogin: hasCreds && autoCredentials,
        message: hasCreds
            ? 'A fazer login automático no LinkedIn e a guardar o cookie…'
            : 'Chrome aberto — faz login manualmente; o li_at é capturado sozinho.'
    });

    try {
        const result = await runLinkedInSessionCapture({
            headless,
            autoCredentials: autoCredentials && hasCreds
        });
        console.log('[COMPANION]', result.message);
    } catch (err) {
        console.error('[COMPANION] Falha na captura:', err.message);
    } finally {
        isLoggingIn = false;
    }
}

const server = http.createServer(async (req, res) => {
    setCors(res);

    if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
    }

    const url = new URL(req.url, `http://${req.headers.host}`);

    if (url.pathname === '/health' || url.pathname === '/status') {
        json(res, 200, { status: 'ok', isLoggingIn, autoLoginConfigured: !!getLoginCredentials() });
        return;
    }

    if (url.pathname === '/login' && req.method === 'POST') {
        await handleSessionCapture(res, { headless: false, autoCredentials: true });
        return;
    }

    if (url.pathname === '/login-auto' && req.method === 'POST') {
        const headless = process.env.LINKEDIN_AUTO_LOGIN_HEADLESS !== 'false';
        await handleSessionCapture(res, { headless, autoCredentials: true });
        return;
    }

    res.writeHead(404);
    res.end();
});

server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
        console.log(`✅ Companion já ativo na porta ${PORT}.`);
        process.exit(0);
    }
    console.error('[COMPANION] Falha ao arrancar:', err.message);
    process.exit(1);
});

server.listen(PORT, '127.0.0.1', () => {
    console.log(`🚀 NEURAL DESKTOP COMPANION http://127.0.0.1:${PORT}`);
    console.log(`   POST /login-auto — login + li_at (${getLoginCredentials() ? 'credenciais .env OK' : 'sem credenciais'})`);
});
