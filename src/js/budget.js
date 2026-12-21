// /budget/ "everything" card. The numbers come from src/_data/budget.json,
// made from the worksheet by scripts/budget-export.py: every line's typical
// and "care less" (low end) price at every guest count, already rounded the
// way the worksheet's "Your estimate" column rounds them. This file only adds
// them up. Each tap on a receipt line goes: in, care less, skipped, back in.
// The receipt has two looks while we choose (data-look: playful or real).
(function () {
  var dataEl = document.getElementById("budget-data");
  var box = document.getElementById("everything");
  if (!dataEl || !box) return;
  var E = JSON.parse(dataEl.textContent).everything;

  var guests = document.getElementById("ev-guests");
  var guestsOut = document.getElementById("ev-guests-out");
  var labelEl = document.getElementById("ev-label");
  var amountEl = document.getElementById("ev-amount");
  var wasEl = document.getElementById("ev-was");
  var statusEl = document.getElementById("ev-status");
  var resetBtn = document.getElementById("ev-reset");
  var tileEls = box.querySelectorAll(".rc-line");
  function $(id) {
    return document.getElementById(id);
  }

  var TILE = {};
  E.tiles.forEach(function (t) {
    TILE[t.id] = t;
  });
  var NEXT = ["Tap to care less", "Tap to skip", "Tap to put it back"];
  var state = {}; // tile id: 0 in, 1 care less, 2 skipped
  var shown = E.startTotal; // what the big number reads right now
  var played = false;
  var reduceMotion =
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function money(n) {
    return "$" + Math.round(n).toLocaleString("en-US");
  }
  // The realistic receipt prints cents: 6,500.00
  function cents(n) {
    return Math.round(n).toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }
  // A tile price: one number if it doesn't change with guests, else a list
  function at(v, g) {
    return typeof v === "number" ? v : v[g - E.guests.min];
  }

  // The big number counts to its new value instead of jumping
  var frame = null;
  function countTo(target) {
    if (frame) cancelAnimationFrame(frame);
    var from = shown;
    if (reduceMotion || from === target) {
      shown = target;
      amountEl.textContent = money(target);
      return;
    }
    var t0 = null;
    function step(ts) {
      if (t0 === null) t0 = ts;
      var p = Math.min(1, (ts - t0) / 450);
      var eased = 1 - Math.pow(1 - p, 3);
      shown = from + (target - from) * eased;
      amountEl.textContent = money(Math.round(shown / 10) * 10);
      if (p < 1) {
        frame = requestAnimationFrame(step);
      } else {
        shown = target;
        amountEl.textContent = money(target);
        frame = null;
      }
    }
    frame = requestAnimationFrame(step);
  }

  function render() {
    var g = +guests.value;
    guestsOut.textContent = g;
    guests.style.setProperty(
      "--fill",
      ((g - E.guests.min) / (E.guests.max - E.guests.min)) * 100 + "%"
    );

    var real = box.getAttribute("data-look") === "real";
    var fixed = at(E.fixed.typical, g);
    var all = fixed;
    var yours = fixed;
    var less = 0; // what "care less" took off
    var skipped = 0; // what skipping took off
    var changed = false;
    tileEls.forEach(function (el) {
      var t = TILE[el.getAttribute("data-tile")];
      var s = state[t.id] || 0;
      var typical = at(t.typical, g);
      var low = at(t.low, g);
      var now = s === 0 ? typical : s === 1 ? low : 0;
      all += typical;
      yours += now;
      if (s === 1) less += typical - low;
      if (s === 2) skipped += typical;
      if (s) changed = true;
      el.setAttribute("data-state", s);
      // Playful: the lower price is written in next to the old one.
      // Realistic: the line keeps its price and a discount line prints under it.
      el.querySelector(".rc-now").textContent = real
        ? cents(typical)
        : money(s === 1 ? low : typical);
      el.querySelector(".rc-old").textContent =
        !real && s === 1 ? money(typical) : "";
      el.querySelector(".rc-sub-l").textContent =
        s === 1 ? "Care less" : s === 2 ? "Void" : "";
      el.querySelector(".rc-sub-r").textContent =
        s === 1 ? "-" + cents(typical - low) : "";
      el.setAttribute(
        "aria-label",
        t.label +
          ", " +
          (s === 2 ? "skipped" : money(now) + (s === 1 ? ", care less" : "")) +
          ". " +
          NEXT[s] +
          "."
      );
    });

    $("rc-fixed").textContent = real ? cents(fixed) : money(fixed);
    $("rc-guests").textContent = g;
    $("rc-all").textContent = cents(all);
    $("rc-less").textContent = (less ? "-" : "") + cents(less);
    $("rc-skip").textContent = (skipped ? "-" : "") + cents(skipped);
    $("rc-amt").textContent = real ? "$" + cents(yours) : money(yours);
    $("rc-saved").textContent =
      !real && yours < all ? "took out " + money(all - yours) : "";

    labelEl.textContent = changed ? "Yours so far" : "Everything included";
    wasEl.textContent = changed
      ? "With everything: " + money(all) + "."
      : "A one-day wedding at typical Maine prices.";
    resetBtn.hidden = !changed;
    statusEl.textContent =
      (changed ? "Yours so far: " : "Everything: ") + money(yours);
    countTo(yours);
  }

  tileEls.forEach(function (el) {
    el.addEventListener("click", function () {
      var id = el.getAttribute("data-tile");
      state[id] = ((state[id] || 0) + 1) % 3;
      if (!played) {
        played = true;
        track("budget_play");
      }
      render();
    });
  });
  resetBtn.addEventListener("click", function () {
    state = {};
    render();
  });
  guests.addEventListener("input", render);
  box.querySelectorAll(".gc-step").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var next = +guests.value + +btn.getAttribute("data-step");
      guests.value = Math.max(E.guests.min, Math.min(E.guests.max, next));
      render();
    });
  });

  // TEMPORARY while we choose: the Playful / Realistic switch, also ?look=real
  var lookBtns = document.querySelectorAll(".look-switch [data-look]");
  function setLook(look) {
    box.setAttribute("data-look", look);
    lookBtns.forEach(function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-look") === look);
    });
    render();
  }
  lookBtns.forEach(function (b) {
    b.addEventListener("click", function () {
      var look = b.getAttribute("data-look");
      var url = new URL(location.href);
      url.searchParams.set("look", look);
      history.replaceState(null, "", url);
      setLook(look);
    });
  });
  setLook(
    new URLSearchParams(location.search).get("look") === "real"
      ? "real"
      : "playful"
  );

  function track(name) {
    if (typeof gtag === "function") {
      gtag("event", name, { guests: +guests.value });
    }
  }

  // "Get the worksheet": Google's "Make a copy" page, in a new tab
  document.querySelectorAll(".js-worksheet").forEach(function (a) {
    a.addEventListener("click", function () {
      track("budget_worksheet");
    });
  });

  // Inside Instagram's own browser, Google doesn't know who you are, so the
  // copy step asks you to sign in. Say how to open the page in a browser.
  if (/Instagram/i.test(navigator.userAgent)) {
    document.querySelectorAll(".js-ig-hint").forEach(function (el) {
      el.hidden = false;
    });
  }

  // "Send it to your partner": the phone's own share menu with a message
  // already in it, or copy the link
  var shareText =
    "Want to sit down with this together? A free wedding budget worksheet, with typical Maine prices.";
  var canonical = document.querySelector('link[rel="canonical"]');
  var pageUrl = canonical ? canonical.href : location.href.split("#")[0];
  document.querySelectorAll(".js-share").forEach(function (btn) {
    var label = btn.textContent;
    btn.addEventListener("click", function () {
      track("budget_share");
      if (navigator.share) {
        navigator
          .share({
            title: "The Real Wedding Budget",
            text: shareText,
            url: pageUrl,
          })
          .catch(function () {});
      } else if (navigator.clipboard) {
        navigator.clipboard.writeText(pageUrl).then(function () {
          btn.textContent = "Link copied";
          setTimeout(function () {
            btn.textContent = label;
          }, 2500);
        });
      } else {
        window.prompt("Copy this link:", pageUrl);
      }
    });
  });
})();
