// The phone's per-chat store, in the chat's metadata (chatMetadata.npc_book_phone):
//   {
//     nextId,                                  message ids are unique across all threads, in the order sent
//     threads: { [contactId]: { messages: [{ id, from, text, image?, swipes?, swipeId?, name? }] } },
//     checkpoints: { "<chat index>:<send_date>": { lastSentId, messageIds } },
//     seed: { key, ids } | null                what a greeting's "phone" block put in, while it is untouched
//     unread: [id]                             messages to you that you have not seen yet
//     greetings: { [chat index]: { [swipe]: { threads, open } } }   each greeting swipe's "phone" block, as read
//   }
// A text the AI sent in a reply carries `src: { idx, swipe }` (the chat message and swipe it came from): it goes away
// when that reply is swiped away or deleted, and comes back with it.
// Mechanics only ever use ids: a thread is keyed by the contact's id, and `from` is the sender's id ('user' for you).
// `name` is kept only for a sender whose id could not be resolved (shown and sent as written).
// Checkpoints are written on each of your chat messages (when the texts are sent to the AI); deleting or swiping that
// message removes its checkpoint, and the phone rolls back to the last checkpoint that is still in the chat.

import { META_KEY, ctx } from './host.js';
import { MAIN, USER, mainNpcId, resolveContact } from './contacts.js';

/** The chat's character is also an NPC Book character: one conversation, under the NPC's id. */
function mergeMainIntoNpc(s) {
    const id = s.threads[MAIN] ? mainNpcId() : null;
    if (!id) return;
    const moved = s.threads[MAIN].messages.map(m => ({ ...m, from: m.from === MAIN ? id : m.from }));
    const into = s.threads[id]?.messages || [];
    s.threads[id] = { messages: [...into, ...moved].sort((a, b) => a.id - b.id) };
    delete s.threads[MAIN];
}

function emptyStore() {
    return { nextId: 1, threads: {}, checkpoints: {}, seed: null, unread: [] };
}

/** ST Phone Chat's store (chatMetadata.st_phone_chat): one thread with the chat's character, senders by name. */
function migrateOld(old) {
    const store = emptyStore();
    const msgs = Array.isArray(old?.messages) ? old.messages : [];
    const contact = msgs.filter(m => m?.sender !== 'user').map(m => resolveContact(m.senderName)).find(id => id && id !== USER) || MAIN;
    const list = [];
    for (const m of msgs) {
        if (!m) continue;
        const from = m.sender === 'user' ? USER : (resolveContact(m.senderName) || contact);
        const e = { id: Number(m.id) || list.length + 1, from, text: typeof m.text === 'string' ? m.text : '' };
        if (m.image) e.image = m.image;
        if (Array.isArray(m.swipes)) e.swipes = [...m.swipes];
        if (typeof m.swipeId === 'number') e.swipeId = m.swipeId;
        list.push(e);
    }
    if (list.length) store.threads[contact] = { messages: list };
    for (const [k, cp] of Object.entries(old?.checkpoints || {})) {
        store.checkpoints[k] = { lastSentId: Number(cp?.lastSentId) || 0, messageIds: Array.isArray(cp?.messageIds) ? [...cp.messageIds] : null };
    }
    if (old?.seededFromInitial) store.seed = { key: 'migrated', ids: list.map(m => m.id) };
    return store;
}

/** The open chat's store (created, or migrated from ST Phone Chat, on first use), or null without a chat. */
export function store() {
    const meta = ctx().chatMetadata;
    if (!meta || typeof meta !== 'object') return null;
    if (!meta[META_KEY] || typeof meta[META_KEY] !== 'object') {
        meta[META_KEY] = meta.st_phone_chat ? migrateOld(meta.st_phone_chat) : emptyStore();
    }
    const s = meta[META_KEY];
    if (!s.threads || typeof s.threads !== 'object') s.threads = {};
    if (!s.checkpoints || typeof s.checkpoints !== 'object') s.checkpoints = {};
    if (s.seed !== null && typeof s.seed !== 'object') s.seed = null;
    for (const [k, t] of Object.entries(s.threads)) if (!Array.isArray(t?.messages)) s.threads[k] = { messages: [] };
    if (!Array.isArray(s.unread)) s.unread = [];
    mergeMainIntoNpc(s);
    const maxId = allMessages(s).reduce((a, m) => Math.max(a, Number(m.id) || 0), 0);
    if (!Number.isInteger(s.nextId) || s.nextId <= maxId) s.nextId = maxId + 1;
    return s;
}

