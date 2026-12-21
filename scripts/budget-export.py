#!/usr/bin/env python3
"""Export the /budget/ page's numbers from The Real Wedding Budget sheet.

The page starts with everything: the sheet's own example (a one-day wedding
at another venue) with every usual line at a typical Maine price, grouped
into tiles a couple can tap to "care less" (the line's low end, the sheet's
column I) or skip. The sheet is the one source for that math. This script
reads the "Your budget" tab and works out every tile's typical and low price
at every guest count, so the page only has to look a number up.

How to refresh (when prices change in the sheet):
  1. Dump the tab with the Google Sheets API, formulas included:
       spreadsheets.get(ranges=["'Your budget'!A1:AK80"], includeGridData=true,
                        fields=sheets.data.rowData.values.userEnteredValue)
  2. python3 scripts/budget-export.py <dump.json>
  3. Spot-check against the sheet itself (on a copy, never the original):
     at 100 guests "everything" must match the sheet's example total on
     "Your budget" (B10), and a care-less pick must match column D.
  4. Commit src/_data/budget.json.

The script only knows the sheet's formulas as they are today. If a formula it
relies on changes (a new rule, a moved cell), it stops and names the cell, so
the page can never quietly drift from the sheet.
"""

import json
import re
import sys
from datetime import date
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "src" / "_data" / "budget.json"

FIRST_LINE, LAST_LINE = 15, 69
KIND_COLS = ["T", "U", "V", "W", "X", "Y", "Z"]
GUESTS_MIN = 2
GUESTS_MAX = {"other": 200, "farm": 150}  # the farm holds up to 150 guests
# The sheet's own guest notes (Your budget G9): 10 for just the two of you,
# 20 for an elopement, 50 for a micro wedding.
KIND_MAX_GUESTS = {1: 10, 2: 20, 4: 50}
# Where each kind starts on the page's slider. Below these, the fixed costs
# (venue, photographer, DJ, coordinator) make the total read like a mistake.
# Micro picks up where an elopement ends, one-day and weekend where micro
# ends, and bigger at 100 (the sheet's Kinds of weddings tab says 120 to 175).
KIND_MIN_GUESTS = {3: 20, 4: 20, 5: 50, 6: 50, 7: 100}
BAND = {"low": 0.8, "high": 1.2}

# The page's "everything": the sheet's own example, a one-day wedding at
# another venue, for 20 to 200 guests.
EV_KIND = 5
EV_GUESTS = (20, 200)
# Tiles on the page, each from the sheet's categories (column R, the same
# names as the Start here picks). Lines with no category, and the officiant,
# make the one fixed amount: tips, insurance, the license, the officiant.
TILES = [
    ("venue", "Venue", ["Venue"]),
    ("food", "Food", ["Food", "Dessert or cake"]),
    ("drinks", "Drinks", ["Drinks"]),
    ("rentals", "Tables and chairs", ["Rentals and linens"]),
    ("flowers", "Flowers", ["Flowers"]),
    ("photos", "Photos", ["Photography"]),
    ("music", "Music", ["Music"]),
    ("coordinator", "Coordinator", ["Planner or coordinator"]),
    ("ready", "Getting ready", ["Dress", "Suit or tux", "Hair and makeup"]),
    ("rings", "Rings", ["Wedding bands"]),
    ("invites", "Invitations", ["Invitations"]),
    ("welcome", "Welcome party", ["Welcome party"]),
]
FIXED_CATS = (None, "Officiant")


def col_letter(i):
    n, s = i + 1, ""
    while n:
        n, m = divmod(n - 1, 26)
        s = chr(65 + m) + s
    return s


def load_cells(path):
    data = json.loads(Path(path).read_text())
    data = data.get("content", data)
    grid = data["sheets"][0]["data"][0]
    cells = {}
    for ri, row in enumerate(grid.get("rowData", [])):
        for ci, c in enumerate(row.get("values", [])):
            uv = c.get("userEnteredValue")
            if uv:
                cells[f"{col_letter(ci)}{ri + 1}"] = list(uv.values())[0]
    return cells


