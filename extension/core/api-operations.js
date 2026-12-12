"use strict";

globalThis.SFUApiOperations = (() => {
  const teacherFields = `id legacyId firstName lastName avgRating avgDifficulty
    numRatings department school { id legacyId name }
    teacherRatingTags { tagName tagCount }`;
  const schoolIds = new Set(["U2Nob29sLTE0ODI=", "U2Nob29sLTQyNjc="]);
  const rmpOrigin = "https://www.ratemyprofessors.com";
  const minute = 60_000;
  const hour = 60 * minute;
  const record = value => value !== null && typeof value === "object" && !Array.isArray(value);
  const integer = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
  const text = (value, limit) => typeof value === "string" && value.length > 0 && value.length <= limit && !/[\x00-\x1f\x7f]/.test(value);
  const courSysFields = new Set([
    "tabledata", "draw", "start", "length", "semester", "subject", "number",
    "subject[]", "number[]", "section", "instructor", "campus", "mode", "crstitle",
    "search[value]", "search[regex]"
  ]);

  function getOperation(raw) {
    if (!text(raw, 4096)) return null;
    let url;
    try { url = new URL(raw); } catch { return null; }
    if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
    url.hash = "";
    const { hostname, pathname, searchParams } = url;
    const keys = [...searchParams.keys()];
    const only = allowed => keys.every(key => allowed.has(key) && searchParams.getAll(key).length === 1);
    const has = (key, pattern) => pattern.test(searchParams.get(key) || "");
    let kind;
    let ttl;
    if (hostname === "www.ratemyprofessors.com" || hostname === "ratemyprofessors.com") {
      if (/^\/professor\/\d{1,12}\/?$/.test(pathname) && !url.search) kind = "rmpHtml";
      if (/^\/search\/professors\/(1482|4267)\/?$/.test(pathname)
          && keys.length === 1 && text(searchParams.get("q"), 200)) kind = "rmpHtml";
      ttl = 10 * minute;
    } else if (hostname === "coursediggers.com" || hostname === "www.coursediggers.com") {
      if (/^\/data\/\d{1,12}\.json$/.test(pathname) && !url.search) kind = "courseDiggersJson";
      if (pathname === "/pages/show" && only(new Set(["utf8", "digger[course_id]", "commit"]))
          && has("digger[course_id]", /^\d{1,12}$/)) kind = "courseDiggersHtml";
      ttl = 6 * hour;
    } else if (hostname === "coursys.sfu.ca") {
      if (/^\/browse\/?$/.test(pathname) && only(courSysFields)
          && searchParams.get("tabledata") === "yes"
          && has("start", /^\d{1,8}$/) && has("length", /^(?:-1|\d{1,5})$/)
          && [...searchParams.values()].every(value => value === "" || text(value, 200))) {
        kind = "coursys";
        // Our course history parser reads data and totals; draw is only needed
        // by the separate page-owned DataTables integration.
        searchParams.delete("draw");
        ttl = 5 * minute;
      }
    } else if (hostname === "www.sfu.ca" || hostname === "sfu.ca") {
      if (/^\/students\/calendar\/\d{4}\/(spring|summer|fall)\/courses(?:\/[a-z0-9-]+){0,2}\.html$/i.test(pathname)
          && !url.search) {
        kind = "calendarHtml";
        ttl = 6 * hour;
      }
      if (pathname === "/bin/wcm/course-outlines"
          && /^\?\d{4}\/(spring|summer|fall)\/[a-z]{2,6}\/\d{3}[a-z]?(?:\/[a-z]\d{3})?$/i.test(url.search)) {
        kind = "outlines";
        ttl = hour;
      }
    }
    if (!kind) return null;
    if (kind !== "outlines") url.searchParams.sort();
    return { kind, url: url.href, ttl, method: "GET" };
  }

  function graphqlOperation(kind, vars) {
    if (!record(vars)) return null;
    let query;
    let aliases = [];
    if (kind === "AutocompleteSearchQuery" && Object.keys(vars).length === 1 && text(vars.query, 200)) {
      query = `query AutocompleteSearchQuery($query: String!) {
        autocomplete(query: $query) { teachers { edges { node { ${teacherFields} } } } }
      }`;
    } else if (kind === "BatchNewSearchTeachersQuery" && schoolIds.has(vars.schoolID)) {
      const count = Object.keys(vars).length - 1;
      if (!integer(count, 1, 6)) return null;
      const definitions = ["$schoolID: ID!"];
      const fields = [];
      for (let i = 0; i < count; i++) {
        if (!text(vars[`text${i}`], 200)) return null;
        definitions.push(`$text${i}: String!`);
        aliases.push(`teacher${i}`);
        fields.push(`teacher${i}: teachers(query: {text: $text${i}, schoolID: $schoolID}) {
          edges { node { ${teacherFields} } }
        }`);
      }
      query = `query BatchNewSearchTeachersQuery(${definitions.join(",")}) { newSearch { ${fields.join(" ")} } }`;
    } else if (kind === "BatchTeacherRatingsPageQuery" || kind === "BatchTeacherHistoryQuery") {
      const reviewFields = kind === "BatchTeacherHistoryQuery" ? "date comment" : "";
      const count = Object.keys(vars).length / 3;
      if (!integer(count, 1, 4)) return null;
      const definitions = [];
      const fields = [];
      for (let i = 0; i < count; i++) {
        const id = vars[`id${i}`];
        const after = vars[`after${i}`];
        if (!text(id, 120) || !/^[\w+/=-]+$/.test(id) || !integer(vars[`first${i}`], 1, 100)
            || !(after === null || text(after, 512))) return null;
        definitions.push(`$id${i}: ID!, $first${i}: Int!, $after${i}: String`);
        aliases.push(`teacher${i}`);
        fields.push(`teacher${i}: node(id: $id${i}) { ... on Teacher {
          id ratings(first: $first${i}, after: $after${i}) {
            edges { node { class helpfulRating difficultyRating ${reviewFields} } }
            pageInfo { hasNextPage endCursor }
          }
        } }`);
      }
      query = `query ${kind}(${definitions.join(",")}) { ${fields.join(" ")} }`;
    }
    if (!query) return null;
    const variables = Object.fromEntries(Object.keys(vars).sort().map(key => [key, vars[key]]));
    return { kind, aliases, url: rmpOrigin + "/graphql", method: "POST", ttl: 30_000,
      body: JSON.stringify({ query, variables }) };
  }

  function validResponse(operation, body) {
    if (operation.kind.endsWith("Html")) return /<(?:!doctype|html|head|body)\b/i.test(body)
      && !/(?:cf-chl-|<title>\s*Just a moment)/i.test(body);
    let parsed;
    try { parsed = JSON.parse(body); } catch { return false; }
    if (operation.kind === "coursys") return Array.isArray(parsed?.data);
    if (operation.kind === "outlines") return Array.isArray(parsed) || record(parsed?.info);
    if (operation.kind === "courseDiggersJson") {
      return typeof parsed?.name === "string" && Array.isArray(parsed.labels) && Array.isArray(parsed.xlabels)
        && Array.isArray(parsed.data) && parsed.data.length === 1 && Array.isArray(parsed.data[0]);
    }
    if (!record(parsed?.data) || (parsed.errors !== undefined
        && (!Array.isArray(parsed.errors) || parsed.errors.length))) return false;
    const edges = value => Array.isArray(value?.edges) && value.edges.every(edge => record(edge?.node));
    if (operation.kind === "AutocompleteSearchQuery") return edges(parsed.data.autocomplete?.teachers);
    if (operation.kind === "BatchNewSearchTeachersQuery") {
      return operation.aliases.every(key => edges(parsed.data.newSearch?.[key]));
    }
    return operation.aliases.every(key => {
      const teacher = parsed.data[key];
      const ratings = teacher?.ratings;
      return record(teacher) && edges(ratings) && typeof ratings.pageInfo?.hasNextPage === "boolean"
        && (!ratings.pageInfo.hasNextPage || text(ratings.pageInfo.endCursor, 512));
    });
  }

  return { getOperation, graphqlOperation, validResponse };
})();