export async function persist() {
    try { await ctx().saveMetadata?.(); } catch { /* ignore while a generation is running */ }
}

/** Every message of every thread, oldest first: [{ ...message, contact }]. */
export function allMessages(s = store()) {
    if (!s) return [];
    return Object.entries(s.threads).flatMap(([contact, t]) => (t.messages || []).map(m => ({ ...m, contact }))).sort((a, b) => a.id - b.id);
}

/** A thread's messages (live array) for a contact id; created when `create`. */
export function threadOf(contact, create = false) {
    const s = store();
    if (!s || !contact) return null;
    if (!s.threads[contact] && create) s.threads[contact] = { messages: [] };
    return s.threads[contact]?.messages ?? null;
}

/** Threads with messages, latest activity first: [{ contact, last }]. */
export function threadList() {
    const s = store();
    if (!s) return [];
    return Object.entries(s.threads)
        .filter(([, t]) => t.messages?.length)
        .map(([contact, t]) => ({ contact, last: t.messages[t.messages.length - 1] }))
        .sort((a, b) => b.last.id - a.last.id);
}

/** Add a message to a contact's thread. `from` is an id ('user' or the sender's id). Returns the stored message. */
export function appendMessage(contact, { from, text = '', image = null, imageText = '', swipes = null, swipeImages = null, swipeStates = null, statePatch = null, swipeId = null, name = '', src = null, unread = false }) {
    const s = store();
    if (!s || !contact) return null;
    const list = threadOf(contact, true);
    const e = { id: s.nextId++, from, text };
    if (image) e.image = image;
    if (imageText) e.imageText = imageText;
    if (Array.isArray(swipes)) e.swipes = [...swipes];
    if (Array.isArray(swipeImages)) e.swipeImages = [...swipeImages];
    if (Array.isArray(swipeStates)) e.swipeStates = swipeStates.map(x => (x && typeof x === 'object' ? structuredClone(x) : null));
    if (statePatch && typeof statePatch === 'object') e.statePatch = structuredClone(statePatch);
    if (typeof swipeId === 'number') e.swipeId = swipeId;
    if (name) e.name = name;
    if (src) e.src = { ...src };
    list.push(e);
    if (unread && from !== USER) s.unread.push(e.id);
    persist();
    return e;
}

/** Find a message by id: { contact, list, index, msg } or null. */
export function findMessage(id) {
    const s = store();
    if (!s) return null;
    for (const [contact, t] of Object.entries(s.threads)) {
        const index = (t.messages || []).findIndex(m => m.id === id);
        if (index >= 0) return { contact, list: t.messages, index, msg: t.messages[index] };
    }
    return null;
}

export function updateMessage(id, fn) {
    const f = findMessage(id);
    if (!f) return null;
    fn(f.msg);
    persist();
    return f.msg;
}

export function deleteMessage(id) {
    const s = store();
    const f = findMessage(id);
    if (!s || !f) return;
    f.list.splice(f.index, 1);
    if (!f.list.length) delete s.threads[f.contact];
    for (const cp of Object.values(s.checkpoints)) if (Array.isArray(cp?.messageIds)) cp.messageIds = cp.messageIds.filter(x => x !== id);
    if (s.seed?.ids) s.seed.ids = s.seed.ids.filter(x => x !== id);
    s.unread = s.unread.filter(x => x !== id);
    persist();
}