def fail(msg):
    sys.exit(f"budget-export: STOPPED. {msg}\nThe page was not updated.")


# Every formula the page's math depends on, exactly as the sheet has it.
# {r} is the line's own row.
GENERIC = {
    "L": "=INDEX($T{r}:$Z{r},$AJ$4)",
    "M": "=TRUE",
    "P": '=IF(AE{r}="","",IF(AND($AJ$5=1,AA{r}<>""),0,IF(AND($AJ$5=1,AB{r}<>""),AB{r},'
    'IF(K{r}="guest",AE{r}*$AJ$1,IF(K{r}="base_guest",AG{r}+AE{r}*$AJ$1,AE{r})))))',
}
SPECIAL = {
    ("L", "venue_on"): "=IF($AJ$5=1,IF($AJ$4=3,0,1),INDEX($T{r}:$Z{r},$AJ$4))",
    ("L", "farm_always"): "=IF($AJ$5=1,1,INDEX($T{r}:$Z{r},$AJ$4))",
    ("L", "farm_over_120"): "=IF(AND($AJ$5=1,$AJ$1>120),1,INDEX($T{r}:$Z{r},$AJ$4))",
    ("L", "farm_over_100"): "=IF($AJ$5=1,IF($AJ$1>100,1,0),INDEX($T{r}:$Z{r},$AJ$4))",
    ("M", "byo"): '=OR($AJ$5=1,$C$29="Bring our own alcohol")',
    ("M", "venue_bar"): "=AND($AJ$5=0,$C$29=\"The venue's bar\")",
    ("P", "brunch"): '=IF(AE{r}="","",AE{r}*IF($AJ$5=1,MIN($AJ$1,50),$AJ$1))',
    ("K", "brunch"): '=IF(AND($AJ$5=1,$AJ$1>50),"flat","guest")',
    ("AE", "venue"): "=IF($AJ$4=4,3500,6500)",
    ("AB", "venue"): "=$AJ$8",
    ("AA", "tent"): '=IF($AJ$1>120,"","Not needed at South Road Farm")',
    ("AE", "farm_else"): r"=IF\(\$AJ\$5=1,(\d+),(\d+)\)",  # regex
}
# N, the low price, is P with the low rate (column I) in place of AE.
GENERIC_N = GENERIC["P"].replace("AE{r}", "I{r}")
LOW_VENUE = r"=IF\(\$AJ\$4=4,(\d+),(\d+)\)"  # regex
HELPERS = {
    "AJ6": 2,
    "AJ8": "=IF(OR(AJ4=1,AJ4=2,AJ4=4),4000,IF(AJ4=3,0,AJ7))",
    "AJ9": "=ROUND(0.8*AJ10,-2)",
    "AJ10": "=SUMIFS($P$15:$P$69,$L$15:$L$69,1,$M$15:$M$69,TRUE)",
    "AJ11": "=ROUND(1.2*AJ10,-2)",
}
WEEKEND_FEE = r"=IF\(TODAY\(\)<=DATE\((\d{4}),(\d{1,2}),(\d{1,2})\),(\d+),(\d+)\)"
PCT = re.compile(r"=AE\{r\}\*P(\d+)")


