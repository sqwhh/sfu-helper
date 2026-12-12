"use strict";

(() => {
  const TERM_ORDER = { spring: 0, summer: 1, fall: 2 };
  const TERM_LABELS = { spring: "Spring", summer: "Summer", fall: "Fall" };

  function cleanText(value) {
    return String(value ?? "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
  }

  function htmlToText(html) {
    const source = String(html || "");
    try {
      if (typeof DOMParser !== "undefined") {
        const documentNode = new DOMParser().parseFromString(source, "text/html");
        documentNode.querySelectorAll("script,style,noscript,template").forEach((node) => node.remove());
        return cleanText(documentNode.body?.textContent || documentNode.documentElement?.textContent || "");
      }
    } catch {
      // Fall through to the conservative tag stripper.
    }
    return cleanText(source
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;|&#160;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'"));
  }

  function numberOrNull(value, min = -Infinity, max = Infinity) {
    const number = Number.parseFloat(String(value ?? "").replace(/,/g, ""));
    if (!Number.isFinite(number) || number < min || number > max) return null;
    return number;
  }

  function matchMetric(text, patterns, min, max) {
    for (const pattern of patterns) {
      const match = text.match(pattern);
      if (!match) continue;
      // A present but invalid forward value must not borrow the percentage of
      // the preceding metric through the reverse-layout fallback.
      return numberOrNull(match[1], min, max);
    }
    return null;
  }

  function parseCourseDiggersStats(html) {
    const text = htmlToText(html);
    if (!text) return null;

    const difficulty = matchMetric(text, [
      /Difficulty\s*([0-5](?:\.\d+)?)\s*\/\s*5/i,
      /([0-5](?:\.\d+)?)\s*\/\s*5\s*Difficulty/i
    ], 0, 5);
    const workload = matchMetric(text, [
      /Workload\s*([0-5](?:\.\d+)?)\s*\/\s*5/i,
      /([0-5](?:\.\d+)?)\s*\/\s*5\s*Workload/i
    ], 0, 5);
    const digPercent = matchMetric(text, [
      /([0-9]{1,3}(?:\.\d+)?)\s*%\s*dig\s+this\s+course/i,
      /dig\s+this\s+course\s*([0-9]{1,3}(?:\.\d+)?)\s*%/i
    ], 0, 100);
    const averageGrade = matchMetric(text, [
      /(?:Average Grade)\s*(?!Distribution)([0-9]{1,3}(?:\.\d+)?)\s*%/i,
      /([0-9]{1,3}(?:\.\d+)?)\s*%\s*Average Grade/i
    ], 0, 100);
    const failRate = matchMetric(text, [
      /Fail Rate\s*([0-9]{1,3}(?:\.\d+)?)\s*%/i,
      /([0-9]{1,3}(?:\.\d+)?)\s*%\s*Fail Rate/i
    ], 0, 100);
    const courseMatch = text.match(/\b([A-Z]{2,5})\s*([0-9]{3}[A-Z]?)\b/);

    const hasAnyMetric = [difficulty, workload, digPercent, averageGrade, failRate].some((value) => value !== null);
    if (!hasAnyMetric) return null;

    return {
      courseCode: courseMatch ? `${courseMatch[1]} ${courseMatch[2]}` : "",
      difficulty,
      workload,
      digPercent,
      averageGrade,
      failRate,
      source: "coursediggers-html"
    };
  }

  function parseCourseDiggersDistribution(payload, courseCode) {
    const normalize = (name) => cleanText(name).replace(/ /g, "").toUpperCase();
    if (!payload || normalize(payload.name) !== normalize(courseCode)
      || !Array.isArray(payload.labels) || !Array.isArray(payload.xlabels)
      || !Array.isArray(payload.data) || payload.data.length !== 1 || !Array.isArray(payload.data[0])) return null;

    const grades = payload.xlabels.map((index) => ({
      grade: payload.labels[index],
      count: payload.data[0][index]
    })).filter(({ grade }) => typeof grade === "string" && /^(?:[A-DF][+-]?)$/.test(grade));
    if (!grades.length || grades.some(({ count }) => !Number.isSafeInteger(count) || count < 0)
      || new Set(grades.map(({ grade }) => grade)).size !== grades.length) return null;

    const total = grades.reduce((sum, { count }) => sum + count, 0);
    return total > 0 ? { grades, total } : null;
  }

  function parseTerm(value) {
    const text = cleanText(value).replace(/\bwinter\b/gi, "Spring");
    if (!text) return null;
    let match = text.match(/\b(20\d{2})\s*(Spring|Summer|Fall)\b/i);
    if (!match) {
      const reverse = text.match(/\b(Spring|Summer|Fall)\s*(20\d{2})\b/i);
      if (reverse) match = [reverse[0], reverse[2], reverse[1]];
    }
    if (!match) {
      const compact = text.match(/\b(20\d{2})[-_/ ]?(1|2|3)\b/);
      if (compact) {
        const season = { 1: "spring", 2: "summer", 3: "fall" }[compact[2]];
        return {
          id: `${compact[1]}-${season}`,
          year: Number(compact[1]),
          season,
          label: `${TERM_LABELS[season]} ${compact[1]}`,
          sortValue: Number(compact[1]) * 3 + TERM_ORDER[season]
        };
      }
      return { id: text.toLowerCase(), year: null, season: "", label: text, sortValue: -1 };
    }
    const season = match[2].toLowerCase();
    const year = Number(match[1]);
    return {
      id: `${year}-${season}`,
      year,
      season,
      label: `${TERM_LABELS[season]} ${year}`,
      sortValue: year * 3 + TERM_ORDER[season]
    };
  }

  function normalizeCampus(value) {
    const text = cleanText(value);
    if (!text || /^(?:all(?: campuses)?|campus|location|n\/?a|none|tba|tbd|unknown|(?:campus )?unavailable|[-–—])$/i.test(text)) return "";
    if (/burnaby/i.test(text)) return "Burnaby";
    if (/surrey/i.test(text)) return "Surrey";
    if (/vancouver|harbour|downtown/i.test(text)) return "Vancouver";
    if (/online|distance|remote|virtual/i.test(text)) return "Online";
    if (/off[- ]?campus/i.test(text)) return "Off campus";
    return text.replace(/\s+campus$/i, "").trim();
  }

  function isUnassignedInstructor(value) {
    const text = cleanText(value).replace(/[,._-]/g, " ").replace(/\s+/g, " ").trim();
    return !text || /^(?:stan sessional|sessional stan|sessional|tba|tbd|staff|n\/?a|none|unknown|not (?:yet )?assigned|(?:instructor )?(?:to be (?:announced|assigned|determined)|unassigned)|instructor unavailable)$/i.test(text);
  }

  // Use the calendar date supplied by RMP, independent of the viewer's time zone.
  function summarizeReviewHistory(reviews) {
    const terms = new Map();
    for (const review of reviews) {
      const match = /^(20\d{2})-(\d{2})-(\d{2})(?:[T ]|$)/.exec(review?.date);
      const rating = review?.helpfulRating;
      if (!match || !Number.isFinite(rating) || rating < 1 || rating > 5) continue;
      const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
      if (date.getMonth() + 1 !== Number(match[2]) || date.getDate() !== Number(match[3])) continue;
      const term = currentAcademicTerm(date);
      const group = terms.get(term.id) || { ...term, sum: 0, reviews: [] };
      group.sum += rating;
      group.reviews.push(review);
      terms.set(term.id, group);
    }
    return [...terms.values()].sort((a, b) => a.sortValue - b.sortValue)
      .map(term => ({ ...term, count: term.reviews.length, average: term.sum / term.reviews.length,
        reviews: term.reviews.sort((a, b) => b.date.localeCompare(a.date)) }));
  }

  function currentAcademicTerm(date = new Date()) {
    return parseTerm(`${date.getFullYear()} ${date.getMonth() < 4 ? "Spring" : date.getMonth() < 8 ? "Summer" : "Fall"}`);
  }

  // A transparent heuristic, independent of RMP ratings. Shares describe the
  // relative historical weights, not calibrated assignment probabilities.
  function predictInstructors(professors, targetValue, campusValue = "", now = currentAcademicTerm()) {
    const target = parseTerm(targetValue);
    if (!target?.season || !now?.season || target.sortValue <= now.sortValue) return null;
    const campus = normalizeCampus(campusValue);
    const candidates = [];
    const observedTerms = new Set();
    const observedOfferings = new Set();
    const histories = [];
    for (const professor of Array.isArray(professors) ? professors : []) {
      const name = cleanText(professor?.name || professor?.displayName || professor?.rawName);
      if (professor?.historyOnly || isUnassignedInstructor(name)) continue;
      const history = professor.offeringHistory?.length ? professor.offeringHistory :
        (professor.terms || []).map((term) => ({ term }));
      const seen = new Set();
      const records = [];
      for (const offering of history) {
        const term = parseTerm(offering.term);
        if (!term?.season || term.sortValue >= target.sortValue || term.sortValue > now.sortValue) continue;
        const offeringCampus = normalizeCampus(offering.campus);
        const key = offering.key || `${term.id}|${offeringCampus}`;
        if (seen.has(key)) continue;
        seen.add(key);
        records.push({ term, offeringCampus, key });
      }
      histories.push({ professor, name, records });
    }
    const sameSeasonTerms = new Set(histories.flatMap(({ records }) => records
      .filter(({ term }) => term.season === target.season).map(({ term }) => term.id)));
    const recentSameSeasonTerms = new Set(histories.flatMap(({ records }) => records
      .filter(({ term }) => term.season === target.season && now.sortValue - term.sortValue <= 12)
      .map(({ term }) => term.id)));
    const seasonalHistory = sameSeasonTerms.size > 0;
    const otherSeasonWeight = 1 / (1 + 2 * recentSameSeasonTerms.size);
    for (const { professor, name, records } of histories) {
      let weight = 0;
      let latest = null;
      const matchingTerms = new Set();
      for (const { term, offeringCampus, key } of records) {
        observedTerms.add(term.id);
        observedOfferings.add(key);
        const campusWeight = campus && offeringCampus === campus ? 1.5 : 1;
        const sameSeason = term.season === target.season;
        weight += Math.pow(0.5, (now.sortValue - term.sortValue) / 6) *
          campusWeight * (sameSeason ? 1 : otherSeasonWeight);
        if (sameSeason) matchingTerms.add(term.id);
        if (!latest || term.sortValue > latest.sortValue) latest = term;
      }
      if (weight) candidates.push({ name, profileUrl: professor.profileUrl || "", weight, offerings: records.length,
        sameSeason: matchingTerms.size, latestTerm: latest?.label || "" });
    }
    const totalWeight = candidates.reduce((sum, item) => sum + item.weight, 0);
    candidates.sort((a, b) => b.weight - a.weight || a.name.localeCompare(b.name));
    candidates.forEach((item) => { item.share = Math.round(item.weight / totalWeight * 100); });
    return {
      target, campus, candidates, seasonalHistory, termCount: observedTerms.size, offeringCount: observedOfferings.size,
      sameSeasonTermCount: sameSeasonTerms.size,
      evidence: recentSameSeasonTerms.size < 3 || !candidates.length || candidates[0].share < 45 ? "Limited" : "Moderate"
    };
  }

  function previousAcademicTerm(term) {
    if (!term || !Number.isFinite(term.year) || !term.season) return null;
    if (term.season === "fall") return parseTerm(`Summer ${term.year}`);
    if (term.season === "summer") return parseTerm(`Spring ${term.year}`);
    return parseTerm(`Fall ${term.year - 1}`);
  }

  function makeRecentTermWindow(terms, size = 3) {
    const available = Array.isArray(terms) ? terms : [];
    const anchor = available.find((term) => Number.isFinite(term?.year) && term?.season) || available[0] || null;
    if (!anchor || !Number.isFinite(anchor.year) || !anchor.season) {
      return available.slice(0, size).reverse().map((term, index, list) => ({
        ...term,
        offered: true,
        latest: index === list.length - 1
      }));
    }

    const byId = new Map(available.map((term) => [term.id, term]));
    const window = [];
    let cursor = anchor;
    while (cursor && window.length < size) {
      const existing = byId.get(cursor.id);
      window.push({
        ...(existing || cursor),
        offered: Boolean(existing),
        campuses: existing?.campuses || [],
        instructors: existing?.instructors || [],
        offeringCount: existing?.offeringCount || 0,
        latest: window.length === 0
      });
      cursor = previousAcademicTerm(cursor);
    }
    return window.reverse();
  }

  function summarizeTeachingTerms(professors) {
    const byId = new Map();
    const seasonCounts = { spring: 0, summer: 0, fall: 0 };
    const allProfessors = Array.isArray(professors) ? professors : [];

    const ensureTerm = (rawTerm) => {
      const parsed = parseTerm(rawTerm);
      if (!parsed) return null;
      let entry = byId.get(parsed.id);
      if (!entry) {
        entry = {
          ...parsed,
          campusesSet: new Set(),
          instructorsSet: new Set(),
          offeringKeys: new Set()
        };
        byId.set(parsed.id, entry);
      }
      return entry;
    };

    for (const professor of allProfessors) {
      const professorName = cleanText(professor?.name || professor?.displayName || professor?.rawName || "");
      const history = Array.isArray(professor?.offeringHistory) ? professor.offeringHistory : [];

      for (const offering of history) {
        const entry = ensureTerm(offering?.term);
        if (!entry) continue;
        const campus = normalizeCampus(offering?.campus);
        if (campus) entry.campusesSet.add(campus);
        if (!professor?.historyOnly && !isUnassignedInstructor(professorName)) entry.instructorsSet.add(professorName);
        const key = cleanText(offering?.key) || [entry.id, campus, cleanText(offering?.title)].join("|");
        if (key) entry.offeringKeys.add(key);
      }

      for (const rawTerm of Array.isArray(professor?.terms) ? professor.terms : []) {
        const entry = ensureTerm(rawTerm);
        if (entry && !professor?.historyOnly && !isUnassignedInstructor(professorName)) entry.instructorsSet.add(professorName);
      }
    }

    const terms = Array.from(byId.values())
      .map((entry) => ({
        id: entry.id,
        year: entry.year,
        season: entry.season,
        label: entry.label,
        sortValue: entry.sortValue,
        campuses: Array.from(entry.campusesSet).sort((a, b) => a.localeCompare(b)),
        instructors: Array.from(entry.instructorsSet).sort((a, b) => a.localeCompare(b)),
        offeringCount: entry.offeringKeys.size
      }))
      .sort((a, b) => b.sortValue - a.sortValue || b.label.localeCompare(a.label));

    for (const term of terms) {
      if (term.season && Object.hasOwn(seasonCounts, term.season)) seasonCounts[term.season] += 1;
    }

    const seasonalPattern = Object.entries(seasonCounts)
      .filter(([, count]) => count > 0)
      .sort((a, b) => b[1] - a[1] || TERM_ORDER[a[0]] - TERM_ORDER[b[0]])
      .map(([season]) => TERM_LABELS[season]);

    const campuses = Array.from(new Set(terms.flatMap((term) => term.campuses || []))).sort((a, b) => a.localeCompare(b));

    return {
      terms,
      recentTerms: terms.slice(0, 3),
      recentWindow: makeRecentTermWindow(terms, 3),
      campuses,
      seasonCounts,
      seasonalPattern,
      latestTerm: terms[0] || null
    };
  }

  function summarizeOfferingPattern(terms, now = currentAcademicTerm()) {
    const dated=Array.from(new Map((Array.isArray(terms)?terms:[]).filter(t=>t?.season&&Number.isFinite(t.sortValue)).map(t=>[t.id,t])).values()).sort((a,b)=>b.sortValue-a.sortValue);
    const past=dated.filter(t=>t.sortValue<=now.sortValue),future=dated.filter(t=>t.sortValue>now.sortValue);
    const years=Array.from(new Set(past.map(t=>t.year))).sort((a,b)=>a-b);
    function cycle(values){
      const recent=values.slice(-5),gaps=recent.slice(1).map((year,i)=>year-recent[i]);
      if(gaps.length<2)return null;
      // A repeated recent interval can replace an older schedule.
      const interval = gaps.at(-1);
      if (interval < 1 || interval > 4) return null;
      const repeated = gaps.at(-2) === interval;
      const consistent = gaps.filter(gap => gap === interval).length / gaps.length >= .75;
      return repeated || consistent ? interval : null;
    }
    const cadence=cycle(years),latest=past[0] || null;
    const seasons=Object.keys(TERM_ORDER).map(season=>{
      const matching=past.filter(t=>t.season===season),recent=matching.filter(t=>t.year>=now.year-5);
      const start=Math.max(now.year-5,years[0] || now.year),end=now.year-(TERM_ORDER[season]>TERM_ORDER[now.season]?1:0);
      const opportunities=Math.max(1,end-start+1);
      const seasonCycle=cycle(Array.from(new Set(matching.map(t=>t.year))).sort((a,b)=>a-b));
      const latest = matching[0];
      const fresh = latest && (seasonCycle
        ? latest.sortValue + 3 * seasonCycle > now.sortValue
        : latest.year >= now.year - 2);
      const regular = fresh && (seasonCycle || (recent.length >= 2 && recent.length / opportunities >= .5));
      const status=regular?'usual':fresh&&recent.length?'occasional':matching.length?'past':'none';
      return {season,label:TERM_LABELS[season],status,count:matching.length,recentCount:recent.length,opportunities,cycle:seasonCycle,latest:matching[0] || null,scheduled:future.some(t=>t.season===season)};
    });
    const next = future.at(-1) || null;
    // Each season has its own interval. Combining years can hide alternating seasons.
    const active = seasons.filter(s => s.status === 'usual' && s.cycle);
    const stale = Boolean(latest && !active.length && seasons.every(s => !s.count || s.status === 'past'));
    const candidates = active.map(({ label, latest, cycle }) => ({
      ...parseTerm(`${label} ${latest.year + cycle}`), interval: cycle
    })).sort((a,b) => a.sortValue - b.sortValue);
    const expected = next ? null : candidates[0] || null;
    const regular = stale ? seasons.filter(s => s.cycle) : active;
    const names=list=>list.map(s=>s.label).join(' & ');
    let rhythm;
    if(regular.length&&regular.every(s=>s.cycle===1))rhythm=regular.length===3?'Every term':regular.length===1?`Each ${regular[0].label}`:`${names(regular)} each year`;
    else if(regular.length&&regular.every(s=>s.cycle===regular[0].cycle && s.latest.year % s.cycle === regular[0].latest.year % s.cycle))rhythm=`${names(regular)} · every ${regular[0].cycle} years`;
    else if(regular.length)rhythm=regular.map(s=>`${s.label} ${s.cycle>1?`every ${s.cycle} years`:'yearly'}`).join(' · ');
    else if(years.length<3)rhythm='Not enough history';
    else if(cadence>1)rhythm=`Every ${cadence} years · season varies`;
    else if(cadence===1)rhythm='Season varies by year';
    else rhythm='No consistent cycle';
    return {seasons,latest,next,expected,pastCount:past.length,cadence,stale,rhythm,limited:years.length<3};
  }

  window.SFUCourseInsights = Object.freeze({
    parseCourseDiggersStats,
    parseCourseDiggersDistribution,
    parseTerm,
    currentAcademicTerm,
    summarizeReviewHistory,
    isUnassignedInstructor,
    predictInstructors,
    summarizeTeachingTerms,
    summarizeOfferingPattern,
    normalizeCampus,
    htmlToText
  });
})();
