// Registers the Phone with NPC Book and wires SillyTavern's chat events.

import { EXT_ID, META_KEY, api, ctx } from './host.js';
import { USER, chatContacts, displayName, resolveContact } from './contacts.js';
import { processGreetings } from './greeting.js';
import { injectAt, injectOnLatestUserMessage } from './history.js';
import { notifyIncoming, refreshBadges, updateBadges } from './notify.js';
import { extractReplyTexts } from './payload.js';
import { computePhoneScene, savePhoneOverride } from './phoneState.js';
import { mountSettings, settings } from './settings.js';
import { appendMessage, dropStaleReplyTexts, reconcileWithChat, restoreReplyTexts, totalUnread } from './storage.js';
import { applyLayoutMode, createPhoneUI, isOpen, openPhone, registerWandButton, render, resetView, togglePhone } from './ui.js';

const ICON = 'fa-mobile-screen-button';


/** Everyone you can text, for the AI: `id (Name)`. */
const contactsForPrompt = () => chatContacts().map(c => (c.id === displayName(c.id) ? c.id : `${c.id} (${displayName(c.id)})`)).join(', ') || '(nobody yet)';

/**
 * Read the texts the AI sent in a reply (a <phone> block, or a "phone" key in a JSON block), put them on the phone and keep
 * them on that reply's swipe (so they roll back and come back with it). Returns the reply without them, or undefined.
 */
function takeReplyTexts(text, { messageIndex, swipeId }) {
    const { threads, cleaned } = extractReplyTexts(text, api.util.extractJsonKey, api.util?.parseJson);
    const src = { idx: messageIndex, swipe: swipeId ?? 0 };
    if (!threads.length) {
        if (dropStaleReplyTexts(src)) {
            const msg = ctx().chat?.[messageIndex];
            if (msg?.extra?.[META_KEY]) delete msg.extra[META_KEY].texts;
            if (Array.isArray(msg?.swipe_info) && msg.swipe_info[src.swipe]?.extra?.[META_KEY]) {
                delete msg.swipe_info[src.swipe].extra[META_KEY].texts;
            }
            setTimeout(() => { if (isOpen()) render(); refreshBadges(); }, 0);
        }
        return cleaned !== text ? cleaned : undefined;
    }
    const kept = [];
    for (const t of threads) {
        for (const m of t.messages) {
            const from = resolveContact(m.ref);
            if (from === USER) continue; // the AI does not write your texts
            const contact = (t.contact && resolveContact(t.contact) !== USER ? resolveContact(t.contact) : null) || from || m.ref;
            kept.push({ contact, from: from || m.ref, text: m.text, ...(m.image ? { image: m.image } : {}), ...(m.imageText ? { imageText: m.imageText } : {}), ...(from ? {} : { name: m.ref }) });
        }
    }
    // Swiped or regenerated: this swipe's earlier texts go first.
    dropStaleReplyTexts(src);
    const byContact = new Map();
    for (const k of kept) {
        appendMessage(k.contact, { ...k, swipes: [k.text || ''], ...(k.imageText ? { swipeImages: [k.imageText] } : {}), swipeId: 0, src, unread: true });
        if (!byContact.has(k.contact)) byContact.set(k.contact, []);
        byContact.get(k.contact).push(k);
    }
    const msg = ctx().chat?.[messageIndex];
    if (msg) {
        msg.extra = msg.extra || {};
        msg.extra[META_KEY] = { ...(msg.extra[META_KEY] || {}), texts: kept };
        if (Array.isArray(msg.swipe_info)) {
            const k = swipeId ?? 0;
            msg.swipe_info[k] = msg.swipe_info[k] || {};
            msg.swipe_info[k].extra = msg.swipe_info[k].extra || {};
            msg.swipe_info[k].extra[META_KEY] = { ...(msg.swipe_info[k].extra[META_KEY] || {}), texts: structuredClone(kept) };
        }
    }
    setTimeout(() => {
        for (const [contact, list] of byContact) notifyIncoming(contact, list);
        if (isOpen()) render();
    }, 0);
    return cleaned;
}

