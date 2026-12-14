// Who is who. Mechanics use ids only; names are worked out from an id each time they are shown or sent to the AI.
//   'user'      you (your persona's name)
//   '__char__'  the chat's character card (SillyTavern's {{char}}), when it is not an NPC Book character
//   any other   an NPC Book id: this chat's copy of the NPC first, then the card in any library

import { api, ctx, normalize } from './host.js';

export const USER = 'user';
export const MAIN = '__char__';

/** The main character card of a one-on-one chat, or null (group chats have none). */
export function mainCharacter() {
    const c = ctx();
    if (c.groupId) return null;
    return c.characters?.[c.characterId] ?? null;
}

/** The NPC Book id of the chat's character, when it is also an NPC Book character (same name), else null. */
export function mainNpcId() {
    const c = ctx();
    if (!mainCharacter() || !c.name2) return null;
    const hit = api.resolveNpc(c.name2);
    if (hit) return hit;
    const n = normalize(c.name2);
    const inst = Object.values(api.getChatScene()?.instances || {}).find(i => i && (normalize(i.name) === n || normalize(i.id) === n));
    return inst?.id ?? null;
}

/** The NPC (chat copy, else card) for an id, or null. */
export function npcOf(id) {
    if (!id || id === USER || id === MAIN) return null;
    return api.getInstance(id) ?? api.getAnyTemplate(id) ?? null;
}

/** Display name for an id: what the AI and you see. `fallback` is used for an id nobody has (a sender that never resolved). */
export function displayName(id, fallback = '') {
    const c = ctx();
    if (id === USER) return c.name1 || 'User';
    if (id === MAIN) return c.name2 || 'Character';
    const npc = npcOf(id);
    return npc?.name || fallback || String(id ?? '');
}

/**
 * The id for a reference written in a greeting or an old store (an id or a name): you, an NPC Book id, the chat's
 * character, or null when nobody matches.
 */
export function resolveContact(ref) {
    const c = ctx();
    const raw = String(ref ?? '').trim();
    if (!raw) return null;
    const n = normalize(raw);
    if (['user', '{{user}}', 'you', 'me', 'persona'].includes(n) || (c.name1 && n === normalize(c.name1) && !api.resolveNpc(raw))) return USER;
    if (['{{char}}', '__char__'].includes(n)) return mainCharacter() ? (mainNpcId() || MAIN) : null;
    const id = api.resolveNpc(raw);
    if (id) return id;
    if (mainCharacter() && c.name2 && n === normalize(c.name2)) return mainNpcId() || MAIN;
    return null;
}

/** Avatar markup for an id. */
export function avatarFor(id, cls = '') {
    const name = displayName(id);
    if (id === USER) {
        const url = api.ui.personaAvatar?.() || '';
        return url ? `<img class="npcb-ava ${cls}" src="${url}" alt="">` : api.ui.avatarHtml(null, name, cls);
    }
    if (id === MAIN) {
        const ch = mainCharacter();
        return ch?.avatar ? `<img class="npcb-ava ${cls}" src="/thumbnail?type=avatar&file=${encodeURIComponent(ch.avatar)}" alt="">` : api.ui.avatarHtml(null, name, cls);
    }
    return api.ui.avatarHtml(npcOf(id), name, cls);
}

/**
 * Who you can text in this chat: [{ id, inScene }]. The chat's NPCs (those in the scene first; dead ones left out).
 * Only falls back to the SillyTavern character card (MAIN) when the chat has no NPC Book instances at all,
 * preventing a duplicate "Chat character" entry alongside the opening cast.
 */
export function chatContacts() {
    const out = [];
    const scene = api.getChatScene();
    const active = new Set(scene?.active || []);
    const insts = Object.values(scene?.instances || {}).filter(i => i && !i.dead);
    insts.sort((a, b) => (active.has(b.id) - active.has(a.id)) || String(a.name).localeCompare(String(b.name)));
    for (const i of insts) out.push({ id: i.id, inScene: active.has(i.id) });
    if (!out.length && mainCharacter()) {
        const mainId = mainNpcId();
        out.push({ id: mainId || MAIN, inScene: false });
    }
    return out;
}

