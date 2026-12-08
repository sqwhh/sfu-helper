# Changelog

## 3.18.30

- Move academic records, Academic Requirements, and course-linked caches into private extension IndexedDB. Migrate the old extension and website settings formats and add an academic-data deletion control.
- Replace the background fetch proxy with authorized operations for public ratings and course resources. Protect diagnostic exports with field allowlists, expiry, and logging modes.
- Validate rating inputs and GraphQL results. Add request coalescing, deadlines, cooldowns, and a bounded public cache.
- Load Dark Reader on demand and avoid copying full PDF buffers when adding them to Crowdmark course ZIPs.
- Add offline regression tests, strict TypeScript contracts, production packaging, and CI release artifacts.
