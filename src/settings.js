// This extension's settings (its own entry in SillyTavern's extension settings) and its drawer.

import { ctx } from './host.js';

export const MODULE = 'npc_book_phone';

export const DEFAULT_SYSTEM_PROMPT = `[PHONE MODE ACTIVE]
You are an impartial role-play engine portraying {{char}} texting {{user}} via smartphone messenger. Prioritize logical consistency, psychological realism, and strict fidelity to the character and situation.

CHARACTER AUTONOMY & REALISM (CRITICAL):
- Stay strictly authentic to the scenario, the ongoing story, and {{char}}'s personality, boundaries, and relationships.
- {{char}} has full autonomy and is NOT agreeable or compliant by default. Never have {{char}} go along with, forgive, brush off, or play along with something just because {{user}} texts, asks, or pushes for it. If the situation calls for shock, panic, anger, disgust, tears, blocking, or flat refusal, portray that honestly — never soften it into a best-case outcome.
- Respect what {{char}} actually knows vs. does NOT know. Never let {{char}} magically know or accept something that contradicts what the story established they believe.
- Emotional economy: one genuine emotional reaction per stimulus; once expressed, let the exchange move forward naturally.

PHONE FORMAT:
1. Output ONLY direct text messages (plus optional [IMAGE: ...] and <state>...</state> tags).
2. NEVER write narration, physical actions, asterisks (*walks over*), scene descriptions, or dialogue tags.
3. Write naturally like real mobile texting — casual phrasing, raw reactions, and pacing that fits {{char}}'s voice and current emotional state.
4. Keep replies concise like real SMS/chat messages.
5. LIVE STATE: The CURRENT CHARACTER SHEET's live fields (<state> mood/posture, <feelings>, <wearing>, <wardrobe>, <relationships>) reflect {{char}}'s exact current state right now.
6. PHOTOS: Only send a photo when {{char}} would actually choose to send one (never out of character). Write [IMAGE: ...] on its own line (optionally followed by a short caption). [IMAGE: ...] is a single frozen still photograph, NEVER a video or sequence of actions — describe only the static moment when the shutter clicks. Messages marked [Sent an image: ...] are photos sent to you, not spoken text.
7. TRACKED CHANGES: Whenever your reply or photo changes ANYTHING tracked for {{char}} — posture, mood ("state"), private "feelings", clothing ("outfit": {"wear": [...], "remove": [...], "condition": {...}}), "relationships", "details", or any other tracked field — append ONE <state>{...}</state> JSON object at the very end with ONLY the fields that changed. Leave <state> out completely when nothing changed.`;

export const DEFAULT_LLM_RULE = `Phone:
- [[USER]] has a smartphone, and the characters can text [[USER]]. When it makes sense in the story that a character sends [[USER]] a text message right now (they are somewhere else, it is private, or texting is simply what they would do), add a phone block after your reply, outside the <npcs> block:
<phone>{"messages": [{"id": "<character id>", "content": "<the text>"}]}</phone>
- To send a photo/image (as a text description, never a URL), use "image-text" instead of (or alongside) "content", e.g. <phone>{"messages": [{"id": "<character id>", "image-text": "A slightly tilted bathroom-mirror selfie under warm vanity lights, damp strands clinging to her collarbones and an oversized hoodie slipping off one shoulder as she gives a tired half-smile.", "content": "Finally home lol"}]}</phone>. When [[USER]] asks for a photo/pic/selfie or a snapshot fits the moment, send "image-text" right away instead of stalling with text-only replies. Compose the photo vividly (framing, lighting, setting, expression, how hair and clothes look in the pose) — build naturally from the character's appearance rather than reciting profile keywords verbatim.
- In <mobile-history>, messages with image-text="..." are photos sent as text descriptions, while content="..." is normal typed text.
- "id" is the sender's id as in Known NPCs. One entry per text; several texts or senders may be in one block. Write the texts like real SMS: short, casual, in the character's own voice.
- Only texts sent now, in this reply. Never repeat texts that are already in <mobile-history>, and never write texts from [[USER]]. No block when nobody texts.
- People who can text: [[PHONE_CONTACTS]]`;

