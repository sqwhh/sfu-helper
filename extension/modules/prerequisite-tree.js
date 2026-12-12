'use strict';
(() => {
  const { courses } = window.SFUPrerequisiteCatalog;
  const pretty = code => code.replace(/^([A-Z]+?)(\d{3}[A-Z]?|X99)$/, '$1 $2');
  const size = 3;
  let nextCourses;
  function element(tag, name, text = '') {
    const node = document.createElement(tag);
    node.className = name;
    node.textContent = text;
    return node;
  }
  function button(text, label, action) {
    const node = element('button', 'tree-action', text);
    node.type = 'button';
    node.setAttribute('aria-label', label);
    node.addEventListener('click', action);
    return node;
  }
  // The stack and focus card share a vertical center. Scale the curves with the gap.
  function connectors(count) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    const height = count * 72 - 6; // 66px cards separated by 6px
    svg.setAttribute('viewBox', `0 0 100 ${height}`);
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < count; i++) {
      const y = 33 + i * 72;
      const end = height / 2 + (i - (count - 1) / 2) * 13;
      const path = document.createElementNS(ns, 'path');
      path.setAttribute('d', `M0 ${y} C55 ${y} 45 ${end} 100 ${end}`);
      path.setAttribute('vector-effect', 'non-scaling-stroke');
      svg.append(path);
    }
    return svg;
  }
  const readers = new WeakMap();
  const labels = {
    completed: 'Passed', 'in-progress': 'In progress', checking: 'Checking…',
    met: 'Can take', unmet: 'Not yet', unknown: 'Review'
  };

  function refresh(container, settings) {
    const nodes = container.querySelectorAll('.tree-node[data-tree-course]');
    if (!nodes.length) return;
    const records = window.SFUCourseData.collect(settings);
    for (const node of nodes) {
      const code = node.dataset.treeCourse;
      const status = element('small', 'tree-status');
      node.querySelector('.tree-status')?.remove();
      node.append(status);
      function paint(state, detail = '') {
        status.dataset.state = state;
        status.textContent = labels[state];
        const label = pretty(code) + ' · ' + (courses[code]?.title || 'Outside catalog') + ' · ' + labels[state];
        node.title = detail ? label + '\n' + detail : label;
        node.setAttribute('aria-label', label);
      }
      const { state } = window.SFUCourseData.courseState(code, records);
      node.classList.toggle('tree-passed', state === 'completed');
      if (state === 'completed' || state === 'in-progress') {
        paint(state);
        continue;
      }
      paint('checking');
      // Share the R menu's term-specific request cache and evaluate the full rule,
      // including alternatives and grade thresholds, even for hidden branches.
      const read = readers.get(node.closest('.sfu-tree'));
      read(code).then(({text}) => {
        if (!status.isConnected) return;
        const result = window.SFUPrerequisites.evaluate(text, settings);
        paint(result.state, text ? 'Prerequisites: ' + text : 'Calendar data unavailable');
      }).catch(() => {
        if (status.isConnected) paint('unknown', 'Calendar data unavailable');
      });
    }
  }
  function mount(section, root, loadSettings, readPrerequisites) {
    const panel = element('details', 'sfu-tree');
    readers.set(panel, readPrerequisites);
    const summary = element('summary', '', 'Course Prerequisite Tree');
    const body = element('div', 'tree-body');
    panel.append(summary, body);
    section.append(panel);
    const history = [];
    panel.addEventListener('toggle', () => {
      if (!panel.open) return;
      if (!nextCourses) {
        nextCourses = new Map();
        for (const [code, entry] of Object.entries(courses)) {
          for (const prereq of entry.requires) {
            if (!nextCourses.has(prereq)) nextCourses.set(prereq, []);
            nextCourses.get(prereq).push(code);
          }
        }
      }
      show(root);
    }, { once: true });

    function show(code, focus = false) {
      const entry = courses[code];
      const subject = pretty(code).split(' ')[0];
      const rank = key => Number(pretty(key).split(' ')[0] !== subject);
      const sorted = list => [...list].sort((a,b) => rank(a) - rank(b) || a.localeCompare(b));
      const left = sorted(entry?.requires || []);
      const right = sorted(nextCourses.get(code) || []);
      const bar = element('div', 'tree-bar');
      if (history.length) {
        bar.append(button('← Back', 'Back to ' + pretty(history.at(-1)), () => show(history.pop(), true)),
          button(pretty(root), 'Reset to ' + pretty(root), () => { history.length = 0; show(root, true); }));
      }
      const grid = element('div', 'tree-grid');
      const center = element('div', 'tree-node tree-center');
      center.tabIndex = -1;
      center.dataset.treeCourse = code;
      center.append(element('strong', '', pretty(code)), element('span', '', entry?.title || 'Outside catalog'));
      const input = element('input', 'tree-search');
      input.type = 'search';
      input.placeholder = 'Filter by course code or title';
      input.setAttribute('aria-label', input.placeholder);
      if (Math.max(left.length, right.length) > size) bar.append(input);
      body.replaceChildren();
      if (bar.childElementCount) body.append(bar);
      body.append(grid, element('div', 'tree-note', 'Links include alternatives. “Can take” checks prerequisites only. Seats and enrolment restrictions may still apply.'));
      function draw() {
        const query = input.value.toLowerCase().replace(/\s/g, '');
        function branch(list, side, label) {
          const matches = list.filter(key => (key + courses[key]?.title).toLowerCase().replace(/\s/g, '').includes(query));
          const column = element('div', 'tree-' + side);
          const stack = element('div', 'tree-stack');
          const pager = element('div', 'tree-pager');
          column.append(element('strong', '', label + ' · ' + matches.length), stack, pager);
          let start = 0;
          const prev = button('‹', 'Previous ' + label, () => { start -= size; page(); });
          const next = button('›', 'Next ' + label, () => { start += size; page(); });
          const range = element('span', '');
          range.setAttribute('aria-live', 'polite');
          if (matches.length > size) pager.append(prev, range, next);
          function page() {
            stack.replaceChildren();
            if (!matches.length) stack.append(element('span', '', list.length ? 'No matches' : 'None listed'));
            for (const key of matches.slice(start, start + size)) {
              const title = courses[key]?.title || '';
              const node = button('', pretty(key) + ' ' + title, () => { history.push(code); show(key, true); });
              node.className = 'tree-node';
              node.dataset.treeCourse = key;
              node.append(element('strong', '', pretty(key)), element('span', '', title));
              stack.append(node);
            }
            if (matches.length) stack.append(connectors(stack.childElementCount));
            range.textContent = (start + 1) + '–' + Math.min(start + size, matches.length);
            prev.disabled = start === 0;
            next.disabled = start + size >= matches.length;
            if (stack.isConnected) refresh(stack, loadSettings());
          }
          page();
          return column;
        }
        grid.replaceChildren(branch(left, 'left', 'Prereqs'), center, branch(right, 'right', 'Leads to'));
        refresh(grid, loadSettings());
      }
      input.addEventListener('input', draw);
      draw();
      if (focus) center.focus({ preventScroll: true });
    }
  }
  window.SFUPrerequisiteTree = { mount, refresh };
})();
