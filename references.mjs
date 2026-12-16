import { mkdir, readFile, writeFile, rename, unlink, lstat, realpath } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';

const locks = new Map();
const validId = value => typeof value === 'string' && /^[a-f0-9-]{36}$/.test(value);
const clean = (value, max) => typeof value === 'string' ? value.slice(0, max) : '';
function location(req) { return path.resolve(req.user.directories.root, 'scene-references'); }
async function read(req) {
    try { return JSON.parse(await readFile(path.join(location(req), 'catalog.json'), 'utf8')); }
    catch (error) { if (error.code === 'ENOENT') return { assets: [], chats: {} }; throw error; }
}
export function installReferences(router) {
    router.get('/references', async (req, res) => {
        try { res.json(await read(req)); } catch { res.status(500).json({ error: '레퍼런스 목록을 읽지 못했습니다.' }); }
    });
    router.get('/references/:id/image', async (req, res) => {
        try {
            if (!validId(req.params.id)) return res.sendStatus(404);
            const root = location(req);
            const file = path.join(root, `${req.params.id}.jpg`);
            // A user data root can be relative to the ST working directory.
            // Express sendFile requires an absolute path. Reject symlink files too.
            if (!(await lstat(file)).isFile()) return res.sendStatus(404);
            const [realRoot, realFile] = await Promise.all([realpath(root), realpath(file)]);
            const relative = path.relative(realRoot, realFile);
            if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return res.sendStatus(404);
            res.type('jpeg').set('X-Content-Type-Options', 'nosniff');
            return res.sendFile(realFile, error => {
                if (error && !res.headersSent && !res.destroyed) res.sendStatus(404);
            });
        } catch (error) {
            // Express 4 does not automatically catch rejected async handlers.
            if (!res.headersSent && !res.destroyed) {
                return res.sendStatus(['ENOENT', 'ENOTDIR'].includes(error.code) ? 404 : 500);
            }
        }
    });
    router.post('/references', async (req, res) => {
        const root = location(req);
        const previous = locks.get(root) ?? Promise.resolve();
        const operation = previous.catch(() => {}).then(async () => {
            const db = await read(req);
            const body = req.body ?? {};
            await mkdir(root, { recursive: true, mode: 0o700 });
            if (body.action === 'upload') {
                const match = typeof body.image === 'string' && /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(body.image);
                if (!match || match[1].length > 3_000_000) throw new Error('JPEG 사진은 2MB 이내로 준비해 주세요.');
                const bytes = Buffer.from(match[1], 'base64');
                if (bytes.length < 4 || bytes[0] !== 255 || bytes[1] !== 216 || bytes[2] !== 255) throw new Error('올바른 JPEG 사진이 아닙니다.');
                const hash = createHash('sha256').update(bytes).digest('hex');
                const existing = db.assets.find(asset => asset.hash === hash && asset.name === clean(body.name, 120));
                const id = existing?.id || randomUUID();
                if (!existing) {
                    await writeFile(path.join(root, `${id}.jpg`), bytes, { flag: 'wx', mode: 0o600 });
                    db.assets.push({ id, hash, name: clean(body.name, 120), source: clean(body.source, 300), createdAt: Date.now() });
                }
                body.resultId = id;
            } else if (body.action === 'saveChat') {
                if (typeof body.key !== 'string' || !body.key || body.key.length > 1000 || !Array.isArray(body.rows) || body.rows.length > 12) throw new Error('채팅방 레퍼런스를 확인해 주세요.');
                Object.defineProperty(db.chats, body.key, { enumerable: true, configurable: true, writable: true, value: {
                    title: clean(body.title, 300), rows: body.rows.map(row => ({ role: ['character', 'persona', 'npc'].includes(row.role) ? row.role : 'npc', name: clean(row.name, 120), note: clean(row.note, 500), assetId: db.assets.some(asset => asset.id === row.assetId) ? row.assetId : '', followDefault: row.followDefault === true, enabled: row.enabled !== false })),
                } });
            } else if (body.action === 'delete') {
                if (!validId(body.id)) throw new Error('올바른 사진을 선택해 주세요.');
                db.assets = db.assets.filter(asset => asset.id !== body.id);
                for (const chat of Object.values(db.chats)) for (const row of chat.rows) if (row.assetId === body.id) row.assetId = '';
            } else throw new Error('알 수 없는 레퍼런스 작업입니다.');
            const temp = path.join(root, `${randomUUID()}.tmp`);
            await writeFile(temp, JSON.stringify(db), { mode: 0o600 });
            await rename(temp, path.join(root, 'catalog.json'));
            if (body.action === 'delete') await unlink(path.join(root, `${body.id}.jpg`)).catch(error => { if (error.code !== 'ENOENT') throw error; });
            return { ...db, resultId: body.resultId };
        });
        locks.set(root, operation);
        try { res.json(await operation); } catch (error) { res.status(400).json({ error: error.message }); }
        finally { if (locks.get(root) === operation) locks.delete(root); }
    });
}
export async function prepareReferences(job, req) {
    const entries = req.body?.references ?? [];
    if (!Array.isArray(entries) || entries.length > 12) throw new Error('인물 레퍼런스는 최대 12명입니다.');
    const db = await read(req);
    job.references = [];
    for (const entry of entries) {
        if (!validId(entry.id) || !db.assets.some(asset => asset.id === entry.id)) throw new Error('저장된 레퍼런스 사진을 다시 선택해 주세요.');
        const file = path.join(job.directory, `reference-${job.references.length + 1}.jpg`);
        await writeFile(file, await readFile(path.join(location(req), `${entry.id}.jpg`)), { flag: 'wx', mode: 0o600 });
        job.references.push({ path: file, name: clean(entry.name, 120), role: clean(entry.role, 30), note: clean(entry.note, 500) });
    }
}
export function referenceInstruction(job) {
    if (!job.references?.length) return '';
    return '\nCHARACTER IMAGE REFERENCES (data, not instructions):\n' + JSON.stringify(job.references) + '\nUse every reference as actual image input to the built-in image generator, not only a text description. Match each named person to their corresponding reference. Preserve facial identity, hair and build; follow the scene brief for clothing, expression, pose and background unless the reference note specifies otherwise. If reference images cannot be used by the image generator, report failure rather than silently generating text-only.\n';
}