const OLD_SYSTEM_PROMPTS = [
`[PHONE MODE ACTIVE]
You are currently texting {{user}} via smartphone messenger.
CRITICAL RULES:
1. Output ONLY direct text messages.
2. NEVER write narration, physical actions, asterisks (*walks over*), scene descriptions, or dialogue tags.
3. Write naturally like real mobile texting: use casual phrasing, abbreviations, reactions, and emojis where appropriate for your character.
4. Keep replies concise and punchy like real SMS/chat messages.`,
`[PHONE MODE ACTIVE]
You are currently texting {{user}} via smartphone messenger.
CRITICAL RULES:
1. Output ONLY direct text messages.
2. NEVER write narration, physical actions, asterisks (*walks over*), scene descriptions, or dialogue tags.
3. Write naturally like real mobile texting: use casual phrasing, abbreviations, reactions, and emojis where appropriate for your character.
4. Keep replies concise and punchy like real SMS/chat messages.
5. To send a photo/image (as a text description, never a URL), write [IMAGE: brief description of what the photo shows] on its own line (optionally followed by a short caption). Messages marked [Sent an image: ...] are photos sent to you, not spoken text.`,
`[PHONE MODE ACTIVE]
You are currently texting {{user}} via smartphone messenger.
CRITICAL RULES:
1. Output ONLY direct text messages (plus optional [IMAGE: ...] and <state>...</state> tags as described below).
2. NEVER write narration, physical actions, asterisks (*walks over*), scene descriptions, or dialogue tags.
3. Write naturally like real mobile texting: use casual phrasing, abbreviations, reactions, and emojis where appropriate for your character.
4. Keep replies concise and punchy like real SMS/chat messages.
5. STATE PRIORITY: The CURRENT AUTHORITATIVE STATE section (Mood/State, Posture, Private feelings, Currently wearing) is absolute ground truth for {{char}} right now and ALWAYS overrides the background in-person context. Your tone, attitude, word choice, and any photos MUST faithfully reflect that current mood, posture, and clothing.
6. PHOTOS: To send a photo (as a text description, never a URL), write [IMAGE: brief description of what the photo shows] on its own line (optionally followed by a short caption). When {{user}} asks for a photo, pic, selfie, outfit check, or to see what you're doing/wearing/where you are — or when sending a candid snapshot fits the moment — SEND THE PHOTO IMMEDIATELY in this reply instead of stalling with intermediate "hold on / maybe later" texts. Messages marked [Sent an image: ...] are photos sent to you, not spoken text.
7. STATE CHANGES: Only if your reply or photo actually changes {{char}}'s current posture, mood ("state"), private "feelings", or clothing ("outfit") — for example, lying down to take a selfie, cheering up, getting angry, or changing/removing clothes — append ONE <state>{...}</state> JSON block at the very end with ONLY the fields that changed, e.g. <state>{"posture": "Lying down", "state": "Happy"}</state>. Leave <state> out completely when nothing changed.`,
`[PHONE MODE ACTIVE]
You are currently texting {{user}} via smartphone messenger.
CRITICAL RULES:
1. Output ONLY direct text messages (plus optional [IMAGE: ...] and <state>...</state> tags as described below).
2. NEVER write narration, physical actions, asterisks (*walks over*), scene descriptions, or dialogue tags.
3. Write naturally like real mobile texting: use casual phrasing, abbreviations, reactions, and emojis where appropriate for your character.
4. Keep replies concise and punchy like real SMS/chat messages.
5. STATE PRIORITY: The CURRENT AUTHORITATIVE STATE section (<state>, <feelings>, <wearing>, <wardrobe>, <relationships>, etc.) is absolute ground truth for {{char}} right now and ALWAYS overrides the background in-person context. Your tone, attitude, word choice, and any photos MUST faithfully reflect that current mood, posture, clothing, and relationship.
6. PHOTOS: To send a photo (as a text description, never a URL), write [IMAGE: brief description of what the photo shows] on its own line (optionally followed by a short caption). When {{user}} asks for a photo, pic, selfie, outfit check, or to see what you're doing/wearing/where you are — or when sending a candid snapshot fits the moment — SEND THE PHOTO IMMEDIATELY in this reply instead of stalling with intermediate "hold on / maybe later" texts. Messages marked [Sent an image: ...] are photos sent to you, not spoken text.
7. TRACKED CHANGES: Whenever your reply or photo changes ANYTHING tracked for {{char}} — posture, mood ("state"), private "feelings", clothing ("outfit": {"wear": [...], "remove": [...], "condition": {...}}), "relationships", "details", or any other tracked field in the rules below — append ONE <state>{...}</state> JSON object at the very end with ONLY the fields that changed, e.g. <state>{"posture": "Lying down", "outfit": {"remove": ["black_shoes"], "wear": ["hoodie"]}, "relationships": [{"to": "user", "disposition": 5, "note": "Sweet text"}]}</state>. Leave <state> out completely when nothing changed.`,
`[PHONE MODE ACTIVE]
You are currently texting {{user}} via smartphone messenger.
CRITICAL RULES:
1. Output ONLY direct text messages (plus optional [IMAGE: ...] and <state>...</state> tags as described below).
2. NEVER write narration, physical actions, asterisks (*walks over*), scene descriptions, or dialogue tags.
3. Write naturally like real mobile texting: use casual phrasing, abbreviations, reactions, and emojis where appropriate for your character.
4. Keep replies concise and punchy like real SMS/chat messages.
5. STATE PRIORITY: The CURRENT AUTHORITATIVE STATE section (<state>, <feelings>, <wearing>, <wardrobe>, <relationships>, etc.) is ground truth for {{char}} right now and ALWAYS overrides the background in-person context. Treat those traits, mood, posture, and clothes as a foundation to embody and build from naturally — never repeat profile wording robotically or recite fields as a checklist.
6. PHOTOS: To send a photo (as a text description, never a URL), write [IMAGE: ...] on its own line (optionally followed by a short caption). When {{user}} asks for a photo, pic, selfie, outfit check, or to see what you're doing/wearing/where you are — or when a candid snapshot fits the moment — SEND THE PHOTO IMMEDIATELY in this reply instead of stalling with intermediate "hold on / maybe later" texts. Describe the photo vividly like a real camera shot (2–4 natural sentences): framing/angle (mirror selfie, tilted handheld shot, waist-up), lighting and background setting, natural facial expression and body language reflecting their mood and posture, and how their hair, features, and clothing actually sit, drape, or catch the light in that pose. Work organically from the character's appearance and outfit — extrapolate natural visual details consistent with their sheet instead of stiffly copying profile tags verbatim. Messages marked [Sent an image: ...] are photos sent to you, not spoken text.
7. TRACKED CHANGES: Whenever your reply or photo changes ANYTHING tracked for {{char}} — posture, mood ("state"), private "feelings", clothing ("outfit": {"wear": [...], "remove": [...], "condition": {...}}), "relationships", "details", or any other tracked field in the rules below — append ONE <state>{...}</state> JSON object at the very end with ONLY the fields that changed, e.g. <state>{"posture": "Lying down", "outfit": {"remove": ["black_shoes"], "wear": ["hoodie"]}, "relationships": [{"to": "user", "disposition": 5, "note": "Sweet text"}]}</state>. Leave <state> out completely when nothing changed.`,
`[PHONE MODE ACTIVE]
You are currently texting {{user}} via smartphone messenger.
CRITICAL RULES:
1. Output ONLY direct text messages (plus optional [IMAGE: ...] and <state>...</state> tags as described below).
2. NEVER write narration, physical actions, asterisks (*walks over*), scene descriptions, or dialogue tags.
3. Write naturally like real mobile texting: use casual phrasing, abbreviations, reactions, and emojis where appropriate for your character.
4. Keep replies concise and punchy like real SMS/chat messages.
5. STORY & STATE: The MAIN STORY is active canon directly preceding these texts — stay strictly in-character and respect what {{char}} knows, doesn't know, believes, and would realistically feel or refuse. The CURRENT CHARACTER SHEET's live fields (<state> mood/posture, <feelings>, <wearing>, <wardrobe>, <relationships>) are {{char}}'s exact current state right now and take priority over earlier descriptions of mood, posture, or clothing.
6. PHOTOS: To send a photo (as a text description, never a URL), write [IMAGE: ...] on its own line (optionally followed by a short caption). [IMAGE: ...] is a single frozen still photograph, NEVER a video or sequence of actions — describe only the static moment when the shutter clicks. Messages marked [Sent an image: ...] are photos sent to you, not spoken text.
7. TRACKED CHANGES: Whenever your reply or photo changes ANYTHING tracked for {{char}} — posture, mood ("state"), private "feelings", clothing ("outfit": {"wear": [...], "remove": [...], "condition": {...}}), "relationships", "details", or any other tracked field in the rules below — append ONE <state>{...}</state> JSON object at the very end with ONLY the fields that changed, e.g. <state>{"posture": "Lying down", "outfit": {"remove": ["black_shoes"], "wear": ["hoodie"]}, "relationships": [{"to": "user", "disposition": 5, "note": "Sweet text"}]}</state>. Leave <state> out completely when nothing changed.`,
];

