# INFINITY SHEETS privacy and end-to-end encryption architecture

## Privacy commitment

The product goal is that only the account owner and people the owner explicitly authorises can read workspace content. Implement this as a verifiable end-to-end encryption design. Do not claim “100% privacy” or “unbreakable encryption”; no internet service can guarantee that against every device compromise, account takeover, malware, screenshots, recipient copying or implementation defect.

## Data that must be end-to-end encrypted

Encrypt on the user's device before any upload:
- Spreadsheet cell contents, formulas, sheet names and workbook metadata.
- Documents and notes, including titles and content.
- User-created files and file/folder names.
- Attachments and future collaboration content.
- Sync snapshots and recoverable version history.

The backend stores ciphertext and the minimum operational metadata required to route, store, sync and bill accounts. It must not receive plaintext workspace content or raw decryption keys.

## Key architecture

1. Generate a random account data-encryption key (DEK) on the client using a cryptographically secure random source.
2. Encrypt each workspace object using an authenticated encryption construction with a unique nonce and versioned format. Use a reviewed cryptographic library and standard algorithms; do not invent a cipher or key derivation scheme.
3. Derive a key-encryption key (KEK) locally from a user-held secret using a memory-hard password KDF with a unique salt and strong parameters, or use a platform secure credential mechanism with a separately designed recovery path.
4. Wrap the DEK with the KEK. Upload only the wrapped DEK, KDF parameters/salt and ciphertext. The backend never sees the unwrapped DEK or user's secret.
5. For a new device, authenticate the account, then require the user's encryption secret or recovery key to unwrap the DEK locally. Account authentication alone must not decrypt content.
6. Offer a user-controlled recovery key/phrase generated with sufficient entropy. Show it once, require confirmation that it was safely saved, and clearly explain that losing both the secret and recovery key means the service cannot recover encrypted content.
7. Support key rotation and re-wrapping. A password change should re-wrap the DEK without re-encrypting every object where possible. Suspected compromise should support full data-key rotation.
8. Keep cryptographic format/version metadata so future clients can migrate safely.

## Authentication is not encryption

Email one-time codes and Google OAuth authenticate account access. They must not be treated as encryption keys and must not give the server the ability to decrypt user files. Password reset may restore account access but must not silently reset or recover the user's encryption key.

## Sharing

Sharing requires a deliberate design:
- Encrypt a content key separately to each authorised recipient's public key, or use a reviewed group-key protocol.
- Revocation stops future access and future key distribution but cannot erase copies already decrypted or downloaded by a recipient.
- Do not add server-readable collaboration or document previews as a shortcut around encryption.
- Shared editing needs authenticated change operations and conflict resolution over encrypted data.

## Metadata and limits

End-to-end encryption protects content, not every piece of metadata. The service may still need to know account email, subscription status, device/session identifiers, approximate object sizes, sync timestamps, IP/security logs and billing references. Minimise, protect and disclose this data. Do not describe the product as hiding all metadata.

## Browser and device security

- Use HTTPS for all traffic and strict security headers.
- Keep keys out of localStorage, analytics, crash reports, URLs, logs and email.
- Prefer non-extractable Web Crypto keys where compatible; carefully assess browser persistence and multi-device recovery before selecting storage.
- Encrypt local browser databases as well as cloud copies. Existing plaintext localStorage/IndexedDB records require an explicit client-side migration before claiming at-rest E2EE.
- Clear decrypted in-memory data on sign-out and lock after an inactivity period, while warning users before discarding unsaved changes.
- Apply a strict Content Security Policy, dependency review, XSS prevention, output encoding and supply-chain controls. A successful XSS attack can access content while it is decrypted in the browser.
- Native apps should use OS-backed secure storage, but the server must still never receive raw keys.
- Do not load third-party scripts into decrypted editor contexts unless strictly necessary and security-reviewed.

## Operational rules

- No staff/admin backdoor to decrypt user work.
- Support staff can assist with account billing and service status but cannot read encrypted content.
- Do not use user workspace content for analytics, advertising or model training.
- Minimise telemetry; collect only what is necessary and avoid content, cell values, note bodies, document text and filenames.
- Publish a clear privacy policy, data inventory, retention/deletion policy and incident response process.
- Conduct an independent cryptographic/security review before advertising E2EE as production-ready.

## Existing product migration

The current Free app stores some information in browser-local storage and IndexedDB. Before enabling cloud sync, design a migration that:
1. Reads existing local content on the user's device.
2. Generates/obtains the user's local encryption key.
3. Encrypts content locally.
4. Uploads ciphertext only.
5. Verifies successful decryption on the same device.
6. Offers the user an export/backup before deleting any plaintext legacy copy.

Do not silently upload existing local content or discard the only readable copy.

## Acceptance criteria

- Network inspection shows workspace uploads contain ciphertext, not plaintext cell/document/note/file content.
- Database inspection shows no raw encryption keys or plaintext workspace payloads.
- A fresh device cannot decrypt content with only an authenticated session; it needs the user's encryption secret or recovery key.
- Password reset does not grant decryption access.
- Newsletter/email systems receive no workspace content or keys.
- Key loss/recovery and recipient revocation behaviours are tested and documented.
- Independent security review is completed before public E2EE claims.
