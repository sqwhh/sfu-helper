# SFU Helper architecture

## Before

```mermaid
flowchart LR
    Sites["SFU content scripts"] --> Content["Shared content.js"]
    Content <-->|"Full settings mirror"| WebsiteStorage["Website localStorage"]
    Popup["Popup and settings"] <-->|"Settings and academic data"| Shared["Chrome local storage"]
    Content <--> Shared
    Content -->|"URL, headers and body"| Background["Background fetch proxy"]
    Background --> Remote["Public and authenticated endpoints"]
    Background --> Logs["Events, payload excerpts and URLs"]
    Crowdmark["Crowdmark export"] --> Separate["Separate runtime listeners"]
```

## After

```mermaid
flowchart LR
    Surfaces["Site scripts and extension pages"] --> Router["Worker message registry"]
    Router -->|"Academic settings and reports"| Academic["Private academic IndexedDB"]
    Router -->|"Appearance and preferences"| Preferences["Chrome local storage"]
    Preferences -->|"Revision signals"| Surfaces
    Router --> Requests["Public request manager"]
    Requests --> Memory["Bounded worker memory"]
    Requests --> IndexedDB["Bounded public HTTP IndexedDB"]
    Requests --> APIs["Named public operations"]
    Router --> Diagnostics["Field-filtered diagnostic log"]
    Router --> Export["Crowdmark session and binary page store"]
    Dark["Early appearance boot"] -->|"Dark Mode enabled"| Vendor["Dark Reader module"]
```

## Storage and data lifecycle

- **Academic store.** The service worker owns the `sfu-helper-academic-v1` database. It stores grades, terms, planner details, Academic Requirements, program preferences, and WQB records tied to saved attempts. The extension pages and goSFU import receive their full settings view. The other SFU content scripts receive course facts needed for prerequisites, program progress, and subject suggestions. The document-start CourSys script receives course codes and two toggles.
- **Migration.** The worker verifies the private copy of legacy extension data before scrubbing Chrome local storage. The existing extension record takes precedence over older website mirrors. If only a website copy is present, a supported feature origin can seed the extension. A migration journal preserves preferences if Chrome closes during the copy. The originating content script removes its old key after the worker verifies or recognizes the canonical record. Website storage is accessible origin by origin on future visits. Other SFU surfaces keep a boolean-only appearance cache.
- **Synchronization.** Public preference changes and private revision changes both trigger a worker read for interested content scripts and extension pages. The worker rejects writes based on stale private revisions. Clearing academic data also pauses automatic report synchronization until the user explicitly saves a report again.
- **Public cache.** The worker uses an in-memory response cache (64 entries, 256 Ki characters per entry) and IndexedDB (128 entries, 128 Ki characters per entry). Current lifetimes are 30 seconds for validated RMP GraphQL in memory, 10 minutes for RMP HTML, 5 minutes for public CourSys data, 1 hour for outlines, and 6 hours for CourseDiggers and Calendar pages. The current outline bypasses the cache. A separate object store holds up to 128 derived records, with the same per-entry limit. Professor profiles expire after 48 hours and confirmed misses after 6 hours. Complete RMP summaries expire after 7 days and partial summaries after 20 minutes. CourseDiggers summaries expire after 24 hours. Public CourSys history and rankings have a 7-day storage ceiling, and the content script still applies the configured cache lifetime. Authenticated DataTables results stay in the originating tab. The worker migrates safe legacy derived entries on use and discards older history caches whose request provenance is uncertain.
- **Diagnostics.** Production keeps warning and error events. Debug includes other registered events. Performance includes network and cache events. Stored entries expire after 24 hours with a 1,200-event cap. Exports use the same allowlist and omit page titles, URLs, settings, console payloads, GraphQL variables, grades and report content.
- **Crowdmark.** Export metadata stays in extension session storage and JPEG pages stay in a separate IndexedDB database. The current exporter processes pages in order, preserves its existing file and image limits, and adds each PDF to the ZIP as a Blob. Chrome runtime messages still carry encoded bytes. Tab close, completion, dismissal, and startup or export-start cleanup remove temporary pages.