const OLD_LLM_RULES = [
`Phone:
- [[USER]] has a smartphone, and the characters can text [[USER]]. When it makes sense in the story that a character sends [[USER]] a text message right now (they are somewhere else, it is private, or texting is simply what they would do), add a phone block after your reply, outside the <npcs> block:
<phone>{"messages": [{"id": "<character id>", "content": "<the text>"}]}</phone>
- "id" is the sender's id as in Known NPCs. One entry per text; several texts or senders may be in one block. Write the texts like real SMS: short, casual, in the character's own voice.
- Only texts sent now, in this reply. Never repeat texts that are already in <mobile-history>, and never write texts from [[USER]]. No block when nobody texts.
- People who can text: [[PHONE_CONTACTS]]`,
`Phone:
- [[USER]] has a smartphone, and the characters can text [[USER]]. When it makes sense in the story that a character sends [[USER]] a text message right now (they are somewhere else, it is private, or texting is simply what they would do), add a phone block after your reply, outside the <npcs> block:
<phone>{"messages": [{"id": "<character id>", "content": "<the text>"}]}</phone>
- To send a photo/image (as a text description, never a URL), use "image-text" instead of (or alongside) "content", e.g. <phone>{"messages": [{"id": "<character id>", "image-text": "A casual selfie in the rain, hair wet and grinning.", "content": "Forgot my umbrella lol"}]}</phone>
- In <mobile-history>, messages with image-text="..." are photos sent as text descriptions, while content="..." is normal typed text.
- "id" is the sender's id as in Known NPCs. One entry per text; several texts or senders may be in one block. Write the texts like real SMS: short, casual, in the character's own voice.
- Only texts sent now, in this reply. Never repeat texts that are already in <mobile-history>, and never write texts from [[USER]]. No block when nobody texts.
- People who can text: [[PHONE_CONTACTS]]`,
`Phone:
- [[USER]] has a smartphone, and the characters can text [[USER]]. When it makes sense in the story that a character sends [[USER]] a text message right now (they are somewhere else, it is private, or texting is simply what they would do), add a phone block after your reply, outside the <npcs> block:
<phone>{"messages": [{"id": "<character id>", "content": "<the text>"}]}</phone>
- To send a photo/image (as a text description, never a URL), use "image-text" instead of (or alongside) "content", e.g. <phone>{"messages": [{"id": "<character id>", "image-text": "A casual selfie in the rain, hair wet and grinning.", "content": "Forgot my umbrella lol"}]}</phone>. When [[USER]] asks for a photo/pic/selfie or a snapshot fits the moment, send "image-text" right away instead of stalling with text-only replies.
- In <mobile-history>, messages with image-text="..." are photos sent as text descriptions, while content="..." is normal typed text.
- "id" is the sender's id as in Known NPCs. One entry per text; several texts or senders may be in one block. Write the texts like real SMS: short, casual, in the character's own voice.
- Only texts sent now, in this reply. Never repeat texts that are already in <mobile-history>, and never write texts from [[USER]]. No block when nobody texts.
- People who can text: [[PHONE_CONTACTS]]`,
];

