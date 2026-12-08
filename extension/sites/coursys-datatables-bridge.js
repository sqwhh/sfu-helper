(function () {
    "use strict";

    if (window.__sfuRmpCourSysDataTablesBridge) return;
    window.__sfuRmpCourSysDataTablesBridge = true;

    const REQUEST_EVENT = "sfu-rmp-dt-request";
    const RESPONSE_EVENT = "sfu-rmp-dt-response";
    const SORT_KEY_CLASS = "sfu-rmp-dt-sort-key";
    const MAX_BACKGROUND_ROWS = 12000;
    const BACKGROUND_PAGE_SIZE = 2000;
    const BACKGROUND_FETCH_CONCURRENCY = 6;
    const BACKGROUND_CACHE_TTL_MS = 90 * 1000;
    const EXACT_COURSE_CACHE_TTL_MS = 10 * 60 * 1000;
    let savedScoreSortState = null;
    let lastCollectedRowData = null;
    const backgroundRowsCache = new Map();
    const backgroundRowsInFlight = new Map();
    const exactCourseRowsCache = new Map();
    const exactCourseRowsInFlight = new Map();

    function getJQuery() {
        return window.jQuery || window.$ || null;
    }

    function getTable() {
        return document.querySelector("#courses");
    }

    function getApi() {
        const table = getTable();
        const jq = getJQuery();
        if (!table || !jq || !jq.fn || !jq.fn.dataTable) return null;

        try {
            if (typeof jq.fn.dataTable.isDataTable === "function" && !jq.fn.dataTable.isDataTable(table)) {
                return null;
            }
        } catch {
            // Continue and try to resolve the API below.
        }

        try {
            if (typeof jq(table).DataTable === "function") return jq(table).DataTable();
        } catch {
            // Fall through.
        }

        try {
            const legacy = jq(table).dataTable && jq(table).dataTable();
            return legacy && typeof legacy.api === "function" ? legacy.api() : null;
        } catch {
            return null;
        }
    }

    function toArray(value) {
        if (!value) return [];
        if (typeof value.toArray === "function") return value.toArray();
        return Array.prototype.slice.call(value);
    }

    function getRows(api, modifier) {
        try {
            return toArray(api.rows(modifier || { search: "applied" }).nodes());
        } catch {
            return [];
        }
    }
    function getRowData(api, modifier) {
        try {
            return toArray(api.rows(modifier || { search: "applied" }).data());
        } catch {
            return [];
        }
    }


    function getSettings(api) {
        try {
            const settings = api.settings && api.settings();
            if (settings && settings[0]) return settings[0];
        } catch {
            // Ignore.
        }
        return null;
    }

    function getPageInfo(api) {
        try {
            return typeof api.page.info === "function" ? api.page.info() : {};
        } catch {
            return {};
        }
    }

    function getRecordsDisplay(api) {
        const info = getPageInfo(api);
        const fromInfo = Number(info.recordsDisplay);
        if (Number.isFinite(fromInfo) && fromInfo >= 0) return fromInfo;
        try {
            const count = Number(api.rows({ search: "applied" }).count());
            return Number.isFinite(count) && count >= 0 ? count : 0;
        } catch {
            return 0;
        }
    }

    function getPageLength(api) {
        const info = getPageInfo(api);
        const fromInfo = Number(info.length);
        if (Number.isFinite(fromInfo) && fromInfo > 0) return fromInfo;
        try {
            const length = Number(api.page.len());
            return Number.isFinite(length) && length > 0 ? length : 20;
        } catch {
            return 20;
        }
    }

    function getCurrentPage(api) {
        try {
            const page = Number(api.page());
            return Number.isFinite(page) && page >= 0 ? page : 0;
        } catch {
            return 0;
        }
    }

    function getCurrentOrder(api) {
        try {
            const order = api.order && api.order();
            return Array.isArray(order) ? order.map((item) => Array.isArray(item) ? item.slice() : item) : [];
        } catch {
            return [];
        }
    }

    function getLastAjaxParams(api) {
        try {
            if (api.ajax && typeof api.ajax.params === "function") {
                const params = api.ajax.params();
                if (params && typeof params === "object") return params;
            }
        } catch {
            // Ignore and use fallbacks.
        }

        const settings = getSettings(api);
        if (settings) {
            if (settings.oAjaxData && typeof settings.oAjaxData === "object") return settings.oAjaxData;
            if (settings.ajax && settings.ajax.data && typeof settings.ajax.data === "object") return settings.ajax.data;
        }

        return null;
    }

    function getAjaxUrl(api) {
        try {
            if (api.ajax && typeof api.ajax.url === "function") {
                const value = api.ajax.url();
                if (value) return new URL(value, window.location.href).toString();
            }
        } catch {
            // Ignore.
        }

        const settings = getSettings(api);
        const ajax = settings && settings.ajax;
        if (typeof ajax === "string" && ajax) return new URL(ajax, window.location.href).toString();
        if (ajax && typeof ajax.url === "string" && ajax.url) return new URL(ajax.url, window.location.href).toString();

        return new URL(window.location.pathname, window.location.origin).toString();
    }

    function isPlainObject(value) {
        return value && typeof value === "object" && !Array.isArray(value) && !(value instanceof Date);
    }

    function appendParam(searchParams, key, value) {
        if (value === undefined || value === null) return;
        searchParams.append(key, String(value));
    }

    function flattenParams(searchParams, prefix, value) {
        if (value === undefined || value === null) return;

        if (Array.isArray(value)) {
            const allPrimitive = value.every((item) => !isPlainObject(item) && !Array.isArray(item));
            value.forEach((item, index) => {
                if (allPrimitive) flattenParams(searchParams, `${prefix}[]`, item);
                else flattenParams(searchParams, `${prefix}[${index}]`, item);
            });
            return;
        }

        if (isPlainObject(value)) {
            Object.keys(value).forEach((key) => {
                flattenParams(searchParams, prefix ? `${prefix}[${key}]` : key, value[key]);
            });
            return;
        }

        appendParam(searchParams, prefix, value);
    }

    function buildBackgroundFetchUrl(api, start, length) {
        const baseUrl = new URL(getAjaxUrl(api), window.location.href);
        if (baseUrl.origin !== window.location.origin || !/^\/browse\/?$/.test(baseUrl.pathname)) {
            throw new Error("Unsupported CourSys table endpoint");
        }
        baseUrl.search = "";

        const params = getLastAjaxParams(api) || {};
        const searchParams = new URLSearchParams();
        Object.keys(params).forEach((key) => flattenParams(searchParams, key, params[key]));

        searchParams.set("draw", String((Date.now() + start) % 1000000));
        searchParams.set("start", String(start));
        searchParams.set("length", String(length));
        if (!searchParams.has("tabledata")) searchParams.set("tabledata", "yes");

        baseUrl.search = searchParams.toString();
        return baseUrl.toString();
    }

    function normalizeCourseCode(value) {
        const compact = String(value || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
        const match = compact.match(/^([A-Z]{2,5})([0-9]{3}[A-Z]?)$/);
        return match ? `${match[1]}${match[2]}` : "";
    }

    function getCourseParts(value) {
        const normalized = normalizeCourseCode(value);
        const match = normalized.match(/^([A-Z]{2,5})([0-9]{3}[A-Z]?)$/);
        return match ? { normalized, subject: match[1], number: match[2] } : null;
    }

    function textFromHtmlish(value) {
        if (value === undefined || value === null) return "";
        const text = String(value);
        if (!/[<>]/.test(text)) return text.replace(/\s+/g, " ").trim();
        const container = document.createElement("div");
        container.innerHTML = text;
        return String(container.textContent || "").replace(/\s+/g, " ").trim();
    }

    function getRowCourseCode(row) {
        const values = Array.isArray(row) ? row : (row && typeof row === "object" ? Object.values(row) : []);
        const preferred = normalizeCourseCode(textFromHtmlish(values[1]));
        if (preferred) return preferred;
        const joined = values.map(textFromHtmlish).join(" ").toUpperCase();
        const match = joined.match(/\b([A-Z]{2,5})\s*([0-9]{3}[A-Z]?)\b/);
        return match ? `${match[1]}${match[2]}` : "";
    }

    function buildExactCourseFetchUrl(courseCode) {
        const parts = getCourseParts(courseCode);
        if (!parts) return "";
        const url = new URL("/browse/", window.location.origin);
        url.searchParams.append("subject[]", parts.subject);
        url.searchParams.append("number[]", parts.number);
        url.searchParams.set("tabledata", "yes");
        url.searchParams.set("length", "-1");
        url.searchParams.set("start", "0");
        return url.toString();
    }

    function getCachedExactCourseRows(courseCode) {
        const cached = exactCourseRowsCache.get(courseCode);
        if (!cached) return null;
        if (Date.now() - cached.savedAt > EXACT_COURSE_CACHE_TTL_MS) {
            exactCourseRowsCache.delete(courseCode);
            return null;
        }
        return { ...cached.result, cacheHit: true };
    }

    async function fetchExactCourseRowsUncached(courseCode) {
        const parts = getCourseParts(courseCode);
        const url = buildExactCourseFetchUrl(courseCode);
        if (!parts || !url) return { ok: false, reason: "Invalid course code." };

        const response = await window.fetch(url, {
            method: "GET",
            credentials: "same-origin",
            headers: {
                "Accept": "application/json, text/javascript, */*; q=0.01",
                "X-Requested-With": "XMLHttpRequest"
            },
            cache: "no-store",
            redirect: "error",
            signal: AbortSignal.timeout(20000)
        });

        if (!response.ok) throw new Error(`CourSys course request failed (${response.status}).`);
        const json = await response.json();
        const rows = Array.isArray(json && json.data) ? json.data : [];
        const knownCodes = rows.map(getRowCourseCode).filter(Boolean);
        const otherCourseRows = knownCodes.filter((code) => code !== parts.normalized).length;
        const recordsFiltered = Number(json && (json.recordsFiltered ?? json.recordsTotal));
        const exactEmpty = rows.length === 0 && Number.isFinite(recordsFiltered) && recordsFiltered === 0;
        const trusted = exactEmpty || otherCourseRows === 0;

        if (!trusted) {
            return { ok: false, reason: "CourSys ignored exact course filters.", rowData: rows };
        }

        return {
            ok: true,
            rowData: rows,
            recordsDisplay: Number.isFinite(recordsFiltered) ? recordsFiltered : rows.length,
            recordsTotal: Number.isFinite(Number(json && json.recordsTotal)) ? Number(json.recordsTotal) : rows.length,
            currentPageLength: rows.length,
            truncated: false,
            backgroundFetch: true,
            exactCourseFetch: true,
            pageFetches: 1
        };
    }

    async function fetchExactCourseRows(courseCode) {
        const normalized = normalizeCourseCode(courseCode);
        if (!normalized) return { ok: false, reason: "Invalid course code." };
        const cached = getCachedExactCourseRows(normalized);
        if (cached) return cached;
        if (exactCourseRowsInFlight.has(normalized)) return exactCourseRowsInFlight.get(normalized);

        const promise = fetchExactCourseRowsUncached(normalized).then((result) => {
            if (result && result.ok) exactCourseRowsCache.set(normalized, { savedAt: Date.now(), result });
            return result;
        }).finally(() => exactCourseRowsInFlight.delete(normalized));

        exactCourseRowsInFlight.set(normalized, promise);
        return promise;
    }

    function cloneWithoutPaging(value) {
        if (Array.isArray(value)) return value.map(cloneWithoutPaging);
        if (!isPlainObject(value)) return value;

        const clone = {};
        Object.keys(value).sort().forEach((key) => {
            if (key === "draw" || key === "start" || key === "length") return;
            clone[key] = cloneWithoutPaging(value[key]);
        });
        return clone;
    }

    function getBackgroundFetchCacheKey(api) {
        const params = cloneWithoutPaging(getLastAjaxParams(api) || {});
        return JSON.stringify({
            url: getAjaxUrl(api),
            params
        });
    }

    function getCachedBackgroundRows(cacheKey) {
        const cached = backgroundRowsCache.get(cacheKey);
        if (!cached) return null;
        if (Date.now() - cached.savedAt > BACKGROUND_CACHE_TTL_MS) {
            backgroundRowsCache.delete(cacheKey);
            return null;
        }
        return { ...cached.result, cacheHit: true };
    }

    async function fetchBackgroundPage(api, start, length) {
        const url = buildBackgroundFetchUrl(api, start, length);
        const response = await window.fetch(url, {
            method: "GET",
            credentials: "same-origin",
            headers: {
                "Accept": "application/json, text/javascript, */*; q=0.01",
                "X-Requested-With": "XMLHttpRequest"
            },
            cache: "no-store",
            redirect: "error",
            signal: AbortSignal.timeout(20000)
        });

        if (!response.ok) {
            throw new Error(`CourSys request failed (${response.status}).`);
        }

        return response.json();
    }

    async function collectNextTakenCoursePage(api, cursor) {
        const settings = getSettings(api);
        const page = getPageInfo(api);
        const pageLength = Number(page.length);
        const start = Number(cursor?.start ?? page.end);
        const recordsDisplay = Number(page.recordsDisplay);
        const params = getLastAjaxParams(api);
        const pendingDraw = Number(params?.draw);
        const completedDraw = Number(api.ajax?.json?.()?.draw);
        if (!settings?.oFeatures?.bServerSide || !params || !Number.isInteger(pageLength) || pageLength <= 0 ||
            !Number.isInteger(start) || start < Number(page.end) || start <= 0 ||
            !Number.isFinite(recordsDisplay) || start >= recordsDisplay ||
            (Number.isFinite(pendingDraw) && Number.isFinite(completedDraw) && pendingDraw !== completedDraw)) {
            return { ok: false };
        }

        const draw = settings.iDraw;
        const key = getBackgroundFetchCacheKey(api);
        if (cursor && (cursor.draw !== draw || cursor.key !== key || cursor.pageLength !== pageLength)) return { ok: false };
        const cached = getCachedBackgroundRows(key);
        const json = cached && !cached.truncated
            ? { data: cached.rowData.slice(start, start + pageLength), recordsFiltered: cached.recordsDisplay }
            : await fetchBackgroundPage(api, start, pageLength);
        if (settings.iDraw !== draw || !settings.oFeatures.bServerSide || key !== getBackgroundFetchCacheKey(api)) return { ok: false };
        if (!Array.isArray(json?.data)) return { ok: false };
        const rowData = json.data.slice(0, pageLength);
        const nextStart = start + rowData.length;
        const end = Math.min(recordsDisplay, Number(json.recordsFiltered ?? recordsDisplay));
        const nextCursor = rowData.length && nextStart < end ? { start: nextStart, draw, key, pageLength } : null;
        return { ok: true, rowData, pageLength, cursor: nextCursor };
    }

    async function runWithConcurrency(items, concurrency, worker) {
        const results = new Array(items.length);
        let nextIndex = 0;

        const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
            while (nextIndex < items.length) {
                const index = nextIndex;
                nextIndex += 1;
                results[index] = await worker(items[index], index);
            }
        });

        await Promise.all(runners);
        return results;
    }

    function normalizeBackgroundResult(json, fallbackRecordsDisplay, currentPageLength, metadata = {}) {
        const rowData = Array.isArray(json && json.data) ? json.data : [];
        const filtered = Number(json && json.recordsFiltered);
        const total = Number(json && json.recordsTotal);
        const recordsDisplay = Number.isFinite(filtered) ? filtered : fallbackRecordsDisplay;
        const recordsTotal = Number.isFinite(total) ? total : recordsDisplay;
        const targetTotal = Math.min(Math.max(recordsDisplay, rowData.length, currentPageLength), MAX_BACKGROUND_ROWS);
        return {
            ok: true,
            rowData: rowData.slice(0, targetTotal),
            recordsDisplay,
            recordsTotal,
            currentPageLength,
            truncated: recordsDisplay > MAX_BACKGROUND_ROWS,
            backgroundFetch: true,
            ...metadata
        };
    }

    function didServerReturnAllRows(result) {
        const rows = Array.isArray(result && result.rowData) ? result.rowData.length : 0;
        const expected = Math.min(Math.max(Number(result && result.recordsDisplay) || 0, rows), MAX_BACKGROUND_ROWS);
        return rows >= expected;
    }

    async function fetchAllFilteredDataUncached(api) {
        const recordsDisplay = getRecordsDisplay(api);
        const currentPageLength = getPageLength(api);
        const requestedTotal = Math.min(Math.max(recordsDisplay, currentPageLength), MAX_BACKGROUND_ROWS);

        if (!requestedTotal) {
            return {
                ok: true,
                rowData: [],
                recordsDisplay,
                recordsTotal: recordsDisplay,
                currentPageLength,
                truncated: false,
                backgroundFetch: true,
                pageFetches: 0,
                fetchMode: "empty"
            };
        }

        // CourSys accepts DataTables length=-1 and can return the complete filtered set in
        // one response. This removes dozens of round trips on large subject searches. Some
        // deployments may ignore -1, so verify the returned count before trusting it.
        try {
            const allJson = await fetchBackgroundPage(api, 0, -1);
            const allResult = normalizeBackgroundResult(allJson, recordsDisplay, currentPageLength, {
                pageFetches: 1,
                pageSize: -1,
                parallelFetch: false,
                fetchMode: "all-rows"
            });
            if (didServerReturnAllRows(allResult)) return allResult;
        } catch {
            // Fall back to paged background requests below.
        }

        const firstJson = await fetchBackgroundPage(api, 0, BACKGROUND_PAGE_SIZE);
        const firstResult = normalizeBackgroundResult(firstJson, recordsDisplay, currentPageLength);
        const firstRows = firstResult.rowData;
        const targetTotal = Math.min(Math.max(firstResult.recordsDisplay, firstRows.length, currentPageLength), MAX_BACKGROUND_ROWS);

        const starts = [];
        for (let start = firstRows.length || BACKGROUND_PAGE_SIZE; start < targetTotal; start += BACKGROUND_PAGE_SIZE) {
            starts.push(start);
        }

        const pages = starts.length
            ? await runWithConcurrency(starts, BACKGROUND_FETCH_CONCURRENCY, (start) => fetchBackgroundPage(api, start, BACKGROUND_PAGE_SIZE))
            : [];

        const rowData = firstRows.slice();
        pages.forEach((json) => {
            const rows = Array.isArray(json && json.data) ? json.data : [];
            rowData.push(...rows);
        });

        return {
            ok: true,
            rowData: rowData.slice(0, targetTotal),
            recordsDisplay: firstResult.recordsDisplay,
            recordsTotal: firstResult.recordsTotal,
            currentPageLength,
            truncated: firstResult.recordsDisplay > MAX_BACKGROUND_ROWS,
            backgroundFetch: true,
            pageFetches: 1 + starts.length,
            pageSize: BACKGROUND_PAGE_SIZE,
            parallelFetch: true,
            fetchMode: "paged"
        };
    }

    async function fetchAllFilteredData(api) {
        const cacheKey = getBackgroundFetchCacheKey(api);
        const cached = getCachedBackgroundRows(cacheKey);
        if (cached) return cached;

        if (backgroundRowsInFlight.has(cacheKey)) {
            return backgroundRowsInFlight.get(cacheKey);
        }

        const promise = fetchAllFilteredDataUncached(api).then((result) => {
            if (result && result.ok) {
                backgroundRowsCache.set(cacheKey, { savedAt: Date.now(), result });
            }
            return result;
        }).finally(() => {
            backgroundRowsInFlight.delete(cacheKey);
        });

        backgroundRowsInFlight.set(cacheKey, promise);
        return promise;
    }

    function getInstructorColumnIndex(table) {
        const headers = Array.from(table && table.tHead ? table.tHead.querySelectorAll("th") : []);
        return headers.findIndex((header) => /instructor/i.test(header.textContent || header.getAttribute("aria-label") || ""));
    }

    function stripSortKeys(cell) {
        if (!cell) return;
        Array.from(cell.querySelectorAll(`.${SORT_KEY_CLASS}`)).forEach((node) => node.remove());
    }

    function clearLegacyScoreSortKeys(api) {
        const table = getTable();
        const col = getInstructorColumnIndex(table);
        if (col < 0) return false;

        getRows(api, { search: "applied" }).forEach((row) => {
            const cell = row && row.cells ? row.cells[col] : null;
            if (!cell) return;
            stripSortKeys(cell);
            try { api.cell(cell).invalidate("dom"); } catch {}
        });
        return true;
    }

    function saveScoreSortState(api) {
        if (savedScoreSortState) return savedScoreSortState;
        const settings = getSettings(api);
        savedScoreSortState = {
            settings,
            serverSide: Boolean(settings && settings.oFeatures && settings.oFeatures.bServerSide),
            pageLength: getPageLength(api),
            page: getCurrentPage(api),
            order: getCurrentOrder(api),
            recordsDisplay: getRecordsDisplay(api),
            recordsTotal: Number(getPageInfo(api).recordsTotal)
        };
        return savedScoreSortState;
    }

    function setServerSide(api, value) {
        const settings = getSettings(api);
        if (settings && settings.oFeatures) settings.oFeatures.bServerSide = Boolean(value);
    }

    function clearClientRows(api) {
        try { api.clear(); } catch {}
    }

    function addRows(api, rowData) {
        try { api.rows.add(rowData); } catch {}
    }

    function neutralizeOrder(api) {
        const settings = getSettings(api);
        if (settings) {
            settings.aaSorting = [];
            settings.aaSortingFixed = [];
        }
        try { api.order([]); } catch {}
        try {
            if (api.order && typeof api.order.neutral === "function") api.order.neutral();
        } catch {}
    }

    let customInfoState = null;
    let customInfoDrawBound = false;

    function pluralizeEntry(count) {
        return Number(count) === 1 ? "entry" : "entries";
    }

    function normalizeCustomInfoState(info, rowCount) {
        if (!info || typeof info !== "object") return null;

        const recordsDisplay = Number(info.recordsDisplay ?? rowCount);
        const recordsFiltered = Number(info.recordsFiltered ?? recordsDisplay);
        const recordsTotal = Number(info.recordsTotal ?? recordsFiltered);
        if (!Number.isFinite(recordsDisplay) || recordsDisplay < 0) return null;

        return {
            recordsDisplay,
            recordsFiltered: Number.isFinite(recordsFiltered) && recordsFiltered >= 0 ? recordsFiltered : recordsDisplay,
            recordsTotal: Number.isFinite(recordsTotal) && recordsTotal >= 0 ? recordsTotal : recordsFiltered,
            mode: typeof info.mode === "string" ? info.mode : ""
        };
    }

    function getDisplayStartEnd(api, recordsDisplay) {
        const info = getPageInfo(api);
        const startFromInfo = Number(info.start);
        const endFromInfo = Number(info.end);
        if (Number.isFinite(startFromInfo) && Number.isFinite(endFromInfo)) {
            return {
                start: recordsDisplay > 0 ? startFromInfo + 1 : 0,
                end: Math.min(endFromInfo, recordsDisplay)
            };
        }

        const page = getCurrentPage(api);
        const length = getPageLength(api);
        const start = recordsDisplay > 0 ? page * length + 1 : 0;
        return { start, end: Math.min(start + length - 1, recordsDisplay) };
    }

    function patchInfoElement(api) {
        if (!customInfoState) return;
        const infoEl = document.querySelector("#courses_info");
        if (!infoEl) return;

        const recordsDisplay = customInfoState.recordsDisplay;
        const { start, end } = getDisplayStartEnd(api, recordsDisplay);
        let text = recordsDisplay
            ? `Showing ${start} to ${end} of ${recordsDisplay.toLocaleString()} ${pluralizeEntry(recordsDisplay)}`
            : "Showing 0 to 0 of 0 entries";

        if (customInfoState.recordsTotal > customInfoState.recordsDisplay) {
            text += ` (filtered from ${customInfoState.recordsTotal.toLocaleString()} total ${pluralizeEntry(customInfoState.recordsTotal)})`;
        } else if (customInfoState.recordsFiltered > customInfoState.recordsDisplay) {
            text += ` (filtered from ${customInfoState.recordsFiltered.toLocaleString()} total ${pluralizeEntry(customInfoState.recordsFiltered)})`;
        }

        infoEl.textContent = text;
    }

    function bindCustomInfoDraw(api) {
        if (customInfoDrawBound) return;
        const jq = getJQuery();
        const table = getTable();
        if (!jq || !table) return;

        try {
            jq(table).on("draw.dt.sfuHelperInfoPatch", () => {
                window.setTimeout(() => patchInfoElement(api), 0);
            });
            customInfoDrawBound = true;
        } catch {
            // Ignore: the immediate patch after draw still covers the first render.
        }
    }

    function clearCustomInfoPatch() {
        customInfoState = null;
    }

    function getDisplayedTakenCourseRows(settings, previewRows) {
        if (!settings?.nTBody || !Array.isArray(settings.aoData)) return null;
        const rows = Array.from(settings.nTBody.rows).filter(row => !row.matches(".sfu-taken-course-hidden, [data-sfu-coursys-taken-early]"));
        const displayed = rows.map(row => {
            const index = row.getAttribute("data-sfu-taken-course-preview");
            const data = index === null ? settings.aoData[row._DT_RowIndex]?._aData : previewRows[Number(index)];
            return { row, data };
        });
        return displayed.length && displayed.every(({ data }) => Array.isArray(data)) ? displayed : null;
    }

    function drawTakenCoursePage(api, settings, displayed, drawMode) {
        const body = settings.nTBody;
        const buffer = body.cloneNode(false);
        // DataTables recalculates the counts and paging while the visible rows stay attached.
        settings.nTBody = buffer;
        try { api.draw(drawMode); } finally { settings.nTBody = body; }

        const next = Array.from(buffer.rows).map(row => settings.aoData[row._DT_RowIndex]);
        const identical = next.length === displayed.length && next.every((record, index) => record &&
            record.anCells?.length === displayed[index].row.cells.length &&
            JSON.stringify(record._aData) === JSON.stringify(displayed[index].data));
        if (!identical) {
            body.replaceChildren(...buffer.childNodes);
            return false;
        }

        const kept = new Set(displayed.map(({ row }) => row));
        for (const row of Array.from(body.rows)) {
            if (!kept.has(row)) row.remove();
        }
        next.forEach((record, index) => {
            const { row } = displayed[index];
            row._DT_RowIndex = record.nTr._DT_RowIndex;
            const newCells = record.anCells;
            record.nTr = row;
            record.anCells = Array.from(row.cells);
            record.anCells.forEach((cell, column) => { cell._DT_CellIndex = newCells[column]._DT_CellIndex; });
            row.removeAttribute("data-sfu-taken-course-preview");
        });
        return true;
    }

    function drawClientSortedData(api, rowData, options = {}) {
        const state = saveScoreSortState(api);
        const settings = getSettings(api);
        const displayed = options.preserveNativeOrder ? getDisplayedTakenCourseRows(settings, options.previewRows) : null;
        const keepServerOrder = options.preserveNativeOrder && settings?.oFeatures?.bServerSide && Array.isArray(settings.aiDisplayMaster);
        if (options.fastRowDataSort) state.fastRowDataSort = true;
        if (!state.originalRowData && Array.isArray(lastCollectedRowData)) state.originalRowData = lastCollectedRowData;
        setServerSide(api, false);
        if (settings && settings.oFeatures) settings.oFeatures.bDeferRender = true;
        clearClientRows(api);
        addRows(api, rowData);
        // The server has already applied the current search and sort. Keep that order
        // on the first client page so DataTables' local comparators cannot reshuffle it.
        if (keepServerOrder) settings.aiDisplay = settings.aiDisplayMaster.slice();

        // Pure taken-course hiding should preserve CourSys' native ordering indicators
        // (for example Semester desc + Course asc). Score sorting is our own custom order,
        // so it still neutralizes DataTables' native column order classes.
        if (options.preserveNativeOrder && state.order && state.order.length) {
            try { api.order(state.order); } catch {}
        } else {
            neutralizeOrder(api);
        }

        const pageLength = state.pageLength || 20;
        const lastPage = Math.max(0, Math.ceil(rowData.length / pageLength) - 1);
        try { api.page.len(pageLength); } catch {}
        try { api.page(options.preserveNativeOrder ? Math.min(state.page, lastPage) : 0); } catch {}

        customInfoState = normalizeCustomInfoState(options.info, rowData.length);
        if (customInfoState) bindCustomInfoDraw(api);

        const drawMode = keepServerOrder ? "page" : false;
        let keptVisibleRows = false;
        try {
            if (displayed) keptVisibleRows = drawTakenCoursePage(api, settings, displayed, drawMode);
            else api.draw(drawMode);
        } catch {
            try { api.draw(false); } catch { return { ok: false, reason: "CourSys table could not be redrawn." }; }
        }
        patchInfoElement(api);
        return { ok: true, rowCount: rowData.length, clientSide: true, keptVisibleRows };
    }

    function maybeClearBackgroundCache(options = {}) {
        if (options.clearBackgroundCache) {
            backgroundRowsCache.clear();
            backgroundRowsInFlight.clear();
            lastCollectedRowData = null;
        }
    }

    function restoreServerSideFast(api, options = {}) {
        maybeClearBackgroundCache(options);
        clearCustomInfoPatch();

        if (!savedScoreSortState) {
            return { ok: true, restored: false, fast: true };
        }

        const state = savedScoreSortState;
        savedScoreSortState = null;

        // CourSys filter inputs must stay responsive. The slow part of a full restore is
        // scanning/invalidation of every row to remove helper sort keys. For a filter edit,
        // the next native DataTables draw/Ajax response replaces the rows anyway, so only
        // restore the saved server-side mode synchronously and leave DOM cleanup to redraw.
        setServerSide(api, state.serverSide);
        try { api.page.len(state.pageLength || 20); } catch {}
        if (state.order && state.order.length) {
            try { api.order(state.order); } catch {}
        }

        return { ok: true, restored: true, fast: true };
    }

    function restoreServerSide(api, shouldDraw, options = {}) {
        if (!savedScoreSortState?.fastRowDataSort) clearLegacyScoreSortKeys(api);
        maybeClearBackgroundCache(options);
        clearCustomInfoPatch();

        if (!savedScoreSortState) {
            if (shouldDraw) {
                try { api.draw(false); } catch {}
            }
            return { ok: true, restored: false };
        }

        const state = savedScoreSortState;
        savedScoreSortState = null;
        setServerSide(api, state.serverSide);

        if (!shouldDraw) return { ok: true, restored: true };

        try {
            if (state.serverSide && api.ajax && typeof api.ajax.reload === "function") {
                api.ajax.reload(null, false);
            } else {
                clearClientRows(api);
                try { api.page.len(state.pageLength || 20); } catch {}
                if (state.order && state.order.length) {
                    try { api.order(state.order); } catch {}
                }
                api.draw(false);
            }
        } catch {
            try { api.draw(false); } catch {}
        }

        return { ok: true, restored: true };
    }

    async function handleRequest(detail) {
        const requestId = detail && detail.requestId;
        const action = detail && detail.action;
        const payload = (detail && detail.payload) || {};
        const api = getApi();

        if (!api) {
            return { requestId, ok: false, action, reason: "DataTables API not available." };
        }

        if (action === "collectNextTakenCoursePage") {
            return { requestId, action, ...(await collectNextTakenCoursePage(api, payload.cursor)) };
        }

        if (action === "collectRows" || action === "collectCourseRows") {
            const settings = getSettings(api);
            const serverSide = Boolean(settings && settings.oFeatures && settings.oFeatures.bServerSide);
            if (savedScoreSortState && !serverSide) {
                const rowData = Array.isArray(savedScoreSortState.originalRowData)
                    ? savedScoreSortState.originalRowData
                    : getRowData(api, { search: "applied" });
                return {
                    requestId,
                    action,
                    bridge: true,
                    ok: true,
                    rowData,
                    recordsDisplay: rowData.length,
                    recordsTotal: Number.isFinite(Number(savedScoreSortState.recordsTotal)) ? Number(savedScoreSortState.recordsTotal) : rowData.length,
                    currentPageLength: getPageLength(api),
                    truncated: false,
                    backgroundFetch: false,
                    clientSideCache: true
                };
            }

            if (action === "collectCourseRows") {
                const exactResult = await fetchExactCourseRows(payload.courseCode);
                if (exactResult && exactResult.ok) {
                    return { requestId, action, bridge: true, ...exactResult };
                }
                if (payload.allowFullFallback === false) {
                    return { requestId, action, bridge: true, ...(exactResult || { ok: false }) };
                }
            }

            const queryKey = getBackgroundFetchCacheKey(api);
            const result = await fetchAllFilteredData(api);
            if (result?.ok && Array.isArray(result.rowData) && queryKey === getBackgroundFetchCacheKey(api)) lastCollectedRowData = result.rowData;
            return { requestId, action, bridge: true, ...result, queryKey };
        }

        if (action === "applyScoreSort") {
            if (payload.queryKey && payload.queryKey !== getBackgroundFetchCacheKey(api)) {
                return { requestId, action, ok: false, staleQuery: true };
            }
            const rowData = Array.isArray(payload.rowData) ? payload.rowData : [];
            if (!rowData.length && (payload.mode !== "taken-course-filter" || !Array.isArray(payload.rowData))) {
                return { requestId, action, bridge: true, ok: false, reason: "No row data supplied." };
            }
            const result = drawClientSortedData(api, rowData, {
                info: payload.info,
                preserveNativeOrder: payload.mode === "taken-course-filter",
                previewRows: Array.isArray(payload.previewRows) ? payload.previewRows : [],
                fastRowDataSort: true
            });
            return { requestId, action, bridge: true, ...result };
        }

        if (action === "fastRestoreForFilterInput") {
            const result = restoreServerSideFast(api, {
                clearBackgroundCache: Boolean(payload.clearBackgroundCache)
            });
            return { requestId, action, bridge: true, ...result };
        }

        if (action === "clearScoreSort") {
            const result = restoreServerSide(api, Boolean(payload.draw), {
                clearBackgroundCache: Boolean(payload.clearBackgroundCache)
            });
            return { requestId, action, bridge: true, ...result };
        }

        return { requestId, ok: false, action, reason: "Unknown action." };
    }

    document.addEventListener(REQUEST_EVENT, (event) => {
        const detail = event.detail || {};
        handleRequest(detail).then((response) => {
            document.dispatchEvent(new CustomEvent(RESPONSE_EVENT, { detail: response }));
        }).catch((error) => {
            document.dispatchEvent(new CustomEvent(RESPONSE_EVENT, {
                detail: {
                    requestId: detail.requestId,
                    action: detail.action,
                    ok: false,
                    bridge: true,
                    reason: error && error.message ? error.message : "Bridge request failed."
                }
            }));
        });
    });
})();