/** What the AI is told about a contact (card text), or ''. */
export function contactInfo(id) {
    const name = displayName(id);
    if (id === MAIN) {
        const ch = mainCharacter();
        const parts = [ch?.description, ch?.personality ? `Personality: ${ch.personality}` : ''].filter(x => x && String(x).trim());
        return parts.length ? `Character Info (${name}): ${ctx().substituteParams?.(parts.join('\n')) ?? parts.join('\n')}` : '';
    }
    const npc = npcOf(id);
    if (!npc) return '';
    const traits = Object.entries(npc.traits || {}).filter(([, v]) => v && String(v).trim()).map(([k, v]) => `${k}: ${v}`).join(', ');
    const lines = [
        npc.description && String(npc.description).trim(),
        npc.details && String(npc.details).trim(),
        traits && `Traits: ${traits}`,
        npc.pronouns && `Pronouns: ${npc.pronouns}`,
    ].filter(Boolean);
    return lines.length ? `Character Info (${name}): ${lines.join('\n')}` : '';
}

/**
 * Live authoritative NPC Book instance state for `id`: prefers NPC Book's complete <char> XML block
 * (state, posture, mood, feelings, wearing/exposure, wardrobe, relationships, and every installed sister extension),
 * falling back to a plain-text summary if an older NPC Book version is running.
 */
export function contactStateInfo(id, scene = null) {
    if (!id || id === USER || id === MAIN) return '';
    if (typeof api.buildCharContext === 'function') {
        const xml = api.buildCharContext(id, { scene });
        if (xml && String(xml).trim()) return String(xml).trim();
    }
    const inst = (scene?.instances?.[id]) ?? api.getInstance?.(id);
    if (!inst) return '';
    const s = api.getSettings?.() || {};
    const slotLabel = api.clothing?.SLOT_LABEL || {};
    const defCond = Array.isArray(s.conditions) && s.conditions.length ? s.conditions[0] : 'Worn';
    const lines = [];
    if (inst.state) lines.push(`Mood / State: ${inst.state}`);
    if (inst.posture) lines.push(`Posture: ${inst.posture}`);
    if (inst.feelings && String(inst.feelings).trim()) lines.push(`Private feelings: ${String(inst.feelings).trim()}`);
    if (s.trackOutfits !== false) {
        const worn = api.clothing?.resolveOutfit ? api.clothing.resolveOutfit(inst.outfit) : (Array.isArray(inst.outfit) ? inst.outfit : []);
        if (worn.length || inst.dressed) {
            const parts = worn.map((w) => {
                const cond = w.condition && w.condition !== defCond ? ` (${w.condition})` : '';
                const slots = (w.slots || []).map(k => slotLabel[k] || k).join(' + ');
                const idPrefix = w.id ? `${w.id} = ` : '';
                return slots ? `${idPrefix}${w.name}${cond} [${slots}]` : `${idPrefix}${w.name}${cond}`;
            });
            const exp = s.describeExposure !== false && api.clothing?.exposureSummary ? api.clothing.exposureSummary(worn) : '';
            lines.push(`Currently wearing: ${parts.length ? parts.join('; ') : 'nothing'}${exp ? ` [exposure: ${exp}]` : ''}`);
        }
    }
    const cat = api.getOutfitCatalog?.(id);
    if (cat?.items?.length) {
        const wList = cat.items.map((it) => {
            const slots = (it.slots || []).map(k => slotLabel[k] || k).join(', ');
            return `${it.id || it.name} = ${it.name}${slots ? ` [${slots}]` : ''}`;
        }).join('; ');
        lines.push(`Wardrobe (available clothing): ${wList}`);
    }
    return lines.join('\n');
}

