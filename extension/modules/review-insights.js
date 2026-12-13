(() => {
  "use strict";

  const labels = {
    clarity: "Clarity", organization: "Organization", approachability: "Approachability",
    gradingFairness: "Grading Fairness", feedbackQuality: "Feedback Quality",
    engagement: "Engagement", examples: "Practical Examples",
    examDifficulty: "Exam Difficulty", workloadIntensity: "Workload Intensity"
  };
  const count = n => Number.isSafeInteger(n) && n >= 0;
  const reviews = n => n + (n === 1 ? " review" : " reviews");
  const validText = value => typeof value === "string" && value.trim();

  function identity(...sources) {
    const ids = new Set();
    for (const source of sources) {
      if (source?.legacyId) ids.add(String(source.legacyId));
      const match = /^https:\/\/(?:www\.)?ratemyprofessors\.com\/professor\/([1-9]\d*)\/?(?:[?#].*)?$/i.exec(source?.profileUrl);
      if (match) ids.add(match[1]);
    }
    const [id] = ids;
    return ids.size === 1 && /^[1-9]\d*$/.test(id) ? id : null;
  }

  function code(value) {
    const match = /^([a-z]+)\s*(\d+[a-z]?)$/i.exec(String(value).trim());
    return match && (match[1] + match[2]).toUpperCase();
  }

  function courseRecord(courses, course) {
    const key = code(course);
    if (!key || !courses) return null;
    const matches = Object.keys(courses).filter(k => code(k) === key);
    return matches.length === 1 ? courses[matches[0]] : null;
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function icon(kind) {
    const paths = {
      sparkle: "M10 3Q11 11 19 12Q11 13 10 21Q9 13 1 12Q9 11 10 3ZM19 2V8M16 5H22",
      strengths: "M3 10H7V21H3ZM7 10L12 3Q16 2 14 10H20Q22 10 21 14L19 20Q18 22 7 20",
      weaknesses: "M3 14H7V3H3ZM7 14L12 21Q16 22 14 14H20Q22 14 21 10L19 4Q18 2 7 4",
      balance: "M12 3V21M7 21H17M3 6H21M5 6L1 15Q5 19 9 15ZM19 6L15 15Q19 19 23 15Z",
      chart: "M5 20V14M12 20V9M19 20V3"
    };
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(svg.namespaceURI, "path");
    path.setAttribute("d", paths[kind]);
    svg.append(path);
    return svg;
  }

  function disclosure(title, onResize, kind) {
    const details = el("details");
    details.className = "sfu-review-" + kind;
    const summary = el("summary");
    summary.append(icon(kind), el("span", "", title));
    details.append(summary);
    details.addEventListener("toggle", onResize);
    return details;
  }

  function bar(parts) {
    const track = el("div", "sfu-review-track");
    track.setAttribute("aria-hidden", "true");
    for (const [kind, width] of parts) {
      const fill = el("i", "sfu-review-" + kind);
      fill.style.width = width + "%";
      track.append(fill);
    }
    return track;
  }

  function trends(record) {
    const grid = el("div", "sfu-review-trends");
    for (const [key, title] of [["strengths", "Strengths"], ["weaknesses", "Weaknesses"]]) {
      const group = el("div", "sfu-review-" + key);
      group.append(el("strong", "", title));
      group.firstChild.prepend(icon(key));
      for (const entry of Array.isArray(record[key]) ? record[key] : []) {
        if (!validText(entry?.label) || !count(entry.supportingReviews) || !entry.supportingReviews) continue;
        const line = el("div", "sfu-review-line");
        line.append(el("span", "", entry.label), el("small", "", reviews(entry.supportingReviews)));
        group.append(line);
      }
      if (group.childElementCount === 1) group.append(el("small", "", "No consistent trends yet."));
      grid.append(group);
    }
    return grid;
  }

  function mixedOpinions(record, onResize) {
    const details = disclosure("Mixed Opinions", onResize, "balance");
    for (const entry of Array.isArray(record.mixedOpinions) ? record.mixedOpinions : []) {
      if (!validText(entry?.label)) continue;
      const kinds = ["positive", "mixed", "negative"];
      if (!kinds.every(k => count(entry[k]))) continue;
      const total = entry.positive + entry.mixed + entry.negative;
      if (!total) continue;
      const legend = el("small", "sfu-review-legend");
      for (const kind of kinds) legend.append(el("span", "", entry[kind] + " " + kind));
      details.append(el("div", "", labels[entry.aspect] || entry.label),
        bar(kinds.map(k => [k, 100 * entry[k] / total])), legend);
    }
    return details.childElementCount > 1 ? details : null;
  }

  function characteristics(record, onResize) {
    const details = disclosure("Teaching Characteristics", onResize, "chart");
    details.append(el("small", "", "Purple shows favorable mentions. Orange shows reports of difficult exams or heavy workloads."));
    for (const [key, title] of Object.entries(labels)) {
      const metric = record.characteristics?.[key];
      if (!metric) continue;
      const score = metric.displayScore;
      const intensity = key === "examDifficulty" || key === "workloadIntensity";
      const available = count(metric.mentions) && metric.mentions > 0 &&
        Number.isFinite(score) && score >= 0 && score <= 100;
      if (!available) continue;
      const line = el("div", "sfu-review-line");
      line.append(el("span", "", title),
        el("b", intensity ? "high" : "favorable", score + "%"));
      details.append(line);
      details.append(bar([[intensity ? "intensity" : "favorable", score]]));
      details.append(el("small", "", reviews(metric.mentions) + " mentioning this"));
    }
    return details.childElementCount > 2 ? details : null;
  }

  function render(body, record, current, onResize) {
    body.replaceChildren();
    const n = record?.analyzedReviewCount;
    if (!count(n) || !n) {
      body.append(el("div", "", current
        ? "No analyzed reviews for this course. Select All Courses for instructor-wide insights."
        : "No instructor-wide analysis available."));
      return;
    }
    const heading = el("div", "sfu-review-line");
    heading.append(icon("sparkle"), el("strong", "", "AI Summary"), el("small", "", reviews(n) + " analyzed"));
    if (record.status !== "available" || record.evidenceLevel === "limited") {
      heading.append(el("b", "sfu-review-warning", "Limited Evidence"));
    }
    const summary = el("div", "sfu-review-summary");
    summary.append(heading, el("div", "", validText(record.summary) || "Summary unavailable."));
    body.append(summary, trends(record));
    for (const section of [mixedOpinions, characteristics]) {
      const details = section(record, onResize);
      if (details) body.append(details);
    }
    body.append(el("small", "sfu-review-note",
      "AI analysis of RateMyProfessors reviews. Percentages reflect student mentions, not objective teaching quality."));
  }

  async function mount(container, course, item, profile, onResize) {
    const professorId = identity(item, profile);
    if (!professorId) return;
    let data;
    try {
      data = await chrome.runtime.sendMessage({ type: "SFU_REVIEW_INSIGHTS", professorId });
    } catch {
      return;
    }
    if (!container.isConnected || data?.professorId !== professorId) return;
    const current = courseRecord(data.courses, course);
    const hasReviews = r => count(r?.analyzedReviewCount) && r.analyzedReviewCount > 0;
    if (!hasReviews(current) && !hasReviews(data.overall)) return;

    const panel = el("div", "sfu-review-insights");
    const controls = el("div", "sfu-course-hover-rank-switch");
    controls.setAttribute("role", "group");
    controls.setAttribute("aria-label", "Review analysis scope");
    const body = el("div");
    body.setAttribute("aria-live", "polite");
    const buttons = ["All Courses", "Current Course"].map((title, index) => {
      const button = el("button", "", title);
      button.type = "button";
      button.addEventListener("click", () => select(index));
      controls.append(button);
      return button;
    });
    function select(index) {
      buttons.forEach((button, i) => {
        button.classList.toggle("active", i === index);
        button.setAttribute("aria-pressed", String(i === index));
      });
      render(body, index === 1 ? current : data.overall, index === 1, onResize);
      onResize();
    }
    panel.append(controls, body);
    container.append(panel);
    select(hasReviews(current) ? 1 : 0);
  }

  window.SFUReviewInsights = { mount };
})();
