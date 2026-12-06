# Chrome Web Store releases

GitHub runs the packaged-extension check on each push and pull request to `main`. The full test suite remains in `development`. Run `npm run test:all` locally before preparing a release.

## Configure uploads

1. Open the existing item in the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole) and copy the Publisher ID and the 32-character Item ID. The Chrome Web Store API updates existing items. Create any new item and upload its first version in the dashboard.
2. Follow [Google’s OAuth setup](https://developer.chrome.com/docs/webstore/using-api/) to enable the Chrome Web Store API and obtain an OAuth client ID, client secret, and refresh token authorized for the `https://www.googleapis.com/auth/chromewebstore` scope.
3. Open GitHub **Settings → Secrets and variables → Actions**. Add repository variables `CWS_PUBLISHER_ID` and `CWS_ITEM_ID`, and repository secrets `CWS_CLIENT_ID`, `CWS_CLIENT_SECRET`, and `CWS_REFRESH_TOKEN`.
4. Set the repository variable `CWS_RELEASE_ENABLED` to `true` when uploads should start. By default a successful upload appears in the dashboard for review. Set `CWS_SUBMIT_FOR_REVIEW` to `true` if the workflow should also submit each upload to Google for review.

## Release a version

1. Increase the extension version in `extension/manifest.json` and update the local npm package version to match.
2. Run the full local test suite. Update `main` with the user-facing release files and wait for **Extension checks** to pass.
3. Tag the corresponding commit on `main` with `v` followed by the exact manifest version. For example, for `3.18.22`:

   ```sh
   git tag v3.18.22 main
   git push origin refs/tags/v3.18.22
   ```

4. Open **Actions → Chrome Web Store upload** to see the result. Confirm the uploaded version and review status in the Developer Dashboard. Google controls review and availability.

To retry an existing tag as a draft, open **Actions → Chrome Web Store upload → Run workflow**, select `main`, and enter the same release tag. The workflow tests and packages the tagged version.
