// Keep the live controls in flow. Only the outgoing bars need a temporary layer.
(() => {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");

  function capture(source, slot) {
    const link = source.matches("a");
    const bars = link ? [source] : source.querySelectorAll(".sfu-rmp-skeleton-shape");
    const origin = source.getBoundingClientRect();
    const bounds = source.closest("#sfu-course-hover-card")?.getBoundingClientRect();
    const anchor = slot?.getBoundingClientRect();
    const layer = document.createElement("div");
    layer.className = "sfu-skeleton-overlay sfu-skeleton-transition";
    layer.setAttribute("aria-hidden", "true");
    for (const bar of bars) {
      const rect = bar.getBoundingClientRect();
      if (!rect.width || !rect.height || rect.bottom < 0 || rect.top > innerHeight) continue;
      if (bounds && (rect.top < bounds.top || rect.bottom > bounds.bottom)) continue;
      const style = getComputedStyle(bar, link ? "::after" : null);
      const shape = document.createElement("span");
      Object.assign(shape.style, {
        position: "absolute", left: rect.left - origin.left + "px", top: rect.top - origin.top + "px",
        width: rect.width + "px", height: rect.height + "px", borderRadius: style.borderRadius,
        background: style.background, opacity: style.opacity
      });
      layer.append(shape);
    }
    return target => {
      if (reduced.matches || !layer.childElementCount) return;
      const targets = (Array.isArray(target) ? target : [target])
        .filter(node => node?.isConnected && node.getClientRects().length);
      if (!targets.length) return;
      // Deferred slots can move while data is loading (scrolling or a layout change).
      const current = slot?.getBoundingClientRect();
      layer.style.left = (origin.left + (anchor ? current.left - anchor.left : 0)) + "px";
      layer.style.top = (origin.top + (anchor ? current.top - anchor.top : 0)) + "px";
      document.body.append(layer);
      for (const node of targets) node.classList.add("sfu-skeleton-transition");
      const controller = new AbortController();
      const dismiss = () => layer.remove();
      for (const event of ["scroll", "resize", "pointerdown", "keydown"]) {
        window.addEventListener(event, dismiss, {capture: true, passive: true, signal: controller.signal});
      }
      const animations = [...targets, layer].flatMap(node => node.getAnimations())
        .filter(animation => animation.animationName === "sfu-content-in");
      Promise.allSettled(animations.map(animation => animation.finished)).then(() => {
        controller.abort();
        dismiss();
        for (const node of targets) node.classList.remove("sfu-skeleton-transition");
      });
    };
  }

  // RMP resolves before the caller replaces the placeholder in a promise callback.
  globalThis.sfuRevealSkeleton = source => {
    if (reduced.matches || !source.isConnected) return;
    const reveal = capture(source);
    const parent = source.parentElement;
    // The ranking placeholder is replaced by several sibling sections.
    // Prerequisites and the planner are already interactive and stay in place.
    const retained = source.matches(".sfu-course-card-body > .sfu-rmp-ranking-skeleton") ? new Set(parent.children) : null;
    const index = Array.prototype.indexOf.call(parent.children, source);
    requestAnimationFrame(() => {
      if (source.isConnected) return reveal(source);
      if (!parent.isConnected) return;
      if (retained) return reveal([...parent.children].filter(node => !retained.has(node)));
      if (source.matches(".sfu-rmp-scope-skeleton,.sfu-rmp-prediction-placeholder")) return reveal(parent);
      reveal(parent.children[index]);
    });
  };

  // Only watch slots that passed the loading delay. Cached responses skip the effect.
  document.addEventListener("animationstart", event => {
    const source = event.target;
    if (event.animationName !== "sfu-skeleton-reveal" || reduced.matches ||
        !source.matches(".sfu-skeleton-deferred") || !source.isConnected) return;
    const slot = source.matches(".sfu-outline-loading") ? source : source.parentElement;
    const reveal = capture(source, slot);
    const observer = new MutationObserver(() => {
      if (slot.contains(source) && source.matches(".sfu-skeleton-deferred")) return;
      observer.disconnect();
      reveal(slot);
    });
    observer.observe(slot, {childList: true});
  }, true);
})();

// Advance only when the underlying request changes stage.
globalThis.sfuThinkingState = (box, label) => {
  if (!box) return;
  box.classList.add("t-think");
  box.setAttribute("role", "status");
  const live = box.querySelector(".t-think-text:not(.is-exit)");
  if (live?.dataset.text === label) return;
  const next = document.createElement("span");
  next.className = "t-think-text";
  next.textContent = next.dataset.text = label;
  if (!live || matchMedia("(prefers-reduced-motion: reduce)").matches) {
    box.replaceChildren(next);
    return;
  }
  box.querySelector(".is-exit")?.remove();
  live.setAttribute("aria-hidden", "true");
  live.classList.add("is-exit");
  next.classList.add("is-enter-start");
  box.append(next);
  const style = getComputedStyle(box);
  const gap = parseFloat(style.getPropertyValue("--think-gap")) || 0;
  const swap = parseFloat(style.getPropertyValue("--think-swap")) || 0;
  setTimeout(() => {
    if (!next.isConnected || next.classList.contains("is-exit")) return;
    void next.offsetWidth;
    next.classList.remove("is-enter-start");
  }, gap);
  setTimeout(() => live.remove(), gap + swap);
};
