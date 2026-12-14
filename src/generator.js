// Phone replies and phone photos. The AI sees every sender by display name (worked out from the stored id now):
//   Lily: where r u?
//   Sven: omw
//   Lily:

import { ctx } from './host.js';
import { USER, contactInfo, displayName } from './contacts.js';
import { DEFAULT_SYSTEM_PROMPT, settings } from './settings.js';
import { stripMobileHistory } from './history.js';
import { appendMessage, findMessage, threadOf, updateMessage } from './storage.js';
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

/** Parse an LLM phone reply for an optional `[IMAGE: description]` tag. */
export function parseReplyImageTag(raw) {
    const src = String(raw || '').trim();
    const m = src.match(/\[\s*(?:image|photo|img|pic|picture)\s*:\s*([^\]]+)\]/i);
    if (!m) return { text: src, imageText: '' };
    const imageText = m[1].trim();
    const text = src.replace(m[0], '').replace(/\n{3,}/g, '\n\n').trim();
    return { text, imageText };
}

/** The prompt for a reply from `contact`, given the thread's messages up to the reply. */
export function buildPrompt(contact, messages) {
    const c = ctx();
    const name = displayName(contact);
    const count = Math.max(0, Number(settings().contextCount) || 0);
    const recent = count
        ? (c.chat || []).filter(m => !m.is_system).slice(-count)
            .map(m => `${m.name || (m.is_user ? displayName(USER) : c.name2)}: ${stripMobileHistory(m.mes)}`)
            .filter(l => !/:\s*$/.test(l)).join('\n')
        : '';
    const info = contactInfo(contact);
    const lineOf = (m) => {
        const who = displayName(m.from, m.name);
        if (m.imageText) return `${who}: [Sent an image: ${m.imageText}]${m.text ? ` ${m.text}` : ''}`;
        return `${who}: ${m.text || (m.image ? '[Sent an image]' : '')}`;
    };
    const thread = messages.map(lineOf).join('\n');
    return `${systemPrompt(contact)}\n\n${info ? `${info}\n` : ''}--- RECENT IN-PERSON CONTEXT (Background only) ---\n${recent || '(None)'}\n\n--- ACTIVE PHONE TEXT THREAD (Reply directly to the latest text below) ---\n${thread}\n${name}:`;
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
    if (swipeOf !== null) { const f = findMessage(swipeOf); if (!f) return; upTo = f.index; }
    generating = true;
    busy(true);
    try {
        const prompt = buildPrompt(contact, list.slice(0, upTo));
        const user = displayName(USER);
        const reply = await c.generateRaw({ prompt, systemPrompt: '', stopStrings: [`\n${user}:`, '\nUser:'] });
        let raw = String(reply || '').trim();
        // A reply that starts with the contact's own name tag.
        const tag = `${displayName(contact)}:`;
        if (raw.startsWith(tag)) raw = raw.slice(tag.length).trim();
        if (!raw) return;
        const { text, imageText } = parseReplyImageTag(raw);
        if (!text && !imageText) return;
        if (swipeOf !== null) {
            updateMessage(swipeOf, (m) => {
                m.swipes = Array.isArray(m.swipes) ? m.swipes : [m.text];
                m.swipes.push(text);
                m.swipeId = m.swipes.length - 1;
                m.text = text;
                if (imageText) m.imageText = imageText;
                else delete m.imageText;
            });
        } else {
            appendMessage(contact, { from: contact, text, imageText, swipes: [text], swipeId: 0, unread: !isViewing(contact) });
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