/** Remove a whole thread. */
export function deleteThread(contact) {
    const s = store();
    if (!s?.threads[contact]) return;
    const ids = new Set(s.threads[contact].messages.map(m => m.id));
    delete s.threads[contact];
    for (const cp of Object.values(s.checkpoints)) if (Array.isArray(cp?.messageIds)) cp.messageIds = cp.messageIds.filter(x => !ids.has(x));
    if (s.seed?.ids) s.seed.ids = s.seed.ids.filter(x => !ids.has(x));
    s.unread = s.unread.filter(x => !ids.has(x));
    persist();
}

/** Keep only messages whose id is in `ids`. */
function keepOnly(s, ids) {
    const keep = new Set(ids);
    for (const [k, t] of Object.entries(s.threads)) {
        t.messages = t.messages.filter(m => keep.has(m.id));
        if (!t.messages.length) delete s.threads[k];
    }
    s.unread = (s.unread || []).filter(x => keep.has(x));
}

// ── Unread ───────────────────────────────────────────────────────────────────

/** Unread texts per contact: { [contact]: n }. */
export function unreadCounts() {
    const s = store();
    if (!s) return {};
    const un = new Set(s.unread);
    const out = {};
    for (const [k, t] of Object.entries(s.threads)) {
        const n = t.messages.filter(m => un.has(m.id)).length;
        if (n) out[k] = n;
    }
    return out;
}

export const totalUnread = () => Object.values(unreadCounts()).reduce((a, b) => a + b, 0);

/** You read a contact's conversation. */
export function markRead(contact) {
    const s = store();
    const list = threadOf(contact);
    if (!s || !list || !s.unread.length) return false;
    const ids = new Set(list.map(m => m.id));
    const before = s.unread.length;
    s.unread = s.unread.filter(x => !ids.has(x));
    if (s.unread.length !== before) { persist(); return true; }
    return false;
}

// ── Checkpoints (rollback with the chat) ──────────────────────────────────────

const chat = () => (Array.isArray(ctx().chat) ? ctx().chat : []);
const anchorKey = (msg, i) => (msg ? (msg.send_date !== undefined && msg.send_date !== null && msg.send_date !== '' ? `${i}:${msg.send_date}` : `${i}`) : null);

/** The last checkpoint before chat index `before` (the whole chat when null): { lastSentId, messageIds }. */
export function activeCheckpoint(before = null) {
    const s = store();
    const c = chat();
    if (!s) return { lastSentId: 0, messageIds: null };
    const upper = before === null ? c.length - 1 : Math.min(before - 1, c.length - 1);
    for (let i = upper; i >= 0; i--) {
        if (!c[i]?.is_user) continue;
        const cp = s.checkpoints[anchorKey(c[i], i)];
        if (cp && typeof cp === 'object') {
            return { lastSentId: Number.isInteger(cp.lastSentId) && cp.lastSentId >= 0 ? cp.lastSentId : 0, messageIds: Array.isArray(cp.messageIds) ? [...cp.messageIds] : null };
        }
    }
    return { lastSentId: 0, messageIds: null };
}

export function recordCheckpoint(chatIndex, lastSentId) {
    const s = store();
    const msg = chat()[chatIndex];
    if (!s || !msg?.is_user) return;
    s.checkpoints[anchorKey(msg, chatIndex)] = {
        lastSentId: Number.isInteger(lastSentId) && lastSentId >= 0 ? lastSentId : 0,
        messageIds: allMessages(s).map(m => m.id),
    };
}

/**
 * After chat messages were deleted or swiped away: drop their checkpoints and roll the phone back to the last checkpoint
 * still in the chat (or to the greeting's phone block when there is none).
 */
