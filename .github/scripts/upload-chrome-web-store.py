import json
import os
from pathlib import Path
import re
import sys
import time
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen
from zipfile import ZipFile


def required_env(name):
    value = os.environ.get(name, "").strip()
    if not value:
        raise SystemExit(f"Missing Chrome Web Store configuration: {name}")
    return value


def request_json(url, *, data=None, headers=None):
    request = Request(url, data=data, headers=headers or {})
    try:
        with urlopen(request, timeout=30) as response:
            return json.load(response)
    except HTTPError as error:
        try:
            detail = json.load(error).get("error", "")
        except (ValueError, AttributeError):
            detail = ""
        if isinstance(detail, dict):
            message = detail.get("message", "")
            details = detail.get("details")
            detail = f"{message} {json.dumps(details, ensure_ascii=False)}" if details else message
        if not isinstance(detail, str):
            detail = ""
        credentials = [os.environ.get(name) for name in ("CWS_CLIENT_ID", "CWS_CLIENT_SECRET", "CWS_REFRESH_TOKEN")]
        credentials.append((headers or {}).get("Authorization", "").removeprefix("Bearer "))
        for value in credentials:
            if value:
                detail = detail.replace(value, "[redacted]")
        detail = " ".join(detail.split())[:3000]
        raise SystemExit(f"{request.get_method()} {request.host} returned HTTP {error.code}. {detail}") from None
    except URLError as error:
        raise SystemExit(f"{request.get_method()} {request.host} failed: {error.reason}") from None


def main(package):
    with ZipFile(package) as archive:
        names = archive.namelist()
        if not names or len(names) != len(set(names)):
            raise SystemExit("The production ZIP is empty or contains duplicate paths.")
        for name in names:
            path = Path(name)
            if path.is_absolute() or ".." in path.parts or "\\" in name:
                raise SystemExit("The production ZIP contains an unsafe path.")
            if path.parts and (path.parts[0].startswith(".") or path.parts[0] in {"node_modules", "tests", "test", "src"}):
                raise SystemExit("The production ZIP contains non-extension files.")
        if "manifest.json" not in names:
            raise SystemExit("The production ZIP is missing manifest.json.")
        manifest = json.loads(archive.read("manifest.json"))
        version = manifest.get("version")
        if not isinstance(version, str) or not re.fullmatch(r"\d+(?:\.\d+){0,3}", version):
            raise SystemExit("The production ZIP has an invalid manifest version.")
        for relative in manifest.get("icons", {}).values():
            if relative not in names:
                raise SystemExit("The production ZIP is missing a manifest resource.")
        for script in manifest.get("background", {}).values():
            if isinstance(script, str) and script not in names:
                raise SystemExit("The production ZIP is missing a manifest resource.")
        for entry in manifest.get("content_scripts", []):
            for relative in [*entry.get("js", []), *entry.get("css", [])]:
                if relative not in names:
                    raise SystemExit("The production ZIP is missing a manifest resource.")
        for entry in manifest.get("web_accessible_resources", []):
            for relative in entry.get("resources", []):
                if relative not in names:
                    raise SystemExit("The production ZIP is missing a manifest resource.")
        for relative in [manifest.get("action", {}).get("default_popup"), manifest.get("options_ui", {}).get("page")]:
            if relative and relative not in names:
                raise SystemExit("The production ZIP is missing a manifest resource.")
    release_tag = os.environ.get("SFU_RELEASE_TAG") or required_env("GITHUB_REF_NAME")
    if release_tag != f"v{version}":
        raise SystemExit(f"The release tag must match manifest.json version v{version}.")

    publisher = quote(required_env("CWS_PUBLISHER_ID"), safe="")
    item = required_env("CWS_ITEM_ID")
    if not re.fullmatch(r"[a-p]{32}", item):
        raise SystemExit("CWS_ITEM_ID must be the 32-character Chrome Web Store item ID.")
    token = request_json(
        "https://oauth2.googleapis.com/token",
        data=urlencode({
            "grant_type": "refresh_token",
            "client_id": required_env("CWS_CLIENT_ID"),
            "client_secret": required_env("CWS_CLIENT_SECRET"),
            "refresh_token": required_env("CWS_REFRESH_TOKEN"),
        }).encode(),
        headers={"Content-Type": "application/x-www-form-urlencoded"},
    )["access_token"]

    base_url = "https://chromewebstore.googleapis.com"
    resource = f"v2/publishers/{publisher}/items/{item}"
    headers = {"Authorization": f"Bearer {token}"}
    status_url = f"{base_url}/{resource}:fetchStatus"

    def revision_version(revision):
        return next((channel.get("crxVersion") for channel in (revision or {}).get("distributionChannels", [])
                     if channel.get("crxVersion")), None)

    status = request_json(status_url, headers=headers)
    published = status.get("publishedItemRevisionStatus") or {}
    submitted = status.get("submittedItemRevisionStatus") or {}
    if revision_version(published) == version:
        print(f"SFU Helper {version} is already published in the Chrome Web Store; no upload was made.")
        return
    submitted_version = revision_version(submitted)
    submitted_state = submitted.get("state")
    if submitted_version == version and submitted_state in {"PENDING_REVIEW", "STAGED", "PUBLISHED", "PUBLISHED_TO_TESTERS"}:
        print(f"SFU Helper {version} is already submitted to the Chrome Web Store ({submitted_state}); no duplicate upload was made.")
        return
    if submitted_state in {"PENDING_REVIEW", "STAGED"}:
        raise SystemExit(f"Chrome Web Store already has version {submitted_version or 'unknown'} in {submitted_state}; refusing to replace it.")

    upload = request_json(
        f"{base_url}/upload/{resource}:upload",
        data=package.read_bytes(),
        headers={**headers, "Content-Type": "application/zip"},
    )
    state = upload.get("uploadState")
    for _ in range(24):
        if state not in ("IN_PROGRESS", "NOT_FOUND"):
            break
        time.sleep(5)
        status = request_json(status_url, headers=headers)
        state = status.get("lastAsyncUploadState", "NOT_FOUND")
    if state != "SUCCEEDED":
        raise SystemExit(f"Chrome Web Store upload did not complete successfully ({state}). Check the Developer Dashboard.")

    print(f"Uploaded SFU Helper {version} to Chrome Web Store.")
    if os.environ.get("CWS_SUBMIT_FOR_REVIEW") == "true":
        request_json(
            f"{base_url}/{resource}:publish",
            data=b"{}",
            headers={**headers, "Content-Type": "application/json"},
        )
        for _ in range(24):
            status = request_json(status_url, headers=headers)
            submitted = status.get("submittedItemRevisionStatus") or {}
            if revision_version(submitted) == version:
                state = submitted.get("state", "ITEM_STATE_UNSPECIFIED")
                print(f"Chrome Web Store reports SFU Helper {version} submission state: {state}.")
                if state not in {"PENDING_REVIEW", "STAGED", "PUBLISHED", "PUBLISHED_TO_TESTERS"}:
                    raise SystemExit(f"Chrome Web Store did not confirm submission for review ({state}).")
                break
            time.sleep(5)
        else:
            raise SystemExit("Chrome Web Store did not report the submitted version after the publish request.")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
