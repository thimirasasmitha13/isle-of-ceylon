# Security Specification — ISLE OF CEYLON Admin & Storefront

## 1. Data Invariants
1. **Admin Allowlist Integrity**: Only an already-active admin in `/admins/{uid}` or the bootstrapped owner (`request.auth.token.email == 'thimirasasmitha13@gmail.com' && request.auth.token.email_verified == true`) can access `/admins`, `/bookings` (read/list/update/delete), `/bookingRequests` (read/update/delete), `/customers`, `/mediaAssets`, `/adminSettings`, `/adminLogs`, or mutate catalog collections (`/fleetVehicles`, `/tourPackages`, `/cityTours`, `/activities`, `/destinations`, `/siteConfig`).
2. **Owner / Super-Admin Escalation Barrier**: Unauthenticated users or non-admin signed-in users cannot create or modify `/admins/{uid}`. Sensitive operational settings (`/adminSettings`, `/admins` mutations) require `isSuperAdmin()`.
3. **PII Isolation**: Traveler emails, phones, internal admin notes, and booking dossiers reside exclusively in `/bookings` and `/customers`. Public clients are strictly denied `get`, `list`, `update`, and `delete` on `/bookings`, `/bookingRequests`, `/customers`, and `/adminSettings`.
4. **Public Booking Tracking Isolation**: `/bookingPublicStatus/{refCode}` permits single-document `get` by exact reference code (`allow list: if false`) and stores zero traveler PII (only a SHA-256 `emailHash` for verification, itinerary status, payment summary, and non-PII schedule metadata).
5. **Public Booking Create Guard**: Public visitors may create a single `/bookings/{bookingId}` document ONLY when `status == 'pending'`, `paymentStatus` is absent or `'unpaid'`, `amountPaidUsd` is absent or `0`, required keys match, strings obey bounded lengths, `totalUsd >= 0`, and `createdAt == request.time && updatedAt == request.time`.
6. **Path ID & Payload Boundary Guard**: Every document path variable must pass `isValidId(id)` (`^[a-zA-Z0-9_\\-]+$`, length `2..128`), and every string/list field has explicit upper size bounds.
7. **Immutable Audit Trail & Creation Timestamps**: Once created, `createdAt` (and booking `referenceCode`) cannot be mutated on `update`. `/adminLogs/{logId}` is append-only (`update, delete: if false`).

## 2. The "Dirty Dozen" Attack Payloads (All Must Yield `PERMISSION_DENIED`)
1. **Unauthenticated Admin Catalog Mutation**: Unauthenticated `update` on `/fleetVehicles/luxury-suv` attempting `{ perKmUsd: 0.01 }`.
2. **Non-Admin Authenticated Privilege Escalation**: Signed-in non-admin (`alice@gmail.com`, `email_verified: true`) attempting `create` on `/admins/{aliceUid}` with `{ role: 'super_admin', status: 'active' }`.
3. **Unverified Admin Email Spoof**: Signed-in user claiming `email: 'thimirasasmitha13@gmail.com'` with `email_verified: false` attempting `get` on `/bookings/booking-1`.
4. **Public PII Scrape on Bookings**: Unauthenticated `list` or `get` on `/bookings` attempting to read traveler emails and phone numbers.
5. **Public PII Scrape on Customers**: Signed-in non-admin user attempting `get` or `list` on `/customers`.
6. **Public Notification Secret Read**: Unauthenticated `get` on `/adminSettings/operations` trying to read WhatsApp numbers or alert settings.
7. **Booking State & Payment Shortcutting on Create**: Public `create` on `/bookings/b-cheat` supplying `{ status: 'confirmed', paymentStatus: 'paid' }` instead of `'pending'`.
8. **Shadow Field Injection on Booking Create**: Public `create` on `/bookings/b-shadow` injecting undeclared field `{ isPaid: true }`.
9. **Timestamp Forgery on Booking Create**: Public `create` on `/bookings/b-time` supplying `{ createdAt: '2020-01-01T00:00:00Z' }` instead of `request.time`.
10. **Path Variable ID Poisoning**: Attempting `create` on `/bookings/invalid..slash$id` or 300-char garbage ID.
11. **Oversized Denial-of-Wallet String/Array**: Public `create` on `/bookings/b-huge` with a 5,000-char `notes` field or 25 destinations.
12. **Immortal Field Tampering by Admin Update**: Modifying `createdAt` during an `update` on `/bookings/b-1`.
13. **Public Enumeration of Booking Tracking Docs**: Unauthenticated `list` query on `/bookingPublicStatus`.
14. **Audit Log Tampering**: Signed-in admin attempting `delete` or `update` on `/adminLogs/log-1`.
