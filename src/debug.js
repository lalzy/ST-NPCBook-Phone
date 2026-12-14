// Parser debug box (as in ST Phone Chat): pick a chat message, see its text, Force Parse its "phone" block. Force Parse
// removes the block from that message and replaces the phone's content with it.

import { ctx, esc } from './host.js';
import { extractPhone, forceSeed, resolveThreads } from './greeting.js';
import { getLastSentPrompt } from './generator.js';

const box = () => document.getElementById('npcbp-debug-box');
const chat = () => (Array.isArray(ctx().chat) ? ctx().chat : []);

function fillSelect() {
    const sel = $('#npcbp-debug-msg');
    const prev = sel.val();
    sel.empty();
    const c = chat();
    if (!c.length) { sel.append('<option value="0">Message #0 (empty)</option>'); return; }
    c.forEach((m, i) => sel.append(`<option value="${i}">#${i} (${esc(m?.name || (m?.is_user ? 'User' : 'Char'))}): ${esc(String(m?.mes || '').replace(/\s+/g, ' ').slice(0, 32) || '[empty]')}</option>`));
    sel.val(prev !== undefined && prev !== null && Number(prev) < c.length ? prev : String(c.length - 1));
}

function loadSelected() {
    const i = Number($('#npcbp-debug-msg').val() ?? chat().length - 1);
    $('#npcbp-debug-input').val(chat()[i]?.mes || '');
}

function forceParse(onAfter) {
    const i = Number($('#npcbp-debug-msg').val() ?? chat().length - 1);
    const src = String($('#npcbp-debug-input').val() ?? '');
    const out = $('#npcbp-debug-output');
    const ex = extractPhone(src);
    if (!ex.threads) {
        out.text(JSON.stringify({
            status: 'FAILED', targetMessageIndex: i, sourceLength: src.length, containsPhoneKey: /"phone"/i.test(src),
            reason: ex.error || 'No "phone" key with readable messages was found.',
        }, null, 2));
        return;
    }
    const msg = chat()[i];
    if (msg) {
        msg.mes = ex.cleaned;
        if (Array.isArray(msg.swipes) && msg.swipes.length) msg.swipes[msg.swipe_id ?? 0] = ex.cleaned;
        try { ctx().updateMessageBlock(i, msg); } catch { /* not rendered */ }
        ctx().saveChat?.();
    }
    forceSeed(ex.threads);
    $('#npcbp-debug-input').val(ex.cleaned);
    out.text(JSON.stringify({
        status: 'PARSED & APPLIED', targetMessageIndex: i, appliedToChat: !!msg,
        threads: resolveThreads(ex.threads), strippedValue: ex.raw, cleanedMessageText: ex.cleaned,
    }, null, 2));
    onAfter?.();
}

function showLastPrompt() {
    const last = getLastSentPrompt();
    const out = $('#npcbp-debug-output');
    if (!last) { out.text('No phone reply has been generated yet in this session.'); return; }
    const formatted = [
        `=== SYSTEM PROMPT (contact: ${last.contact}) ===`,
        last.systemPrompt || '(empty)',
        '',
        '=== MESSAGES ARRAY ===',
        ...(Array.isArray(last.prompt) ? last.prompt.map((m, i) => `[#${i} role=${m.role}]\n${m.content}`) : [String(last.prompt ?? '')]),
    ].join('\n\n');
    out.text(formatted);
}

export function openDebugBox(onAfter) {
    if (!box()) createDebugBox(onAfter);
    box().classList.remove('hidden');
    fillSelect();
    loadSelected();
    $('#npcbp-debug-output').text('Click "Force Parse" to read this message\'s "phone" block, or "Last Prompt" to inspect the last phone LLM request.');
}

export function createDebugBox(onAfter) {
    if (box()) return;
    const el = document.createElement('div');
    el.id = 'npcbp-debug-box';
    el.className = 'hidden';
    el.innerHTML = `
        <div id="npcbp-debug-header"><span>Phone debug</span><button type="button" id="npcbp-debug-close" title="Close">✕</button></div>
        <div id="npcbp-debug-body">
            <div class="npcbp-debug-controls"><select id="npcbp-debug-msg" title="Chat message"></select><button type="button" id="npcbp-force-parse">Force Parse</button><button type="button" id="npcbp-last-prompt">Last Prompt</button></div>
            <div><div class="npcbp-debug-label">Message text (editable test input):</div><textarea id="npcbp-debug-input" class="npcbp-debug-textarea"></textarea></div>
            <div><div class="npcbp-debug-label">Output:</div><pre id="npcbp-debug-output" class="npcbp-debug-output"></pre></div>
        </div>`;
    document.body.appendChild(el);
    $(el).on('click', '#npcbp-debug-close', () => el.classList.add('hidden'));
    $(el).on('change', '#npcbp-debug-msg', loadSelected);
    $(el).on('click', '#npcbp-force-parse', () => forceParse(onAfter));
    $(el).on('click', '#npcbp-last-prompt', showLastPrompt);
}
