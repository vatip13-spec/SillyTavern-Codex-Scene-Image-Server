import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { antigravityEnvironment, getAntigravityCommand, collectAntigravityPng } from './antigravity.mjs';
import { referenceInstruction } from './references.mjs';
import { buildGenerationBrief, generatorHandoff } from './generation-instructions.mjs';

export function imageAnswer(value) {
    if (value && typeof value === 'object') return value;
    if (typeof value !== 'string') return {};
    try { return JSON.parse(value); } catch {}
    for (const match of value.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)) {
        try { const data = JSON.parse(match[1]); if (data && typeof data === 'object') return data; } catch {}
    }
    return {};
}

export async function runAntigravitySession(job, prompt, model, effort) {
    const env = antigravityEnvironment();
    const [command, ...prefix] = await getAntigravityCommand(env);
    await writeFile(path.join(job.directory, 'visual-brief.txt'), buildGenerationBrief(prompt, referenceInstruction(job)), { flag: 'wx', mode: 0o600 });
    const args = [...prefix, '--input-format', 'stream-json', '--output-format', 'stream-json', '--mode', 'accept-edits', '--print-timeout', '10m'];
    if (model) args.push('--model', model);
    if (effort) args.push('--effort', effort);
    const result = { env, conversationIds: [], imagePaths: [], report: '' };
    const events = [];
    let stderr = '', terminalError, envelope, pendingTurn = true, turns = 1, lastTurn = Date.now(), imageActivity = false;
    const child = spawn(command, args, { cwd: job.directory, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    job.child = child;
    const reader = createInterface({ input: child.stdout });
    const clean = value => String(value ?? '').replace(/[\p{Cc}\p{Cf}]/gu, ' ').slice(0,1200);
    child.on('error', error => { terminalError = `안티그래비티 실행 실패: ${error.message}`; });
    child.stdin.on('error', error => { terminalError ??= `안티그래비티 입력 연결 종료: ${error.message}`; });
    child.stderr.setEncoding('utf8'); child.stderr.on('data', value => { stderr = (stderr + value).slice(-12000); });
    child.on('close', code => { terminalError ??= `안티그래비티 세션이 종료됐습니다 (코드 ${code}). ${clean(stderr)}`; });
    function send(text) {
        pendingTurn = true; lastTurn = Date.now();
        child.stdin.write(JSON.stringify({ event: 'user', message: { content: text } }) + '\n');
    }
    reader.on('line', line => {
        let event; try { event = JSON.parse(line); } catch { return; }
        const step = event.step_update;
        if (event.event === 'init') result.conversationId = event.conversation_id;
        if (step) {
            const tool = step.tool_info;
            events.push({ state: step.state, tool: step.tool_name, type: step.step_type, error: tool?.error, subagents: step.subagent_info?.subagents });
            if (events.length > 500) events.shift();
            if (/generate_image|image.generator/i.test(step.tool_name || tool?.name || '')) imageActivity = true;
            for (const sub of step.subagent_info?.subagents ?? []) {
                if (/image.generator/i.test(sub.type_name || '')) {
                    imageActivity = true;
                    if (!result.conversationIds.includes(sub.conversation_id)) result.conversationIds.push(sub.conversation_id);
                }
            }
            const output = imageAnswer(tool?.output);
            if (typeof output.imagePath === 'string') result.imagePaths.push(output.imagePath);
            if (tool?.error) result.report = clean(JSON.stringify(tool.error));
        }
        if (event.event === 'result') {
            envelope = event.result; pendingTurn = false; lastTurn = Date.now();
            result.conversationId = envelope?.conversation_id || result.conversationId;
            const answer = imageAnswer(envelope?.structured_output || envelope?.response);
            if (typeof answer.imagePath === 'string' && answer.imagePath) result.imagePaths.push(answer.imagePath);
            result.report = clean(envelope?.error || answer.error || envelope?.response || result.report);
            if (envelope?.status && envelope.status !== 'SUCCESS') terminalError = `안티그래비티 작업 실패: ${result.report}`;
        }
    });
    send([
        'Read visual-brief.txt and generate exactly one image with the built-in image generator.',
        generatorHandoff,
        `Use image name scene_${job.id.replace(/-/g,'_')}. PNG or JPEG output is acceptable.`,
        'Pass character reference paths to generate_image ImagePaths, including when delegating to image-generator.',
        'Wait for the image-generator subagent to finish and verify the real image file exists before returning success. Dispatching a subagent is not completion. Never invent a file path.',
        'Return JSON with imagePath (existing absolute path only) and error. If generation fails, report its actual error.',
        'Use built-in generation only; do not draw with code, call external APIs, install packages or change settings.',
    ].join(' '));
    try {
        const deadline = Date.now() + 10 * 60 * 1000;
        while (Date.now() < deadline) {
            if (terminalError) throw new Error(terminalError);
            if (!pendingTurn && await collectAntigravityPng(job, result)) return result;
            if (!pendingTurn && Date.now() - lastTurn > 4000 && turns < 3) {
                turns++;
                send('Continue the existing image generation task only. Do not start another image generation. Wait for the existing image-generator subagent result, check its actual saved file, and return its existing absolute imagePath or the actual failure reason. A previous statement that you dispatched the task is not a completed image.');
            } else if (!pendingTurn && turns >= 3 && Date.now() - lastTurn > (imageActivity ? 60000 : 6000)) {
                throw new Error(`안티그래비티가 실제 이미지 파일을 제공하지 않았습니다. ${imageActivity ? '이미지 도구/서브에이전트 실행은 감지했습니다.' : '실행 이벤트에서 이미지 도구/서브에이전트를 확인하지 못했습니다.'} 응답: ${result.report}`);
            }
            await new Promise(resolve => setTimeout(resolve, 1000));
        }
        throw new Error(`안티그래비티 이미지 생성 대기시간을 초과했습니다. 마지막 응답: ${result.report}`);
    } finally {
        await writeFile(path.join(job.directory, 'antigravity-diagnostic.json'), JSON.stringify({ events, result: envelope, stderr, imageActivity, turns }, null, 2), { mode: 0o600 }).catch(() => {});
        child.stdin.end();
        if (child.exitCode === null) child.kill();
        reader.close(); job.child = undefined;
    }
}
