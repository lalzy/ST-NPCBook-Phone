// The phone overlay: a contact list and one conversation at a time. Everything is addressed by id; names and avatars are
// worked out from the id each time it is drawn.

import { api, ctx, esc } from './host.js';
import { MAIN, USER, avatarFor, chatContacts, displayName } from './contacts.js';
import { settings } from './settings.js';
import { appendMessage, deleteMessage, deleteThread, findMessage, markRead, reconcileWithChat, store, threadList, threadOf, totalUnread, unreadCounts, updateMessage } from './storage.js';
import { onBannerClick, refreshBadges, setViewing } from './notify.js';
import { generateReply, isGenerating } from './generator.js';
import { createDebugBox, openDebugBox } from './debug.js';

const ui = { contact: null, editing: null, imageMode: false };

const modal = () => document.getElementById('npcbp-modal');
export const isOpen = () => !!modal() && !modal().classList.contains('hidden');

// ── Layout ───────────────────────────────────────────────────────────────────

export function applyLayoutMode(mode = settings().layoutMode) {
    const m = modal();
    if (!m) return;
    const active = ['desktop', 'tablet', 'mobile'].includes(mode) ? mode : 'desktop';
    m.classList.remove('mode-desktop', 'mode-tablet', 'mode-mobile', 'dragging');
    m.classList.add(`mode-${active}`);
    if (active === 'mobile') Object.assign(m.style, { left: '', top: '', right: '', bottom: '' });
}

function makeDraggable(m, handle) {
    let dx = 0; let dy = 0; let drag = false; let pid = null;
    handle.addEventListener('pointerdown', (e) => {
        if (e.target.closest('button, .npcbp-back')) return;
        if ((settings().layoutMode || 'desktop') === 'mobile') return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        drag = true; pid = e.pointerId;
        const r = m.getBoundingClientRect();
        dx = e.clientX - r.left; dy = e.clientY - r.top;
        m.classList.add('dragging');
        handle.setPointerCapture?.(e.pointerId);
    });
    handle.addEventListener('pointermove', (e) => {
        if (!drag || e.pointerId !== pid) return;
        const left = Math.min(Math.max(0, e.clientX - dx), Math.max(0, window.innerWidth - m.offsetWidth));
        const top = Math.min(Math.max(0, e.clientY - dy), Math.max(0, window.innerHeight - m.offsetHeight));
        Object.assign(m.style, { left: `${left}px`, top: `${top}px`, right: 'auto', bottom: 'auto' });
    });
    const end = (e) => {
        if (!drag || (pid !== null && e.pointerId !== undefined && e.pointerId !== pid)) return;
        drag = false; pid = null;
        m.classList.remove('dragging');
    };
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
}

// ── Drawing ──────────────────────────────────────────────────────────────────

const preview = (m) => {
    if (!m) return '';
    const who = m.from === USER ? 'You: ' : '';
    if (m.imageText) return `${who}📷 ${m.imageText}${m.text ? ` — ${m.text}` : ''}`;
    return `${who}${m.text || (m.image ? '📷 Photo' : '')}`;
};

/**
 * The contact list: one row per person, like a phone's messages app. Conversations with unread texts first (with a count),
 * then by latest text, then everyone else you can text (in the scene first).
 */
function renderContacts() {
    const host = $('#npcbp-body').empty().attr('data-view', 'contacts');
    $('#npcbp-title').text('Messages');
    $('#npcbp-status').text(store() ? '' : 'No chat open');
    $('#npcbp-back, #npcbp-ava').addClass('hidden');
    $('#npcbp-footer').addClass('hidden');
    if (!store()) { host.append('<div class="npcbp-empty">Open a chat to use the phone.</div>'); return; }
    const unread = unreadCounts();
    const threads = threadList();
    const have = new Set(threads.map(t => t.contact));
    const rows = [
        ...threads.map(t => ({ id: t.contact, last: t.last, unread: unread[t.contact] || 0 }))
            .sort((x, y) => (!!y.unread - !!x.unread) || (y.last.id - x.last.id)),
        ...chatContacts().filter(x => !have.has(x.id) && !(x.id === MAIN && threads.length)).map(x => ({ id: x.id, inScene: x.inScene, unread: 0 })),
    ];
    if (!rows.length) { host.append('<div class="npcbp-empty">Nobody to text yet. NPCs this chat has met show up here.</div>'); return; }
    for (const r of rows) {
        const sub = r.last ? preview(r.last) : r.inScene ? 'In the scene' : r.id === MAIN ? 'Chat character' : 'No messages yet';
        host.append(`<div class="npcbp-contact${r.unread ? ' npcbp-has-unread' : ''}${r.last ? '' : ' npcbp-no-thread'}" data-contact="${esc(r.id)}">
            ${avatarFor(r.id, 'npcbp-ava-sm')}
            <div class="npcbp-contact-text"><b>${esc(displayName(r.id))}</b><small>${esc(sub)}</small></div>
            ${r.unread ? `<span class="npcbp-count" title="${r.unread} new">${r.unread > 99 ? '99+' : r.unread}</span>` : ''}
            ${r.last ? '<span class="npcbp-del-thread" title="Delete this chat">✕</span>' : ''}
        </div>`);
    }
}

