// Phone replies and phone photos. The AI sees every sender by display name (worked out from the stored id now):
//   Lily: where r u?
//   Sven: omw
//   Lily:

import { api, ctx } from './host.js';
import { USER, contactInfo, contactStateInfo, displayName } from './contacts.js';
import { DEFAULT_SYSTEM_PROMPT, settings } from './settings.js';
import { stripMobileHistory } from './history.js';
import { appendMessage, findMessage, store, threadOf, updateMessage } from './storage.js';
import { isViewing, notifyIncoming } from './notify.js';

let generating = false;
export const isGenerating = () => generating;

/** Status line and send button while a reply is written. */
function busy(on) {
    $('#npcbp-status').text(on ? 'typing...' : 'Online');
    $('#npcbp-send').prop('disabled', on);
}

function systemPrompt(contact) {
    const c = ctx();
    const raw = settings().systemPrompt ?? DEFAULT_SYSTEM_PROMPT;
    // {{char}} is the person you are texting, not the chat's character card.
    const text = String(raw).replace(/\{\{char\}\}/gi, displayName(contact));
    const sub = typeof c.substituteParams === 'function' ? c.substituteParams(text) : text;
    return sub.replace(/\{\{user\}\}/gi, displayName(USER));
}

/** Parse an optional `<state>{...}</state>` block at the end of a phone reply and strip it from the displayed text. */
export function parseReplyStateTag(raw) {
    const src = String(raw || '').trim();
    const m = src.match(/<state\b[^>]*>([\s\S]*?)(?:<\/state>|$)/i);
    if (!m) return { cleaned: src, statePatch: null };
    const cleaned = src.replace(m[0], '').replace(/\n{3,}/g, '\n\n').trim();
    const body = m[1].trim();
    if (!body) return { cleaned, statePatch: null };
    let parsed = null;
    if (typeof api.util?.parseJson === 'function') {
        const res = api.util.parseJson(body);
        if (res && typeof res === 'object' && !Array.isArray(res)) parsed = res;
    }
    if (!parsed) {
        try {
            const p = JSON.parse(body);
            if (p && typeof p === 'object' && !Array.isArray(p)) parsed = p;
        } catch { /* ignore malformed state block */ }
    }
    return { cleaned, statePatch: parsed };
}

/** Parse an LLM phone reply for an optional `[IMAGE: description]` tag. */
export function parseReplyImageTag(raw) {
    const src = String(raw || '').trim();
    const m = src.match(/\[\s*(?:image|photo|img|pic|picture)\s*:\s*([^\]]+)\]/i);
    if (!m) return { text: src, imageText: '' };
    const imageText = m[1].trim();
    const text = src.replace(m[0], '').replace(/\n{3,}/g, '\n\n').trim();
    return { text, imageText };
}

function formatMessageBody(m) {
    if (m?.imageText) return `[Sent an image: ${m.imageText}]${m.text ? ` ${m.text}` : ''}`;
    return m?.text || (m?.image ? '[Sent an image]' : '');
}

