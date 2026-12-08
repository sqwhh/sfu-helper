'use strict';

(() => {
  const clamp = value => Math.min(5, Math.max(1, value));
  const decimal = value => Number(value.toFixed(1));

  function selectedInstructors(course) {
    const instructors = new Map();
    for (const section of course.sections) {
      if (section.status === 'Dropped' || /^(TUT|LAB|PRA)\b/i.test(section.section)) continue;
      for (const teacher of section.instructors) {
        if (!/^(?:TBA|TBD|Staff|Unknown|To be announced|To be determined)$/i.test(teacher.name)) {
          instructors.set(teacher.name, teacher);
        }
      }
    }
    return [...instructors.values()];
  }

  function courseEstimate(course, stats, events) {
    const signals = [];
    const add = (label, display, value, weight) => {
      if (Number.isFinite(value)) signals.push({label, display, value: clamp(value), weight});
    };
    if (stats?.workload > 0) add('Course workload', `${stats.workload}/5`, stats.workload, 4);
    if (stats?.difficulty > 0) add('Course difficulty', `${stats.difficulty}/5`, stats.difficulty, 3);
    // A histogram and its summary describe the same outcomes. Use one source.
    const dist = stats?.distribution;
    if (dist?.total > 0) {
      const low = dist.grades.filter(g => /^[DF]|^C-$/.test(g.grade)).reduce((n,g) => n + g.count, 0);
      const share = low / dist.total;
      add('Grades of C− or lower', `${Math.round(100 * share)}% of ${dist.total} grades`, 2 + 10 * share, 2 * dist.total / (dist.total + 30));
    } else {
      if (Number.isFinite(stats?.averageGrade)) add('Average grade', `${stats.averageGrade}%`, 3 + (72 - stats.averageGrade) / 10, 1);
      if (Number.isFinite(stats?.failRate)) add('Failure rate', `${stats.failRate}%`, 2 + stats.failRate / 5, 1);
    }
    const reviews = stats?.courseReviews;
    if (reviews?.count > 0) {
      add('Difficulty in course-specific reviews', `${decimal(reviews.difficulty)}/5 (${reviews.count} reviews)`,
        reviews.difficulty, 2 * reviews.count / (reviews.count + 8));
    }
    const hasHistory = signals.length > 0;
    const ratedInstructors = new Map(stats?.instructorReviews?.map(review => [review.name, review]));
    const instructors = selectedInstructors(course);
    for (const {name, badges} of instructors) {
      const review = ratedInstructors.get(name);
      const badge = badges.find(item => /\bD[\d.]+/.test(item.label));
      const difficulty = review?.difficulty ?? Number(badge?.label.match(/\bD([\d.]+)/)?.[1]);
      if (difficulty >= 1 && difficulty <= 5) {
        const source = review?.courseSpecific ? ` · ${review.count} course reviews` : '';
        const weight = review?.courseSpecific ? 1.5 + review.count / (review.count + 5) : 1.5;
        add(`Instructor · ${name}`, `${decimal(difficulty)}/5${source}`, difficulty, weight / instructors.length);
      } else {
        add(`Instructor · ${name}`, 'Rating unavailable', 3, 0);
      }
    }
    if (!instructors.length && course.sections.length) {
      add('Instructor', 'Unavailable', 3, 0);
    }
    const hours = events.filter(e => e.course === course.course).reduce((sum,e) => sum + (e.end-e.start)/60, 0);
    const knownUnits = course.units ?? stats?.credits;
    const assumed = knownUnits == null;
    const units = assumed ? 3 : knownUnits;
    // Shrink sparse signals toward neutral. Only excess contact time adds load.
    const weight = signals.reduce((sum,s) => sum + s.weight, 0);
    const rating = 3 + signals.reduce((sum,s) => sum + (s.value-3)*s.weight, 0) / (weight+2);
    const load = units * (1 + .25 * (rating-3)) + .25 * Math.max(0, hours-units);
    return {code:course.course, units, assumed, hours, hasHistory, signals, rating, load};
  }

  function includedCourses(model) {
    return model.courses.filter(course => !course.sections.length || course.sections.some(section => section.status !== 'Dropped'));
  }

  function estimate(model, stats = new Map()) {
    const rows = includedCourses(model)
      .map(c => courseEstimate(c, stats.get(c.course), model.schedule.events)).sort((a,b) => b.load-a.load);
    const sum = key => rows.reduce((total,row) => total + row[key], 0);
    const index = Math.round(100 * sum('load') / 12);
    const level = index >= 135 ? 'Very heavy' : index >= 110 ? 'Heavy' : index >= 85 ? 'Moderate' : 'Light';
    return {rows, index, level, units:sum('units'), hours:sum('hours'), coverage:rows.filter(r => r.hasHistory).length};
  }

  let button, dialog, current;
  function render(run) {
    const result = estimate(run.model, run.stats);
    const {rows,index,level,units,hours,coverage} = result;
    const body = dialog.querySelector('article');
    body.replaceChildren();
    function append(parent, tag, text, cls) {
      const el = document.createElement(tag);
      if (cls) el.className = cls;
      el.textContent = text;
      parent.append(el);
      return el;
    }
    if (!rows.length) {
      append(body,'p','Check at least one course in the left sidebar to see an estimate.');
      return;
    }
    const overview = append(body, 'div', '', 'load-overview');
    const summary = append(overview, 'div', '', 'load-summary');
    append(summary, 'strong', level);
    append(summary, 'span', `Load index ${index}`, 'load-score');
    append(overview, 'p', `${rows.length} courses · ${decimal(units)} units${rows.some(r=>r.assumed) ? ' (estimated)' : ''} · ${hours ? decimal(hours)+' scheduled hours/week' : 'Weekly hours unavailable'}`);
    const message = coverage
      ? `Course statistics available for ${coverage} of ${rows.length} courses.`
      : 'Limited estimate. No course history available.';
    const note = append(overview,'p',run.pending ? 'Checking course statistics…' : message, 'load-note');
    note.setAttribute('role','status');
    append(body, 'h3', 'Contribution to semester load');
    const courses = append(body, 'div', '', 'load-courses');
    for (const row of rows) {
      const entry = append(courses, 'section', '');
      const title = append(entry,'div','', 'load-summary');
      append(title,'b',row.code);
      append(title,'span',`${row.units} units${row.assumed ? ' assumed' : ''} · ${Math.round(100*row.load/12)} points`);
      const bar = append(entry,'div','', 'load-track');
      append(bar,'div','').style.width = 100*row.load/Math.max(1,rows[0].load)+'%';
      const metrics = append(entry, 'dl', '', 'load-metrics');
      for (const {label, display} of row.signals) {
        append(metrics, 'dt', label);
        append(metrics, 'dd', display);
      }
      if (row.hours) {
        append(metrics, 'dt', 'Scheduled class time');
        append(metrics, 'dd', `${decimal(row.hours)} h/week`);
      }
      if (!row.hasHistory) append(entry, 'p', 'Course statistics unavailable.');
    }
  }

  async function open() {
    let model;
    try { model = SFUShareSnapshot.enrollmentModel(document, null, {checkedCoursesOnly:true}); }
    catch { SFUShareSnapshot.showError('Select courses in mySchedule first.'); return; }
    const run = current = {model, stats:new Map(), pending:true};
    dialog = document.createElement('dialog');
    dialog.id = 'sfu-semester-difficulty';
    dialog.dataset.sfuShareUi = dialog.dataset.sfuHelperUi = 'true';
    dialog.setAttribute('aria-labelledby','sfu-load-title');
    dialog.innerHTML = `<header>
        <div><div class="load-term"></div><h2 id="sfu-load-title">Semester difficulty</h2></div>
        <button type="button" aria-label="Close semester difficulty">×</button>
      </header>
      <article></article>`;
    const panel = dialog;
    panel.querySelector('.load-term').textContent = model.term;
    panel.querySelector('button').onclick = () => panel.close();
    panel.onclose = () => { if (current === run) current = null; panel.remove(); };
    document.body.append(panel);
    document.dispatchEvent(new Event('sfu-semester-difficulty-open'));
    render(run);
    panel.showModal();
    const queue = includedCourses(model);
    async function worker() {
      while (queue.length && current === run) {
        const course = queue.shift();
        const names = selectedInstructors(course).map(instructor => instructor.name);
        const stats = await window.SFUGetSemesterStats?.(course.course, names).catch(() => null);
        if (current !== run) return;
        run.stats.set(course.course,stats);
        render(run);
      }
    }
    await Promise.all([worker(),worker()]);
    run.pending = false;
    if (current === run) render(run);
  }

  function mount(host) {
    if (!host) {
      button?.remove();
      dialog?.close();
      current = null;
      return;
    }
    if (button?.parentElement === host) return;
    button?.remove();
    button = document.createElement('button');
    button.type = 'button';
    button.className = 'mdl-button mdl-js-button sfu-load-button';
    button.dataset.sfuShareUi = button.dataset.sfuHelperUi = 'true';
    button.textContent = 'Difficulty';
    button.setAttribute('aria-haspopup','dialog');
    button.onclick = open;
    host.append(button);
  }
  window.SFUSemesterDifficulty = {estimate, mount};
})();