function bubble(m, index, contact) {
    const mine = m.from === USER;
    const el = $(`<div class="npcbp-msg ${mine ? 'user' : 'char'}${m.imageText ? ' npcbp-has-imgtext' : ''}" data-id="${m.id}"></div>`);
    if (ui.editing === m.id) {
        const editVal = m.imageText && !m.text ? m.imageText : (m.text || '');
        const ta = $('<textarea class="npcbp-inline-edit"></textarea>').val(editVal).attr('rows', Math.max(2, Math.min(6, Math.ceil(editVal.length / 28))));
        const bar = $('<div class="npcbp-edit-bar"><button class="npcbp-edit-cancel">Cancel</button><button class="npcbp-edit-save">Save</button></div>');
        el.append(ta, bar);
        setTimeout(() => ta.trigger('focus'), 0);
        return el;
    }
    // In a thread, a sender other than you and the contact gets a name line (a greeting can write anyone).
    if (!mine && m.from !== contact) el.append(`<small class="npcbp-from">${esc(displayName(m.from, m.name))}</small>`);
    if (m.imageText) {
        const card = $('<div class="npcbp-imgtext"></div>');
        card.append('<div class="npcbp-imgtext-hd"><i class="fa-solid fa-image"></i> Image</div>');
        card.append($('<div class="npcbp-imgtext-body"></div>').text(m.imageText));
        el.append(card);
    }
    if (m.text) el.append($('<span></span>').text(m.text));
    if (m.image) el.append($('<img alt="">').attr('src', m.image));
    if (!mine && !m.image) {
        const swipes = Array.isArray(m.swipes) && m.swipes.length ? m.swipes : [m.text || ''];
        const sid = typeof m.swipeId === 'number' ? m.swipeId : 0;
        el.append(`<div class="npcbp-swipe-bar"><span class="npcbp-swipe" data-dir="prev" title="Previous reply">◀</span><span>${sid + 1}/${swipes.length}</span><span class="npcbp-swipe" data-dir="next" title="Next / new reply">▶</span></div>`);
    }
    el.append('<div class="npcbp-actions"><span data-act="edit" title="Edit">✎</span><span data-act="del" title="Delete">✕</span></div>');
    return el;
}

function updateComposerMode() {
    $('#npcbp-img').toggleClass('active', !!ui.imageMode)
        .attr('title', ui.imageMode ? 'Image description mode ON (click to switch back to text)' : 'Send as image description (click to toggle, or click after typing to send as image)');
    $('#npcbp-input').attr('placeholder', ui.imageMode ? 'Describe the image you\'re sending...' : 'Text message...');
}

function renderThread() {
    const contact = ui.contact;
    const host = $('#npcbp-body').empty().attr('data-view', 'thread');
    $('#npcbp-title').text(displayName(contact));
    $('#npcbp-status').text(isGenerating() ? 'typing...' : 'Online');
    if (markRead(contact)) refreshBadges();
    const others = totalUnread();
    $('#npcbp-back').removeClass('hidden').attr('data-count', others ? (others > 99 ? '99+' : String(others)) : null);
    $('#npcbp-ava').removeClass('hidden').html(avatarFor(contact, 'npcbp-ava-sm'));
    $('#npcbp-footer').removeClass('hidden');
    $('#npcbp-img').toggleClass('hidden', !settings().imgEnabled);
    updateComposerMode();
    (threadOf(contact) || []).forEach((m, i) => host.append(bubble(m, i, contact)));
    host.scrollTop(host[0].scrollHeight);
}

export function render() {
    if (!modal()) return;
    if (ui.contact && !store()) ui.contact = null;
    setViewing(ui.contact, isOpen());
    if (ui.contact) renderThread(); else renderContacts();
}

// ── Actions ──────────────────────────────────────────────────────────────────

