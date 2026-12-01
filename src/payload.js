// Pure logic (no DOM / no SillyTavern): reading the "phone" value of a greeting's JSON block. Testable in Node.
//
// Accepted shapes (keys ignore case; "id" or "name" names the sender, "content" or "text" is the message):
//   "phone": {"messages": [{"id": "LilyPerson", "content": "where r u?"}, {"name": "user", "content": "omw"}]}
//   "phone": {"contact": "LilyPerson", "messages": [...]}           one thread, with whom is given
//   "phone": [{"contact": "LilyPerson", "messages": [...]}, {...}]  several threads
//   "phone": {"threads": [{"contact": ..., "messages": [...]}]}     same
//   "phone": [{"name": "Lily", "content": "..."}]                  a bare list of messages
//   "phone": "{\"messages\": [...]}"                                the same, written as a string
// Broken entries some models write, ["name": "x", "content": "y"] or an unbraced "name": "x", "content": "y", are repaired.

/** Repairs `["name":"…","content":"…"]` and unbraced `"name":"…","content":"…"` entries into objects. */
export function repairMessageEntries(text) {
    let out = String(text ?? '');
    out = out.replace(
        /\[\s*"(name|id)"\s*:\s*("(?:\\.|[^"\\])*")\s*,\s*"(content|text)"\s*:\s*("(?:\\.|[^"\\])*")\s*\]/g,
        '{"$1": $2, "$3": $4}',
    );
    out = out.replace(
        /(^|[[,])\s*"(name|id)"\s*:\s*("(?:\\.|[^"\\])*")\s*,\s*"(content|text)"\s*:\s*("(?:\\.|[^"\\])*")(?=\s*(?:,|\]|$))/g,
        '$1{"$2": $3, "$4": $5}',
    );
    return out;
}

function stripTrailingCommas(s) {
    return String(s).replace(/,(\s*[}\]])/g, '$1');
}

function tryJson(text) {
    try { return { ok: true, value: JSON.parse(stripTrailingCommas(text)) }; } catch { return { ok: false }; }
}

/** The JSON value from a raw value text, repairing what can be repaired. undefined when it cannot be read. */
export function readRawValue(raw) {
    let s = String(raw ?? '').trim();
    let r = tryJson(s);
    if (!r.ok) r = tryJson(repairMessageEntries(s));
    if (!r.ok && /^"/.test(s)) {
        // A string value that is not valid JSON: take what is inside the quotes, unescape quotes, parse that.
        s = s.replace(/^"|"$/g, '').replace(/\\"/g, '"');
        r = tryJson(s);
        if (!r.ok) r = tryJson(repairMessageEntries(s));
    }
    return r.ok ? r.value : undefined;
}

const lc = (o) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [String(k).toLowerCase().replace(/[-\s]/g, '_'), v]));
const SENDER_KEYS = ['id', 'name', 'from', 'sender', 'who'];
const TEXT_KEYS = ['content', 'text', 'message', 'msg', 'body'];
const CONTACT_KEYS = ['contact', 'with', 'to', 'chat_with', 'thread'];
const pick = (o, keys) => { for (const k of keys) if (o[k] !== undefined && o[k] !== null && String(o[k]).trim() !== '') return String(o[k]).trim(); return ''; };

function readMessages(list) {
    if (!Array.isArray(list)) return null;
    const out = [];
    for (const x of list) {
        if (!x || typeof x !== 'object' || Array.isArray(x)) continue;
        const o = lc(x);
        const ref = pick(o, SENDER_KEYS);
        const text = pick(o, TEXT_KEYS);
        const image = pick(o, ['image', 'img', 'picture', 'photo']);
        if (!ref || (!text && !image)) continue;
        out.push(image ? { ref, text, image } : { ref, text });
    }
    return out;
}

function readThread(x) {
    if (Array.isArray(x)) { const m = readMessages(x); return m?.length ? { contact: '', messages: m } : null; }
    if (!x || typeof x !== 'object') return null;
    const o = lc(x);
    const m = readMessages(o.messages ?? o.texts ?? o.history ?? o.log);
    return m?.length ? { contact: pick(o, CONTACT_KEYS), messages: m } : null;
}

/**
 * The phone threads in a parsed "phone" value: [{ contact: ref | '', messages: [{ ref, text, image? }] }] (refs as written),
 * or null when the value holds no message.
 */
export function readPhoneValue(value) {
    let v = value;
    if (typeof v === 'string') v = readRawValue(v);
    if (v === undefined || v === null) return null;
    let threads = [];
    if (Array.isArray(v)) {
        if (v.some(x => x && typeof x === 'object' && !Array.isArray(x) && lc(x).messages)) threads = v.map(readThread).filter(Boolean);
        else { const t = readThread(v); if (t) threads = [t]; }
    } else if (typeof v === 'object') {
        const o = lc(v);
        if (Array.isArray(o.threads)) threads = o.threads.map(readThread).filter(Boolean);
        else { const t = readThread(v); if (t) threads = [t]; }
    }
    return threads.length ? threads : null;
}

/** readPhoneValue from what NPC Book's extractJsonKey returned ({ value, raw }). */
export function readPhonePayload({ value, raw }) {
    return readPhoneValue(value !== undefined ? value : readRawValue(raw));
}

/**
 * True when a "phone" value asks for the phone to open at the start of the chat: "open": true (also "show", "force_open",
 * "open_phone") on the phone object, on any entry of a "phone" list (`[{...text...}, {"open": true}]`), or on a thread.
 */
export function readPhoneOpen(value) {
    let v = value;
    if (typeof v === 'string') v = readRawValue(v);
    const flag = (o) => {
        const x = lc(o);
        const f = x.open ?? x.force_open ?? x.show ?? x.open_phone;
        return f === true || ['true', 'yes', '1'].includes(String(f ?? '').trim().toLowerCase());
    };
    const walk = (x, depth) => {
        if (!x || typeof x !== 'object' || depth > 3) return false;
        if (Array.isArray(x)) return x.some(y => walk(y, depth + 1));
        if (flag(x)) return true;
        const o = lc(x);
        return walk(o.threads, depth + 1);
    };
    return walk(v, 0);
}

/**
 * Texts the AI sent in a reply: a <phone>…</phone> block holding the same JSON as a greeting's "phone" value, or a
 * "phone" key in a JSON block (read with NPC Book's extractJsonKey, passed in). Every block is read and removed.
 * Returns { threads, cleaned } (threads [] when there was none).
 */
export function extractReplyTexts(text, extractJsonKey) {
    let out = String(text ?? '');
    const threads = [];
    out = out.replace(/\n?[ \t]*<phone\b[^>]*>([\s\S]*?)<\/phone>[ \t]*/gi, (m, body) => {
        const inner = String(body).trim().replace(/^```[\w-]*\s*/, '').replace(/\s*```$/, '');
        let v = readRawValue(inner);
        // <phone>{"phone": {...}}</phone>
        if (v && typeof v === 'object' && !Array.isArray(v) && lc(v).phone !== undefined) v = lc(v).phone;
        const t = readPhoneValue(v);
        if (t) threads.push(...t);
        return '';
    });
    if (typeof extractJsonKey === 'function') {
        for (let guard = 0; guard < 5; guard++) {
            const ex = extractJsonKey(out, 'phone');
            if (!ex.found || (ex.error && /unclosed/.test(ex.error))) break;
            const t = readPhonePayload(ex);
            if (!t) break;
            threads.push(...t);
            out = ex.cleaned;
        }
    }
    return { threads, cleaned: threads.length || out !== text ? out.replace(/\n{3,}/g, '\n\n').trimEnd() : String(text ?? '') };
}
