import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  WA_VIDEO_CALL_MIME,
  WA_VOICE_CALL_MIME,
  buildWhatsAppCallContactIntentSpec,
  executeNativeWhatsAppContactSync,
  executeWhatsAppMediaShare,
  executeWhatsAppNativeCall,
  executeWhatsAppRemoteInputReply,
  normalizeSyncedPhoneContacts,
  validateAndBuildMediaSharePayload,
} from './whatsappNativeActions';
import { dispatchWhatsAppDraft } from './whatsappAutomation';
import { mergeSyncedWaContacts } from './whatsappMode';
import type { JarvisContact } from '../types/jarvis';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
  };
}

describe('Phase 13 — Real Native WhatsApp Execution', () => {
  it('builds exact Android ContactsContract MIME intent specs for voice & video calls', () => {
    const voice = buildWhatsAppCallContactIntentSpec({
      contactName: 'Rohit Verma',
      phone: '9876501234',
      callType: 'voice',
    });
    assert.equal(voice.action, 'voice_call');
    assert.equal(voice.mimeType, WA_VOICE_CALL_MIME);
    assert.equal(voice.normalizedPhone, '+919876501234');
    assert.equal(voice.digits, '919876501234');
    assert.deepEqual(voice.packages, ['com.whatsapp', 'com.whatsapp.w4b']);

    const video = buildWhatsAppCallContactIntentSpec({
      contactName: 'Maa',
      phone: '+91 98111 22233',
      callType: 'video',
    });
    assert.equal(video.action, 'video_call');
    assert.equal(video.mimeType, WA_VIDEO_CALL_MIME);
    assert.equal(video.normalizedPhone, '+919811122233');
  });

  it('routes native Android calls honestly across native_call, permission_required, and chat_fallback', () => {
    let capturedPayload = '';
    const okCall = executeWhatsAppNativeCall(
      { contactName: 'Rohit Verma', phone: '9876501234', callType: 'voice' },
      {
        isNativeAvailable: () => true,
        executeNative: (json) => {
          capturedPayload = json;
          return JSON.stringify({
            ok: true,
            mode: 'native_call',
            message: 'Started WhatsApp voice call with Rohit Verma.',
          });
        },
        openExternal: () => false,
      },
    );
    assert.equal(okCall.ok, true);
    assert.equal(okCall.mode, 'native_call');
    const parsedPayload = JSON.parse(capturedPayload);
    assert.equal(parsedPayload.action, 'voice_call');
    assert.equal(parsedPayload.params.phone, '+919876501234');

    const permMissing = executeWhatsAppNativeCall(
      { contactName: 'Rohit Verma', phone: '9876501234', callType: 'video' },
      {
        isNativeAvailable: () => true,
        executeNative: () =>
          JSON.stringify({
            ok: false,
            mode: 'permission_required',
            message: 'Contacts permission required to look up WhatsApp video call row.',
          }),
        openExternal: () => false,
      },
    );
    assert.equal(permMissing.ok, false);
    assert.equal(permMissing.mode, 'permission_required');

    const noRowFallback = executeWhatsAppNativeCall(
      { contactName: 'Rohit Verma', phone: '9876501234', callType: 'voice' },
      {
        isNativeAvailable: () => true,
        executeNative: () =>
          JSON.stringify({
            ok: true,
            mode: 'chat_fallback',
            message: 'Opened chat — tap Call inside WhatsApp.',
          }),
        openExternal: () => false,
      },
    );
    assert.equal(noRowFallback.ok, true);
    assert.equal(noRowFallback.mode, 'chat_fallback');
    assert.match(noRowFallback.message, /tap Call inside WhatsApp/i);
  });

  it('uses honest WhatsApp chat URL fallback on web without faking a live ringing timer', () => {
    let openedUrl = '';
    const webFallback = executeWhatsAppNativeCall(
      { contactName: 'Maa', phone: '9811122233', callType: 'video' },
      {
        isNativeAvailable: () => false,
        openExternal: (url) => {
          openedUrl = url;
          return true;
        },
      },
    );
    assert.equal(webFallback.ok, true);
    assert.equal(webFallback.mode, 'chat_fallback');
    assert.equal(openedUrl, 'https://api.whatsapp.com/send?phone=919811122233');
    assert.match(webFallback.message, /tap Call inside WhatsApp/i);

    const blockedPopup = executeWhatsAppNativeCall(
      { contactName: 'Maa', phone: '9811122233', callType: 'voice' },
      {
        isNativeAvailable: () => false,
        openExternal: () => false,
      },
    );
    assert.equal(blockedPopup.ok, false);
    assert.equal(blockedPopup.mode, 'chat_fallback');
  });

  it('executes RemoteInput notification reply and enforces Phase 01 Privacy Shield unconditionally', () => {
    let nativeCalled = false;
    const blocked = executeWhatsAppRemoteInputReply(
      {
        notificationKey: '0|com.whatsapp|123|hdfc|0',
        sender: 'HDFC Bank Alerts',
        replyText: 'Checking balance',
      },
      {
        excludedChats: {
          excludedChatSenders: ['HDFC Bank'],
          excludedChatIds: [],
        },
        replyNative: () => {
          nativeCalled = true;
          return JSON.stringify({ ok: true, mode: 'native_remote_input_reply' });
        },
        openDraftFallback: () => true,
      },
    );
    assert.equal(blocked.ok, false);
    assert.equal(blocked.mode, 'error');
    assert.equal(nativeCalled, false);
    assert.match(blocked.message, /Privacy Shield/i);

    const replied = executeWhatsAppRemoteInputReply(
      {
        notificationKey: '0|com.whatsapp|456|rohit|0',
        sender: 'Rohit Verma',
        phone: '+919876501234',
        replyText: 'On my way in 10 mins!',
      },
      {
        excludedChats: { excludedChatSenders: [], excludedChatIds: [] },
        replyNative: (key, text) => {
          assert.equal(key, '0|com.whatsapp|456|rohit|0');
          assert.equal(text, 'On my way in 10 mins!');
          return JSON.stringify({
            ok: true,
            mode: 'native_remote_input_reply',
            message: 'Replied directly to WhatsApp notification.',
          });
        },
        openDraftFallback: () => false,
      },
    );
    assert.equal(replied.ok, true);
    assert.equal(replied.mode, 'native_remote_input_reply');
    assert.equal(replied.autoSent, true);

    let fallbackPhone = '';
    let fallbackBody = '';
    const expiredFallback = executeWhatsAppRemoteInputReply(
      {
        notificationKey: '0|com.whatsapp|old|0',
        sender: 'Maa',
        phone: '+919811122233',
        replyText: 'Pahunch gaya',
      },
      {
        excludedChats: { excludedChatSenders: [], excludedChatIds: [] },
        replyNative: () =>
          JSON.stringify({
            ok: false,
            mode: 'chat_fallback',
            message: 'Active notification reply handle expired.',
          }),
        openDraftFallback: (phone, text) => {
          fallbackPhone = phone;
          fallbackBody = text;
          return true;
        },
      },
    );
    assert.equal(expiredFallback.ok, true);
    assert.equal(expiredFallback.mode, 'chat_fallback');
    assert.equal(expiredFallback.autoSent, false);
    assert.equal(fallbackPhone, '+919811122233');
    assert.equal(fallbackBody, 'Pahunch gaya');
  });

  it('validates media payloads and routes local captures/URIs through native share_media', () => {
    const previewOnly = validateAndBuildMediaSharePayload(
      [{ url: '/wa-media/wa_media_rooftop_friends_1798543521642.jpg', title: 'Cafe', kind: 'photo' }],
      'Look at this',
      'Rohit',
    );
    assert.equal(previewOnly.valid, false);
    assert.equal(previewOnly.shareableItems.length, 0);

    const nativeItems = validateAndBuildMediaSharePayload(
      [
        { url: 'data:image/jpeg;base64,/9j/4AAQ', title: 'Camera Shot', kind: 'photo' },
        { url: 'content://media/external/video/12', title: 'Clip', kind: 'video' },
      ],
      'AR capture',
      'Maa',
    );
    assert.equal(nativeItems.valid, true);
    assert.equal(nativeItems.shareableItems.length, 2);

    let dispatchedAction = '';
    const shared = executeWhatsAppMediaShare(
      {
        items: [{ url: 'data:image/jpeg;base64,/9j/4AAQ', title: 'Shot', kind: 'photo' }],
        caption: 'Evening photo',
        recipientName: 'Maa',
        recipientPhone: '+919811122233',
      },
      {
        isNativeAvailable: () => true,
        executeNative: (payload) => {
          dispatchedAction = JSON.parse(payload).action;
          return JSON.stringify({
            ok: true,
            mode: 'native_media_share',
            message: 'Shared 1 media item to WhatsApp via Android FileProvider.',
          });
        },
        openExternal: () => false,
      },
    );
    assert.equal(dispatchedAction, 'share_media');
    assert.equal(shared.ok, true);
    assert.equal(shared.mode, 'native_media_share');
  });

  it('respects opt-in Accessibility autoSend and blocks OTP/PIN payloads cleanly', () => {
    let sentPayload: Record<string, unknown> | null = null;
    const optInSend = dispatchWhatsAppDraft(
      {
        recipientName: 'Rohit Verma',
        recipientPhone: '+919876501234',
        text: 'Reached office',
        autoSend: true,
      },
      {
        isNativeAvailable: () => true,
        isAccessibilityEnabled: () => true,
        executeNative: (json) => {
          sentPayload = JSON.parse(json);
          return JSON.stringify({
            ok: true,
            mode: 'accessibility_sent',
            status: 'SENT_VIA_ACCESSIBILITY',
            message: 'Auto-sent via Android Accessibility.',
          });
        },
        openExternal: () => false,
      },
    );
    assert.equal(optInSend.ok, true);
    assert.equal(optInSend.mode, 'accessibility_sent');
    assert.equal(optInSend.autoSent, true);
    assert.equal((sentPayload as { params?: { autoSend?: boolean } } | null)?.params?.autoSend, true);

    let draftPayload: Record<string, unknown> | null = null;
    const draftOnly = dispatchWhatsAppDraft(
      {
        recipientName: 'Rohit Verma',
        recipientPhone: '+919876501234',
        text: 'Reached office',
        autoSend: false,
      },
      {
        isNativeAvailable: () => true,
        isAccessibilityEnabled: () => true,
        executeNative: (json) => {
          draftPayload = JSON.parse(json);
          return JSON.stringify({
            ok: true,
            mode: 'native_draft',
            status: 'DRAFT_OPENED',
            message: 'Opened WhatsApp chat draft.',
          });
        },
        openExternal: () => false,
      },
    );
    assert.equal(draftOnly.autoSent, false);
    assert.equal(Boolean((draftPayload as { params?: { autoSend?: boolean } } | null)?.params?.autoSend), false);
  });

  it('normalizes and merges phone contacts from ContactsContract without losing custom contacts', () => {
    const normalized = normalizeSyncedPhoneContacts([
      { name: 'Ananya', phone: '9822011223', whatsappAvailable: true },
      { name: 'Ananya Dup', phone: '+91 98220 11223', whatsappAvailable: true },
      { name: 'Short', phone: '1234', whatsappAvailable: true },
    ]);
    assert.equal(normalized.length, 1);
    assert.equal(normalized[0].phone, '+919822011223');

    const storage = createMemoryStorage();
    const existing: JarvisContact[] = [
      {
        id: 'custom-1',
        name: 'Custom Friend',
        phone: '+919900011223',
        label: 'Mobile',
        whatsappAvailable: true,
        favorite: false,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ];
    const merged = mergeSyncedWaContacts(existing, normalized, storage);
    assert.equal(merged.contacts.length, 2);
    assert.equal(merged.addedCount, 1);

    const permOutcome = executeNativeWhatsAppContactSync({
      isAndroid: () => true,
      syncNative: () =>
        JSON.stringify({
          ok: false,
          mode: 'permission_required',
          message: 'Contacts permission requested.',
          contacts: [],
        }),
    });
    assert.equal(permOutcome.ok, false);
    assert.equal(permOutcome.mode, 'permission_required');

    const webOutcome = executeNativeWhatsAppContactSync({
      isAndroid: () => false,
      syncNative: () => null,
    });
    assert.equal(webOutcome.ok, false);
    assert.equal(webOutcome.mode, 'unavailable');
  });

  it('keeps large Android contact syncs complete and groups multiple phone numbers by provider contact ID', () => {
    const raw = Array.from({ length: 1_200 }, (_, index) => ({
      id: `device-${index}`,
      platformContactId: `android-${index}`,
      name: `Contact ${index}`,
      phone: `+1555000${String(index).padStart(4, '0')}`,
      whatsappAvailable: false,
      whatsappAvailability: 'unavailable',
    }));
    raw.push({
      id: 'device-0-second',
      platformContactId: 'android-0',
      name: 'Contact 0',
      phone: '+15559999999',
      whatsappAvailable: false,
      whatsappAvailability: 'unavailable',
    });

    const contacts = normalizeSyncedPhoneContacts(raw);
    assert.equal(contacts.length, 1_200);
    assert.equal(contacts[0].phones?.length, 2);
    assert.equal(contacts[0].id, 'device-contact-android-0');
    assert.equal(contacts[0].whatsappAvailable, false);
  });

  it('confirms zero fake call ringing timer or simulated elapsed call clock in WhatsAppCallModal & Workspace', () => {
    const callModalSrc = fs.readFileSync(
      path.resolve('src/components/whatsapp/WhatsAppCallModal.tsx'),
      'utf8',
    );
    const workspaceSrc = fs.readFileSync(
      path.resolve('src/components/whatsapp/WhatsAppModeWorkspace.tsx'),
      'utf8',
    );
    assert.doesNotMatch(callModalSrc, /Ringing…|elapsedSec|setInterval/);
    assert.doesNotMatch(workspaceSrc, /setActiveCall\(|<WhatsAppCallModal/);
  });
});