def build_lines(cells):
    for cell, expected in HELPERS.items():
        if cells.get(cell) != expected:
            fail(f"Your budget {cell} is now {cells.get(cell)!r}, expected {expected!r}.")
    m = re.fullmatch(WEEKEND_FEE, str(cells.get("AJ7", "")))
    if not m:
        fail(f"Your budget AJ7 (the farm's weekend price rule) changed: {cells.get('AJ7')!r}.")
    y, mo, d, before, after = (int(x) for x in m.groups())
    weekend_fee = {"through": date(y, mo, d).isoformat(), "price": before, "after": after}
    drinks = cells.get("C29")
    if drinks not in ("Bring our own alcohol", "The venue's bar"):
        fail(f"Your budget C29 (drinks) is {drinks!r}.")

    lines = []
    for r in range(FIRST_LINE, LAST_LINE + 1):
        label = cells.get(f"B{r}")
        p = cells.get(f"P{r}")
        if p is None:
            continue  # a section bar or one of the couple's own blank lines
        norm = {c: (str(cells[f"{c}{r}"]).replace(f"{r}", "{r}") if f"{c}{r}" in cells else None)
                for c in ["K", "L", "M", "N", "P", "AA", "AB", "AE"]}
        line = {"row": r, "label": label, "type": cells.get(f"K{r}"), "rules": set()}
        line["flags"] = [int(cells.get(f"{c}{r}", 0) or 0) for c in KIND_COLS]
        line["base"] = float(cells.get(f"AG{r}", 0) or 0)
        line["cat"] = cells.get(f"R{r}")

        # P: how the typical price is worked out
        pm = PCT.fullmatch(norm["P"])
        if norm["P"] == GENERIC["P"]:
            line["calc"] = "generic"
        elif pm:
            line["calc"], line["of_row"] = "pct", int(pm.group(1))
        elif norm["P"] == SPECIAL[("P", "brunch")]:
            line["calc"] = "brunch"
            if norm["K"] != SPECIAL[("K", "brunch")]:
                fail(f"Row {r} ({label}) column K changed: {cells.get(f'K{r}')!r}.")
        else:
            fail(f"Row {r} ({label}) column P has a formula the page doesn't know: {cells.get(f'P{r}')!r}.")

        # L: when the line is on
        for key in ("venue_on", "farm_always", "farm_over_120", "farm_over_100"):
            if norm["L"] == SPECIAL[("L", key)]:
                line["rules"].add(key)
                break
        else:
            if norm["L"] != GENERIC["L"]:
                fail(f"Row {r} ({label}) column L changed: {cells.get(f'L{r}')!r}.")

        # M: drinks lines
        if norm["M"] == SPECIAL[("M", "byo")]:
            line["drinks"] = "byo"
        elif norm["M"] == SPECIAL[("M", "venue_bar")]:
            line["drinks"] = "venue_bar"
        elif norm["M"] != GENERIC["M"]:
            fail(f"Row {r} ({label}) column M changed: {cells.get(f'M{r}')!r}.")

        # AA: "included at the farm" label
        aa = cells.get(f"AA{r}")
        if aa is None:
            line["farm_zero"] = "never"
        elif isinstance(aa, str) and not aa.startswith("="):
            line["farm_zero"] = "always"
        elif norm["AA"] == SPECIAL[("AA", "tent")]:
            line["farm_zero"] = "up_to_120"
        else:
            fail(f"Row {r} ({label}) column AA changed: {aa!r}.")

        # AB: farm price override
        ab = cells.get(f"AB{r}")
        if ab is None:
            line["farm_price"] = None
        elif norm["AB"] == SPECIAL[("AB", "venue")]:
            line["farm_price"] = "venue_fee"
        elif isinstance(ab, (int, float)):
            line["farm_price"] = float(ab)
        else:
            fail(f"Row {r} ({label}) column AB changed: {ab!r}.")

        # AE: the typical rate
        ae = cells.get(f"AE{r}")
        if ae is None or isinstance(ae, (int, float)):
            line["rate"] = None if ae is None else float(ae)
        elif norm["AE"] == SPECIAL[("AE", "venue")]:
            line["rate"] = "venue"
        else:
            fe = re.fullmatch(SPECIAL[("AE", "farm_else")], ae)
            if not fe:
                fail(f"Row {r} ({label}) column AE changed: {ae!r}.")
            line["rate"] = {"farm": float(fe.group(1)), "other": float(fe.group(2))}

        # I: the low rate, and N: the low price built from it
        lo = cells.get(f"I{r}")
        if lo is None or isinstance(lo, (int, float)):
            line["low"] = None if lo is None else float(lo)
        else:
            lm = re.fullmatch(LOW_VENUE, str(lo))
            if not lm:
                fail(f"Row {r} ({label}) column I changed: {lo!r}.")
            line["low"] = {"micro": float(lm.group(1)), "other": float(lm.group(2))}
        if line["calc"] == "pct":
            line["n_ok"] = norm["N"] == f"=I{{r}}*N{line['of_row']}"
        else:
            line["n_ok"] = norm["N"] == GENERIC_N
        lines.append(line)
    return lines, weekend_fee, drinks