/** The prompt for a reply from `contact`, given the thread's messages up to the reply. */
export function buildPrompt(contact, messages, { regenerate = null, maxChatIndex = null } = {}) {
    const c = ctx();
    const name = displayName(contact);
    const user = displayName(USER);
    const count = Math.max(0, Number(settings().contextCount) || 0);
    const allChat = Array.isArray(c.chat) ? c.chat : [];
    const scopedChat = Number.isInteger(maxChatIndex) ? allChat.slice(0, Math.max(0, maxChatIndex)) : allChat;
    const recent = count
        ? scopedChat.filter(m => !m.is_system).slice(-count)
            .map(m => `${m.name || (m.is_user ? user : c.name2)}: ${stripMobileHistory(m.mes)}`)
            .filter(l => !/:\s*$/.test(l)).join('\n')
        : '';
    const info = contactInfo(contact);
    const liveState = contactStateInfo(contact);
    const nbSettings = api.getSettings?.() || {};
    const stateOptions = [
        Array.isArray(nbSettings.postures) && nbSettings.postures.length ? `Valid postures: ${nbSettings.postures.join(', ')}` : '',
        Array.isArray(nbSettings.states) && nbSettings.states.length ? `Valid moods ("state"): ${nbSettings.states.join(', ')}` : '',
        Array.isArray(nbSettings.conditions) && nbSettings.conditions.length ? `Valid clothing conditions: ${nbSettings.conditions.join(', ')}` : '',
    ].filter(Boolean).join('\n');
    const stateSection = liveState
        ? `\n\n--- CURRENT AUTHORITATIVE STATE OF ${name} (HIGHEST PRIORITY — ALWAYS OVERRIDES IN-PERSON CONTEXT) ---\n${liveState}\n(IMPORTANT: Treat the state above as absolute ground truth for ${name} right now, even if the background in-person context implies a different mood, posture, or outfit. Match ${name}'s tone, word choice, and any photo descriptions to this exact mood, posture, and clothing. If this reply or photo changes ${name}'s posture, mood, feelings, or outfit, end with <state>{...}</state> containing only the changed fields.${stateOptions ? `\n${stateOptions}` : ''})`
        : '';

    const lineOf = (m) => `${displayName(m.from, m.name)}: ${formatMessageBody(m)}`;
    const thread = messages.map(lineOf).join('\n');

    let header;
    let body = thread;
    let regenNote = '';
    if (regenerate) {
        const prev = formatMessageBody(regenerate).replace(/\s+/g, ' ').trim();
        if (!messages.length) {
            header = `--- ACTIVE PHONE TEXT THREAD (Write a fresh alternative version of ${name}'s opening text to ${user}) ---`;
            body = '(No prior texts yet — this is the very first message in the thread.)';
            regenNote = prev
                ? `\n[REGENERATING PREVIOUS MESSAGE: Replace ${name}'s previous draft ("${prev}") with a different take on this SAME opening beat. Do NOT continue the conversation, do NOT reply to the previous draft, and do NOT act as if ${name} already texted and got no answer.]`
                : `\n[REGENERATING PREVIOUS MESSAGE: Write a fresh opening text from ${name}. Do NOT act as if ${name} already texted and got no answer.]`;
        } else {
            header = `--- ACTIVE PHONE TEXT THREAD (Write a fresh alternative version of ${name}'s next text in reply to the thread below) ---`;
            regenNote = prev
                ? `\n[REGENERATING PREVIOUS MESSAGE: Replace ${name}'s previous draft ("${prev}") with a different take on this SAME beat in reply to the thread above. Do NOT continue past the previous draft or act as if it was already sent.]`
                : `\n[REGENERATING PREVIOUS MESSAGE: Write a different alternative reply to the thread above. Do NOT continue past the previous reply.]`;
        }
    } else if (!messages.length) {
        header = `--- ACTIVE PHONE TEXT THREAD (Write ${name}'s opening text message to ${user}) ---`;
    } else {
        header = '--- ACTIVE PHONE TEXT THREAD (Reply directly to the latest text below) ---';
    }

    return `${systemPrompt(contact)}\n\n${info ? `${info}\n` : ''}--- RECENT IN-PERSON CONTEXT (Background only) ---\n${recent || '(None)'}${stateSection}\n\n${header}\n${body}${regenNote}\n${name}:`;
}

/**
 * A reply from `contact`. With `swipeOf` (a message id of theirs), a new version of that message from the thread before it;
 * otherwise a new message at the end of the thread.
 */
