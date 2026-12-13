(() => {
  "use strict";

  const page = document.body?.dataset?.appPage || "";
  // Show feedback briefly when the full status line is below the viewport.
  const status = document.getElementById("status");
  if (status) {
    const notice = document.createElement("div");
    notice.className = "sfuh-notice";
    notice.hidden = true;
    notice.setAttribute("aria-hidden", "true");
    document.body.append(notice);
    let timer;
    new MutationObserver(() => {
      clearTimeout(timer);
      notice.hidden = true;
      if (!status.textContent || status.getBoundingClientRect().top < innerHeight ||
          status.textContent.startsWith("Ready.") || status.textContent.includes("Open a supported SFU page")) return;
      notice.textContent = status.textContent;
      notice.hidden = false;
      timer = setTimeout(() => { notice.hidden = true; }, 3500);
    }).observe(status, { childList: true });
  }

  let navigationPending = false;
  let navigationTimer = 0;
  const currentLink = document.querySelector(`.sfuh-primary-nav [data-app-page="${page}"]`);
  currentLink?.setAttribute("aria-current", "page");

  // Makes hash-section menus useful immediately, even before page-specific observers run.
  const sectionLinks = Array.from(document.querySelectorAll(".sfuh-section-nav a[href^='#']"));
  const setSection = (hash) => {
    sectionLinks.forEach((link) => {
      if (link.getAttribute("href") === hash) link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
    });
  };
  if (sectionLinks.length) {
    setSection(location.hash || sectionLinks[0].getAttribute("href"));
    window.addEventListener("hashchange", () => setSection(location.hash));

    if (typeof IntersectionObserver === "function") {
      const sections = sectionLinks
        .map((link) => document.querySelector(link.getAttribute("href")))
        .filter(Boolean);
      const observer = new IntersectionObserver((entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        if (visible?.target?.id) setSection(`#${visible.target.id}`);
      }, { rootMargin: "-18% 0px -68% 0px", threshold: [0.01, 0.2, 0.5] });
      sections.forEach((section) => observer.observe(section));
    }
  }

  requestAnimationFrame(() => document.documentElement.classList.add("app-ready"));
  window.addEventListener("pageshow", () => {
    navigationPending = false;
    if (navigationTimer) window.clearTimeout(navigationTimer);
    navigationTimer = 0;
    document.documentElement.classList.remove("app-leaving");
  });

  document.addEventListener("click", (event) => {
    const link = event.target.closest("a[href]");
    if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (link.target && link.target !== "_self") return;

    let destination;
    try { destination = new URL(link.href, location.href); } catch { return; }
    if (destination.origin !== location.origin) return;

    const sameDocument = destination.pathname === location.pathname
      && destination.search === location.search;
    if (sameDocument && destination.hash) {
      const target = document.getElementById(decodeURIComponent(destination.hash.slice(1)));
      if (!target) return;
      event.preventDefault();
      const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
      target.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" });
      if (location.hash !== destination.hash) history.pushState(null, "", destination.hash);
      setSection(destination.hash);
      return;
    }

    if (!/\.html$/i.test(destination.pathname)) return;
    if (destination.href === location.href || navigationPending) return;

    event.preventDefault();
    navigationPending = true;

    const targetPage = link.dataset.appPage;
    if (targetPage) {
      document.querySelectorAll(".sfuh-primary-nav a").forEach((navLink) => {
        navLink.removeAttribute("data-navigation-target");
        if (navLink !== link) navLink.removeAttribute("aria-current");
      });
      link.setAttribute("data-navigation-target", "true");
      link.setAttribute("aria-current", "page");
    }

    document.documentElement.classList.add("app-leaving");

    const navigate = () => {
      if (!navigationPending) return;
      location.assign(destination.href);
    };
    const beforeNavigate = window.SFU_HELPER_BEFORE_NAVIGATE;
    if (typeof beforeNavigate !== "function") {
      navigationTimer = window.setTimeout(navigate, 125);
      return;
    }

    Promise.race([
      Promise.resolve().then(() => beforeNavigate(destination.href)),
      new Promise((resolve) => window.setTimeout(resolve, 180))
    ]).catch(() => {}).finally(() => {
      navigationTimer = window.setTimeout(navigate, 45);
    });
  });
})();