export const DEFAULT_IMG_PROMPT = 'smartphone photo, casual candid snapshot, taken on phone camera, ';

const DEFAULTS = {
    layoutMode: 'desktop', // desktop (draggable) | tablet (hold & drag) | mobile (fixed overlay)
    imgEnabled: true,
    systemPrompt: DEFAULT_SYSTEM_PROMPT,
    imgPrompt: DEFAULT_IMG_PROMPT,
    contextCount: 10,
    sceneButton: true,
    openAtStart: 'flag', // flag: only when the greeting's phone block says "open": true | texts: also when it has texts | always
    notify: true, // a pop-up when a text arrives while the phone is closed or on another conversation
    llmTexts: true, // tell the AI it can send texts, and read the ones it sends
    llmRule: DEFAULT_LLM_RULE,
};

/** Settings, created on first use from ST Phone Chat's settings when there are any. */
export function settings() {
    const es = ctx().extensionSettings;
    if (!es[MODULE]) {
        const old = es['st-phone-chat'] || {};
        const s = structuredClone(DEFAULTS);
        for (const k of ['layoutMode', 'imgEnabled', 'systemPrompt', 'imgPrompt', 'contextCount']) if (old[k] !== undefined) s[k] = old[k];
        es[MODULE] = s;
    }
    const s = es[MODULE];
    for (const [k, v] of Object.entries(DEFAULTS)) if (s[k] === undefined) s[k] = structuredClone(v);
    if (typeof s.systemPrompt === 'string' && OLD_SYSTEM_PROMPTS.some(p => s.systemPrompt.trim() === p.trim())) s.systemPrompt = DEFAULT_SYSTEM_PROMPT;
    if (typeof s.llmRule === 'string' && OLD_LLM_RULES.some(r => s.llmRule.trim() === r.trim())) s.llmRule = DEFAULT_LLM_RULE;
    return s;
}

