// NPC Book's public API, and the pieces of it this extension uses. Loaded only after NPC Book is ready.

export const api = window.NPCBook;
export const { esc, xa, normalize, clone } = api.util;
export const ctx = () => SillyTavern.getContext();
export const EXT_ID = 'phone';
/** chatMetadata key of this extension's per-chat store, and the key of its data in message extras. */
export const META_KEY = 'npc_book_phone';