function definition() {
    const s = settings();
    const def = {
        id: EXT_ID,
        label: 'Phone',
        defaultData: () => ({}),
        // Before NPC Book reads a reply: take out the texts the AI sent.
        transformReply: (text, info) => (settings().llmTexts ? takeReplyTexts(text, info) : undefined),
        // The AI is told it can text you (Settings → "The AI can send texts").
        instructions: () => (settings().llmTexts ? String(settings().llmRule || '') : ''),
        placeholders: { PHONE_CONTACTS: contactsForPrompt },
        // While the phone overlay is open, NPC popups and the scene bar display the staged phone state.
        displayScene: () => {
            if (!isOpen()) return null;
            const { scene } = computePhoneScene();
            return scene ? { scene, label: 'Phone state', onSave: savePhoneOverride } : null;
        },
    };
    if (s.sceneButton) {
        def.sceneButton = {
            icon: () => `${ICON}${totalUnread() ? ' npcbp-unread' : ''}`,
            title: () => { const n = totalUnread(); return n ? `Phone (${n} new)` : 'Phone'; },
            onClick: () => togglePhone(),
        };
    }
    return def;
}

const refresh = () => { if (isOpen()) render(); refreshBadges(); };

/** After the chat lost or regained messages: roll back, drop texts of replies that are gone, bring back those that returned. */
function resync() {
    reconcileWithChat();
    dropStaleReplyTexts();
    restoreReplyTexts(META_KEY);
}

export async function register() {
    mountSettings((key) => {
        if (key === 'layoutMode') applyLayoutMode();
        if (key === 'sceneButton') api.registerExtension(definition());
        if (key === 'llmTexts' || key === 'llmRule') api.refreshPrompts();
        refresh();
    });
    api.registerExtension(definition());
    createPhoneUI();
    registerWandButton();

    const { eventSource, eventTypes: ev } = ctx();
    const greetings = () => processGreetings()
        .then((r) => { if (r?.open && !isOpen()) openPhone(); refresh(); })
        .catch(e => console.warn('[NPC Book — Phone] greeting', e));
    eventSource.on(ev.CHAT_CHANGED, () => { resetView(); resync(); greetings(); refresh(); });
    eventSource.on(ev.MESSAGE_RECEIVED, (id, type) => {
        if (type === 'first_message') { greetings(); return; }
        // NPC Book normally hands the reply over first (transformReply). When it did not, read a <phone> block left in it.
        setTimeout(() => {
            if (!settings().llmTexts) return;
            const c = ctx();
            const i = (c.chat || []).length - 1;
            const msg = c.chat?.[i];
            if (!msg || msg.is_user || !/<phone\b|"phone"\s*:/i.test(msg.mes || '')) return;
            const out = takeReplyTexts(msg.mes, { messageIndex: i, swipeId: msg.swipe_id ?? 0 });
            if (typeof out === 'string' && out !== msg.mes) {
                msg.mes = out;
                if (Array.isArray(msg.swipes) && msg.swipe_id !== undefined) msg.swipes[msg.swipe_id] = out;
                try { c.updateMessageBlock(i, msg); } catch { /* not rendered */ }
                c.saveChat?.();
            }
        }, 50);
    });
    eventSource.on(ev.MESSAGE_EDITED, (id) => {
        const chat = ctx().chat || [];
        if (chat[id] && !chat[id].is_user && chat.slice(0, id).every(m => !m.is_user)) greetings();
    });
    // A swipe on a greeting (alternate starts): that greeting's phone texts, and its "open" flag.
    eventSource.on(ev.MESSAGE_SWIPED, () => { resync(); greetings(); });
    eventSource.on(ev.MESSAGE_DELETED, () => { resync(); refresh(); });
    // Your chat message: the texts since your last one go in front of it as <mobile-history> (before it is shown and sent).
    eventSource.on(ev.MESSAGE_SENT, (index) => {
        const done = typeof index === 'number' ? injectAt(index) : injectOnLatestUserMessage();
        if (done) refresh();
    });
    // NPC Book may have started before this extension: read the open chat's greetings now.
    greetings();
    updateBadges();
}