export async function generateReply(contact, { swipeOf = null, onUpdate = null } = {}) {
    if (generating || !contact || contact === USER) return;
    const c = ctx();
    const list = threadOf(contact) || [];
    let upTo = list.length;
    let regenerate = null;
    let maxChatIndex = null;
    if (swipeOf !== null) {
        const f = findMessage(swipeOf);
        if (!f) return;
        upTo = f.index;
        regenerate = { text: f.msg.text || '', imageText: f.msg.imageText || '' };
        if (f.msg.src && Number.isInteger(f.msg.src.idx)) {
            maxChatIndex = f.msg.src.idx > 0 ? f.msg.src.idx : 1;
        } else if ((store()?.seed?.ids || []).includes(f.msg.id)) {
            const firstUser = (c.chat || []).findIndex(m => m?.is_user);
            if (firstUser > 0) maxChatIndex = firstUser;
        }
    }
    generating = true;
    busy(true);
    try {
        const prompt = buildPrompt(contact, list.slice(0, upTo), { regenerate, maxChatIndex });
        const user = displayName(USER);
        const reply = await c.generateRaw({ prompt, systemPrompt: '', stopStrings: [`\n${user}:`, '\nUser:'] });
        let raw = String(reply || '').trim();
        // A reply that starts with the contact's own name tag.
        const tag = `${displayName(contact)}:`;
        if (raw.startsWith(tag)) raw = raw.slice(tag.length).trim();
        if (!raw) return;
        const { cleaned, statePatch } = parseReplyStateTag(raw);
        const { text, imageText } = parseReplyImageTag(cleaned);
        if (!text && !imageText) return;
        if (statePatch && typeof api.updateInstanceState === 'function') {
            api.updateInstanceState(contact, statePatch);
        }
        if (swipeOf !== null) {
            updateMessage(swipeOf, (m) => {
                m.swipes = Array.isArray(m.swipes) ? m.swipes : [m.text || ''];
                const hadImages = Array.isArray(m.swipeImages) || !!m.imageText || !!imageText;
                if (hadImages) {
                    if (!Array.isArray(m.swipeImages)) {
                        m.swipeImages = m.swipes.map((_, i) => (i === (m.swipeId || 0) ? (m.imageText || '') : ''));
                    }
                    while (m.swipeImages.length < m.swipes.length) m.swipeImages.push('');
                    m.swipeImages.push(imageText || '');
                }
                m.swipes.push(text);
                m.swipeId = m.swipes.length - 1;
                m.text = text;
                if (imageText) m.imageText = imageText;
                else delete m.imageText;
            });
        } else {
            appendMessage(contact, {
                from: contact,
                text,
                imageText,
                swipes: [text],
                ...(imageText ? { swipeImages: [imageText] } : {}),
                swipeId: 0,
                unread: !isViewing(contact),
            });
            notifyIncoming(contact, [{ text, imageText }]);
        }
        onUpdate?.();
    } catch (e) {
        console.warn('[NPC Book — Phone] reply failed', e);
        toastr.error('Phone reply generation failed.', 'NPC Book — Phone');
    } finally {
        generating = false;
        busy(false);
    }
}

/** A photo from `contact`, made with SillyTavern's image generation (/sd). */
export async function generatePhoto(contact, onUpdate = null) {
    if (generating || !contact || contact === USER) return;
    const c = ctx();
    const recent = (threadOf(contact) || []).slice(-3).map(m => m.text).filter(Boolean).join(', ');
    const prompt = `${settings().imgPrompt} ${recent}`.trim();
    if (typeof c.executeSlashCommandsWithOptions !== 'function') { toastr.warning('Image generation (/sd) is not available.', 'NPC Book — Phone'); return; }
    generating = true;
    busy(true);
    try {
        toastr.info('Generating a phone photo...', 'NPC Book — Phone');
        const result = await c.executeSlashCommandsWithOptions(`/sd quiet=true ${prompt}`);
        if (result?.pipe) {
            appendMessage(contact, { from: contact, text: '', image: result.pipe, unread: !isViewing(contact) });
            notifyIncoming(contact, [{ image: result.pipe }]);
            onUpdate?.();
        }
    } catch (e) {
        console.warn('[NPC Book — Phone] photo failed', e);
        toastr.error('Phone photo generation failed.', 'NPC Book — Phone');
    } finally {
        generating = false;
        busy(false);
    }
}
