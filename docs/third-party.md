# Third-party inventory

| Item | Evidence in this repository | Treatment |
| --- | --- | --- |
| Dark Reader 4.9.125 | Version and project URL in `extension/vendor/darkreader.js`. MIT notice in `extension/vendor/darkreader-LICENSE.txt`. | Both files ship in the extension. |
| html-to-image 1.11.13 subset | Version, local modifications, and license reference in `extension/vendor/crowdmark-dom.js`. MIT notice in `extension/vendor/html-to-image-LICENSE.txt`. | Both files ship in the extension. |
| esbuild, linkedom, Playwright and TypeScript | Versions and package license metadata in `package-lock.json`. | Development dependencies. The archive contains no npm dependencies. |
| SFU public catalog and CourseDiggers course map | Bundled datasets under `extension/data`. The generators and reuse terms are not recorded for all data files. | Treat provenance and upstream reuse rights as open. |
| Extension icons and inline SVGs | Existing PNG files under `extension/icons` and SVG paths in the source. No original asset or icon-set license was recorded with them. | Treat provenance as open. |
| Fonts | The extension uses system font stacks and the supported pages' own styles. | No separate font binary ships in the build. |

The repository has no top-level license grant. This inventory records available evidence and preserves existing notices. It does not grant rights to the project, bundled data, or artwork.
