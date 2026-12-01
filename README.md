# NPC Book — Phone

A sister extension for [NPC Book](https://github.com/lalzy/ST-NPC-Book) (needs NPC Book API 17, NPC Book 2.4.0+). A smartphone overlay to text the characters of your chat, rebuilt from ST Phone Chat on NPC Book's API.

## Install
Put this folder in `SillyTavern/data/<your-user>/extensions/NPCBook-Phone/` next to NPC Book, and reload SillyTavern. Turn off ST Phone Chat: this replaces it. Its settings and each chat's phone history are taken over the first time a chat is opened.

## Using it
Open the phone from the **phone icon** in NPC Book's scene bar, or the **Phone** entry in the extensions (wand) menu.

- **Messages** is one list with one row per person, like a phone: conversations with new texts first (with a blue count), then by latest text, then everyone else you can text (the NPCs this chat has met, those in the scene first, and the chat's character card when it isn't an NPC Book character).
- In a conversation: type and press Enter. The contact answers right away. An empty Send asks for another reply.
- Each reply can be swiped (◀ ▶, or a finger swipe on touch screens). ▶ on the last version writes a new one.
- ✎ edits and ✕ deletes a message. ✕ on a chat in the list deletes the whole chat.
- 📷 asks the contact for a photo (SillyTavern's image generation, `/sd`). Turn it off in the settings.
- **Debug** opens the parser box: pick a chat message, see its text, and **Force Parse** its `"phone"` block.

## New texts
A text you haven't read yet is counted on its row in the list, and on the **phone button in the scene bar** and the **Phone** entry in the wand menu (a red badge with the number). While the phone is open on another conversation, a banner drops in at the top of the phone; while it is closed, a pop-up shows the text (Settings → **Pop-up when a text arrives**). Click either to open that conversation. Opening a conversation marks its texts read.

## The AI can text you
With **The AI can send texts** on (Settings), NPC Book's tracking instructions get the phone rule: when it makes sense in the story, the AI ends its reply with

```
<phone>{"messages": [{"id": "LilyPerson", "content": "u up?"}]}</phone>
```

The block is taken out of the reply before NPC Book reads it, and the texts land on the phone as new texts from that character. A `"phone"` key in a JSON block is read the same way. Texts from a reply belong to that reply: swipe or delete it and they go; swipe back and they return. Edit the rule with **AI phone rule** (placeholders `[[USER]]`, `[[PHONE_CONTACTS]]`: everyone you can text, as `id (Name)`).

## Two layers: ids for the mechanics, names for the AI
Every phone message is stored and referenced by the sender's **NPC Book id**. A thread is kept under the contact's id.

```
NPC Book card:   ID: LilyPerson   Name: Lily
Stored message:  { "from": "LilyPerson", "text": "where r u?" }
Sent to the AI:  Lily: where r u?
```

The name is worked out from the id each time a message is shown or sent (this chat's copy of the NPC first, then the card), so renaming an NPC renames all its texts. You are `user`; the chat's character card (when it is not an NPC Book character) is `__char__`.

## What the story sees
On each of your chat messages, the texts since the last one go in front of it as `<mobile-history>` XML (ST Phone Chat's format), names written by display name. Each conversation is its own block, and `with` names the person it is with:

```xml
<mobile-history with="Lily"><sender name="Lily" content="where r u?"/><sender name="Sven" content="omw"/></mobile-history> I walk into the cafe.
```

Deleting or swiping your chat message rolls the phone back to what it held at your previous message.

Phone replies use their own prompt (Settings → **Phone system prompt**; `{{char}}` is the person you text, `{{user}}` is you), the contact's card (description, details, traits), the last story messages for background, and the thread.

## Starting the phone from a greeting
Add a `"phone"` key to the greeting's JSON block, next to NPC Book's `"characters"` (or on its own):

````
```json
{
  "characters": [{"id": "LilyPerson"}],
  "phone": {
    "contact": "LilyPerson",
    "messages": [
      {"id": "LilyPerson", "content": "where r u?"},
      {"id": "user", "content": "omw"},
      {"name": "Lily", "content": "hurry!!"}
    ]
  }
}
```
````

- A sender is an NPC Book id or name (`"id"` or `"name"`), `user` / `{{user}}` for you, or `{{char}}` for the chat's character. They are turned into ids when the phone is filled.
- The text is `"content"` (or `"text"`).
- `"contact"` (or `"with"`) says whose conversation it is. Leave it out and it is the first sender who is not you.
- Several conversations: `"phone": [{"contact": "LilyPerson", "messages": [...]}, {"contact": "tom", "messages": [...]}]`.
- `"open": true` (on the phone object, or as an entry of a phone list: `"phone": [{"from": "seraphina", "text": "hi"}, {"open": true}]`) opens the phone when the chat starts (while you have not written anything yet). A block with only `{"open": true}` works too. It works in any greeting and in alternate greetings: each swipe keeps its own flag and texts. Settings → **Open the phone at the start of a chat** can also open it whenever the greeting has phone texts, or always.
- A bare list of messages, a `"phone"` written as a string, and the broken entries some models write (`["name": "Lily", "content": "hi"]`) are read too.

Only `"phone"` is removed from the greeting. NPC Book removes only `"characters"`. Any other key (`"location"`…) stays. The braces go when nothing is left in them, and the code fence when nothing but whitespace and its `json` tag is left inside it. Each greeting (and alternate greeting) keeps its own phone start: swipe to another greeting and the phone follows, until you text or send your first message.

## Settings
Extensions → **NPC Book — Phone**: layout mode (desktop: drag by the header; tablet: hold and drag; mobile: full screen), the scene-bar button, opening the phone at the start of a chat, the new-text pop-up, whether the AI can send texts and its rule, the image button, the phone system prompt, the image prompt prefix, and how many story messages go with a phone reply.
