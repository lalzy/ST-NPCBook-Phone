// New-text notifications: unread counts on the contact list, a badge on the scene-bar phone button and the wand menu
// entry, a banner at the top of the phone (like a real phone) when you are in another conversation, and a pop-up while
// the phone is closed.

import { api, esc } from './host.js';
import { displayName } from './contacts.js';
import { settings } from './settings.js';
import { totalUnread } from './storage.js';

const state = { viewing: null, open: false, onBanner: null };

/** The phone tells which conversation is on screen (null: the list, or closed). */
export function setViewing(contact, open) { state.viewing = contact; state.open = !!open; }
export const isViewing = (contact) => state.open && state.viewing === contact;
/** What a click on a banner / pop-up does: open that conversation. */
export function onBannerClick(fn) { state.onBanner = fn; }

let observer = null;

/** Put the unread count on the scene-bar button and the wand entry. */
export function updateBadges() {
    const n = totalUnread();
    const label = n > 99 ? '99+' : String(n);
    $('.npcb-roster-extbtn[data-ext="phone"]').toggleClass('npcbp-unread', n > 0).attr('data-count', n ? label : null);
    $('#npcbp-wand .npcbp-badge').remove();
    if (n) $('#npcbp-wand').append(`<span class="npcbp-badge">${label}</span>`);
    // NPC Book redraws its scene bar often: put the count back on each redraw.
    const bar = document.getElementById('npcb_roster');
    if (bar && !observer) {
        observer = new MutationObserver(() => {
            const c = totalUnread();
            const btn = bar.querySelector('.npcb-roster-extbtn[data-ext="phone"]');
            if (!btn) return;
            const want = c ? (c > 99 ? '99+' : String(c)) : null;
            if (btn.getAttribute('data-count') !== want) {
                if (want) { btn.setAttribute('data-count', want); btn.classList.add('npcbp-unread'); } else { btn.removeAttribute('data-count'); btn.classList.remove('npcbp-unread'); }
            }
        });
        observer.observe(bar, { childList: true, subtree: true });
    }
}

/** A banner at the top of the open phone: "Lily: on my way". Click: open that conversation. */
function banner(contact, text) {
    const host = $('#npcbp-modal');
    if (!host.length) return;
    host.find('.npcbp-banner').remove();
    const b = $(`<div class="npcbp-banner" data-contact="${esc(contact)}"><b>${esc(displayName(contact))}</b><span>${esc(text)}</span></div>`);
    b.on('click', () => { b.remove(); state.onBanner?.(contact); });
    host.append(b);
    setTimeout(() => b.fadeOut(300, () => b.remove()), 4500);
}

/**
 * New texts arrived for a contact ([{ text, image? }]). `quiet`: badges only (e.g. a greeting's texts).
 */
export function notifyIncoming(contact, msgs, { quiet = false } = {}) {
    updateBadges();
    if (quiet || !msgs?.length || isViewing(contact)) return;
    const last = msgs[msgs.length - 1];
    const text = last.imageText ? `📷 ${last.imageText}${last.text ? ` — ${last.text}` : ''}` : (last.text || (last.image ? '📷 Photo' : ''));
    if (state.open) { banner(contact, text); return; }
    if (!settings().notify) return;
    const more = msgs.length > 1 ? ` (+${msgs.length - 1})` : '';
    toastr.info(`${esc(text)}${more}`, `📱 ${esc(displayName(contact))}`, { escapeHtml: false, onclick: () => state.onBanner?.(contact) });
}

/** Redraw what shows the count (after it changed without a new text: read, deleted, rolled back). */
export function refreshBadges() {
    updateBadges();
    api.refreshScene?.();
}
