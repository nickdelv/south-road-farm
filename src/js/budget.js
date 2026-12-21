// /budget/ gut check. The numbers come from src/_data/budget.json, made from
// the worksheet by scripts/budget-export.py. This file only looks them up and
// rounds them the way the worksheet's Start here tab does.
(function () {
  var dataEl = document.getElementById("budget-data");
  var form = document.getElementById("gut-check");
  if (!dataEl || !form) return;
  var D = JSON.parse(dataEl.textContent);

  var kindSel = document.getElementById("gc-kind");
  var guests = document.getElementById("gc-guests");
  var guestsOut = document.getElementById("gc-guests-out");
  var setupEl = document.getElementById("gc-setup");
  var rangeEl = document.getElementById("gc-range");
  var extraEl = document.getElementById("gc-extra");
  var farmEl = document.getElementById("gc-farm");
  var wanted = +guests.value; // the guest count they picked

  var BACKYARD = "Backyard or family land";
  var KIND_NOTES = {
    "Just the two of you":
      "Just the two of you usually means 10 guests or fewer.",
    "An elopement": "Most elopements have 20 guests or fewer.",
    "A micro wedding": "Micro weddings are 50 guests or fewer.",
  };
  // At a kind's smallest count: the kind that fits a smaller wedding better
  var KIND_MIN_NOTES = {
    "Backyard or family land":
      "Fewer than 20 guests? An elopement fits better.",
    "A micro wedding": "Fewer than 20 guests? An elopement fits better.",
    "A one-day wedding": "Fewer than 50 guests? A micro wedding fits better.",
    "A full weekend wedding":
      "Fewer than 50 guests? A micro wedding fits better.",
    "Bigger and more designed":
      "Fewer than 100 guests? A one-day or weekend wedding fits better.",
  };

  function money(n) {
    return "$" + Math.round(n).toLocaleString("en-US");
  }
  // Sheets ROUND(x, -places): half away from zero (x is never negative here)
  function round(x, places) {
    var f = Math.pow(10, places);
    return Math.round(x / f) * f;
  }
  function todayIso() {
    var d = new Date();
    var p = function (n) {
      return (n < 10 ? "0" : "") + n;
    };
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
  }
  function longDate(iso) {
    return new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", {
      month: "long",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    });
  }

  function kindName(id) {
    return D.kinds[id - 1].name;
  }
  function minGuests(kindId) {
    return Math.max(D.guests.min, D.kinds[kindId - 1].minGuests || 0);
  }
  function maxGuests(kindId) {
    var k = D.kinds[kindId - 1].maxGuests;
    return k ? Math.min(D.guests.max, k) : D.guests.max;
  }

  // The South Road Farm note: a micro wedding and the weekend kinds only
  function farmNote(kindId, g) {
    var F = D.farm;
    var type = F.byKind[String(kindId)];
    if (!type) return "";
    if (type === "micro") {
      return (
        "At South Road Farm: a midweek micro wedding, up to 50 guests, is " +
        money(F.microPrice) +
        " for the venue, tax included. The farm noon to 9 pm, the farmhouse noon to noon."
      );
    }
    var w = F.weekend;
    var price =
      todayIso() <= w.through
        ? money(w.price) +
          " if you book by " +
          longDate(w.through) +
          ", then " +
          money(w.after)
        : money(w.after);
    var note =
      "At South Road Farm, the venue is the whole weekend, Friday noon to Sunday noon, with the farmhouse: " +
      price +
      ", tax included.";
    if (g > F.maxGuests) {
      note += " South Road Farm holds up to " + F.maxGuests + " guests.";
    } else if (g > F.seatedDinner) {
      note +=
        " At the farm, dinner for more than " +
        F.seatedDinner +
        " goes in a tent.";
    }
    return note;
  }

  function render() {
    var k = +kindSel.value;
    var name = kindName(k);

    // Each kind has its own guest range. Switching to a kind moves the count
    // into its range; switching back restores the number they picked.
    var min = minGuests(k);
    var max = maxGuests(k);
    var g = Math.max(min, Math.min(wanted, max));
    guests.min = min;
    guests.max = max;
    guests.value = g;
    guestsOut.textContent = g;
    guests.style.setProperty("--fill", ((g - min) / (max - min)) * 100 + "%");

    var typical = D.typical[String(k)][g - D.guests.min];

    var places = typical < 10000 ? 2 : 3;
    var lo = round(round(D.band.low * typical, 2), places);
    var hi = round(round(D.band.high * typical, 2), places);

    setupEl.textContent = name + " · " + g + " guests";
    rangeEl.textContent = money(lo) + " to " + money(hi);

    var notes = [];
    if (KIND_NOTES[name] && g === max) notes.push(KIND_NOTES[name]);
    if (KIND_MIN_NOTES[name] && g === min) notes.push(KIND_MIN_NOTES[name]);
    if (name === BACKYARD) {
      notes.push(
        "That's with a hired caterer and rentals. Doing the food and decor yourselves brings it down."
      );
    }
    extraEl.textContent = notes.join(" ");
    extraEl.hidden = notes.length === 0;

    var farm = farmNote(k, g);
    farmEl.textContent = farm;
    farmEl.hidden = !farm;
  }

  form.addEventListener("change", render);
  guests.addEventListener("input", function () {
    wanted = +guests.value;
    render();
  });
  form.querySelectorAll(".gc-step").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var next = +guests.value + +btn.getAttribute("data-step");
      wanted = Math.max(+guests.min, Math.min(+guests.max, next));
      render();
    });
  });
  render();

  function track(name) {
    if (typeof gtag === "function") {
      gtag("event", name, {
        wedding_kind: kindName(+kindSel.value),
        guests: +guests.value,
      });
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
