# NPC Book Phone (SillyTavern extension)
A sister extension for [NPC Book](https://github.com/lalzy/ST-NPC-Book) 

Create a (smart)phone overlay to send text-messages between user and character(s) in the scene.

![image of the extension's phone UI](https://github.com/lalzy/ST-NPCBook-Phone/blob/main/image.png?raw=true)

## Requirements
- [NPC Book](https://github.com/lalzy/ST-NPC-Book)

# Install
In SillyTavern, open **Extensions** (the stacked-cubes icon) → **Install extension**, paste this link and install:

```
https://github.com/lalzy/ST-NPCBook-Phone
```

Or install it manually: download this repository and put the files in `SillyTavern/data/<your-user>/extensions/ST-NPCBook-Combat-mode/`, then reload SillyTavern.

## Using it
There's a new icon ![phone icon](https://github.com/lalzy/ST-NPCBook-Phone/blob/main/phone.svg?raw=true) in the chat-bar. Pressing it will open up the phone-screen where you can send a phone-message to the character. If the character decides to send you a message, you will see an notification icon ![phone icon when new message](https://github.com/lalzy/ST-NPCBook-Phone/blob/main/alert.svg?raw=true) telling you you've recieved a message.

Pressign the ![photo icon](https://github.com/lalzy/ST-NPCBook-Phone/blob/main/image.svg?raw=true) picture icon will ask the LLM to generate a selfie.


## How it works
The phone-chat is kept separate from the main-chat (**with it's own system message entierly, main system message is never sent to the LLM in the phone-chat!**) but is given as part of the context of next-user message.

Example:
U = User Main chat
A = Assistant main chat
UM = user mobile chat
AM = assistant mobile chat.

Take this scenario:
```
U1
A1
U2
A2
-- mobile-chatting --
UM1
AM1
UM2
AM2

U3 -- New main-chat message from user.
^-  U3 now contain the chat log of UM1-AM2
A3
U4 -- Does not contain mobile chat. It is part of U3 message log. If U3 dissapear from context, so too does the mobile chat.
A4

-- Mobile chat--
UM3
AM3

U5 -- Contains UM3+AM3 mobile log.
```


## Starting a chat with a phone message

You can start the scene with a new phone message by adding an Json at the top (if you already have a JSON from NPCBook just add the data to it).
Note that image-text is an text-description of what an image would contain, and not an actual image or image generation

````
```json
"phone":[{"from": "seraphina", "text":"Hello!", "image-text":"picture of a tree"}, {"open":true}]
```
````

The {"open":true} tells the extension to start with the phone open. It will default to not being open.


Example of a JSON with characters set at start:

````
```json
"characters":[
  {"id":"seraphina"},
  {"id":"user", "in_scene":false, "posture":"lying down"}
]
"phone":[{"from": "seraphina", "text":"Hello"}, {"open":true}]

```
````


The array takes any number of messages:

````
```json
"phone":[{"from": "seraphina", "text":"Hello!"},
{"from": "user", "text":"Hello too you too!"},
{"from":"seraphina", "text":"I was wondering how you are recovering?"}]
```
````


Just like with NPCBook, the 'from' here is the NPC-ID  (**NOT THEIR NAME**), the extension will replace the ID with their name for both user and the chat-log.