import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import { access, copyFile, lstat, readdir, realpath, writeFile, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const runFile = promisify(execFile);
const modelPattern = /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,127}$/;

export function antigravityEnvironment() {
    const env = { ...process.env };
    for (const key of ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GOOGLE_GENAI_USE_VERTEXAI', 'GOOGLE_APPLICATION_CREDENTIALS']) delete env[key];
    return env;
}

export async function getAntigravityCommand(env) {
    const configured = env.ST_ANTIGRAVITY_EXECUTABLE;
    if (configured) {
        if (!path.isAbsolute(configured)) throw new Error('ST_ANTIGRAVITY_EXECUTABLE에 agy 실행 파일의 절대 경로를 지정해 주세요.');
        if (/\.[cm]?js$/i.test(configured)) return [process.execPath, configured];
        if (/\.(cmd|bat)$/i.test(configured)) throw new Error('ST_ANTIGRAVITY_EXECUTABLE에는 agy.exe 또는 실제 실행 파일 경로를 지정해 주세요.');
        return [configured];
    }
    if (process.platform !== 'win32') return ['agy'];
    for (const root of (env.Path ?? env.PATH ?? '').split(path.delimiter).filter(Boolean)) {
        const executable = path.join(root.replace(/^"|"$/g, ''), 'agy.exe');
        try { await access(executable, constants.R_OK); return [executable]; } catch (error) {
            if (!['ENOENT', 'EACCES'].includes(error.code)) throw error;
        }
    }
    throw new Error('안티그래비티 CLI를 설치하거나 ST_ANTIGRAVITY_EXECUTABLE에 agy.exe 경로를 지정해 주세요.');
}

function diagnostic(value) {
    return String(value ?? '').replace(/\x1b\[[0-9;]*m/g, '').replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 600);
}

function cliError(error) {
    if (error.code === 'ENOENT') return new Error('안티그래비티 CLI를 찾을 수 없습니다. SillyTavern 서버에서 agy 명령이 실행되는지 확인해 주세요.');
    const details = diagnostic(error.stderr || error.stdout || error.message);
    if (/authenticat|sign.?in|log.?in|credential/i.test(details)) {
        return new Error('SillyTavern을 실행하는 OS 계정에서 agy를 실행하고 Google 계정으로 로그인해 주세요.');
    }
    if (error.killed) return new Error('안티그래비티 응답 시간이 초과되었습니다.');
    return new Error(`안티그래비티 실행 실패${details ? ` — ${details}` : ''}`);
}

export function parseModels(stdout) {
    const clean = stdout.replace(/\x1b\[[0-9;]*m/g, '');
    const models = new Map();
    for (const line of clean.split(/\r?\n/)) {
        const match = line.replace(/[│┃]/g, ' ').trim().replace(/^[*›>]\s*/, '').match(/^(\S+)\s+(.+)$/);
        if (!match || !modelPattern.test(match[1]) || !/[./-]/.test(match[1]) || /^(?:model[-_]?id|slug|name|id)$/i.test(match[1])) continue;
        models.set(match[1], { id: match[1], name: match[2].trim(), reasoningEfforts: [] });
    }
    return [...models.values()];
}

export async function getAntigravityModels() {
    const env = antigravityEnvironment();
    const [command, ...prefix] = await getAntigravityCommand(env);
    try {
        const { stdout } = await runFile(command, [...prefix, 'models'], { env, timeout: 30_000, maxBuffer: 2 * 1024 * 1024, windowsHide: true });
        const models = parseModels(stdout);
        return { models, warning: models.length ? undefined : '모델 목록 형식을 읽지 못해 안티그래비티 기본 모델을 사용합니다.' };
    } catch (error) { throw cliError(error); }
}

export function parseResult(stdout) {
    try { return JSON.parse(stdout.trim()); } catch { /* Some launchers print notices before JSON. */ }
    for (const line of stdout.trim().split(/\r?\n/).reverse()) {
        try { const result = JSON.parse(line); if (result && typeof result === 'object') return result; } catch { /* Not JSON. */ }
    }
    throw new Error('안티그래비티의 JSON 결과를 읽지 못했습니다. 최신 공식 CLI인지 확인해 주세요.');
}

export async function requestAntigravity(job, prompt, model, effort) {
    const { runAntigravitySession } = await import('./antigravity-session.mjs');
    return runAntigravitySession(job, prompt, model, effort);
}


function within(root, file) {
    const relative = path.relative(root, file);
    return relative !== '' && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

export async function collectAntigravityPng(job, result) {
    const roots = [job.directory];
    for (const id of [result.conversationId, ...(result.conversationIds ?? [])]) {
        if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(id)) continue;
        const dirs = result.env.ST_ANTIGRAVITY_DATA_DIR ? [result.env.ST_ANTIGRAVITY_DATA_DIR]
            : [path.join(homedir(), '.gemini', 'antigravity-cli'), path.join(homedir(), '.gemini', 'antigravity')];
        for (const dataDir of dirs) roots.push(path.resolve(dataDir, 'brain', id));
    }
    const realRoots = (await Promise.all(roots.map(root => realpath(root).catch(() => undefined)))).filter(Boolean);
    async function eligible(file) {
        const stat = await lstat(file).catch(() => null);
        if (!stat?.isFile() || stat.size < 33 || stat.size > 64 * 1024 * 1024 || stat.mtimeMs < job.startedAt - 2000) return false;
        const actual = await realpath(file).catch(() => '');
        if (!actual || !realRoots.some(root => within(root, actual))) return false;
        const bytes = await readFile(actual);
        if (bytes.length < 33 || bytes.length > 64 * 1024 * 1024) return false;
        const png = bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) && bytes.subarray(12,16).toString() === 'IHDR' && bytes.subarray(-8,-4).toString() === 'IEND';
        const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 && bytes.at(-2) === 255 && bytes.at(-1) === 217;
        return png ? 'png' : jpeg ? 'jpg' : false;
    }
    if (job.state === 'complete') return true;
    const candidates = [];
    for (const file of [result.imagePath, ...(result.imagePaths ?? [])]) if (typeof file === 'string' && path.isAbsolute(file)) candidates.push(file);
    let remaining = 300;
    async function scan(root, depth = 0) {
        if (depth > 3 || remaining <= 0) return;
        const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
        for (const entry of entries) {
            if (--remaining < 0) break;
            const file = path.join(root, entry.name);
            if (entry.isFile() && /\.(png|jpe?g)$/i.test(entry.name) && !/^reference-/i.test(entry.name)) candidates.push(file);
            else if (entry.isDirectory() && !entry.name.startsWith('.')) await scan(file, depth + 1);
        }
    }
    for (const root of realRoots) await scan(root);
    for (const file of candidates) {
        const format = await eligible(file);
        if (format && path.resolve(file) !== job.file) {
            // Require two observations of an unchanged complete file before copying.
            const stat = await lstat(file);
            job.imageObservations ??= new Map();
            const signature = `${stat.size}:${stat.mtimeMs}`;
            const previous = job.imageObservations.get(file);
            job.imageObservations.set(file, signature);
            if (previous !== signature) continue;
            job.file = path.join(job.directory, `image.${format}`);
            job.mime = format === 'jpg' ? 'image/jpeg' : 'image/png';
            await copyFile(file, job.file, constants.COPYFILE_EXCL);
            return true;
        }
    }
    return false;
}