function swipe(id, dir) {
    if (isGenerating()) return;
    const f = findMessage(id);
    if (!f || f.msg.from === USER || f.msg.image) return;
    const m = f.msg;
    if (!Array.isArray(m.swipes) || !m.swipes.length) {
        updateMessage(id, (x) => {
            x.swipes = [x.text || ''];
            if (x.imageText) x.swipeImages = [x.imageText];
            if (x.statePatch) x.swipeStates = [structuredClone(x.statePatch)];
            x.swipeId = 0;
        });
    }
    const cur = typeof m.swipeId === 'number' ? m.swipeId : 0;
    const applySwipe = (x, idx) => {
        x.swipeId = idx;
        x.text = x.swipes[idx] ?? '';
        const img = Array.isArray(x.swipeImages) ? (x.swipeImages[idx] || '') : '';
        if (img) x.imageText = img;
        else delete x.imageText;
        const st = Array.isArray(x.swipeStates) ? (x.swipeStates[idx] || null) : null;
        if (st && typeof st === 'object') x.statePatch = structuredClone(st);
        else delete x.statePatch;
    };
    if (dir === 'prev' && cur > 0) updateMessage(id, (x) => applySwipe(x, cur - 1));
    else if (dir === 'next' && cur < m.swipes.length - 1) updateMessage(id, (x) => applySwipe(x, cur + 1));
    else if (dir === 'next') { generateReply(f.contact, { swipeOf: id, onUpdate: render }); return; }
    api.refreshScene?.();
    render();
}

async function send({ asImage = false } = {}) {
    if (isGenerating() || !ui.contact) return;
    const input = $('#npcbp-input');
    const text = String(input.val() || '').trim();
    const contact = ui.contact;
    const sendAsImg = asImage || ui.imageMode;
    if (text) {
        input.val('');
        ui.editing = null;
        ui.imageMode = false;
        if (sendAsImg) appendMessage(contact, { from: USER, text: '', imageText: text });
        else appendMessage(contact, { from: USER, text });
        render();
    } else if (!(threadOf(contact) || []).length) return;
    // Empty send: ask for (another) reply to what is there.
    await generateReply(contact, { onUpdate: render });
}

export function openPhone(contact = null) {
    if (!modal()) createPhoneUI();
    const m = modal();
    m.classList.remove('hidden');
    applyLayoutMode();
    reconcileWithChat();
    ui.editing = null;
    ui.imageMode = false;
    if (contact !== null) ui.contact = contact;
    render();
    api.refreshScene?.();
}

export function closePhone() {
    ui.editing = null;
    ui.imageMode = false;
    modal()?.classList.add('hidden');
    setViewing(null, false);
    api.refreshScene?.();
}

export function togglePhone() { if (isOpen()) closePhone(); else openPhone(); }

/** After a chat change: back to the contact list. */
export function resetView() { ui.contact = null; ui.editing = null; ui.imageMode = false; setViewing(null, isOpen()); }

