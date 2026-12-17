(() => {
  "use strict";

  const ACCENTS = [
    { name: "lime",    hex: "#a4c400", ink: "#000000", lightText: "#5a6e00" },
    { name: "green",   hex: "#60a917", ink: "#ffffff", lightText: "#3c6e0c" },
    { name: "emerald", hex: "#008a00", ink: "#ffffff", lightText: "#007000" },
    { name: "teal",    hex: "#00aba9", ink: "#ffffff", lightText: "#007573" },
    { name: "cyan",    hex: "#1ba1e2", ink: "#ffffff", lightText: "#0e6fa0" },
    { name: "cobalt",  hex: "#0050ef", ink: "#ffffff", lightText: "#0044cc" },
    { name: "indigo",  hex: "#6a00ff", ink: "#ffffff", lightText: "#5500cc" },
    { name: "violet",  hex: "#aa00ff", ink: "#ffffff", lightText: "#7b00ba" },
    { name: "pink",    hex: "#f472d0", ink: "#000000", lightText: "#a1247d" },
    { name: "magenta", hex: "#d80073", ink: "#ffffff", lightText: "#a80059" },
    { name: "crimson", hex: "#a20025", ink: "#ffffff", lightText: "#8a0020" },
    { name: "red",     hex: "#e51400", ink: "#ffffff", lightText: "#b81000" },
    { name: "orange",  hex: "#fa6800", ink: "#ffffff", lightText: "#b04700" },
    { name: "amber",   hex: "#f0a30a", ink: "#000000", lightText: "#946100" },
    { name: "yellow",  hex: "#e3c800", ink: "#000000", lightText: "#756500" },
    { name: "brown",   hex: "#825a2c", ink: "#ffffff", lightText: "#6b4820" },
    { name: "olive",   hex: "#6d8764", ink: "#ffffff", lightText: "#4b6144" },
    { name: "steel",   hex: "#647687", ink: "#ffffff", lightText: "#465563" },
    { name: "mauve",   hex: "#76608a", ink: "#ffffff", lightText: "#5b486b" },
    { name: "taupe",   hex: "#87794e", ink: "#ffffff", lightText: "#635836" }
  ];

  const root = document.documentElement;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  const storageGet = (key, fallback) => {
    try {
      return localStorage.getItem(key) || fallback;
    } catch {
      return fallback;
    }
  };

  const storageSet = (key, val) => {
    try {
      localStorage.setItem(key, val);
    } catch {
      /* ignore private mode errors */
    }
  };

  let currentTheme = storageGet("ztos-theme", "dark");
  let currentAccent = storageGet("ztos-accent", "cobalt");
  if (!ACCENTS.some((a) => a.name === currentAccent)) currentAccent = "cobalt";
  if (currentTheme !== "dark" && currentTheme !== "light") currentTheme = "dark";

  const applyTheme = (theme) => {
    currentTheme = theme === "light" ? "light" : "dark";
    root.setAttribute("data-theme", currentTheme);
    storageSet("ztos-theme", currentTheme);

    const topBtn = document.getElementById("theme-toggle");
    if (topBtn) {
      topBtn.textContent = currentTheme === "dark" ? "bg: dark" : "bg: light";
      topBtn.setAttribute("aria-pressed", String(currentTheme === "light"));
    }

    document.querySelectorAll("[data-theme-opt]").forEach((btn) => {
      btn.setAttribute("aria-pressed", String(btn.dataset.themeOpt === currentTheme));
    });

    const s8Screen = document.querySelector(".s8-screen");
    if (s8Screen) {
      s8Screen.classList.toggle("sync-theme", currentTheme === "light");
    }

    applyAccent(currentAccent);
  };

  const applyAccent = (name) => {
    const item = ACCENTS.find((a) => a.name === name) || ACCENTS[5];
    currentAccent = item.name;
    storageSet("ztos-accent", item.name);

    root.style.setProperty("--accent", item.hex);
    root.style.setProperty("--accent-ink", item.ink);
    root.style.setProperty("--accent-text", currentTheme === "light" ? item.lightText : item.hex);

    const label = document.getElementById("accent-name");
    if (label) {
      label.textContent = `${item.name} (${item.hex})`;
    }

    document.querySelectorAll("#accent-grid .swatch").forEach((btn) => {
      btn.setAttribute("aria-pressed", String(btn.dataset.accent === item.name));
    });
  };

  const buildAccentGrid = () => {
    const grid = document.getElementById("accent-grid");
    if (!grid) return;
    ACCENTS.forEach((accent) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "swatch";
      btn.dataset.accent = accent.name;
      btn.style.backgroundColor = accent.hex;
      btn.title = `${accent.name} (${accent.hex})`;
      btn.setAttribute("aria-label", `${accent.name} accent color`);
      btn.setAttribute("aria-pressed", String(accent.name === currentAccent));
      btn.addEventListener("click", () => applyAccent(accent.name));
      grid.appendChild(btn);
    });
  };

  /* ---- WP8.1 Phone Status Clock ---- */
  const updateClock = () => {
    const el = document.getElementById("wp-clock");
    if (!el) return;
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, "0");
    const mm = String(now.getMinutes()).padStart(2, "0");
    el.textContent = `${hh}:${mm}`;
  };

  /* ---- Live Tiles: Pointer Tilt + Hover Flip + Navigation ---- */
  const initLiveTiles = () => {
    const tiles = Array.from(document.querySelectorAll(".tile"));

    tiles.forEach((tile) => {
      const setTilt = (e) => {
        if (reducedMotion.matches) return;
        const rect = tile.getBoundingClientRect();
        const nx = (e.clientX - rect.left) / rect.width - 0.5;
        const ny = (e.clientY - rect.top) / rect.height - 0.5;
        const rx = (-ny * 12).toFixed(2);
        const ry = (nx * 12).toFixed(2);
        tile.style.setProperty("--rx", `${rx}deg`);
        tile.style.setProperty("--ry", `${ry}deg`);
        tile.style.setProperty("--scale", "0.97");
      };

      const resetTilt = () => {
        tile.style.removeProperty("--rx");
        tile.style.removeProperty("--ry");
        tile.style.removeProperty("--scale");
      };

      tile.addEventListener("pointerdown", setTilt);
      tile.addEventListener("pointermove", (e) => {
        if (e.buttons) setTilt(e);
      });
      tile.addEventListener("pointerup", resetTilt);
      tile.addEventListener("pointercancel", resetTilt);
      tile.addEventListener("pointerleave", () => {
        resetTilt();
        if (tile.hasAttribute("data-flip-tile")) {
          tile.classList.remove("is-flipped");
        }
      });

      if (tile.hasAttribute("data-flip-tile")) {
        tile.addEventListener("pointerenter", (e) => {
          if (e.pointerType !== "touch" && !reducedMotion.matches) {
            tile.classList.add("is-flipped");
          }
        });
        tile.addEventListener("focus", () => {
          if (!reducedMotion.matches) tile.classList.add("is-flipped");
        });
        tile.addEventListener("blur", () => {
          tile.classList.remove("is-flipped");
        });
      }

      tile.addEventListener("click", () => {
        const target = tile.dataset.target;
        if (target) {
          const dest = document.querySelector(target);
          if (dest) dest.scrollIntoView({ behavior: reducedMotion.matches ? "auto" : "smooth" });
        }
      });
    });
  };

  /* ---- Sticky Pivot Scroll-Spy ---- */
  const initPivotSpy = () => {
    const links = Array.from(document.querySelectorAll(".pivot-link"));
    const sections = links
      .map((link) => document.querySelector(link.getAttribute("href")))
      .filter(Boolean);

    if (!sections.length) return;

    const setActive = (id) => {
      links.forEach((link) => {
        const match = link.getAttribute("href") === `#${id}`;
        link.setAttribute("aria-current", match ? "true" : "false");
        if (match && link.scrollIntoView) {
          link.scrollIntoView({ block: "nearest", inline: "nearest" });
        }
      });
    };

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible.length) {
          setActive(visible[0].target.id);
        }
      },
      { rootMargin: "-25% 0px -55% 0px", threshold: [0.05, 0.2, 0.5] }
    );

    sections.forEach((sec) => observer.observe(sec));
  };

  /* ---- Hardware Status Filter ---- */
  const initHardwareFilter = () => {
    const buttons = Array.from(document.querySelectorAll(".filter-btn[data-filter]"));
    const items = Array.from(document.querySelectorAll("#hw-grid .hw-item"));
    const countEl = document.getElementById("hw-count");

    const applyFilter = (filter) => {
      let shown = 0;
      items.forEach((item) => {
        const ok = filter === "all" || item.dataset.status === filter;
        item.hidden = !ok;
        if (ok) shown += 1;
      });
      buttons.forEach((btn) => {
        btn.setAttribute("aria-pressed", String(btn.dataset.filter === filter));
      });
      if (countEl) {
        countEl.textContent = `showing ${shown} of ${items.length} subsystems`;
      }
    };

    buttons.forEach((btn) => {
      btn.addEventListener("click", () => applyFilter(btn.dataset.filter));
    });
    applyFilter("all");
  };

  /* ---- Install Mode Pivot Tabs ---- */
  const initInstallTabs = () => {
    const tabs = Array.from(document.querySelectorAll('.tab-btn[role="tab"]'));
    const panels = tabs.map((t) => document.getElementById(t.getAttribute("aria-controls"))).filter(Boolean);

    const selectTab = (tab) => {
      tabs.forEach((t) => t.setAttribute("aria-selected", String(t === tab)));
      const targetId = tab.getAttribute("aria-controls");
      panels.forEach((panel) => {
        panel.hidden = panel.id !== targetId;
      });
    };

    tabs.forEach((tab) => {
      tab.addEventListener("click", () => selectTab(tab));
    });
  };

  /* ---- Code Copy Buttons ---- */
  const initCopyButtons = () => {
    document.querySelectorAll(".code-wrap").forEach((wrap) => {
      const btn = wrap.querySelector(".copy-btn");
      const code = wrap.querySelector("pre");
      if (!btn || !code) return;

      btn.addEventListener("click", async () => {
        const text = code.textContent.trim();
        try {
          await navigator.clipboard.writeText(text);
          btn.textContent = "copied";
          btn.classList.add("copied");
          window.setTimeout(() => {
            btn.textContent = "copy";
            btn.classList.remove("copied");
          }, 1600);
        } catch {
          btn.textContent = "select";
        }
      });
    });
  };

  /* ---- Screenshot Lightbox ---- */
  const initLightbox = () => {
    const lb = document.getElementById("lightbox");
    const lbImg = document.getElementById("lb-img");
    const lbTitle = document.getElementById("lb-title");
    const cards = Array.from(document.querySelectorAll(".shot-card[data-shot]"));
    if (!lb || !lbImg || !lbTitle || !cards.length) return;

    let current = 0;

    const show = (index) => {
      current = (index + cards.length) % cards.length;
      const card = cards[current];
      lbImg.src = card.dataset.shot;
      lbImg.alt = card.dataset.alt || card.dataset.title || "";
      lbTitle.textContent = card.dataset.title || "";
      lb.hidden = false;
      document.body.style.overflow = "hidden";
    };

    const close = () => {
      lb.hidden = true;
      document.body.style.overflow = "";
    };

    cards.forEach((card, i) => {
      card.addEventListener("click", () => show(i));
    });

    document.getElementById("lb-close")?.addEventListener("click", close);
    document.getElementById("lb-prev")?.addEventListener("click", () => show(current - 1));
    document.getElementById("lb-next")?.addEventListener("click", () => show(current + 1));

    lb.addEventListener("click", (e) => {
      if (e.target === lb) close();
    });

    document.addEventListener("keydown", (e) => {
      if (lb.hidden) return;
      if (e.key === "Escape") close();
      else if (e.key === "ArrowLeft") show(current - 1);
      else if (e.key === "ArrowRight") show(current + 1);
    });
  };

  /* ---- Fit the S8 into the first screen (scales text and tiles with it) ---- */
  const initPhoneFit = () => {
    const device = document.querySelector(".s8-device");
    const hero = document.querySelector(".hero");
    const topbar = document.querySelector(".topbar");
    const caption = document.querySelector(".phone-caption");
    if (!device || !hero) return;

    const fit = () => {
      if (window.innerWidth <= 720) {
        device.style.zoom = "";
        return;
      }
      device.style.zoom = "1";
      const natural = device.offsetHeight;
      const cs = getComputedStyle(hero);
      const stage = getComputedStyle(device.parentElement);
      const avail = window.innerHeight
        - (topbar ? topbar.offsetHeight : 0)
        - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)
        - (caption ? caption.offsetHeight + (parseFloat(stage.rowGap) || 0) : 0);
      const factor = Math.max(0.4, Math.min(1, avail / natural));
      device.style.zoom = factor.toFixed(3);
    };

    fit();
    window.addEventListener("resize", fit);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
  };

  /* ---- Init ---- */
  buildAccentGrid();
  applyTheme(currentTheme);
  updateClock();
  window.setInterval(updateClock, 15000);

  document.getElementById("theme-toggle")?.addEventListener("click", () => {
    applyTheme(currentTheme === "dark" ? "light" : "dark");
  });

  document.querySelectorAll("[data-theme-opt]").forEach((btn) => {
    btn.addEventListener("click", () => applyTheme(btn.dataset.themeOpt));
  });

  initPhoneFit();
  initLiveTiles();
  initPivotSpy();
  initHardwareFilter();
  initInstallTabs();
  initCopyButtons();
  initLightbox();
})();
