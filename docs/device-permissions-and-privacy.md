# INFINITY SHEETS device permissions and privacy

## Principle

INFINITY SHEETS requests the minimum device access needed for a feature, at the moment the user chooses to use that feature. Account registration does not request device permissions. No device data is read silently or uploaded without a clear purpose and user action.

## Permission plan

| Capability | When it is requested | Intended use |
|---|---|---|
| Files and documents | When the user chooses Open, Import, Attach or Export | User-selected files only |
| Photos and media | When selecting an image or media attachment | Insert or attach selected media |
| Contacts | Only when the user invokes a contact-based feature such as inviting a collaborator | Select contacts the user chooses |
| Notifications | When enabling update reminders or account alerts | Release notices, security and account alerts |
| Camera | When a document scan or camera capture feature is used | Capture a document or image |
| Microphone | When an audio recording feature is used | Record audio with explicit user action |
| Location | Only if a future feature has a clear location-dependent purpose | No location access is required for core spreadsheet, document or account features |

## Platform limitations

The current product is a browser-based React/PWA application. A web app cannot request unrestricted access to a device's entire file system or silently enumerate contacts.

- Use the browser file picker and File System Access API where supported. Fall back to ordinary user-selected file uploads where it is not supported.
- Do not request broad storage permission merely to open a file selected by the user.
- Contact access through the web Contact Picker API is optional, browser-dependent and user-mediated. Provide manual entry as a fallback.
- Camera, microphone and location APIs require secure contexts and explicit browser permission.
- A future native Android app may use Android runtime permissions and the Storage Access Framework. Request only the narrow permission needed by the feature and respect Android version-specific permission behavior.

## Consent and data handling

Before requesting sensitive access, explain:
1. Which information is requested.
2. Why the feature needs it.
3. Whether the information stays on-device or is transmitted to INFINITY services.
4. How the user can decline and continue using other features.

Never upload a user's entire address book or scan all device files as a background task. For contact-based actions, let the user select individual contacts and disclose what will be sent. Do not use device information for advertising or unrelated profiling.

Permission denial must not block unrelated core functionality. Users should be able to revoke permissions through device or browser settings. Handle denial, cancellation and unsupported APIs gracefully.

## Registration

The registration screen must not request files, contacts, location, camera, microphone or notification permissions. Authentication needs only the email address or Google identity. Permission prompts belong to the feature that needs them, after the user initiates that feature.
