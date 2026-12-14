// The greeting's "phone" key. A greeting's JSON block can hold it next to NPC Book's "characters":
//   ```json
//   {
//     "characters": [{"id": "LilyPerson"}],
//     "phone": {"messages": [{"id": "LilyPerson", "content": "where r u?"}, {"id": "user", "content": "omw"}]}
//   }
//   ```
// Only "phone" is removed here (NPC Book removes "characters"); the braces and the code fence go when nothing is left in
// them, whichever of the two runs first. The parsed threads are kept with the greeting (per swipe), so swiping to another
// greeting gives its own phone start. Senders are resolved to ids when the phone is filled.

import { EXT_ID, META_KEY, api, ctx } from './host.js';
import { MAIN, USER, mainCharacter, resolveContact } from './contacts.js';
import { readPhoneOpen, readPhonePayload, readRawValue } from './payload.js';
import { settings } from './settings.js';
import { applySeed, clearSeed, persist, seedUntouched, store } from './storage.js';

/**
 * Look for a "phone" key in a text. { found, threads, open, cleaned, error, raw }. A block with only "open": true (no
 * messages) is valid too: it opens the phone at the start of the chat.
 */
export function extractPhone(text) {
    const parseJson = api.util?.parseJson || null;
    const ex = api.util.extractJsonKey(String(text ?? ''), EXT_ID);
    if (!ex.found) return { found: false, threads: null, open: false, cleaned: String(text ?? ''), error: null, raw: '' };
    if (ex.error && /unclosed/.test(ex.error)) return { found: true, threads: null, open: false, cleaned: String(text ?? ''), error: ex.error, raw: ex.raw };
    const val = ex.value !== undefined ? ex.value : readRawValue(ex.raw, parseJson);
    const open = readPhoneOpen(val, parseJson);
    const threads = readPhonePayload({ value: val, raw: ex.raw }, parseJson) || (open ? [] : null);
    if (!threads) return { found: true, threads: null, open: false, cleaned: String(text ?? ''), error: 'no readable phone messages', raw: ex.raw };
    return { found: true, threads, open, cleaned: ex.cleaned, error: null, raw: ex.raw };
}

/** Greeting messages: the AI's messages before your first one. [index]. */
function greetingIndexes() {
    const chat = ctx().chat || [];
    const out = [];
    for (let i = 0; i < chat.length; i++) {
        if (chat[i]?.is_user) break;
        if (!chat[i]?.is_system) out.push(i);
    }
    return out;
}

/**
 * Write a cleaned text and its parsed threads onto swipe `k` of greeting message `i`. The parsed block is kept in the
 * phone's chat store (per greeting and per swipe, so alternate greetings keep theirs whatever SillyTavern does with
 * message extras on a swipe), and on the message's extras.
 */
export function storeOnMessage(msg, k, cleaned, threads, open = false, i = null) {
    const cur = msg.swipe_id ?? 0;
    const st = store();
    if (st && i !== null) {
        st.greetings = st.greetings && typeof st.greetings === 'object' ? st.greetings : {};
        st.greetings[i] = st.greetings[i] || {};
        st.greetings[i][k] = { threads: structuredClone(threads), open: !!open };
    }
    if (Array.isArray(msg.swipes) && msg.swipes.length) msg.swipes[k] = cleaned;
    if (Array.isArray(msg.swipe_info)) {
        msg.swipe_info[k] = msg.swipe_info[k] || {};
        msg.swipe_info[k].extra = msg.swipe_info[k].extra || {};
        msg.swipe_info[k].extra[META_KEY] = { threads: structuredClone(threads), open };
    }
    if (k === cur) {
        msg.mes = cleaned;
        msg.extra = msg.extra || {};
        msg.extra[META_KEY] = { threads: structuredClone(threads), open };
    }
}