## Runtime operations

| Operation | Authorized caller | Behavior |
| --- | --- | --- |
| `SFU_PUBLIC_GET` | Supported SFU feature scripts | Classified HTTPS GET with endpoint-specific path and parameter rules. Credentials and redirects are disabled. |
| `SFU_RMP_GRAPHQL` | Supported SFU feature scripts | Worker constructs one of three fixed read-only queries from validated variables. |
| `SFU_REVIEW_INSIGHTS` | Supported SFU feature scripts | Reads a local analysis profile by numeric RMP ID. |
| `SFU_DERIVED_CACHE_GET/PUT` | Supported SFU feature scripts | Validated public rating and history cache categories. Entries started before a clear or a newer write are rejected. |
| `SFU_STORAGE_GET/SET/REMOVE` | Extension UI and supported feature scripts | Per-key access, scoped settings views, serialized worker operations and private revision checks. |
| `SFU_SETTINGS_MIGRATE_V1` | Supported and appearance content scripts | Retires an origin's full settings mirror after checking the extension copy. |
| `SFU_ACADEMIC_DELETE`, log read/reset/mode, cache clear | Extension UI | Changes extension-owned data. |
| `SFU_CROWD_IMAGE`, `SFU_CM_COURSE_*` | Top-level Crowdmark tab | Scan fetches and export-session operations. Course jobs additionally check tab, document, token, and workflow phase. |

The worker runs at most six public requests at once, prioritizes interactive work, coalesces concurrent identical operations, and checks successful responses before caching. Timeouts include queued time at dispatch. Rate limits trigger provider cooldowns. Temporary server failures may get one retry. An explicit refresh starts a fresh request and prevents older in-flight responses from replacing its cache entry.

goSFU's MAIN-world helper submits a fixed PeopleSoft action. The CourSys MAIN-world bridge reads its site's DataTables and applies native rendering updates. Website DOM and bridge values are treated as page data. Site controls still display user-requested computed status such as hidden courses and prerequisite results. Planner export, clipboard sharing, and Crowdmark downloads are intentional user actions and create copies outside protected storage.

## Permissions

| Permission or host | Use |
| --- | --- |
| `storage` | Preferences, change signals, diagnostics, and Crowdmark session metadata |
| `activeTab` | Popup and Settings identify the current supported tab and use its page controls |
| `clipboardWrite` | Copy a schedule or term-grade image from a user-initiated action |
| `sfu.ca`, `*.sfu.ca` | Existing appearance support on SFU pages including embedded frames. Feature scripts have narrower page matches. Public lookups are restricted in the router. |
| Both Rate My Professors and CourseDiggers hostnames | Public rating and course lookups. CourseDiggers also has a Dark Mode integration. |
| `*.crowdmark.com`, `*.cloudfront.net`, `*.amazonaws.com` | Existing signed scan URLs used during exports. Fallback fetches accept HTTPS images only, cap the response at 32 MiB, omit credentials, and reject redirects. More specific asset hosts require verification across Crowdmark deployments. |

The manifest requires no permanent tab enumeration, scripting, or downloads permission. Downloads use user-initiated links to generated object URLs.

## Offline instructor review analysis

Run `npm run import:reviews -- /path/to/candidate.json` to update the embedded database. Keep raw exports outside the extension. Reload Chrome after importing. The importer keeps profile IDs, all course keys, summaries, evidence flags, trends, mixed counts and visible scores. Original review text and intermediate classifier data are unnecessary for the panel.

- `npm run build:dev` prepares the development extension. The unpacked `extension/` directory uses the same packed data.
- `npm run build:local` creates `dist/local` and a local-only ZIP with the embedded reviews.
- `npm run build` includes the full embedded database. Release builds skip previews and incomplete exports.

The worker uses the numeric RMP ID modulo 64 to select one private gzip file. It decompresses only on demand, shares concurrent reads and retains the eight most recently used groups. The lookup verifies the exact ID before returning a single profile. Course codes preserve subject and suffix.