def typical(lines, kind, farm, g, drinks):
    """The sheet's AJ10 for one couple. At the farm, the venue fee counts as 0
    here: the page adds it, so the April 30 price change needs no re-export."""
    by_row, total = {}, 0.0
    for ln in lines:
        rate = ln["rate"]
        if rate == "venue":
            rate = 3500 if kind == 4 else 6500
        elif isinstance(rate, dict):
            rate = rate["farm"] if farm else rate["other"]

        # P
        if ln["calc"] == "pct":
            base = by_row.get(ln["of_row"])
            p = None if rate is None or base is None else rate * base
        elif ln["calc"] == "brunch":
            p = None if rate is None else rate * (min(g, 50) if farm else g)
        elif rate is None:
            p = None
        else:
            zero = ln["farm_zero"] == "always" or (ln["farm_zero"] == "up_to_120" and g <= 120)
            if farm and zero:
                p = 0.0
            elif farm and ln["farm_price"] is not None:
                p = 0.0 if ln["farm_price"] == "venue_fee" else ln["farm_price"]
            elif ln["type"] == "guest":
                p = rate * g
            elif ln["type"] == "base_guest":
                p = ln["base"] + rate * g
            else:
                p = rate
        by_row[ln["row"]] = p

        # L
        on = ln["flags"][kind - 1]
        rules = ln["rules"]
        if farm and "venue_on" in rules:
            on = 0 if kind == 3 else 1
        elif farm and "farm_always" in rules:
            on = 1
        elif "farm_over_120" in rules and farm and g > 120:
            on = 1
        elif farm and "farm_over_100" in rules:
            on = 1 if g > 100 else 0

        # M
        m = True
        if ln.get("drinks") == "byo":
            m = farm or drinks == "Bring our own alcohol"
        elif ln.get("drinks") == "venue_bar":
            m = (not farm) and drinks == "The venue's bar"

        if on == 1 and m and isinstance(p, (int, float)):
            total += p
    return round(total, 2)


def round10(x):
    """The sheet's ROUND(x, -1) on "Your estimate": half away from zero."""
    return int(x / 10 + 0.5) * 10


def everything(lines, g, drinks):
    """Every line on for the sheet's example at g guests, as
    (line, typical, low), each rounded the way column D rounds it."""
    P, N, out = {}, {}, []
    for ln in lines:
        rate, low = ln["rate"], ln["low"]
        if rate == "venue":
            rate = 3500 if EV_KIND == 4 else 6500
        elif isinstance(rate, dict):
            rate = rate["other"]
        if isinstance(low, dict):
            low = low["micro"] if EV_KIND == 4 else low["other"]

        def price(x, of):
            if x is None:
                return None
            if ln["calc"] == "pct":
                b = of.get(ln["of_row"])
                return None if b is None else x * b
            if ln["calc"] == "brunch" or ln["type"] == "guest":
                return x * g
            if ln["type"] == "base_guest":
                return ln["base"] + x * g
            return x

        p = price(rate, P)
        n = price(low, N)
        P[ln["row"]] = p
        N[ln["row"]] = p if n is None else n

        on = ln["flags"][EV_KIND - 1] == 1
        m = True
        if ln.get("drinks") == "byo":
            m = drinks == "Bring our own alcohol"
        elif ln.get("drinks") == "venue_bar":
            m = drinks == "The venue's bar"
        if on and m and isinstance(p, (int, float)):
            if not ln["n_ok"]:
                fail(f"Row {ln['row']} ({ln['label']}) column N has a formula the page doesn't know.")
            out.append((ln, round10(p), round10(N[ln["row"]])))
    return out


