# JARVIS Security Specification

## 1. Data Invariants
1. Every document in `/users/{userId}` belongs strictly to the authenticated user (`request.auth.uid == userId`) with email verification required for writes.
2. Every document in `/jarvisItems/{itemId}` must have `ownerId == request.auth.uid` on create, `ownerId` immutable on update, and `list` queries restricted by `resource.data.ownerId == request.auth.uid`.
3. Every string field has strict `.size()` bounds; `kind` is restricted to `['task', 'note', 'alarm', 'event', 'preference']`; `hour` is `[0, 23]` and `minute` is `[0, 59]`.
4. `createdAt` and `updatedAt` must equal `request.time` on creation; `createdAt` is immutable on update and `updatedAt == request.time`.

## 2. Dirty Dozen Adversarial Payloads
1. Unauthenticated read/write to `/jarvisItems/{id}` -> PERMISSION_DENIED
2. Unverified email user creating `/jarvisItems/{id}` -> PERMISSION_DENIED
3. Spoofed `ownerId` != `request.auth.uid` on create -> PERMISSION_DENIED
4. Shadow field injection (`isAdmin: true`) -> PERMISSION_DENIED (`hasOnly`)
5. Oversized ID > 128 chars or invalid characters (`../bad`) -> PERMISSION_DENIED (`isValidId`)
6. Oversized `body` > 2000 chars -> PERMISSION_DENIED
7. Invalid `kind` (`"system_root"`) -> PERMISSION_DENIED
8. Out-of-bounds `hour: 99` or `minute: -1` -> PERMISSION_DENIED
9. Blanket list query without `ownerId == uid` -> PERMISSION_DENIED
10. Cross-user `get` or `delete` -> PERMISSION_DENIED
11. Modifying `ownerId` or `createdAt` during `update` -> PERMISSION_DENIED
12. Client-forged `createdAt` timestamp != `request.time` -> PERMISSION_DENIED
