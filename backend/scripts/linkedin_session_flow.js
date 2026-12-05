// Login LinkedIn + captura li_at (companion / watchdog)
const http = require('http');
const path = require('path');
const os = require('os');
const fs = require('fs');
const { chromium } = require('playwright');

const BACKEND_URL = process.env.NEURAL_BACKEND_URL || 'http://127.0.0.1:3004';

function loadEnvFiles() {
    try {
        require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });
        require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
    } catch (_) {}
}

function getLoginCredentials() {
    loadEnvFiles();
    const email = (process.env.LINKEDIN_LOGIN_EMAIL || process.env.LINKEDIN_TEST_EMAIL || '').trim();
    const password = (process.env.LINKEDIN_LOGIN_PASSWORD || process.env.LINKEDIN_TEST_PASSWORD || '').trim();
    if (!email || !password || password.length < 4) return null;
    return { email, password };
}

function syncTokenToBackend(token, allCookies) {
    return new Promise((resolve, reject) => {
        const postData = JSON.stringify({ token, allCookies: allCookies || [] });
        const req = http.request(`${BACKEND_URL}/api/auth/linkedin/token`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(postData)
            }
        }, (res) => {
            let body = '';
            res.on('data', (c) => (body += c));
            res.on('end', () => {
                if (res.statusCode >= 200 && res.statusCode < 300) resolve({ ok: true, body });
                else reject(new Error(`Backend sync HTTP ${res.statusCode}: ${body}`));
            });
        });
        req.on('error', reject);
        req.write(postData);
        req.end();
    });
}

async function tryFillLinkedInLogin(page, email, password) {
    await page.goto('https://www.linkedin.com/login', { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.waitForTimeout(1200);

    const user = page.locator('input#username, input[name="session_key"]').first();
    const pass = page.locator('input#password, input[name="session_password"]').first();
    if (!(await user.count())) {
        return { filled: false, reason: 'login_form_not_found' };
    }
    await user.fill(email);
    await pass.fill(password);
    const submit = page.locator('button[type="submit"], button[data-litms-control-urn="login-submit"]').first();
    await submit.click();
    await page.waitForTimeout(4000);

    const url = page.url();
    if (url.includes('/checkpoint/') || url.includes('challenge')) {
        return { filled: true, needsManual: true, reason: 'checkpoint_or_2fa' };
    }
    return { filled: true, needsManual: false };
}

async function waitForLiAt(context, maxMs = 120000) {
    const start = Date.now();
    while (Date.now() - start < maxMs) {
        const cookies = await context.cookies(['https://www.linkedin.com', 'https://linkedin.com']);
        const liAt = cookies.find((c) => c.name === 'li_at');
        if (liAt?.value?.length > 20) {
            return { token: liAt.value, cookies };
        }
        await new Promise((r) => setTimeout(r, 1000));
    }
    return null;
}

/**
 * @param {{ headless?: boolean, autoCredentials?: boolean }} opts
 */
async function runLinkedInSessionCapture(opts = {}) {
    const creds = opts.autoCredentials !== false ? getLoginCredentials() : null;
    const headless = opts.headless ?? (process.env.LINKEDIN_AUTO_LOGIN_HEADLESS !== 'false');
    const tmpUserDataDir = path.join(os.tmpdir(), `neural_chrome_login_${Date.now()}`);

    const context = await chromium.launchPersistentContext(tmpUserDataDir, {
        headless,
        channel: 'chrome',
        args: [
            '--disable-blink-features=AutomationControlled',
            '--no-first-run',
            '--no-default-browser-check',
            ...(headless ? [] : ['--start-maximized'])
        ],
        viewport: headless ? { width: 1280, height: 800 } : null
    });

    try {
        const page = context.pages().length ? context.pages()[0] : await context.newPage();
        await page.addInitScript(() => {
            Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
        });

        if (creds) {
            console.log('[SESSION] A preencher credenciais do .env (conta de teste)...');
            const fill = await tryFillLinkedInLogin(page, creds.email, creds.password);
            if (fill.needsManual) {
                console.log('[SESSION] LinkedIn pediu verificação extra (2FA/captcha). Completa na janela.');
            }
        } else {
            await page.goto('https://www.linkedin.com/login', { waitUntil: 'domcontentloaded' });
            console.log('[SESSION] Sem LINKEDIN_LOGIN_EMAIL/PASSWORD no .env — login manual.');
        }

        const captured = await waitForLiAt(context, creds ? 180000 : 300000);
        if (!captured) {
            return { success: false, message: 'Tempo esgotado sem cookie li_at.' };
        }

        await syncTokenToBackend(captured.token, captured.cookies);
        console.log('[SESSION] li_at sincronizado com o backend.');
        return { success: true, message: 'Sessão LinkedIn capturada e guardada no vault.' };
    } finally {
        try {
            await context.close();
        } catch (_) {}
        try {
            fs.rmSync(tmpUserDataDir, { recursive: true, force: true });
        } catch (_) {}
    }
}

module.exports = {
    loadEnvFiles,
    getLoginCredentials,
    syncTokenToBackend,
    runLinkedInSessionCapture,
    BACKEND_URL
};
