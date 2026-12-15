# JARVIS OS v2 Security Specification

## 1. Data Invariants
1. Every document in `/users/{userId}` and `/jarvisSettings/{userId}` belongs strictly to `request.auth.uid == userId`, requires email verification for writes, and forbids `list` queries and deletes.
2. Every document in `/jarvisItems/{itemId}` and `/jarvisContacts/{contactId}` must have `ownerId == request.auth.uid` on create, `ownerId` immutable on update, and `list` queries restricted by `resource.data.ownerId == request.auth.uid`.
3. Every string field has strict `.size()` bounds; `JarvisItem.kind` is restricted to `['task', 'note', 'alarm', 'event', 'preference', 'memory', 'activity', 'workflow']`; `hour` is `[0, 23]` and `minute` is `[0, 59]`.
4. Contacts PII (`phone`, `email`) is isolated per owner (`isOwner(existing().ownerId)`) with zero cross-user read/list access.
5. `createdAt` and `updatedAt` must equal `request.time` on creation; `createdAt` is immutable on update and `updatedAt == request.time`.

## 2. Dirty Dozen Adversarial Payloads
1. Unauthenticated read/write to `/jarvisContacts/{id}` or `/jarvisItems/{id}` -> PERMISSION_DENIED
2. Unverified email user creating `/jarvisContacts/{id}` -> PERMISSION_DENIED
3. Spoofed `ownerId` != `request.auth.uid` on create -> PERMISSION_DENIED
4. Shadow field injection (`isAdmin: true`) -> PERMISSION_DENIED (`hasOnly`)
5. Oversized ID > 128 chars or invalid characters (`../bad`) -> PERMISSION_DENIED (`isValidId`)
6. Oversized `body` > 2000 chars or `phone` > 40 chars -> PERMISSION_DENIED
7. Invalid `kind` (`"system_root"`) or invalid `primaryBrain` (`"evil_llm"`) -> PERMISSION_DENIED
8. Out-of-bounds `hour: 99` or `minute: -1` -> PERMISSION_DENIED
9. Blanket `list` query on `/jarvisContacts` or `/jarvisItems` without `ownerId == uid` -> PERMISSION_DENIED
10. Cross-user `get` or `delete` on `/jarvisContacts` or `/jarvisSettings` -> PERMISSION_DENIED
11. Modifying `ownerId`, `kind`, or `createdAt` during `update` -> PERMISSION_DENIED
12. Client-forged `createdAt` timestamp != `request.time` -> PERMISSION_DENIED