/** Read and remove "phone" blocks from the greetings (every swipe), then fill the phone from them if it is still untouched. */
export async function processGreetings() {
    const c = ctx();
    if (!Array.isArray(c.chat) || !c.chat.length) return false;
    let changed = false;
    const errors = new Set();
    for (const i of greetingIndexes()) {
        const msg = c.chat[i];
        const texts = Array.isArray(msg.swipes) && msg.swipes.length ? msg.swipes : [msg.mes];
        let msgChanged = false;
        for (let k = 0; k < texts.length; k++) {
            const ex = extractPhone(texts[k]);
            if (!ex.found) continue;
            if (!ex.threads) { errors.add(ex.error); continue; }
            storeOnMessage(msg, k, ex.cleaned, ex.threads, ex.open, i);
            msgChanged = true;
        }
        if (msgChanged) {
            changed = true;
            try { c.updateMessageBlock(i, msg); } catch { /* not rendered yet */ }
        }
    }
    if (errors.size) toastr.error(`Could not read the greeting's "phone" block: ${[...errors].join('; ')}`, 'NPC Book — Phone');
    if (changed) { await c.saveChat?.(); await persist(); }
    seedFromGreetings();
    return { open: shouldOpenAtStart() };
}

/**
 * Whether the phone should open now: the chat is still at its start (no message from you yet), and the greeting's phone
 * block says "open": true, or the setting "Open at the start of a chat" is on and the greeting has phone texts.
 */
export function shouldOpenAtStart() {
    const chat = ctx().chat || [];
    if (!chat.length || chat.some(m => m?.is_user)) return false;
    const { threads, open } = currentGreetingThreads();
    if (open) return true;
    const mode = settings().openAtStart;
    return mode === 'always' || (mode === 'texts' && threads.length > 0);
}

/** Resolve a greeting thread's refs to ids: { contact, messages: [{ from, text, image?, name? }] }. */
export function resolveThreads(threads) {
    return (threads || []).map((t) => {
        const msgs = t.messages.map((m) => {
            const id = resolveContact(m.ref);
            return { from: id || m.ref, text: m.text, unread: id !== USER, ...(m.image ? { image: m.image } : {}), ...(m.imageText ? { imageText: m.imageText } : {}), ...(id ? {} : { name: m.ref }) };
        });
        let contact = t.contact ? resolveContact(t.contact) || t.contact : '';
        if (!contact || contact === USER) contact = msgs.find(m => m.from !== USER)?.from || (mainCharacter() ? MAIN : '');
        return contact ? { contact, messages: msgs } : null;
    }).filter(Boolean);
}

/** The phone threads of the greetings as shown now (current swipes), and a key naming them. */
function currentGreetingThreads() {
    const chat = ctx().chat || [];
    const threads = [];
    const keys = [];
    let open = false;
    const kept = store()?.greetings || {};
    for (const i of greetingIndexes()) {
        const cur = chat[i]?.swipe_id ?? 0;
        // The phone's own record of this greeting swipe first (survives swipes), else the message extras.
        const x = kept[i]?.[cur] ?? (Array.isArray(chat[i]?.swipes) && chat[i].swipes.length > 1 ? null : chat[i]?.extra?.[META_KEY]);
        if (x?.open) open = true;
        const t = x?.threads;
        if (Array.isArray(t) && t.length) { threads.push(...t); keys.push(`${i}:${cur}:${JSON.stringify(t).length}`); }
    }
    return { threads, key: keys.join('|'), open };
}

/**
 * Fill the phone from the current greeting(s) while it holds nothing but an earlier greeting's texts. Also on a greeting
 * swipe. Returns true when the phone was (re)filled with texts.
 */
export function seedFromGreetings() {
    const s = store();
    if (!s) return false;
    const { threads, key } = currentGreetingThreads();
    if ((s.seed?.key ?? '') === key) return false;
    if (!seedUntouched()) return false;
    if (!threads.length) { if (s.seed) clearSeed(); return false; }
    return applySeed(resolveThreads(threads), key);
}

/** Force: read a text's "phone" block and replace the phone's content with it (debug box). */
export function forceSeed(threads) {
    return applySeed(resolveThreads(threads), `forced:${Date.now()}`);
}