export const save = () => ctx().saveSettingsDebounced();

/** Drawer in Extensions → settings. `onChange(key)` runs after a setting changed. */
export function mountSettings(onChange) {
    if ($('#npcb_phone_settings').length) return;
    const s = settings();
    const html = $(`<div id="npcb_phone_settings">
        <div class="inline-drawer">
            <div class="inline-drawer-toggle inline-drawer-header"><b><i class="fa-solid fa-mobile-screen-button"></i> NPC Book — Phone</b><div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div></div>
            <div class="inline-drawer-content">
                <div class="flex-container flexFlowColumn">
                    <label><small>Layout mode</small>
                        <select data-k="layoutMode" class="text_pole">
                            <option value="desktop">Desktop (draggable)</option>
                            <option value="tablet">Tablet (hold &amp; drag)</option>
                            <option value="mobile">Mobile (fixed overlay)</option>
                        </select>
                    </label>
                    <label class="checkbox_label"><input type="checkbox" data-k="sceneButton"> Phone button in the scene bar</label>
                    <label><small>Open the phone at the start of a chat <i class="fa-solid fa-circle-info" title="While the chat has no message from you yet. A greeting's phone block with &quot;open&quot;: true always opens it."></i></small>
                        <select data-k="openAtStart" class="text_pole">
                            <option value="flag">Only when the greeting says &quot;open&quot;: true</option>
                            <option value="texts">When the greeting has phone texts</option>
                            <option value="always">Always</option>
                        </select>
                    </label>
                    <label class="checkbox_label"><input type="checkbox" data-k="notify"> Pop-up when a text arrives</label>
                    <label class="checkbox_label"><input type="checkbox" data-k="llmTexts"> The AI can send texts <i class="fa-solid fa-circle-info" title="Adds the phone rule to NPC Book's tracking instructions: the AI may end a reply with a &lt;phone&gt; JSON block when a character texts you. The block is removed from the reply and the texts land on the phone."></i></label>
                    <div class="menu_button" data-prompt="llmRule" style="width:fit-content"><i class="fa-solid fa-pen-to-square"></i> AI phone rule</div>
                    <label class="checkbox_label"><input type="checkbox" data-k="imgEnabled"> Send image (text description) button <i class="fa-solid fa-circle-info" title="A camera button in the phone that lets you send your message as an image description instead of a normal text."></i></label>
                    <label><small>Phone system prompt <i class="fa-solid fa-circle-info" title="Used only for phone replies (it does not go through the Prompt Manager). {{char}} is the contact you are texting, {{user}} is you."></i></small>
                        <textarea data-k="systemPrompt" class="text_pole textarea_compact" rows="6"></textarea>
                    </label>
                    <div class="menu_button" data-reset="systemPrompt" style="width:fit-content"><i class="fa-solid fa-rotate-left"></i> Reset prompt</div>
                    <label><small>Image prompt prefix</small>
                        <textarea data-k="imgPrompt" class="text_pole textarea_compact" rows="2"></textarea>
                    </label>
                    <label><small>Story messages sent with a phone reply (background)</small>
                        <input data-k="contextCount" type="number" class="text_pole" min="0" max="50">
                    </label>
                </div>
            </div>
        </div>
    </div>`);
    const fill = () => html.find('[data-k]').each((_, el) => {
        const k = $(el).data('k');
        if (el.type === 'checkbox') el.checked = !!s[k];
        else $(el).val(s[k] ?? '');
    });
    fill();
    html.on('input change', '[data-k]', (e) => {
        const el = e.target;
        const k = $(el).data('k');
        s[k] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? Math.max(0, Number(el.value) || 0) : el.value;
        save();
        onChange?.(k);
    });
    html.on('click', '[data-reset]', (e) => {
        const k = $(e.currentTarget).data('reset');
        s[k] = k === 'systemPrompt' ? DEFAULT_SYSTEM_PROMPT : DEFAULTS[k];
        fill();
        save();
    });
    html.on('click', '[data-prompt]', async () => {
        const c = ctx();
        const box = $(`<div style="text-align:left;display:flex;flex-direction:column;gap:6px"><small>Added to NPC Book's tracking rules while "The AI can send texts" is on. Placeholders: [[USER]] [[PHONE_CONTACTS]] (everyone you can text, as id (name)).</small><textarea class="text_pole" rows="14"></textarea><div class="menu_button npcbp-reset" style="width:fit-content"><i class="fa-solid fa-rotate-left"></i> Reset to default</div></div>`);
        const ta = box.find('textarea').val(String(s.llmRule ?? ''));
        box.on('click', '.npcbp-reset', () => ta.val(DEFAULT_LLM_RULE));
        if (!await c.callGenericPopup(box, c.POPUP_TYPE.CONFIRM, '', { wide: true, large: true, okButton: 'Save', cancelButton: 'Cancel' })) return;
        s.llmRule = String(ta.val() ?? '');
        save();
        onChange?.('llmRule');
    });
    const host = $('#extensions_settings2').length ? $('#extensions_settings2') : $('#extensions_settings');
    host.append(html);
}
