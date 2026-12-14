// Phone replies and phone photos. The AI sees every sender by display name (worked out from the stored id now):
//   Lily: where r u?
//   Sven: omw
//   Lily:

import { api, ctx } from './host.js';
import { USER, contactInfo, contactStateInfo, displayName } from './contacts.js';
import { DEFAULT_SYSTEM_PROMPT, settings } from './settings.js';
import { stripMobileHistory } from './history.js';
import { computePhoneScene } from './phoneState.js';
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

/**
 * Parse an optional `<state>{...}</state>` (or `<npcs>[{...}]</npcs>`) block at the end of a phone reply
 * and strip it from the displayed text. Uses NPC Book's forgiving JSON parser.
 */
export function parseReplyStateTag(raw, contact = null) {
    const src = String(raw || '').trim();
    const m = src.match(/<(state|npcs)\b[^>]*>([\s\S]*?)(?:<\/\1>|$)/i);
    if (!m) return { cleaned: src, statePatch: null };
    const cleaned = src.replace(m[0], '').replace(/\n{3,}/g, '\n\n').trim();
    const body = m[2].trim();
    if (!body) return { cleaned, statePatch: null };
    let parsed = null;
    if (typeof api.util?.parseJson === 'function') {
        parsed = api.util.parseJson(body);
    }
    if (!parsed) {
        try { parsed = JSON.parse(body); } catch { /* ignore malformed block */ }
    }
    if (Array.isArray(parsed)) {
        const objs = parsed.filter(x => x && typeof x === 'object' && !Array.isArray(x));
        const norm = (v) => String(v ?? '').trim().toLowerCase();
        const match = contact ? objs.find(x => norm(x.id) === norm(contact) || norm(x.name) === norm(displayName(contact))) : null;
        parsed = match || (objs.length === 1 ? objs[0] : null);
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) parsed = null;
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

/**
 * Build the `system` prompt sent to `generateRaw` (mirrors SillyTavern's Prompt Manager top block):
 * Phone system prompt → Story Scenario → Current Character Sheet (<char>) → Tracking Rules.
 */
export function buildSystemPrompt(contact, { scene = null } = {}) {
    const c = ctx();
    const name = displayName(contact);
    const parts = [systemPrompt(contact)];

    // Include the active character card's scenario (if any) so the premise is never lost past contextCount.
    const ch = !c.groupId ? c.characters?.[c.characterId] : null;
    const rawScenario = String(ch?.scenario || '').trim();
    const scenario = rawScenario
        ? (typeof c.substituteParams === 'function' ? c.substituteParams(rawScenario) : rawScenario)
        : '';
    if (scenario) parts.push(`--- STORY SCENARIO ---\n${scenario}`);

    const liveState = contactStateInfo(contact, scene);
    const info = liveState.startsWith('<char') ? '' : contactInfo(contact);
    if (info) parts.push(info);
    if (liveState) {
        const trackingRules = typeof api.buildTrackingRules === 'function'
            ? api.buildTrackingRules({ excludeExtIds: ['phone'] })
            : '';
        parts.push(
            `--- CURRENT CHARACTER SHEET: ${name} ---\n${liveState}\n`
            + `(Live state fields above — <state> mood/posture, <feelings>, <wearing>, <wardrobe>, <relationships> — are ${name}'s exact current state right now and take priority over earlier descriptions of their mood, posture, or clothing. They do NOT override the main story's plot, events, or what ${name} knows/doesn't know.)\n`
            + `If your reply or photo changes ANYTHING tracked for ${name} — posture, mood ("state"), feelings, clothing ("outfit"), wardrobe, relationships, details, or any custom field — append ONE <state>{...}</state> JSON object at the very end with ONLY the changed fields. Leave <state> out completely if nothing changed.`
            + (trackingRules ? `\n\nTracking Rules (same format as main chat, inside <state>{...}</state>):\n${trackingRules}` : ''),
        );
    }

    return parts.filter(Boolean).join('\n\n');
}

/**
 * Build real multi-turn Chat Completion messages (`[{ role, content }]`) for `generateRaw`, matching how
 * SillyTavern's main chat sends context history:
 *   1. Main-chat messages as real `user` / `assistant` turns (active canon).
 *   2. A lightweight `system` transition into the phone thread.
 *   3. Phone thread messages as real `user` / `assistant` turns.
 *   4. Optional post-history `system` instruction (for regenerating or opening a thread).
 */
export function buildPromptMessages(contact, messages, { regenerate = null, maxChatIndex = null } = {}) {
    const c = ctx();
    const name = displayName(contact);
    const user = displayName(USER);
    const out = [];

    const count = Math.max(0, Number(settings().contextCount) || 0);
    const allChat = Array.isArray(c.chat) ? c.chat : [];
    const scopedChat = Number.isInteger(maxChatIndex) ? allChat.slice(0, Math.max(0, maxChatIndex)) : allChat;
    const recentChat = count ? scopedChat.filter(m => m && !m.is_system).slice(-count) : [];

    for (const m of recentChat) {
        const content = stripMobileHistory(m.mes);
        if (!content) continue;
        out.push({ role: m.is_user ? 'user' : 'assistant', content });
    }

    out.push({
        role: 'system',
        content: `[PHONE TEXT THREAD: The story continues below via smartphone text messages between ${name} and ${user}. Output ONLY ${name}'s next text message (plus optional [IMAGE: ...] and <state>...</state>).]`,
    });

    for (const m of messages || []) {
        const body = formatMessageBody(m);
        if (!body) continue;
        const isUser = m.from === USER;
        // If another NPC sent a text in this thread, prefix their display name so the model knows who spoke.
        const content = (!isUser && m.from !== contact) ? `${displayName(m.from, m.name)}: ${body}` : body;
        out.push({ role: isUser ? 'user' : 'assistant', content });
    }

    if (regenerate) {
        const prev = formatMessageBody(regenerate).replace(/\s+/g, ' ').trim();
        if (!messages?.length) {
            out.push({
                role: 'user',
                content: prev
                    ? `[REGENERATE OPENING TEXT: Write a fresh alternative version of ${name}'s opening text message to ${user}, replacing the previous draft ("${prev}") on this SAME beat. Do NOT continue the conversation or act as if ${name} already texted and got no answer.]`
                    : `[REGENERATE OPENING TEXT: Write a fresh opening text message from ${name} to ${user}. Do NOT act as if ${name} already texted and got no answer.]`,
            });
        } else {
            out.push({
                role: 'system',
                content: prev
                    ? `[REGENERATE PREVIOUS REPLY: Write a fresh alternative version of ${name}'s reply to the latest text above, replacing the previous draft ("${prev}") on this SAME beat. Do NOT continue past the previous draft or act as if it was already sent.]`
                    : `[REGENERATE PREVIOUS REPLY: Write a different alternative reply from ${name} to the latest text above. Do NOT continue past the previous reply.]`,
            });
        }
    } else if (!messages?.length) {
        out.push({
            role: 'user',
            content: `[Write ${name}'s opening text message to ${user} following the story above.]`,
        });
    }

    return out;
}

/** String representation helper (kept for debugging/tests). */
export function buildPrompt(contact, messages, opts = {}) {
    const sys = buildSystemPrompt(contact, { scene: opts.scene ?? null });
    const turns = buildPromptMessages(contact, messages, opts);
    return [{ role: 'system', content: sys }, ...turns].map(m => `[${m.role}]\n${m.content}`).join('\n\n');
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
        const prior = list.slice(0, upTo);
        // Compute staged phone state strictly BEFORE swipeOf (or current staged phone state for a new reply).
        const { scene: phoneScene } = computePhoneScene({ beforeId: swipeOf });
        const sysPrompt = buildSystemPrompt(contact, { scene: phoneScene });
        const promptMessages = buildPromptMessages(contact, prior, { regenerate, maxChatIndex });
        const user = displayName(USER);
        const reply = await c.generateRaw({ prompt: promptMessages, systemPrompt: sysPrompt, stopStrings: [`\n${user}:`, '\nUser:'] });
        let raw = String(reply || '').trim();
        // A reply that starts with the contact's own name tag.
        const tag = `${displayName(contact)}:`;
        if (raw.startsWith(tag)) raw = raw.slice(tag.length).trim();
        if (!raw) return;
        const { cleaned, statePatch } = parseReplyStateTag(raw, contact);
        const { text, imageText } = parseReplyImageTag(cleaned);
        if (!text && !imageText) return;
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
                const hadStates = Array.isArray(m.swipeStates) || !!m.statePatch || !!statePatch;
                if (hadStates) {
                    if (!Array.isArray(m.swipeStates)) {
                        m.swipeStates = m.swipes.map((_, i) => (i === (m.swipeId || 0) ? (m.statePatch ? structuredClone(m.statePatch) : null) : null));
                    }
                    while (m.swipeStates.length < m.swipes.length) m.swipeStates.push(null);
                    m.swipeStates.push(statePatch ? structuredClone(statePatch) : null);
                }
                m.swipes.push(text);
                m.swipeId = m.swipes.length - 1;
                m.text = text;
                if (imageText) m.imageText = imageText;
                else delete m.imageText;
                if (statePatch) m.statePatch = structuredClone(statePatch);
                else delete m.statePatch;
            });
        } else {
            appendMessage(contact, {
                from: contact,
                text,
                imageText,
                statePatch,
                swipes: [text],
                ...(imageText ? { swipeImages: [imageText] } : {}),
                ...(statePatch ? { swipeStates: [statePatch] } : {}),
                swipeId: 0,
                unread: !isViewing(contact),
            });
            notifyIncoming(contact, [{ text, imageText }]);
        }
        api.refreshScene?.();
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