def everything_tiles(lines, drinks):
    gs = list(range(EV_GUESTS[0], EV_GUESTS[1] + 1))
    per_g = [everything(lines, g, drinks) for g in gs]
    where = {cat: tid for tid, _, cats in TILES for cat in cats}
    for ln, _, _ in per_g[0]:
        if ln["cat"] not in where and ln["cat"] not in FIXED_CATS:
            fail(f"Row {ln['row']} ({ln['label']}) has category {ln['cat']!r}, which no tile on the page shows.")

    def series(pick, which):
        vals = [sum(x[which] for x in rows if pick(x[0]["cat"])) for rows in per_g]
        return vals[0] if len(set(vals)) == 1 else vals

    def money(v):
        return f"${v:,}"

    start = 100 - EV_GUESTS[0]
    tiles = []
    for tid, label, cats in TILES:
        typ = series(lambda c, cats=cats: c in cats, 1)
        low = series(lambda c, cats=cats: c in cats, 2)
        at = typ if isinstance(typ, int) else typ[start]
        tiles.append({"id": tid, "label": label, "typical": typ, "low": low, "start": money(at)})
    fixed = series(lambda c: c in FIXED_CATS, 1)
    fixed_at = fixed if isinstance(fixed, int) else fixed[start]
    total = sum(t["typical"] if isinstance(t["typical"], int) else t["typical"][start] for t in tiles) + fixed_at
    return {
        "guests": {"min": EV_GUESTS[0], "max": EV_GUESTS[1], "default": 100},
        "tiles": tiles,
        "fixed": {"typical": fixed, "start": money(fixed_at)},
        "start": money(total),
        "startTotal": total,
    }


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    cells = load_cells(sys.argv[1])
    lines, weekend_fee, drinks = build_lines(cells)

    kinds = [cells.get(f"{c}13") for c in KIND_COLS]
    if not all(kinds):
        fail("The kind names in Your budget T13:Z13 are missing.")

    table = {"other": {}, "farm": {}}
    for venue, farm in (("other", False), ("farm", True)):
        for k in range(1, 8):
            table[venue][str(k)] = [
                typical(lines, k, farm, g, drinks) for g in range(GUESTS_MIN, GUESTS_MAX[venue] + 1)
            ]

    ev = everything_tiles(lines, drinks)
    out = {
        "_about": "Made by scripts/budget-export.py from the Your budget tab of The Real Wedding Budget sheet. "
        "Do not edit by hand. everything.tiles[].typical and .low are the sheet's Your estimate (column D) "
        "for its own example, a one-day wedding at another venue, at typical prices and with the tile's "
        "categories picked as 'What we care less about'. A single number means it doesn't change with guests; "
        "a list is [guests - everything.guests.min].",
        "exported": date.today().isoformat(),
        "drinks": drinks,
        "everything": ev,
    }
    OUT.write_text(json.dumps(out, separators=(",", ":")) + "\n")
    print(f"Wrote {OUT} ({OUT.stat().st_size:,} bytes), {len(lines)} priced lines, drinks: {drinks}.")
    sheet = typical(lines, EV_KIND, False, 100, drinks)
    print(f"  Everything at 100 guests: {ev['start']} (the sheet's example total: ${sheet:,.0f}).")
    if abs(ev["startTotal"] - sheet) > 10 * len(lines):
        fail(f"Everything at 100 guests is {ev['start']}, but the sheet's example is ${sheet:,.0f}.")
    i = 100 - EV_GUESTS[0]
    for t in ev["tiles"]:
        typ = t["typical"] if isinstance(t["typical"], int) else t["typical"][i]
        low = t["low"] if isinstance(t["low"], int) else t["low"][i]
        print(f"    {t['label']}: {typ:,} typical, {low:,} if you care less")
    print(f"    Easy to forget: {ev['fixed']['start']}")

if __name__ == "__main__":
    main()
