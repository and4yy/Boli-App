# Boli Security Specification

## Overview
Boli uses free Firebase Google Sign-In (`GoogleAuthProvider` without Google Workspace OAuth scopes) and Cloud Firestore (`ai-studio-boliinvoiceestim-39e8198b-ffd9-4eb7-b817-9e4466cbddff`) so anyone with a Google account can sign in immediately without Workspace OAuth verification errors.

## Roles & Ownership
1. **Authenticated Google User (`isSignedIn()`)**:
   - Must have `request.auth != null && request.auth.token.email_verified == true`.
   - Owns their personal `/users/{uid}/profiles/{slotId}` documents (`slotId` strictly `'1'` or `'2'`, max 2 company profiles per user).
2. **Workspace Owner (`isWorkspaceOwner(workspaceId)`)**:
   - The user whose `uid` matches `/workspaces/{workspaceId}.ownerUid` (immutable).
   - Has full Administrator privileges on the workspace.
3. **Workspace Member (`isActiveMember(workspaceId)`)**:
   - Exists in `/workspaces/{workspaceId}/members/{email}` where `email == request.auth.token.email.lower()` and `status == 'Active'`.
   - Roles inside `members`: `'Administrator'` or `'Staff'`.
   - `'Administrator'` members can edit `Workspace` settings, manage `members` (invite/edit/disable team members), and read/write all accounting subcollections.
   - `'Staff'` members can read/write customers, products, invoices, estimates, line items, counters, and activity logs; they can update their own `last_login` on their `members/{email}` doc, and record payments when `can_record_payments == true` (or Admin).

## Access Matrix
- `/users/{uid}/profiles/{slotId}`:
  - `get`, `list`, `create`, `update`, `delete`: `request.auth.uid == uid` (`slotId` in `['1', '2']`).
- `/workspaces/{workspaceId}`:
  - `get`: `canAccessWorkspace(workspaceId)`
  - `list`: `isSignedIn() && resource.data.ownerUid == request.auth.uid`
  - `create`: `isSignedIn() && incoming().ownerUid == request.auth.uid && incoming().ownerEmail == request.auth.token.email.lower()`
  - `update`: `isWorkspaceAdmin(workspaceId)` (immutable `workspaceId`, `ownerUid`, `ownerEmail`, `createdAt`)
  - `delete`: `isWorkspaceOwner(workspaceId)`
- `/workspaces/{workspaceId}/members/{memberEmail}`:
  - `get`, `list`: `canAccessWorkspace(workspaceId)`
  - `create`: `isWorkspaceAdmin(workspaceId)`
  - `update`: `isWorkspaceAdmin(workspaceId)` OR (`canAccessWorkspace(workspaceId)` && `request.auth.token.email.lower() == memberEmail` && only updating `last_login`/`updated_at`/`updatedAt`)
  - `delete`: `isWorkspaceAdmin(workspaceId)`
- `/workspaces/{workspaceId}/customers|products|invoices|invoiceItems|estimates|estimateItems|counters`:
  - `get`, `list`, `create`, `update`, `delete`: `canAccessWorkspace(workspaceId)` (with `isValidId` on single-doc ops and strict field/timestamp validation).
- `/workspaces/{workspaceId}/invoicePayments`:
  - `get`, `list`: `canAccessWorkspace(workspaceId)`
  - `create`: `canRecordPayments(workspaceId)`
  - `update`, `delete`: `isWorkspaceAdmin(workspaceId)`
- `/workspaces/{workspaceId}/logs`:
  - `get`, `list`, `create`: `canAccessWorkspace(workspaceId)`
  - `update`, `delete`: `false` (append-only audit trail)

## Eight Pillars Compliance
- Default deny fallback (`match /{document=**} { allow read, write: if false; }`).
- Zero `unbounded` arrays (line items, payments, and team members live in dedicated subcollections; `settings.additional_currencies` bounded `<= 20`).
- Server timestamps (`request.time`) enforced on `createdAt`/`updatedAt`, and `createdAt` immutable on updates.
- Field allowlisting (`hasAll` + `hasOnly` on create, `affectedKeys().hasOnly(...)` + type checks on update).
- `isValidId()` enforced on single-doc rules (`get`, `create`, `update`, `delete`) and omitted from `list`.
