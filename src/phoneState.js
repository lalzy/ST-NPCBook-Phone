// Staged phone state: keeps NPC changes made during phone texting isolated from main-chat state until the next
// main-chat message sends the phone log (<mobile-history>). Replaying unsent messages' state patches on top of
// the main-chat scene guarantees that swiping, regenerating, or deleting phone messages always rolls back cleanly.

import { api, clone } from './host.js';
import { activeCheckpoint, allMessages, persist, store } from './storage.js';

/**
 * Compute the staged phone scene by starting from NPC Book's main-chat scene, applying any manual edits saved
 * while the phone overlay was open, and replaying unsent phone messages' `statePatch` entries in chronological order.
 * Pass `beforeId` (e.g. `swipeOf`) to compute the state strictly before that message.
 */
export function computePhoneScene({ beforeId = null } = {}) {
    const base = api.getChatScene?.();
    if (!base || !base.instances) return { scene: null, hasChanges: false };
    let scene = clone(base);
    let hasChanges = false;
    const s = store();
    const lastSentId = activeCheckpoint().lastSentId;

    // 1. Apply any manual edits the user made via the NPC popup while the phone overlay was open.
    const ov = s?.phoneOverrides;
    if (ov && ov.lastSentId === lastSentId && ov.instances && typeof ov.instances === 'object') {
        for (const [id, inst] of Object.entries(ov.instances)) {
            if (inst && scene.instances[id]) {
                scene.instances[id] = clone(inst);
                hasChanges = true;
            }
        }
    }

    // 2. Replay unsent phone messages' state patches in chronological order.
    const unsent = allMessages(s).filter(m => m.id > lastSentId && (beforeId === null || m.id < beforeId));
    for (const m of unsent) {
        if (!m.statePatch || typeof m.statePatch !== 'object') continue;
        if (typeof api.applyEntryToScene === 'function') {
            const res = api.applyEntryToScene(scene, m.from, m.statePatch, {
                source: 'tracker',
                text: { user: '', reply: m.text || '' },
            });
            if (res?.scene) scene = res.scene;
            if (res?.changed) hasChanges = true;
        }
    }

    return { scene, hasChanges };
}

/** Save a manual edit made in the NPC popup while the phone overlay is open (keeps main-chat state untouched). */
export function savePhoneOverride(editedScene, id) {
    const s = store();
    if (!s || !editedScene?.instances?.[id]) return;
    const lastSentId = activeCheckpoint().lastSentId;
    if (!s.phoneOverrides || s.phoneOverrides.lastSentId !== lastSentId) {
        s.phoneOverrides = { lastSentId, instances: {} };
    }
    s.phoneOverrides.instances[id] = clone(editedScene.instances[id]);
    persist();
    api.refreshScene?.();
}

export function clearPhoneOverrides() {
    const s = store();
    if (s && s.phoneOverrides) {
        delete s.phoneOverrides;
        persist();
    }
}

/**
 * Commit the staged phone state into NPC Book's main-chat state (called when sending the next main-chat message).
 * Returns true when changes were committed.
 */
export function commitPhoneStateToMain() {
    const { scene, hasChanges } = computePhoneScene();
    if (!hasChanges || !scene || typeof api.commitScene !== 'function') {
        clearPhoneOverrides();
        return false;
    }
    const ok = api.commitScene(scene);
    clearPhoneOverrides();
    return !!ok;
}