export function reconcileWithChat() {
    const s = store();
    if (!s) return;
    const c = chat();
    const valid = new Set();
    let latest = null;
    for (let i = 0; i < c.length; i++) {
        if (!c[i]?.is_user) continue;
        const k = anchorKey(c[i], i);
        if (k && s.checkpoints[k]) { valid.add(k); latest = s.checkpoints[k]; }
    }
    let pruned = false;
    for (const k of Object.keys(s.checkpoints)) if (!valid.has(k)) { delete s.checkpoints[k]; pruned = true; }
    if (!pruned) return;
    if (latest && Array.isArray(latest.messageIds)) keepOnly(s, latest.messageIds);
    else if (!latest) keepOnly(s, s.seed?.ids || []);
    const maxId = allMessages(s).reduce((a, m) => Math.max(a, m.id), 0);
    s.nextId = maxId + 1;
    persist();
}

// ── Greeting seed ─────────────────────────────────────────────────────────────

/** True while the phone holds only what a greeting put in (or nothing), and no chat message has sent texts yet. */
export function seedUntouched() {
    const s = store();
    if (!s) return false;
    if (Object.keys(s.checkpoints).length) return false;
    const seeded = new Set(s.seed?.ids || []);
    return allMessages(s).every(m => seeded.has(m.id));
}

/**
 * Replace the phone's content with resolved greeting threads: [{ contact, messages: [{ from, text, image?, name? }] }].
 * `key` identifies the greeting(s) it came from.
 */
export function applySeed(threads, key) {
    const s = store();
    if (!s) return false;
    s.threads = {};
    s.checkpoints = {};
    s.unread = [];
    s.nextId = 1;
    const ids = [];
    for (const t of threads || []) {
        for (const m of t.messages || []) {
            const e = appendMessage(t.contact, {
                from: m.from,
                text: m.text,
                image: m.image,
                imageText: m.imageText,
                name: m.name,
                unread: !!m.unread,
                ...(m.from !== USER ? { swipes: [m.text || ''], ...(m.imageText ? { swipeImages: [m.imageText] } : {}), swipeId: 0 } : {}),
            });
            if (e) ids.push(e.id);
        }
    }
    s.seed = { key, ids };
    persist();
    return ids.length > 0;
}

/** Forget the greeting seed (and its messages, while untouched). */
export function clearSeed(key = null) {
    const s = store();
    if (!s) return;
    keepOnly(s, []);
    s.nextId = 1;
    s.seed = key ? { key, ids: [] } : null;
    persist();
}

// ── Texts the AI sent in its replies ─────────────────────────────────────────

const srcKey = (src) => `${src.idx}:${src.swipe}`;

/** Drop texts whose reply was swiped away, deleted, or (when `replaceSrc` is given) regenerated at the same swipe. */
export function dropStaleReplyTexts(replaceSrc = null) {
    const s = store();
    if (!s) return false;
    const c = chat();
    const repKey = replaceSrc ? srcKey(replaceSrc) : null;
    const stale = new Set(allMessages(s).filter(m => m.src && (
        (repKey && srcKey(m.src) === repKey)
        || !c[m.src.idx]
        || c[m.src.idx].is_user
        || (c[m.src.idx].swipe_id ?? 0) !== m.src.swipe
    )).map(m => m.id));
    if (!stale.size) return false;
    keepOnly(s, allMessages(s).map(m => m.id).filter(id => !stale.has(id)));
    persist();
    return true;
}

/**
 * Texts kept on the chat's replies (current swipes) that the phone does not hold: put them back (after a swipe back, or a
 * rollback). `key` is the message extra key. Returns the number restored.
 */
export function restoreReplyTexts(key) {
    const s = store();
    if (!s) return 0;
    const c = chat();
    const have = new Set(allMessages(s).filter(m => m.src).map(m => srcKey(m.src)));
    let n = 0;
    for (let i = 0; i < c.length; i++) {
        const texts = c[i]?.extra?.[key]?.texts;
        if (c[i]?.is_user || !Array.isArray(texts) || !texts.length) continue;
        const src = { idx: i, swipe: c[i].swipe_id ?? 0 };
        if (have.has(srcKey(src))) continue;
        for (const t of texts) {
            appendMessage(t.contact, { ...t, swipes: [t.text || ''], ...(t.imageText ? { swipeImages: [t.imageText] } : {}), swipeId: 0, src, unread: true });
            n++;
        }
    }
    return n;
}