export function createPhoneUI() {
    if (modal()) return;
    const m = document.createElement('div');
    m.id = 'npcbp-modal';
    m.className = 'hidden mode-desktop';
    m.innerHTML = `
        <div id="npcbp-close-tab" title="Close phone">✕</div>
        <div id="npcbp-header">
            <span id="npcbp-back" class="npcbp-back hidden" title="Back to chats"><i class="fa-solid fa-chevron-left"></i></span>
            <span id="npcbp-ava" class="hidden"></span>
            <div class="npcbp-head-text"><div id="npcbp-title">Messages</div><div id="npcbp-status"></div></div>
            <div id="npcbp-header-actions">
                <button type="button" id="npcbp-debug" title="Parser debug and force parse">Debug</button>
                <i class="fa-solid fa-signal" style="color:#888;font-size:12px;"></i>
            </div>
        </div>
        <div id="npcbp-body"></div>
        <div id="npcbp-footer" class="hidden">
            <button id="npcbp-img" class="npcbp-btn" title="Send as image description"><i class="fa-solid fa-camera"></i></button>
            <textarea id="npcbp-input" rows="1" placeholder="Text message..."></textarea>
            <button id="npcbp-send" class="npcbp-btn" title="Send (empty: ask for a reply)"><i class="fa-solid fa-paper-plane"></i></button>
        </div>`;
    document.body.appendChild(m);
    makeDraggable(m, document.getElementById('npcbp-header'));

    const $m = $(m);
    $m.on('click', '#npcbp-close-tab', closePhone);
    $m.on('click', '#npcbp-back', () => { ui.contact = null; ui.editing = null; ui.imageMode = false; render(); });
    $m.on('click', '#npcbp-debug', () => openDebugBox(render));
    $m.on('click', '#npcbp-send', () => send());
    $m.on('click', '#npcbp-img', () => {
        const text = String($('#npcbp-input').val() || '').trim();
        if (text && !ui.imageMode) { send({ asImage: true }); return; }
        ui.imageMode = !ui.imageMode;
        updateComposerMode();
        $('#npcbp-input').trigger('focus');
    });
    $m.on('keydown', '#npcbp-input', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
    $m.on('click', '.npcbp-contact', (e) => {
        if ($(e.target).closest('.npcbp-del-thread').length) return;
        ui.contact = String($(e.currentTarget).data('contact'));
        ui.imageMode = false;
        render();
    });
    $m.on('click', '.npcbp-del-thread', (e) => {
        e.stopPropagation();
        const id = String($(e.currentTarget).closest('.npcbp-contact').data('contact'));
        confirmDelete(id).then((ok) => { if (ok) { deleteThread(id); refreshBadges(); api.refreshScene?.(); render(); } });
    });
    // Bubbles: select (shows the actions on touch), swipe, edit, delete.
    $m.on('click', '.npcbp-msg', (e) => {
        if ($(e.target).closest('.npcbp-actions, .npcbp-swipe-bar, .npcbp-inline-edit, .npcbp-edit-bar').length) return;
        $m.find('.npcbp-msg.selected').not(e.currentTarget).removeClass('selected');
        $(e.currentTarget).toggleClass('selected');
    });
    const idOf = (e) => Number($(e.target).closest('.npcbp-msg').data('id'));
    $m.on('click', '.npcbp-swipe', (e) => { e.stopPropagation(); swipe(idOf(e), $(e.currentTarget).data('dir')); });
    $m.on('click', '[data-act="edit"]', (e) => { e.stopPropagation(); ui.editing = idOf(e); render(); });
    $m.on('click', '[data-act="del"]', (e) => { e.stopPropagation(); const id = idOf(e); deleteMessage(id); if (ui.editing === id) ui.editing = null; refreshBadges(); api.refreshScene?.(); render(); });
    $m.on('click', '.npcbp-edit-cancel', (e) => { e.stopPropagation(); ui.editing = null; render(); });
    $m.on('click', '.npcbp-edit-save', (e) => {
        e.stopPropagation();
        const id = idOf(e);
        const text = String($(e.target).closest('.npcbp-msg').find('.npcbp-inline-edit').val() || '').trim();
        updateMessage(id, (x) => {
            if (x.imageText && !x.text) {
                x.imageText = text;
                if (Array.isArray(x.swipeImages)) x.swipeImages[x.swipeId || 0] = text;
            } else {
                x.text = text;
                if (Array.isArray(x.swipes)) x.swipes[x.swipeId || 0] = text;
            }
        });
        ui.editing = null;
        render();
    });
    $m.on('keydown', '.npcbp-inline-edit', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $(e.target).closest('.npcbp-msg').find('.npcbp-edit-save').trigger('click'); }
        else if (e.key === 'Escape') { e.stopPropagation(); $(e.target).closest('.npcbp-msg').find('.npcbp-edit-cancel').trigger('click'); }
    });
    // Touch swipe on a reply bubble: left = next / new reply, right = previous.
    let sx = 0; let sy = 0;
    m.addEventListener('touchstart', (e) => { if (e.touches.length === 1) { sx = e.touches[0].clientX; sy = e.touches[0].clientY; } }, { passive: true });
    m.addEventListener('touchend', (e) => {
        const b = e.target.closest?.('.npcbp-msg.char');
        if (!b || e.changedTouches.length !== 1) return;
        const id = Number(b.dataset.id);
        if (ui.editing === id) return;
        const dx = e.changedTouches[0].clientX - sx;
        const dy = e.changedTouches[0].clientY - sy;
        if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.4) swipe(id, dx < 0 ? 'next' : 'prev');
    }, { passive: true });

    createDebugBox(render);
    onBannerClick((contact) => openPhone(contact));
}

async function confirmDelete(id) {
    const c = ctx();
    return !!await c.callGenericPopup(`Delete the whole chat with ${esc(displayName(id))}?`, c.POPUP_TYPE.CONFIRM);
}

/** The "Phone" entry in the extensions (wand) menu. */
export function registerWandButton() {
    const menu = document.getElementById('extensionsMenu');
    if (!menu || document.getElementById('npcbp-wand')) return;
    const item = document.createElement('div');
    item.id = 'npcbp-wand';
    item.className = 'list-group-item flex-container flexGap5 interactable';
    item.innerHTML = '<i class="fa-solid fa-mobile-screen-button"></i><span>Phone</span>';
    item.style.position = 'relative';
    item.onclick = togglePhone;
    menu.appendChild(item);
}
