"use strict";

globalThis.SFUSiteContext = (() => {
  const goSfuHosts = new Set(["sims.erp.sfu.ca", "go.sfu.ca"]);

  function detect(document, location) {
    if (location.hostname === "coursys.sfu.ca" || document.querySelector("#courses")) return "coursys";
    if (location.hostname === "myschedule.erp.sfu.ca" || /\bmySchedule\b/i.test(document.title || "")) return "myschedule";
    if (goSfuHosts.has(location.hostname)) return "gosfu";
    if (location.protocol === "about:" && ["blank", "srcdoc"].includes(location.pathname)
        && [...goSfuHosts].some(host => location.ancestorOrigins?.[0] === "https://" + host)) return "gosfu";
    if (/\/outlines\.html/i.test(location.pathname) || document.querySelector("#course-outline-details")) return "outlines";
    if (location.hostname === "www.sfu.ca" && /^\/students\/calendar\//i.test(location.pathname)) return "calendar";
    return null;
  }

  return { detect };
})();
