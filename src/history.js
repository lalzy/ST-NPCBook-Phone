// Sends the phone's new texts to the AI: on each of your chat messages, the texts since the last one are put in front of
// it as <mobile-history> XML (ST Phone Chat's format), with every sender written by display name, resolved from its id now.
//
//   <mobile-history with="Lily"><sender name="You" content="where r u?"/><sender name="Lily" content="omw"/></mobile-history>
//
// `with` names the contact of that thread (one block per thread that has new texts).

import { ctx, xa } from './host.js';
import { displayName } from './contacts.js';
import { commitPhoneStateToMain } from './phoneState.js';
import { activeCheckpoint, allMessages, recordCheckpoint } from './storage.js';

/** <mobile-history> blocks for messages ([{ ...message, contact }], oldest first), one per contact, in order of first text. */
export function formatMobileHistory(messages) {
    const groups = new Map();
    for (const m of messages) {
        if (!groups.has(m.contact)) groups.set(m.contact, []);
        groups.get(m.contact).push(m);
    }
    return [...groups.entries()].map(([contact, list]) => {
        const nodes = list.map((m) => {
            const name = xa(displayName(m.from, m.name));
            if (m.imageText) {
                const imgAttr = ` image-text="${xa(m.imageText)}"`;
                const txtAttr = m.text ? ` content="${xa(m.text)}"` : '';
                return `<sender name="${name}"${imgAttr}${txtAttr}/>`;
            }
            const content = xa(m.text || (m.image ? '[Sent an image]' : ''));
            return `<sender name="${name}" content="${content}"/>`;
        }).join('');
        return `<mobile-history with="${xa(displayName(contact))}">${nodes}</mobile-history>`;
    }).join('');
}

/** Put the unsent texts in front of your chat message at `index`, commit staged phone state to main chat, and remember what was sent. */
export function injectAt(index) {
    const chat = ctx().chat;
    if (!Array.isArray(chat) || index < 0 || index >= chat.length) return false;
    const msg = chat[index];
    if (!msg?.is_user) return false;
    const prior = activeCheckpoint(index).lastSentId;
    const unsent = allMessages().filter(m => m.id > prior);
    let last = prior;
    // Commit staged phone NPC state changes into main-chat state right as the phone log is sent.
    commitPhoneStateToMain();
    if (unsent.length) {
        const xml = formatMobileHistory(unsent);
        const text = typeof msg.mes === 'string' ? msg.mes : '';
        if (!text.startsWith('<mobile-history')) msg.mes = text ? `${xml} ${text}` : xml;
        last = unsent[unsent.length - 1].id;
    }
    recordCheckpoint(index, last);
    return true;
}

export function injectOnLatestUserMessage() {
    const chat = ctx().chat;
    if (!Array.isArray(chat)) return false;
    for (let i = chat.length - 1; i >= 0; i--) if (chat[i]?.is_user) return injectAt(i);
    return false;
}

/** Text without <mobile-history> blocks (for the story context of a phone reply, which shows the thread itself). */
export const stripMobileHistory = (text) => String(text ?? '').replace(/<mobile-history\b[^>]*>[\s\S]*?<\/mobile-history>\s*/gi, '').trim();
