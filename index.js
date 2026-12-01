// NPC Book — Phone: a sister extension for NPC Book (API 17+).
// A smartphone overlay to text the characters of the chat. Two layers:
//   mechanics: every phone message is stored and referenced by the sender's NPC Book id (e.g. "LilyPerson");
//   the AI:    every phone message is sent with the sender's display name (e.g. "Lily: ..."), resolved when it is sent.
// Texts reach the story as <mobile-history> on your next chat message, and a greeting can start a thread with a
// "phone" key in its JSON block (next to NPC Book's "characters").
// Built only on NPC Book's public API (window.NPCBook): see NPC Book's EXTENDING.md.

const MIN_API = 17;

async function start(api) {
    if (!(api?.apiVersion >= MIN_API)) {
        console.warn(`[NPC Book — Phone] needs NPC Book API ${MIN_API}+, found ${api?.apiVersion}`);
        toastr.warning('NPC Book — Phone needs a newer NPC Book (API 17).', 'NPC Book — Phone');
        return;
    }
    const { register } = await import('./src/main.js');
    await register(api);
}

if (window.NPCBook) start(window.NPCBook);
else document.addEventListener('npcbook:ready', (e) => start(e.detail), { once: true });
