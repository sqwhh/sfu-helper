(function () {
    "use strict";

    const SETTINGS_KEY = "course-rmp-helper-v2:settings";
    const PENDING = "data-sfu-coursys-taken-pending";
    const HIDDEN = "data-sfu-coursys-taken-early";
    const TABLE_PART = "#courses, #courses > thead, #courses > tbody, #courses > tbody > tr";
    const COURSE_CODES = /\b[A-Z]{2,5}[\s._-]*[0-9]{3}[A-Z]?(?![0-9])\b/gi;
    let taken = new Set();
    let receivedUpdate = false;

    function courseCode(value) {
        const raw = typeof value === "object" && value ? value.course || value.code || value.courseCode || value.id || value.name : value;
        return String(raw || "").match(COURSE_CODES)?.[0]
            .replace(/[\s._-]/g, "").toUpperCase() || "";
    }

    function readTaken(settings = {}) {
        const off = value => value === false || /^(false|off|0|no)$/i.test(String(value).trim());
        if (off(settings.helperEnabled) || off(settings.takenCoursesHideEnabled)) return new Set();
        const codes = new Set();
        function add(list) {
            const items = Array.isArray(list) ? list : String(list || "").match(COURSE_CODES) || [];
            for (const item of items) {
                const code = courseCode(item);
                if (code) codes.add(code);
            }
        }
        add(settings.takenCourses);
        for (const semester of Array.isArray(settings.takenCourseSemesters) ? settings.takenCourseSemesters : []) {
            if (!semester) continue;
            add(semester.courses);
            for (const key of ["courseRecords", "courseDetails", "items"]) {
                if (Array.isArray(semester[key])) add(semester[key]);
            }
        }
        return codes;
    }

    function isSinglePageCourse(codes) {
        if (codes.length !== 1) return false;
        const match = codes[0].replace(/\s+/g, "").match(/^([A-Z]{2,5})([0-9]{3}[A-Z]?)$/i);
        const filters = [location.search, location.hash.replace(/^#!?/, "")].map(value => new URLSearchParams(value));
        const selected = name => filters.flatMap(params => [...params.getAll(name), ...params.getAll(`${name}[]`)]).map(value => value.toUpperCase());
        const subjects = selected("subject");
        const numbers = selected("number");
        if (match && subjects.length && numbers.length && subjects.every(subject => subject === match[1]) && numbers.every(number => number === match[2])) return true;
        return !document.querySelector("#courses_next:not(.disabled):not([aria-disabled='true']), #courses_previous:not(.disabled):not([aria-disabled='true'])");
    }

    function refreshRows() {
        const table = document.getElementById("courses");
        const rows = Array.from(table?.tBodies[0]?.rows || []);
        if (!taken.size) {
            for (const row of rows) row.removeAttribute(HIDDEN);
            return;
        }
        const headers = Array.from(table?.tHead?.querySelectorAll("th") || []);
        const column = headers.findIndex(header => /^\s*course\b/i.test(header.textContent));
        const rowCodes = rows.map(row => {
            const cell = row.cells[column];
            return courseCode(cell?.querySelector('a[href*="/browse/info/"]')?.textContent || cell?.textContent);
        });
        const codes = [...new Set(rowCodes.filter(Boolean))];
        const wholeTable = !isSinglePageCourse(codes);
        rows.forEach((row, index) => row.toggleAttribute(HIDDEN, wholeTable && taken.has(rowCodes[index])));
    }

    function applySettings(settings) {
        taken = readTaken(settings || {});
        refreshRows();
        document.documentElement?.removeAttribute(PENDING);
    }

    window.SFUCourSysTakenStart = {isSinglePageCourse};
    document.documentElement?.setAttribute(PENDING, "");
    new MutationObserver(mutations => {
        if (!taken.size) return;
        const relevant = mutations.some(({target, addedNodes}) => target.matches?.(TABLE_PART) ||
            Array.from(addedNodes).some(node => node.nodeType === 1 && (node.matches(TABLE_PART) || node.querySelector("#courses"))));
        if (relevant) refreshRows();
    }).observe(document, {childList:true, subtree:true});
    window.addEventListener("hashchange", refreshRows);

    chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== "local" || !changes[SETTINGS_KEY]) return;
        receivedUpdate = true;
        applySettings(changes[SETTINGS_KEY].newValue);
    });
    chrome.storage.local.get(SETTINGS_KEY).then(data => {
        if (!receivedUpdate) applySettings(data[SETTINGS_KEY]);
    }).catch(() => document.documentElement?.removeAttribute(PENDING));
})();
