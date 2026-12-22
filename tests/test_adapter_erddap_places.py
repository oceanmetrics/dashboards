# the erddap-places adapter: daily stats -> day, month and year rows. one test per rule, exact expected rows.
import datetime as dt
import json
import os
from pathlib import Path

import pytest
import requests

from om_extract.places import canonical_place_id

from erddap_tree import categorical_table, continuous_table, daterange, entry, make_tree
from om_indicators import contract as c, manifest
from om_indicators.outlines import OUTLINE_NOTES
from om_indicators.adapters import erddap_places as ep

D = dt.date
DAYS_2020 = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]


def daily_series(nulls=()):
  """2019-12-15 .. 2021-01-10, value = month + day/100 (closed form), None on `nulls`."""
  return [(d, None if d in nulls else d.month + d.day / 100) for d in daterange(D(2019, 12, 15), D(2021, 1, 10))]


# the day rows of daily_series(): its last 365 days, 2020-01-12 .. 2021-01-10; with 12 months and a year, 378 rows
DAY_ROWS = 365
DAILY_ROWS = DAY_ROWS + 13


def month_value(m):
  """the closed-form mean of month + day/100 over the days 1..D of 2020 month m."""
  return m + (DAYS_2020[m - 1] + 1) / 200


# native step ----
@pytest.mark.parametrize("dates, step", [
  (daterange(D(2020, 1, 1), D(2020, 3, 1)), 1.0),
  (daterange(D(2020, 1, 1), D(2020, 12, 31), 8), 8.0),
  ([D(2020, m, 15) for m in range(1, 13)], 31.0),
  ([D(2020, 1, 1)], 1.0),
  ([D(2020, 1, 2), D(2020, 1, 2), D(2020, 1, 3)], 1.0),
])
def test_native_step_is_the_median_gap_of_distinct_dates(dates, step):
  assert ep.native_step(dates) == step


def test_monthly_or_coarser_starts_at_28_days():
  assert [ep.is_monthly_or_coarser(s) for s in (1, 8, 27.5, 28, 30, 31)] == [False, False, False, True, True, True]


def test_month_end():
  assert [ep.month_end(D(y, m, 1)) for y, m in ((2020, 2), (2021, 2), (2020, 12), (2020, 4))] == [
    D(2020, 2, 29), D(2021, 2, 28), D(2020, 12, 31), D(2020, 4, 30)]


# month completeness ----
@pytest.mark.parametrize("first, last, step, complete", [
  (D(2019, 12, 15), D(2021, 1, 10), 1.0, [False, True, False]),     # Dec 2019 partial first, Jan 2021 running
  (D(2019, 12, 1), D(2021, 1, 31), 1.0, [True, True, True]),         # whole months at both ends
  (D(2019, 12, 8), D(2021, 1, 24), 8.0, [True, True, True]),         # within (step - 1) days of both ends
  (D(2019, 12, 9), D(2021, 1, 23), 8.0, [False, True, False]),       # one day too late / too early
  (D(2019, 12, 15), D(2021, 1, 10), 30.0, [True, True, True]),       # monthly or coarser: every month
])
def test_month_is_complete(first, last, step, complete):
  months = (D(2019, 12, 1), D(2020, 6, 1), D(2021, 1, 1))
  assert [ep.month_is_complete(m, first, last, step) for m in months] == complete


# continuous month and year rows ----
def test_daily_record_gives_exactly_the_complete_2020_months_and_one_year():
  nulls = {D(2020, 3, 10), D(2020, 3, 11)}
  months = ep.month_rows(daily_series(nulls))
  assert [m["time"] for m in months] == [D(2020, m, 1) for m in range(1, 13)]   # 2019-12 and 2021-01 are dropped
  expected = [month_value(m) for m in range(1, 13)]
  expected[2] = 3 + (496 - 10 - 11) / 29 / 100                                  # March without its 10th and 11th
  assert [m["value"] for m in months] == pytest.approx(expected, abs=1e-12)
  assert [m["n"] for m in months] == [31, 29, 29, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  years = ep.year_rows(months)
  assert years == [{"time": D(2020, 1, 1), "value": pytest.approx(sum(expected) / 12, abs=1e-12), "n": 364.0, "sd": None}]


def test_eight_day_record():
  dates = daterange(D(2020, 1, 1), D(2021, 1, 3), 8)                   # 47 steps, 8 days apart
  months = ep.month_rows([(d, float(i)) for i, d in enumerate(dates)])
  # Jan 2020 starts within 7 days of the first date, Dec 2020 ends within 7 days of the last; Jan 2021 does not
  assert [m["time"] for m in months] == [D(2020, m, 1) for m in range(1, 13)]
  by_month = {m: [i for i, d in enumerate(dates) if d.year == 2020 and d.month == m] for m in range(1, 13)}
  assert [m["value"] for m in months] == [sum(v) / len(v) for v in by_month.values()]
  assert [m["n"] for m in months] == [float(len(v)) for v in by_month.values()]
  assert len(ep.year_rows(months)) == 1


def test_eight_day_record_starting_late_in_january_drops_january():
  series = [(d, 1.0) for d in daterange(D(2020, 1, 9), D(2020, 3, 31), 8)]
  # first date Jan 9 > Jan 1 + 7 drops January; the last date Mar 29 >= Mar 31 - 7 keeps March
  assert [m["time"] for m in ep.month_rows(series)] == [D(2020, 2, 1), D(2020, 3, 1)]
  series = [(d, 1.0) for d in daterange(D(2020, 1, 8), D(2020, 3, 31), 8)]
  assert D(2020, 1, 1) in [m["time"] for m in ep.month_rows(series)]


def test_monthly_record_keeps_every_month_and_a_year_needs_twelve():
  dates = [D(y, m, 15) for y in (2019, 2020, 2021) for m in range(1, 13) if (y, m) >= (2019, 6) and (y, m) <= (2021, 2)]
  series = [(d, float(i)) for i, d in enumerate(dates)]
  months = ep.month_rows(series)
  assert [m["time"] for m in months] == [D(d.year, d.month, 1) for d in dates]    # all 21, first and last included
  assert all(m["n"] == 1.0 for m in months)
  assert [y["time"] for y in ep.year_rows(months)] == [D(2020, 1, 1)]             # 2019 has 7 months, 2021 has 2
  without_may = [(d, v) for d, v in series if d != D(2020, 5, 15)]
  assert ep.year_rows(ep.month_rows(without_may)) == []                           # 11 months: no year row


def test_year_is_the_mean_of_monthly_means_not_of_days():
  # January has 31 days at 10, February 29 days at 20: months weigh the same in the year
  months = [{"time": D(2020, m, 1), "value": 10.0 if m == 1 else 20.0, "n": 31.0 if m == 1 else 29.0} for m in range(1, 13)]
  assert ep.year_rows(months) == [{"time": D(2020, 1, 1), "value": pytest.approx((10 + 11 * 20) / 12), "n": 31 + 11 * 29, "sd": None}]


def test_month_with_only_null_values_gets_no_row():
  series = [(d, None if d.month == 2 else 1.5) for d in daterange(D(2020, 1, 1), D(2020, 3, 31))]
  months = ep.month_rows(series)
  assert [m["time"] for m in months] == [D(2020, 1, 1), D(2020, 3, 1)]
  assert ep.year_rows(months) == []


def test_nan_counts_as_null():
  series = [(d, float("nan") if d.day == 1 else 2.0) for d in daterange(D(2020, 1, 1), D(2020, 1, 31))]
  assert ep.month_rows(series) == [{"time": D(2020, 1, 1), "value": 2.0, "n": 30.0, "sd": None}]


# day rows: a daily record's last DAY_WINDOW days, as they are ----
def test_day_rows_are_the_last_365_days_of_a_daily_record_as_they_are():
  days = ep.day_rows(daily_series())
  assert ep.DAY_WINDOW == 365 and len(days) == 365
  assert days[0] == {"time": D(2020, 1, 12), "value": pytest.approx(1.12), "n": 1.0, "sd": None}
  assert days[-1] == {"time": D(2021, 1, 10), "value": pytest.approx(1.10), "n": 1.0, "sd": None}
  assert [d["time"] for d in days] == daterange(D(2020, 1, 12), D(2021, 1, 10))


def test_day_rows_skip_a_null_day_and_the_window_still_ends_on_the_records_last_date():
  days = ep.day_rows(daily_series(nulls={D(2021, 1, 10), D(2020, 6, 1)}), window=10)
  assert [d["time"] for d in days] == daterange(D(2021, 1, 1), D(2021, 1, 9))
  assert D(2020, 6, 1) not in [d["time"] for d in ep.day_rows(daily_series(nulls={D(2020, 6, 1)}))]


def test_day_rows_keep_each_days_cell_sd_and_drop_a_negative_one():
  series = [(D(2020, 1, 1), 1.0, 0.25), (D(2020, 1, 2), 2.0, -1.0), (D(2020, 1, 3), 3.0, None)]
  assert [d["sd"] for d in ep.day_rows(series)] == [0.25, None, None]


def test_an_eight_day_or_monthly_record_has_no_day_rows():
  assert ep.day_rows([(d, 1.0) for d in daterange(D(2020, 1, 1), D(2020, 12, 31), 8)]) == []
  assert ep.day_rows([(D(2020, m, 15), 1.0) for m in range(1, 13)]) == []
  assert ep.day_window([]) is None and ep.day_window([D(2020, 1, 1)]) == (D(2019, 1, 2), D(2020, 1, 1))


def test_class_day_rows_are_each_days_shares_as_they_are_without_a_zero_share():
  rows = [(D(2020, 1, 1), "0", 0.5), (D(2020, 1, 1), "1", 0.5), (D(2020, 1, 2), "0", 1.0), (D(2020, 1, 2), "1", 0.0),
          (D(2020, 1, 3), "1", None)]
  assert ep.class_day_rows(rows) == [{"time": D(2020, 1, 1), "class": "0", "value": 0.5, "n": 1.0},
                                     {"time": D(2020, 1, 1), "class": "1", "value": 0.5, "n": 1.0},
                                     {"time": D(2020, 1, 2), "class": "0", "value": 1.0, "n": 1.0}]
  assert ep.class_day_rows(rows, window=2) == [r for r in ep.class_day_rows(rows) if r["time"] >= D(2020, 1, 2)]
  assert ep.class_day_rows([(d, "0", 1.0) for d in daterange(D(2020, 1, 1), D(2020, 3, 1), 8)]) == []


def test_regression_a_daily_metric_is_one_day_behind_its_source_not_a_month(tmp_path):
  # the source's last day is 2026-12-18: the month rows stop at November (December is running), the day rows do not
  series = [(d, 20.0 + d.day / 100) for d in daterange(D(2025, 1, 1), D(2026, 12, 18))]
  base = make_tree(tmp_path / "pub", [entry("dhw_5km", "CRW_SST", "ONMS:CINMS", continuous_table(series))])
  ep.run(tmp_path / "cat", base=base, cache=tmp_path / "cache")
  t, prov = c.read_values(c.values_path(tmp_path / "cat", "erddap:dhw_5km:CRW_SST:mean", "noaa_sanctuaries"))
  last = {g: max(r["time"] for r in t.to_pylist() if r["time_grain"] == g) for g in ("day", "month", "year")}
  assert last == {"day": D(2026, 12, 18), "month": D(2026, 11, 1), "year": D(2025, 1, 1)}
  assert f"the last {ep.DAY_WINDOW} days" in prov["method"]


def test_continuous_rows_are_contract_rows():
  rows = ep.continuous_rows("ONMS:T", "erddap:dhw_5km:CRW_SST:mean", "Celsius", daily_series())
  assert len(rows) == DAILY_ROWS and c.validate_rows(rows) == []
  assert [r["time_grain"] for r in rows] == ["day"] * DAY_ROWS + ["month"] * 12 + ["year"]
  assert rows[DAY_ROWS - 1] == {"place_id": "ONMS:T", "coll": "noaa_sanctuaries", "indicator": "erddap:dhw_5km:CRW_SST:mean",
                                "time_grain": "day", "time": D(2021, 1, 10), "class": None, "value": pytest.approx(1.1),
                                "n": 1.0, "sd": None, "unit": "Celsius"}
  rows = rows[DAY_ROWS:]
  assert rows[0] == {"place_id": "ONMS:T", "coll": "noaa_sanctuaries", "indicator": "erddap:dhw_5km:CRW_SST:mean",
                     "time_grain": "month", "time": D(2020, 1, 1), "class": None,
                     "value": pytest.approx(month_value(1)), "n": 31.0, "sd": None, "unit": "Celsius"}
  assert rows[-1]["time_grain"] == "year" and rows[-1]["time"] == D(2020, 1, 1) and rows[-1]["n"] == 366.0


# categorical shares ----
def two_class_year():
  """2020 daily: on Jan 1-10 classes 0 and 1 share the place 50/50; on every other day class 0 has all of it. class 2 never
  appears."""
  rows = []
  for d in daterange(D(2020, 1, 1), D(2020, 12, 31)):
    if d.month == 1 and d.day <= 10:
      rows += [(d, "0", 0.5), (d, "1", 0.5)]
    else:
      rows += [(d, "0", 1.0)]
  return rows


def test_class_month_shares_count_an_absent_class_as_zero_and_omit_zero_shares():
  months = ep.class_month_rows(two_class_year())
  assert [(m["time"], m["class"]) for m in months] == [(D(2020, 1, 1), "0"), (D(2020, 1, 1), "1")] + [
    (D(2020, m, 1), "0") for m in range(2, 13)]
  jan = {m["class"]: m for m in months if m["time"] == D(2020, 1, 1)}
  assert jan["1"]["value"] == pytest.approx(5 / 31) and jan["0"]["value"] == pytest.approx(26 / 31)
  assert jan["1"]["n"] == 31.0
  assert {m["value"] for m in months if m["time"] != D(2020, 1, 1)} == {1.0}


def test_class_year_is_the_mean_of_12_monthly_shares_and_shares_sum_to_one():
  months = ep.class_month_rows(two_class_year())
  years = ep.class_year_rows(months)
  assert [(y["time"], y["class"]) for y in years] == [(D(2020, 1, 1), "0"), (D(2020, 1, 1), "1")]
  y = {r["class"]: r for r in years}
  assert y["1"]["value"] == pytest.approx(5 / 31 / 12) and y["0"]["value"] == pytest.approx((26 / 31 + 11) / 12)
  assert y["0"]["n"] == 366.0
  for period in (D(2020, m, 1) for m in range(1, 13)):
    assert sum(m["value"] for m in months if m["time"] == period) == pytest.approx(1.0)
  assert sum(r["value"] for r in years) == pytest.approx(1.0)


def test_class_months_follow_the_completeness_rule():
  rows = [(d, "0", 1.0) for d in daterange(D(2019, 12, 15), D(2021, 1, 10))]
  assert [m["time"] for m in ep.class_month_rows(rows)] == [D(2020, m, 1) for m in range(1, 13)]


def test_categorical_rows_are_contract_rows():
  rows = ep.categorical_rows("ONMS:T", "erddap:dhw_5km:CRW_BAA:share", two_class_year())
  assert c.validate_rows(rows) == []
  assert {r["unit"] for r in rows} == {"1"} and {r["class"] for r in rows} == {"0", "1"}
  # 2020 is 366 days: the window is Jan 2 .. Dec 31, of which Jan 2-10 have two classes
  assert len(rows) == (365 + 9) + 13 + 2


# parquet tables ----
def test_table_rows_read_the_published_columns():
  rows = ep.table_rows(continuous_table(daily_series()), "ONMS:T", "erddap:dhw_5km:CRW_SST:mean", "Celsius", False)
  assert len(rows) == DAILY_ROWS
  cat = ep.table_rows(categorical_table([(d, int(k), s) for d, k, s in two_class_year()]), "ONMS:T",
                      "erddap:dhw_5km:CRW_BAA:share", "1", True)
  assert {r["class"] for r in cat} == {"0", "1"}


def test_an_empty_file_yields_no_rows():
  assert ep.table_rows(continuous_table([]), "ONMS:MNMS", "erddap:dhw_5km:CRW_SST:mean", "Celsius", False) == []
  assert ep.table_rows(categorical_table([]), "ONMS:MNMS", "erddap:dhw_5km:CRW_BAA:share", "1", True) == []


# run(): a local copy of the published layout ----
def sst(place, offset=0.0):
  return entry("dhw_5km", "CRW_SST", place, continuous_table([(d, v + offset) for d, v in daily_series()]))


def test_run_writes_valid_files_whose_provenance_lists_the_items_read(tmp_path):
  base = make_tree(tmp_path / "pub", [sst("ONMS:CINMS"), sst("ONMS:FKNMS", 10.0)])
  summary = ep.run(tmp_path / "cat", base=base, cache=tmp_path / "cache")
  ind = "erddap:dhw_5km:CRW_SST:mean"
  path = c.values_path(tmp_path / "cat", ind, "noaa_sanctuaries")
  assert c.validate_file(path) == [] and c.validate_tree(tmp_path / "cat") == {}
  table, prov = c.read_values(path)
  assert table.num_rows == 2 * DAILY_ROWS
  assert summary["files"] == [{"indicator": ind, "coll": "noaa_sanctuaries", "path": str(path), "rows": 2 * DAILY_ROWS, "places": 2}]
  assert summary["empty"] == [] and summary["partial"] == [] and summary["places"] == ["ONMS:CINMS", "ONMS:FKNMS"]
  years = [r for r in table.to_pylist() if r["time_grain"] == "year"]
  assert [(r["place_id"], r["time"], r["unit"], r["n"]) for r in years] == [
    ("ONMS:CINMS", D(2020, 1, 1), "Celsius", 366.0), ("ONMS:FKNMS", D(2020, 1, 1), "Celsius", 366.0)]
  assert years[1]["value"] == pytest.approx(years[0]["value"] + 10.0)
  stats = tmp_path / "pub" / "gazetteer" / "stats"
  assert [s["href"] for s in prov["sources"]] == [str(stats / "items" / "dhw_5km_CRW_SST_ONMS-CINMS.json"),
                                                  str(stats / "items" / "dhw_5km_CRW_SST_ONMS-FKNMS.json")]
  assert all(s["checksum"].startswith("1220") and s["updated"] == "2026-10-19T12:27:05Z" for s in prov["sources"])
  assert prov["producer"] == ep.PRODUCER and prov["license"] == "CC-BY-4.0"
  assert prov["source_version"] == "gazetteer/stats updated 2026-10-19T20:59:51Z"
  assert prov["code"]["adapter"] == "om_indicators.adapters.erddap_places" and prov["code"]["name"] == "om-indicators"


def test_run_writes_categorical_shares_with_class(tmp_path):
  tab = categorical_table([(d, int(k), s) for d, k, s in two_class_year()])
  base = make_tree(tmp_path / "pub", [entry("dhw_5km", "CRW_BAA", "ONMS:CINMS", tab, categorical=True, unit="1")])
  summary = ep.run(tmp_path / "cat", base=base, cache=tmp_path / "cache")
  path = c.values_path(tmp_path / "cat", "erddap:dhw_5km:CRW_BAA:share", "noaa_sanctuaries")
  assert c.validate_file(path) == []
  table, _ = c.read_values(path)
  assert table.num_rows == (365 + 9) + 15 and set(table.column("unit").to_pylist()) == {"1"}
  assert summary["unknown_classes"] == []


def test_run_lists_empty_files_and_does_not_fail_on_them(tmp_path):
  base = make_tree(tmp_path / "pub", [sst("ONMS:CINMS"), entry("dhw_5km", "CRW_SST", "ONMS:MNMS", continuous_table([]))])
  summary = ep.run(tmp_path / "cat", base=base, cache=tmp_path / "cache")
  assert summary["empty"] == ["dhw_5km/CRW_SST/ONMS:MNMS"]
  assert summary["files"][0]["places"] == 1
  _, prov = c.read_values(c.values_path(tmp_path / "cat", "erddap:dhw_5km:CRW_SST:mean", "noaa_sanctuaries"))
  assert len(prov["sources"]) == 2     # the empty file was read too


# sd: the cell SD, carried only where a month is one time step ----
def monthly_series(sd=True):
  """one value per month of 2020 on the 15th (a monthly dataset, native step 31 days): value = month, cell SD = month / 10."""
  ds = [D(2020, m, 15) for m in range(1, 13)]
  return [(d, float(d.month)) for d in ds], ({d: d.month / 10 for d in ds} if sd else None)


def test_month_rows_of_a_monthly_dataset_carry_the_cell_sd_one_to_one():
  series, sd = monthly_series()
  rows = ep.month_rows([(d, v, sd[d]) for d, v in series])
  assert [(r["time"].month, r["n"], r["sd"]) for r in rows] == [(m, 1.0, pytest.approx(m / 10)) for m in range(1, 13)]


def test_month_rows_of_several_steps_have_no_sd():
  # an SD of daily means is not the SD across cells
  rows = ep.month_rows([(d, v, 0.5) for d, v in daily_series()])
  assert {r["sd"] for r in rows} == {None} and len(rows) == 12


def test_year_rows_have_no_sd():
  series, sd = monthly_series()
  months = ep.month_rows([(d, v, sd[d]) for d, v in series])
  assert [y["sd"] for y in ep.year_rows(months)] == [None]


def test_a_month_with_one_valid_step_among_null_steps_keeps_that_steps_sd():
  # n counts the non-null steps, so one step left is still one to one with its stats row
  series = [(D(2020, 1, d), 4.0 if d == 2 else None, 0.25 if d == 2 else 9.0) for d in range(1, 32)]
  assert [(r["n"], r["sd"]) for r in ep.month_rows(series)] == [(1.0, 0.25)]


def test_a_missing_or_negative_step_sd_is_null():
  for bad in (None, float("nan"), -1.0):
    assert [r["sd"] for r in ep.month_rows([(D(2020, 1, 15), 1.0, bad), (D(2020, 2, 15), 2.0, 0.5)])] == [None, 0.5]


def test_run_carries_the_stats_sd_of_a_monthly_dataset_and_writes_null_for_daily(tmp_path):
  series, sd = monthly_series()
  monthly = entry("monthly_ds", "chl", "ONMS:CINMS", continuous_table(series, sd), unit="mg m-3")
  daily = entry("dhw_5km", "CRW_SST", "ONMS:CINMS", continuous_table(daily_series(), {d: 0.5 for d, _ in daily_series()}))
  base = make_tree(tmp_path / "pub", [monthly, daily])
  ep.run(tmp_path / "cat", base=base, cache=tmp_path / "cache")
  assert c.validate_tree(tmp_path / "cat") == {}
  t, _ = c.read_values(c.values_path(tmp_path / "cat", "erddap:monthly_ds:chl:mean", "noaa_sanctuaries"))
  by_grain = {g: [r["sd"] for r in t.to_pylist() if r["time_grain"] == g] for g in ("month", "year")}
  assert by_grain["month"] == [pytest.approx(m / 10) for m in range(1, 13)] and by_grain["year"] == [None]
  t, _ = c.read_values(c.values_path(tmp_path / "cat", "erddap:dhw_5km:CRW_SST:mean", "noaa_sanctuaries"))
  # a day row is one time step: it keeps that day's cell SD; a month of days and a year have none
  by_grain = {g: {r["sd"] for r in t.to_pylist() if r["time_grain"] == g} for g in ("day", "month", "year")}
  assert by_grain == {"day": {0.5}, "month": {None}, "year": {None}}


def test_run_writes_null_sd_for_a_stats_file_without_the_column(tmp_path):
  series, _ = monthly_series(sd=False)
  base = make_tree(tmp_path / "pub", [entry("monthly_ds", "chl", "ONMS:CINMS", continuous_table(series), unit="mg m-3")])
  ep.run(tmp_path / "cat", base=base, cache=tmp_path / "cache")
  t, _ = c.read_values(c.values_path(tmp_path / "cat", "erddap:monthly_ds:chl:mean", "noaa_sanctuaries"))
  assert t.num_rows == 13 and set(t.column("sd").to_pylist()) == {None}


def test_categorical_shares_have_no_sd():
  rows = ep.categorical_rows("ONMS:T", "erddap:dhw_5km:CRW_BAA:share", [(d, str(int(k)), s) for d, k, s in two_class_year()])
  assert rows and {r["sd"] for r in rows} == {None} and c.validate_rows(rows) == []


# provenance: the dataset and the STAC item of each source ----
def test_run_states_the_original_dataset_as_the_manifest_does(tmp_path):
  base = make_tree(tmp_path / "pub", [sst("ONMS:CINMS")])
  ep.run(tmp_path / "cat", base=base, cache=tmp_path / "cache")
  _, prov = c.read_values(c.values_path(tmp_path / "cat", "erddap:dhw_5km:CRW_SST:mean", "noaa_sanctuaries"))
  assert prov["contract"] == "1.2.0"
  assert prov["dataset"] == {"id": "dhw_5km", "title": "dhw_5km title", "via": "https://erddap/info/dhw_5km/index.html",
                             "providers": [{"name": "NOAA", "roles": ["producer"]}], "license": "CC0-1.0",
                             "citation": None, "doi": None}
  looked_up = manifest.erddap_dataset("dhw_5km", lambda url: json.loads(Path(url).read_text()), str(tmp_path / "pub" / "gazetteer"))
  assert prov["dataset"] == manifest.provenance_dataset(looked_up)


def test_run_states_the_doi_and_citation_of_the_collection(tmp_path):
  base = make_tree(tmp_path / "pub", [sst("ONMS:CINMS")])
  coll = tmp_path / "pub" / "gazetteer" / "erddap" / "dhw_5km" / "collection.json"
  d = json.loads(coll.read_text())
  d["links"].append({"rel": "cite-as", "href": "https://doi.org/10.1234/x"})
  d["sci:citation"] = "NOAA CRW (2026) Daily 5 km SST"
  coll.write_text(json.dumps(d))
  ep.run(tmp_path / "cat", base=base, cache=tmp_path / "cache")
  _, prov = c.read_values(c.values_path(tmp_path / "cat", "erddap:dhw_5km:CRW_SST:mean", "noaa_sanctuaries"))
  assert (prov["dataset"]["doi"], prov["dataset"]["citation"]) == ("https://doi.org/10.1234/x", "NOAA CRW (2026) Daily 5 km SST")


def test_each_source_names_its_stac_item_and_has_the_role_data(tmp_path):
  base = make_tree(tmp_path / "pub", [sst("ONMS:CINMS"), sst("ONMS:FKNMS")])
  ep.run(tmp_path / "cat", base=base, cache=tmp_path / "cache")
  _, prov = c.read_values(c.values_path(tmp_path / "cat", "erddap:dhw_5km:CRW_SST:mean", "noaa_sanctuaries"))
  items = tmp_path / "pub" / "gazetteer" / "stats" / "items"
  assert [(s["item"], s["role"]) for s in prov["sources"]] == [
    (str(items / "dhw_5km_CRW_SST_ONMS-CINMS.json"), "data"), (str(items / "dhw_5km_CRW_SST_ONMS-FKNMS.json"), "data")]


def test_the_item_is_the_collections_link_href_not_a_rebuilt_id(tmp_path):
  # the link may name the item file as it likes: the adapter uses the href, never <dataset>_<variable>_<place>
  base = make_tree(tmp_path / "pub", [sst("ONMS:CINMS")])
  stats = tmp_path / "pub" / "gazetteer" / "stats"
  (stats / "items" / "dhw_5km_CRW_SST_ONMS-CINMS.json").rename(stats / "items" / "other-name.json")
  col = json.loads((stats / "collection.json").read_text())
  col["links"][0]["href"] = "./items/other-name.json"
  (stats / "collection.json").write_text(json.dumps(col))
  ep.run(tmp_path / "cat", base=base, cache=tmp_path / "cache")
  _, prov = c.read_values(c.values_path(tmp_path / "cat", "erddap:dhw_5km:CRW_SST:mean", "noaa_sanctuaries"))
  assert [s["item"] for s in prov["sources"]] == [str(stats / "items" / "other-name.json")]


def test_a_variable_with_only_empty_files_writes_no_file(tmp_path):
  base = make_tree(tmp_path / "pub", [sst("ONMS:CINMS"), entry("dhw_5km", "CRW_SSTX", "ONMS:MNMS", continuous_table([]))])
  summary = ep.run(tmp_path / "cat", base=base, cache=tmp_path / "cache")
  assert [f["indicator"] for f in summary["files"]] == ["erddap:dhw_5km:CRW_SST:mean"]
  assert summary["empty"] == ["dhw_5km/CRW_SSTX/ONMS:MNMS"]


def test_partial_status_is_taken_from_the_item_or_else_the_collection_link(tmp_path):
  # regression: published items written before the status existed carry none; their collection link says "partial"
  base = make_tree(tmp_path / "pub", [sst("ONMS:CINMS"), entry("dhw_5km", "CRW_SST", "ONMS:PMNM", continuous_table(daily_series()),
                                                             status=None, link_status="partial"),
                                      entry("dhw_5km", "CRW_SST", "ONMS:FKNMS", continuous_table(daily_series()), status="partial")])
  summary = ep.run(tmp_path / "cat", base=base, cache=tmp_path / "cache")
  assert summary["partial"] == ["dhw_5km/CRW_SST/ONMS:FKNMS", "dhw_5km/CRW_SST/ONMS:PMNM"]


def test_a_place_the_index_no_longer_lists_is_retired_and_its_items_skipped(tmp_path):
  base = make_tree(tmp_path / "pub", [sst("NMS:CINMS"), sst("NMS:GHOST")], index={"NMS:CINMS": ["places"]})
  summary = ep.run(tmp_path / "cat", base=base, cache=tmp_path / "cache")
  assert summary["retired"] == ["places/NMS:GHOST"]
  assert [f["places"] for f in summary["files"]] == [1] and summary["places"] == ["NMS:CINMS"]


def test_regression_pitcairn_left_places_2_0_0_and_its_stale_item_is_skipped(tmp_path):
  # places 2.0.0 (2026-10-20) dropped MRGID:8439 and PSGID:939; the stats collection linked their items until its next run
  base = make_tree(tmp_path / "pub", [sst("NMS:CINMS"), sst("MRGID:8439")],
                   index={"NMS:CINMS": ["places"], "MRGID:8439": ["mr_eez"]})
  summary = ep.run(tmp_path / "cat", base=base, cache=tmp_path / "cache")
  assert summary["retired"] == ["places/MRGID:8439"] and summary["places"] == ["NMS:CINMS"]


def test_every_item_retired_raises(tmp_path):
  base = make_tree(tmp_path / "pub", [sst("MRGID:8439")], index={"MRGID:8439": ["mr_eez"]})
  with pytest.raises(ValueError, match="no longer lists"):
    ep.run(tmp_path / "cat", base=base, cache=tmp_path / "cache")
  assert not (tmp_path / "cat").exists()


def test_a_place_listed_twice_in_its_collection_raises_naming_it(tmp_path):
  base = make_tree(tmp_path / "pub", [sst("NMS:CINMS")], index={"NMS:CINMS": ["places", "places"]})
  with pytest.raises(ValueError, match=r"place_id 'NMS:CINMS' resolves to 2 rows"):
    ep.run(tmp_path / "cat", base=base, cache=tmp_path / "cache")


def test_a_place_in_places_and_a_reference_collection_resolves_to_places(tmp_path):
  # regression: MRGID:8439 is a row of mr_eez and of places in the published index
  base = make_tree(tmp_path / "pub", [sst("MRGID:8439")], index={"MRGID:8439": ["mr_eez", "places"]})
  summary = ep.run(tmp_path / "cat", base=base, cache=tmp_path / "cache")
  assert summary["files"][0]["coll"] == "places"


# the one sanctuary collection (2026-12-19): an Item under its own names, a legacy Item with and without its twin ----
SST = "erddap:dhw_5km:CRW_SST:mean"
TEMP = "erddap:coastal_phy:thetao:mean"
# the gazetteer index before the cut, while both collections are listed, and after `places` is gone
BEFORE = {"NMS:CINMS": ["places"], "NMS:FKNMS": ["places"]}
BOTH = {"NMS:CINMS": ["places"], "ONMS:CINMS": ["noaa_sanctuaries"], "NMS:FKNMS": ["places"], "ONMS:FKNMS": ["noaa_sanctuaries"]}
AFTER = {"ONMS:CINMS": ["noaa_sanctuaries"], "ONMS:FKNMS": ["noaa_sanctuaries"]}


def temp(place, offset=0.0):
  """a unit of a dataset its server no longer serves: it cannot be recomputed under the place's new id"""
  return entry("coastal_phy", "thetao", place, continuous_table([(d, v + offset) for d, v in daily_series()]))


def values(tmp_path, ind, coll):
  return c.read_values(c.values_path(tmp_path / "cat", ind, coll))


def year_value(tmp_path, coll, place, ind=SST):
  return next(r["value"] for r in values(tmp_path, ind, coll)[0].to_pylist() if r["place_id"] == place and r["time_grain"] == "year")


def legacy_year():
  """the year value of the fixture's series (no offset), whatever names it is written under"""
  return ep.continuous_rows("NMS:CINMS", SST, "Celsius", daily_series(), coll="places")[-1]["value"]


def test_an_item_names_its_collection_and_one_that_names_none_is_the_legacy_places():
  assert ep.COLL == "noaa_sanctuaries"
  assert ep.item_coll({"properties": {"gazetteer:collection": "noaa_sanctuaries"}}) == "noaa_sanctuaries"
  assert ep.item_coll({"properties": {"gazetteer:collection": "places"}}) == "places"
  assert ep.item_coll({"properties": {}}) == "places"          # written before 2026-10-20: never the new default
  with pytest.raises(ValueError, match="malformed collection"):
    ep.item_coll({"id": "x", "properties": {"gazetteer:collection": "../x"}})


# unit_names(): the rule, one branch each ----
OLD, NEW = ("ds", "v", "places", "NMS:A"), ("ds", "v", "noaa_sanctuaries", "ONMS:A")
L_OLD, L_NEW = ("places", "NMS:A"), ("noaa_sanctuaries", "ONMS:A")


def test_unit_names_a_legacy_unit_whose_canonical_twin_is_read_is_superseded():
  assert ep.unit_names([OLD, NEW], {L_OLD, L_NEW}) == ({NEW: L_NEW}, set(), {OLD}, set())
  assert ep.unit_names([OLD, NEW], {L_NEW}) == ({NEW: L_NEW}, set(), {OLD}, set())       # `places` gone from the index


def test_unit_names_a_legacy_unit_without_a_twin_is_carried_under_the_canonical_names_the_index_holds():
  assert ep.unit_names([OLD], {L_OLD, L_NEW}) == ({OLD: L_NEW}, {OLD}, set(), set())
  assert ep.unit_names([OLD], {L_NEW}) == ({OLD: L_NEW}, {OLD}, set(), set())


def test_unit_names_a_twin_is_of_the_same_dataset_variable_and_place():
  for other in (("ds", "w", "noaa_sanctuaries", "ONMS:A"), ("d2", "v", "noaa_sanctuaries", "ONMS:A")):
    assert ep.unit_names([OLD, other], {L_OLD, L_NEW}) == ({OLD: L_NEW, other: L_NEW}, {OLD}, set(), set())
  b = ("ds", "v", "noaa_sanctuaries", "ONMS:B")                                            # another place
  assert ep.unit_names([OLD, b], {L_OLD, L_NEW, b[2:]}) == ({OLD: L_NEW, b: b[2:]}, {OLD}, set(), set())


def test_unit_names_before_the_cut_a_legacy_unit_is_read_under_its_own_names():
  assert ep.unit_names([OLD], {L_OLD}) == ({OLD: L_OLD}, set(), set(), set())
  # a canonical Item published before the index lists its place is retired, and supersedes nothing
  assert ep.unit_names([OLD, NEW], {L_OLD}) == ({OLD: L_OLD}, set(), set(), {NEW})


def test_unit_names_a_unit_the_index_lists_under_neither_name_is_retired():
  assert ep.unit_names([OLD], set()) == ({}, set(), set(), {OLD})
  assert ep.unit_names([NEW], {L_OLD}) == ({}, set(), set(), {NEW})


def test_unit_names_leaves_every_other_collection_alone():
  eez, wel = ("ds", "v", "mr_eez", "MRGID:1"), ("ds", "v", "noaa_nerrs", "NERRS:WEL")
  assert ep.unit_names([eez, wel], {eez[2:], wel[2:]}) == ({eez: eez[2:], wel: wel[2:]}, set(), set(), set())
  # a place of the old `places` that is no sanctuary (MRGID:8439) has no canonical place in the index: never carried
  pit = ("ds", "v", "places", "MRGID:8439")
  assert ep.unit_names([pit], {("mr_eez", "MRGID:8439")}) == ({}, set(), set(), {pit})
  assert ep.unit_names([pit], {("places", "MRGID:8439")}) == ({pit: ("places", "MRGID:8439")}, set(), set(), set())


def test_unit_names_two_legacy_items_of_one_unit_raise():
  # two spellings of one place and no canonical Item: neither is the one to read, so it is an error, not a guess
  with pytest.raises(ValueError, match="one unit, two items"):
    ep.unit_names([OLD, ("ds", "v", "places", "ONMS:A")], {L_NEW})


def test_the_carried_note_is_one_sentence_naming_each_place_by_both_ids():
  note = ep.carried_note([("ONMS:FKNMS", "NMS:FKNMS", "places"), ("ONMS:CINMS", "NMS:CINMS", "places"), ("ONMS:CINMS", "NMS:CINMS", "places")])
  assert note.endswith("now: ONMS:CINMS (as NMS:CINMS in places), ONMS:FKNMS (as NMS:FKNMS in places).")
  assert note.startswith("The statistics of these places were computed and published under the place's earlier id")
  assert note.count(". ") == 0


# run(): the same branches on a tree ----
def test_an_item_is_read_under_its_own_collection_and_place_id(tmp_path):
  base = make_tree(tmp_path / "pub", [sst("ONMS:CINMS")])
  summary = ep.run(tmp_path / "cat", base=base, cache=tmp_path / "cache")
  assert [(f["coll"], f["places"]) for f in summary["files"]] == [("noaa_sanctuaries", 1)]
  assert summary["places"] == ["ONMS:CINMS"]
  assert summary["retired"] == [] and summary["superseded"] == [] and summary["carried"] == []
  assert not c.values_path(tmp_path / "cat", SST, "places").exists()
  assert values(tmp_path, SST, "noaa_sanctuaries")[1]["method"] == ep.METHOD


def test_a_legacy_item_with_its_canonical_twin_is_superseded_and_named(tmp_path):
  # both Items of a unit are linked while both are published: the canonical one is read, the legacy one is not
  base = make_tree(tmp_path / "pub", [sst("NMS:CINMS"), sst("ONMS:CINMS", 5.0)], index=BOTH)
  summary = ep.run(tmp_path / "cat", base=base, cache=tmp_path / "cache")
  assert summary["superseded"] == ["dhw_5km/CRW_SST/NMS:CINMS"] and summary["retired"] == [] and summary["carried"] == []
  assert [(f["coll"], f["places"]) for f in summary["files"]] == [("noaa_sanctuaries", 1)] and summary["places"] == ["ONMS:CINMS"]
  assert not c.values_path(tmp_path / "cat", SST, "places").exists()
  # the values are the twin's (the fixture's is 5 warmer), and the provenance lists the twin's Item alone, with no note
  assert year_value(tmp_path, "noaa_sanctuaries", "ONMS:CINMS") == pytest.approx(legacy_year() + 5.0)
  _, prov = values(tmp_path, SST, "noaa_sanctuaries")
  assert [Path(x["href"]).name for x in prov["sources"]] == ["dhw_5km_CRW_SST_ONMS-CINMS.json"]
  assert prov["method"] == ep.METHOD


def test_the_canonical_item_wins_when_the_index_no_longer_lists_places(tmp_path):
  base = make_tree(tmp_path / "pub", [sst("NMS:CINMS"), sst("ONMS:CINMS", 5.0)], index=AFTER)
  summary = ep.run(tmp_path / "cat", base=base, cache=tmp_path / "cache")
  assert summary["superseded"] == ["dhw_5km/CRW_SST/NMS:CINMS"] and summary["retired"] == [] and summary["carried"] == []
  assert year_value(tmp_path, "noaa_sanctuaries", "ONMS:CINMS") == pytest.approx(legacy_year() + 5.0)


@pytest.mark.parametrize("index", [BOTH, AFTER], ids=["places still listed", "places gone"])
def test_a_legacy_item_without_a_twin_is_carried_as_the_canonical_place(tmp_path, index):
  # the dataset's server no longer serves it: no ONMS:CINMS Item can be computed, and the one published as NMS:CINMS is
  # the place's statistic (its outline is the same). it is read as ONMS:CINMS, and says so
  base = make_tree(tmp_path / "pub", [temp("NMS:CINMS")], index=index)
  summary = ep.run(tmp_path / "cat", base=base, cache=tmp_path / "cache")
  assert summary["carried"] == ["coastal_phy/thetao/NMS:CINMS"] and summary["superseded"] == [] and summary["retired"] == []
  assert summary["files"] == [{"indicator": TEMP, "coll": "noaa_sanctuaries", "rows": DAILY_ROWS, "places": 1,
                               "path": str(c.values_path(tmp_path / "cat", TEMP, "noaa_sanctuaries"))}]
  assert summary["places"] == ["ONMS:CINMS"] and not c.values_path(tmp_path / "cat", TEMP, "places").exists()
  table, prov = values(tmp_path, TEMP, "noaa_sanctuaries")
  assert c.validate_tree(tmp_path / "cat") == {}
  assert {(r["place_id"], r["coll"]) for r in table.to_pylist()} == {("ONMS:CINMS", "noaa_sanctuaries")}
  assert year_value(tmp_path, "noaa_sanctuaries", "ONMS:CINMS", TEMP) == pytest.approx(legacy_year())      # the values as published
  # the provenance lists the legacy Item itself, by its own href, and one sentence says what it is; no outline sentence
  item = tmp_path / "pub" / "gazetteer" / "stats" / "items" / "coastal_phy_thetao_NMS-CINMS.json"
  assert [(x["href"], x["item"]) for x in prov["sources"]] == [(str(item), str(item))]
  assert prov["method"] == f"{ep.METHOD} {ep.carried_note([('ONMS:CINMS', 'NMS:CINMS', 'places')])}"
  assert "outline" not in prov["method"]


def test_a_carried_statistic_of_florida_keys_says_it_is_of_the_older_outline(tmp_path):
  # Florida Keys' outline changed (the 2025 expansion): its carried statistic is of the outline from before
  base = make_tree(tmp_path / "pub", [temp("NMS:CINMS"), temp("NMS:FKNMS", 10.0)], index=AFTER)
  summary = ep.run(tmp_path / "cat", base=base, cache=tmp_path / "cache")
  assert summary["carried"] == ["coastal_phy/thetao/NMS:CINMS", "coastal_phy/thetao/NMS:FKNMS"]
  table, prov = values(tmp_path, TEMP, "noaa_sanctuaries")
  assert {r["place_id"] for r in table.to_pylist()} == {"ONMS:CINMS", "ONMS:FKNMS"}
  note = ep.carried_note([("ONMS:CINMS", "NMS:CINMS", "places"), ("ONMS:FKNMS", "NMS:FKNMS", "places")])
  assert prov["method"] == f"{ep.METHOD} {note} {OUTLINE_NOTES['ONMS:FKNMS']}"
  assert prov["method"].count("outline") == 2 and "Channel Islands" not in prov["method"]      # Florida Keys alone
  assert [Path(x["href"]).name for x in prov["sources"]] == ["coastal_phy_thetao_NMS-CINMS.json", "coastal_phy_thetao_NMS-FKNMS.json"]


def test_before_the_cut_a_legacy_item_is_read_under_places_as_it_always_was(tmp_path):
  # the index does not hold the canonical place yet: nothing is carried, renamed or noted
  base = make_tree(tmp_path / "pub", [temp("NMS:CINMS"), temp("NMS:FKNMS", 10.0)], index=BEFORE)
  summary = ep.run(tmp_path / "cat", base=base, cache=tmp_path / "cache")
  assert summary["carried"] == [] and summary["superseded"] == [] and summary["retired"] == []
  assert [(f["coll"], f["places"]) for f in summary["files"]] == [("places", 2)] and summary["places"] == ["NMS:CINMS", "NMS:FKNMS"]
  table, prov = values(tmp_path, TEMP, "places")
  assert {(r["place_id"], r["coll"]) for r in table.to_pylist()} == {("NMS:CINMS", "places"), ("NMS:FKNMS", "places")}
  assert prov["method"] == ep.METHOD
  assert not c.values_path(tmp_path / "cat", TEMP, "noaa_sanctuaries").exists()


def test_the_units_of_one_place_are_decided_one_by_one(tmp_path):
  # Florida Keys: its SST is recomputed on the new outline (an ONMS: Item, which wins over the legacy one), its
  # temperature of a dataset no longer served is not (the legacy Item, carried). one place, one id, two kinds of file
  base = make_tree(tmp_path / "pub", [sst("NMS:FKNMS"), sst("ONMS:FKNMS", 5.0), temp("NMS:FKNMS", 10.0)], index=BOTH)
  summary = ep.run(tmp_path / "cat", base=base, cache=tmp_path / "cache")
  assert summary["superseded"] == ["dhw_5km/CRW_SST/NMS:FKNMS"] and summary["carried"] == ["coastal_phy/thetao/NMS:FKNMS"]
  assert sorted((f["indicator"], f["coll"], f["places"]) for f in summary["files"]) == [
    (TEMP, "noaa_sanctuaries", 1), (SST, "noaa_sanctuaries", 1)]
  assert summary["places"] == ["ONMS:FKNMS"]
  new, old = values(tmp_path, SST, "noaa_sanctuaries")[1], values(tmp_path, TEMP, "noaa_sanctuaries")[1]
  assert new["method"] == ep.METHOD                                    # on the outline the gazetteer holds: no note
  assert old["method"].endswith(OUTLINE_NOTES["ONMS:FKNMS"]) and "(as NMS:FKNMS in places)" in old["method"]
  assert year_value(tmp_path, "noaa_sanctuaries", "ONMS:FKNMS") == pytest.approx(legacy_year() + 5.0)
  assert year_value(tmp_path, "noaa_sanctuaries", "ONMS:FKNMS", TEMP) == pytest.approx(legacy_year() + 10.0)


def test_a_canonical_item_of_another_variable_supersedes_nothing_and_the_legacy_one_is_carried(tmp_path):
  tab = categorical_table([(d, int(k), v) for d, k, v in two_class_year()])
  base = make_tree(tmp_path / "pub", [sst("NMS:CINMS"), entry("dhw_5km", "CRW_BAA", "ONMS:CINMS", tab, categorical=True, unit="1")],
                   index=BOTH)
  summary = ep.run(tmp_path / "cat", base=base, cache=tmp_path / "cache")
  assert summary["superseded"] == [] and summary["carried"] == ["dhw_5km/CRW_SST/NMS:CINMS"]
  assert sorted((f["indicator"], f["coll"]) for f in summary["files"]) == [
    ("erddap:dhw_5km:CRW_BAA:share", "noaa_sanctuaries"), (SST, "noaa_sanctuaries")]


def test_a_file_of_carried_and_canonical_places_names_only_the_carried_ones(tmp_path):
  # one values file, two places: Channel Islands re-keyed, Florida Keys not yet
  base = make_tree(tmp_path / "pub", [sst("ONMS:CINMS"), sst("NMS:FKNMS", 10.0)], index=AFTER)
  summary = ep.run(tmp_path / "cat", base=base, cache=tmp_path / "cache")
  assert summary["carried"] == ["dhw_5km/CRW_SST/NMS:FKNMS"] and summary["retired"] == []
  assert [(f["coll"], f["places"]) for f in summary["files"]] == [("noaa_sanctuaries", 2)]
  _, prov = values(tmp_path, SST, "noaa_sanctuaries")
  assert prov["method"] == f"{ep.METHOD} {ep.carried_note([('ONMS:FKNMS', 'NMS:FKNMS', 'places')])} {OUTLINE_NOTES['ONMS:FKNMS']}"
  assert "CINMS" not in prov["method"]


def test_an_empty_carried_file_is_listed_by_its_own_id_and_adds_no_note(tmp_path):
  base = make_tree(tmp_path / "pub", [sst("ONMS:CINMS"), entry("dhw_5km", "CRW_SST", "NMS:FKNMS", continuous_table([]))], index=AFTER)
  summary = ep.run(tmp_path / "cat", base=base, cache=tmp_path / "cache")
  assert summary["empty"] == ["dhw_5km/CRW_SST/NMS:FKNMS"] and summary["carried"] == ["dhw_5km/CRW_SST/NMS:FKNMS"]
  assert values(tmp_path, SST, "noaa_sanctuaries")[1]["method"] == ep.METHOD and summary["places"] == ["ONMS:CINMS"]


def test_a_legacy_item_the_index_lists_under_neither_name_is_retired(tmp_path):
  # neither NMS:FKNMS in `places` nor ONMS:FKNMS in `noaa_sanctuaries`: nothing to read it as
  base = make_tree(tmp_path / "pub", [sst("ONMS:CINMS"), sst("NMS:FKNMS", 10.0)], index={"ONMS:CINMS": ["noaa_sanctuaries"]})
  summary = ep.run(tmp_path / "cat", base=base, cache=tmp_path / "cache")
  assert summary["retired"] == ["places/NMS:FKNMS"] and summary["superseded"] == [] and summary["carried"] == []
  assert [(f["coll"], f["places"]) for f in summary["files"]] == [("noaa_sanctuaries", 1)] and summary["places"] == ["ONMS:CINMS"]


def test_a_twin_whose_place_the_index_does_not_list_supersedes_nothing(tmp_path):
  # a canonical Item published before the gazetteer lists its place is retired, and retires no legacy Item with it
  base = make_tree(tmp_path / "pub", [sst("NMS:CINMS"), sst("ONMS:CINMS", 5.0)], index={"NMS:CINMS": ["places"]})
  summary = ep.run(tmp_path / "cat", base=base, cache=tmp_path / "cache")
  assert summary["retired"] == ["noaa_sanctuaries/ONMS:CINMS"] and summary["superseded"] == [] and summary["carried"] == []
  assert [(f["coll"], f["places"]) for f in summary["files"]] == [("places", 1)] and summary["places"] == ["NMS:CINMS"]


def test_a_legacy_item_that_names_places_itself_is_superseded_like_one_that_names_none(tmp_path):
  base = make_tree(tmp_path / "pub", [entry("dhw_5km", "CRW_SST", "NMS:CINMS", continuous_table(daily_series()), coll="places"),
                                      sst("ONMS:CINMS")], index=BOTH)
  summary = ep.run(tmp_path / "cat", base=base, cache=tmp_path / "cache")
  assert summary["superseded"] == ["dhw_5km/CRW_SST/NMS:CINMS"] and [f["coll"] for f in summary["files"]] == ["noaa_sanctuaries"]


@pytest.mark.parametrize("index", [BOTH, AFTER], ids=["places still listed", "places gone"])
def test_regression_the_sanctuaries_are_in_the_catalog_once_when_only_some_units_are_re_keyed(tmp_path, index):
  # 2026-12-19: the cut came before the statistics of the datasets their server had dropped could be recomputed, so
  # the stats hold ONMS: Items for some units and only NMS: Items for the rest. the earlier rule read those under
  # `places`, which put every sanctuary in the catalog twice (NMS:X with some series, ONMS:X with the others)
  entries = [sst("NMS:CINMS"), sst("ONMS:CINMS", 1.0), sst("NMS:FKNMS"), sst("ONMS:FKNMS", 2.0),      # re-keyed: both linked
             temp("NMS:CINMS", 3.0), temp("NMS:FKNMS", 4.0),                                           # not re-keyed
             entry("coastal_bgc", "chl", "NMS:CINMS", continuous_table(daily_series())),                 # one place only
             entry("moda_npp", "npp", "ONMS:FKNMS", continuous_table(daily_series()))]                 # new key only
  base = make_tree(tmp_path / "pub", entries, index=index)
  summary = ep.run(tmp_path / "cat", base=base, cache=tmp_path / "cache")
  files = sorted((tmp_path / "cat").glob("values/*/*/data.parquet"))
  assert sorted({f.parent.name for f in files}) == ["coll=noaa_sanctuaries"] and len(files) == 4
  ids = {r["place_id"] for f in files for r in c.read_values(f)[0].to_pylist()}
  assert ids == {"ONMS:CINMS", "ONMS:FKNMS"} == set(summary["places"])
  assert len({canonical_place_id(i) for i in ids}) == len(ids)                 # one id per sanctuary
  assert summary["superseded"] == ["dhw_5km/CRW_SST/NMS:CINMS", "dhw_5km/CRW_SST/NMS:FKNMS"]
  assert summary["carried"] == ["coastal_bgc/chl/NMS:CINMS", "coastal_phy/thetao/NMS:CINMS", "coastal_phy/thetao/NMS:FKNMS"]
  assert summary["retired"] == [] and c.validate_tree(tmp_path / "cat") == {}
  # every unit keeps the values of the Item it was read from
  assert year_value(tmp_path, "noaa_sanctuaries", "ONMS:FKNMS") == pytest.approx(legacy_year() + 2.0)
  assert year_value(tmp_path, "noaa_sanctuaries", "ONMS:FKNMS", TEMP) == pytest.approx(legacy_year() + 4.0)


# the pending units of a rebuilt collection: the Item of the place's earlier id is read from the store ----
def relink(base, pending, keep=lambda href: "_ONMS-" in href):
  """the collection as om-extract stats-collection rebuilds it from the engine's units (`ONMS:` ids): the Items `keep`
  takes stay linked, every other Item stays in the store with no link, and `pending` (dataset, variable, place) are
  the units with no Item yet"""
  path = Path(base)
  coll = json.loads(path.read_text())
  coll["links"] = [lk for lk in coll["links"] if keep(lk["href"])]
  coll["erddap-places:pending"] = [{"id": f"{ds}_{var}_{pid.replace(':', '-')}", "dataset_id": ds, "variable": var, "place_id": pid}
                                   for ds, var, pid in pending]
  path.write_text(json.dumps(coll))


def test_earlier_place_ids_are_the_inverse_of_the_packages_alias():
  assert ep.earlier_place_ids("ONMS:CINMS") == ["NMS:CINMS"]
  assert [canonical_place_id(i) for i in ep.earlier_place_ids("ONMS:CINMS")] == ["ONMS:CINMS"]
  for never_renamed in ("NMS:CINMS", "MRGID:8371", "NERRS:WEL", "ONMS", "ONMS:"):
    assert ep.earlier_place_ids(never_renamed) == []


def test_earlier_items_are_the_items_of_the_pending_units_earlier_ids():
  coll = {"erddap-places:pending": [
    {"id": "coastal_phy_thetao_ONMS-CINMS", "dataset_id": "coastal_phy", "variable": "thetao", "place_id": "ONMS:CINMS"},
    {"id": "ds_v_MRGID-1", "dataset_id": "ds", "variable": "v", "place_id": "MRGID:1"}]}                  # never renamed
  assert ep.earlier_items(coll) == {"items/coastal_phy_thetao_NMS-CINMS.json": "coastal_phy/thetao/ONMS:CINMS"}
  assert ep.earlier_items({}) == {} and ep.earlier_items({"erddap-places:pending": []}) == {}
  with pytest.raises(ValueError, match="not an item path under the stats folder"):
    ep.earlier_items({"erddap-places:pending": [{"dataset_id": "../x", "variable": "v", "place_id": "ONMS:A"}]})


def test_read_json_if_there_is_none_for_a_missing_file_and_raises_for_any_other_failure(tmp_path):
  f = ep.Fetcher(tmp_path / "cache")
  assert ep.read_json_if_there(f, str(tmp_path / "nothing.json")) is None
  (tmp_path / "x.json").write_text('{"a": 1}')
  assert ep.read_json_if_there(f, str(tmp_path / "x.json")) == {"a": 1}

  class Answers:
    def __init__(self, status):
      self.status = status

    def read_json(self, loc):
      raise RuntimeError(f"cannot fetch {loc}: {self.status} for url: {loc}")

  assert ep.read_json_if_there(Answers("404 Client Error: Not Found"), "https://h/items/a.json") is None
  assert ep.read_json_if_there(Answers("403 Client Error: Forbidden"), "https://h/items/a.json") is None
  with pytest.raises(RuntimeError, match="503 Server Error"):                    # there, perhaps: never taken for absent
    ep.read_json_if_there(Answers("503 Server Error: Service Unavailable"), "https://h/items/ds_404_x.json")


def test_regression_a_pending_unit_keeps_its_series_in_the_catalog_from_the_item_of_the_earlier_id(tmp_path):
  # 2026-12-19: om-extract stats-collection links the Items of the engine's units alone, and those are ONMS: ids now.
  # after its first rebuild the unit that was re-keyed is linked, the units not recomputed are pending, and the NMS:
  # Items, still in the store, are linked no more: read from the links alone, their series left the catalog
  base = make_tree(tmp_path / "pub", [sst("ONMS:CINMS"), temp("NMS:CINMS"), temp("NMS:FKNMS", 10.0)],
                   index={**AFTER, "ONMS:MBNMS": ["noaa_sanctuaries"]})
  relink(base, pending=[("coastal_phy", "thetao", "ONMS:CINMS"), ("coastal_phy", "thetao", "ONMS:FKNMS"), ("coastal_phy", "thetao", "ONMS:MBNMS")])
  assert [lk["href"] for lk in json.loads(Path(base).read_text())["links"]] == ["./items/dhw_5km_CRW_SST_ONMS-CINMS.json"]
  summary = ep.run(tmp_path / "cat", base=base, cache=tmp_path / "cache")
  assert summary["carried"] == ["coastal_phy/thetao/NMS:CINMS", "coastal_phy/thetao/NMS:FKNMS"] and summary["items"] == 3
  assert summary["pending"] == ["coastal_phy/thetao/ONMS:MBNMS"]                   # no Item of either id: nothing to read
  assert sorted((f["indicator"], f["coll"], f["places"]) for f in summary["files"]) == [
    (TEMP, "noaa_sanctuaries", 2), (SST, "noaa_sanctuaries", 1)]
  assert summary["places"] == ["ONMS:CINMS", "ONMS:FKNMS"] and summary["retired"] == [] and summary["superseded"] == []
  _, prov = values(tmp_path, TEMP, "noaa_sanctuaries")
  assert [Path(x["href"]).name for x in prov["sources"]] == ["coastal_phy_thetao_NMS-CINMS.json", "coastal_phy_thetao_NMS-FKNMS.json"]
  assert prov["method"].endswith(OUTLINE_NOTES["ONMS:FKNMS"]) and "ONMS:CINMS (as NMS:CINMS in places)" in prov["method"]
  assert year_value(tmp_path, "noaa_sanctuaries", "ONMS:FKNMS", TEMP) == pytest.approx(legacy_year() + 10.0)


def test_a_pending_unit_whose_earlier_item_is_linked_is_read_once_and_only_limits_the_pending_too(tmp_path):
  base = make_tree(tmp_path / "pub", [temp("NMS:CINMS"), sst("NMS:CINMS")], index=AFTER)
  relink(base, pending=[("coastal_phy", "thetao", "ONMS:CINMS"), ("dhw_5km", "CRW_SST", "ONMS:CINMS"), ("dhw_5km", "CRW_SST", "ONMS:FKNMS")],
         keep=lambda href: "thetao" in href)                                     # the collection still links one of the two
  summary = ep.run(tmp_path / "cat", base=base, cache=tmp_path / "cache")
  assert summary["items"] == 2 and summary["carried"] == ["coastal_phy/thetao/NMS:CINMS", "dhw_5km/CRW_SST/NMS:CINMS"]
  assert summary["pending"] == ["dhw_5km/CRW_SST/ONMS:FKNMS"]
  only = ep.run(tmp_path / "one", base=base, cache=tmp_path / "cache", only=["coastal_phy/thetao"])
  assert only["items"] == 1 and only["carried"] == ["coastal_phy/thetao/NMS:CINMS"] and only["pending"] == []


def test_a_collection_with_nothing_pending_reads_its_links_alone(tmp_path):
  # an Item in the store that the collection neither links nor lists as pending is not looked for
  base = make_tree(tmp_path / "pub", [sst("ONMS:CINMS"), temp("NMS:CINMS")], index=AFTER)
  relink(base, pending=[])
  summary = ep.run(tmp_path / "cat", base=base, cache=tmp_path / "cache")
  assert summary["items"] == 1 and summary["carried"] == [] and summary["pending"] == []
  assert [f["indicator"] for f in summary["files"]] == [SST]


def test_published_items_point_one_level_too_high_and_the_documented_path_is_used(tmp_path):
  # regression: the published item hrefs are ../../<dataset>/<variable>/<place>.parquet, which leaves stats/
  base = make_tree(tmp_path / "pub", [sst("ONMS:CINMS")], href="../../{dataset}/{variable}/{place}.parquet")
  summary = ep.run(tmp_path / "cat", base=base, cache=tmp_path / "cache")
  assert summary["files"][0]["rows"] == DAILY_ROWS


def test_a_file_url_base_works(tmp_path):
  base = make_tree(tmp_path / "pub", [sst("ONMS:CINMS")])
  summary = ep.run(tmp_path / "cat", base="file://" + base, cache=tmp_path / "cache")
  assert summary["files"][0]["rows"] == DAILY_ROWS


def test_only_limits_the_run_to_dataset_variable(tmp_path):
  base = make_tree(tmp_path / "pub", [sst("ONMS:CINMS"), entry("dhw_5km", "CRW_SSTX", "ONMS:CINMS", continuous_table(daily_series()))])
  summary = ep.run(tmp_path / "cat", base=base, cache=tmp_path / "cache", only=["dhw_5km/CRW_SSTX"])
  assert [f["indicator"] for f in summary["files"]] == ["erddap:dhw_5km:CRW_SSTX:mean"] and summary["items"] == 1
  with pytest.raises(ValueError, match="matches no item"):
    ep.run(tmp_path / "cat", base=base, cache=tmp_path / "cache", only=["dhw_5km/NOPE"])
  with pytest.raises(ValueError, match="dataset/variable"):
    ep.run(tmp_path / "cat", base=base, cache=tmp_path / "cache", only=["dhw_5km"])


# the cache ----
def test_cache_is_keyed_by_the_checksum(tmp_path, monkeypatch):
  calls = []
  f = ep.Fetcher(tmp_path / "cache")
  monkeypatch.setattr(f, "read_bytes", lambda loc: calls.append(loc) or b"x")
  a = f.cached("https://example.org/a.parquet", "ds/var/NMS_T", "1220aaaaaaaaaaaaaaaaaaaa")
  assert f.cached("https://example.org/a.parquet", "ds/var/NMS_T", "1220aaaaaaaaaaaaaaaaaaaa") == a
  assert len(calls) == 1                                                        # same checksum: no refetch
  b = f.cached("https://example.org/a.parquet", "ds/var/NMS_T", "1220bbbbbbbbbbbbbbbbbbbb")
  assert b != a and len(calls) == 2                                             # changed checksum: refetched
  f.cached("https://example.org/a.parquet", "idx", None)
  f.cached("https://example.org/a.parquet", "idx", None)
  assert len(calls) == 4                                                        # no checksum: always refetched


# the storage host: where the published stats are read, and its limit on keyless reads ----
class _Resp:
  def __init__(self, status, content=b"", headers=None):
    self.status_code, self.content, self.headers = status, content, headers or {}

  def raise_for_status(self):
    if self.status_code >= 400:
      raise requests.HTTPError(f"{self.status_code} for url")


def _answers(monkeypatch, *resps):
  """requests.get answers `resps` in order (the last one for every later call); returns the list of urls asked"""
  asked, left = [], list(resps)
  def get(url, timeout=None):
    asked.append(url)
    return left.pop(0) if len(left) > 1 else left[0]
  monkeypatch.setattr(ep.requests, "get", get)
  return asked


def test_the_published_stats_are_read_from_the_storage_host_not_a_bucket_host():
  assert ep.DEFAULT_BASE == "https://storage.oceanmetrics.io/gazetteer/stats/collection.json"


def test_a_429_waits_as_retry_after_says_then_reads(tmp_path, monkeypatch):
  # the storage host limits keyless reads per client and minute; the catalog build reads several hundred files
  slept = []
  f = ep.Fetcher(tmp_path / "cache", sleep=slept.append)
  asked = _answers(monkeypatch, _Resp(429, headers={"Retry-After": "60"}), _Resp(429, headers={"Retry-After": "7"}), _Resp(200, b"ok"))
  assert f.read_bytes("https://storage.oceanmetrics.io/gazetteer/stats/items/a.json") == b"ok"
  assert slept == [60.0, 7.0] and len(asked) == 3


def test_a_429_that_never_lifts_is_an_error_after_the_waits(tmp_path, monkeypatch):
  slept = []
  f = ep.Fetcher(tmp_path / "cache", sleep=slept.append)
  asked = _answers(monkeypatch, _Resp(429, headers={"Retry-After": "60"}))
  with pytest.raises(RuntimeError, match="cannot fetch .*: 429"):
    f.read_bytes("https://storage.oceanmetrics.io/gazetteer/stats/items/a.json")
  # LIMIT_WAITS waits as told, then the usual one retry (1 s apart)
  assert slept == [60.0] * ep.LIMIT_WAITS + [1.0] and len(asked) == ep.LIMIT_WAITS + 2


def test_a_5xx_is_retried_once_as_before(tmp_path, monkeypatch):
  slept = []
  f = ep.Fetcher(tmp_path / "cache", sleep=slept.append)
  asked = _answers(monkeypatch, _Resp(503), _Resp(200, b"ok"))
  assert f.read_bytes("https://example.org/a.json") == b"ok" and slept == [1.0] and len(asked) == 2
  asked = _answers(monkeypatch, _Resp(503))
  with pytest.raises(RuntimeError, match="cannot fetch .*: 503"):
    f.read_bytes("https://example.org/a.json")
  assert len(asked) == 2


def test_retry_after_is_seconds_within_bounds():
  assert ep.retry_after("60") == 60.0 and ep.retry_after("0") == 1.0 and ep.retry_after(None) == 60.0
  assert ep.retry_after("Wed, 21 Oct 2026 07:28:00 GMT") == 60.0             # an http date: the default
  assert ep.retry_after("2592000") == ep.LIMIT_WAIT_MAX                      # a monthly cap's wait is not sat out


# network ----
def _bucket_reachable() -> bool:
  try:
    return requests.head(ep.DEFAULT_BASE, timeout=10).status_code == 200
  except requests.RequestException:
    return False


@pytest.mark.network
@pytest.mark.skipif(os.environ.get("OM_OFFLINE") == "1", reason="OM_OFFLINE=1")
def test_published_cinms_sst_has_complete_years_1986_to_2025(tmp_path):
  if not _bucket_reachable():
    pytest.skip("bucket unreachable")
  summary = ep.run(tmp_path, cache=tmp_path / "cache", only=["dhw_5km/CRW_SST"])
  # Channel Islands by whichever name the store publishes it under (`NMS:CINMS` in `places` until the one sanctuary
  # collection's statistics are published, `ONMS:CINMS` in `noaa_sanctuaries` after): one of the two, never both
  rows = [r for f in summary["files"] for r in c.read_values(Path(f["path"]))[0].to_pylist()
          if canonical_place_id(r["place_id"]) == "ONMS:CINMS"]
  assert len({(r["place_id"], r["coll"]) for r in rows}) == 1
  years = [r for r in rows if r["time_grain"] == "year"]
  assert [r["time"].year for r in years] == list(range(1986, 2026))          # the record starts 1985-04-01
  months = [r["time"] for r in rows if r["time_grain"] == "month"]
  assert all(sum(1 for t in months if t.year == y) == 12 for y in range(1986, 2026))
  assert all(10 < r["value"] < 20 for r in years)             # annual means; monthly peaks reach ~21.5 in late summer
  assert all(10 < r["value"] < 25 for r in rows) and {r["unit"] for r in rows} == {"Celsius"}


# ---- places computed on request (gazetteer:collection, extra items) ----
import json  # noqa: E402
from pathlib import Path  # noqa: E402

import pyarrow.parquet as pq  # noqa: E402

def test_requested_item_of_another_collection_writes_its_own_values_file(tmp_path):
  """an item computed on request for a place of another gazetteer collection (not linked by the stats collection)
  is read from the extra items list and written under coll=<its collection>, beside the places file"""
  days = daterange(dt.date(2020, 1, 1), dt.date(2020, 12, 31))
  t = continuous_table([(d, 10.0) for d in days])
  base = make_tree(tmp_path / "src", [entry("ds", "sst", "NMS:A", t)], index={"NMS:A": ["places"], "NERRS:WEL": ["noaa_nerrs"]})
  stats = Path(base).parent
  item = json.loads((stats / "items" / "ds_sst_NMS-A.json").read_text())
  # the requested place: same dataset, written by erddap-places with its collection, and not linked
  (stats / "ds" / "sst").mkdir(parents=True, exist_ok=True)
  pq.write_table(t, stats / "ds" / "sst" / "NERRS:WEL.parquet")
  req = {**item, "id": "ds_sst_NERRS-WEL",
         "properties": {**item["properties"], "erddap-places:place_id": "NERRS:WEL", "gazetteer:collection": "noaa_nerrs"},
         "assets": {"data": {"href": "../ds/sst/NERRS:WEL.parquet"}}}
  (stats / "items" / "ds_sst_NERRS-WEL.json").write_text(json.dumps(req))
  s = ep.run(tmp_path / "out", base=base, cache=tmp_path / "cache", extra_items=["items/ds_sst_NERRS-WEL.json"])
  assert sorted((f["coll"], f["places"]) for f in s["files"]) == [("noaa_nerrs", 1), ("places", 1)]
  rows = c.read_values(next(Path(f["path"]) for f in s["files"] if f["coll"] == "noaa_nerrs"))[0].to_pylist()
  assert {r["coll"] for r in rows} == {"noaa_nerrs"} and {r["place_id"] for r in rows} == {"NERRS:WEL"}


def test_extra_items_must_be_item_paths_under_the_stats_folder(tmp_path):
  base = make_tree(tmp_path / "src", [entry("ds", "sst", "NMS:A", continuous_table([(dt.date(2020, 1, 1), 1.0)]))])
  for bad in ["../../secret.json", "items/../x.json", "https://evil.example/x.json", "items/a b.json"]:
    with pytest.raises(ValueError, match="extra item"):
      ep.run(tmp_path / "out", base=base, cache=tmp_path / "cache", extra_items=[bad])


def test_read_extra_items_from_a_file(tmp_path):
  p = tmp_path / "items.json"
  p.write_text(json.dumps(["items/ds_sst_NERRS-WEL.json"]))
  assert ep.read_extra_items(str(p)) == ["items/ds_sst_NERRS-WEL.json"]
  p.write_text(json.dumps({"not": "a list"}))
  with pytest.raises(ValueError):
    ep.read_extra_items(str(p))


# ---- the Copernicus Marine series (om-extract 0.7.0: read from Copernicus Marine's own ARCO stores) ----

def test_a_copernicus_marine_dataset_is_the_copernicus_family_and_an_erddap_one_stays_erddap():
  assert ep.indicator_id("cmems_mod_glo_bgc-car_anfc_0.25deg_P1M-m", "dissic", False) == \
    "copernicus:cmems_mod_glo_bgc-car_anfc_0.25deg_P1M-m:dissic:mean"
  assert ep.indicator_id("cmems_salinity", "so", False) == "erddap:cmems_salinity:so:mean"     # the USF re-serve's id
  assert ep.indicator_id("dhw_5km", "CRW_BAA", True) == "erddap:dhw_5km:CRW_BAA:share"


def test_the_dataset_of_a_copernicus_marine_item_is_read_from_its_stac_never_from_an_erddap_collection():
  from fake_cm_stac import DS, fetch_json
  urls = []
  doc = ep.dataset_doc(fetch_json(urls), "https://storage.example/gazetteer", DS)
  assert urls and not any("/erddap/" in u for u in urls)
  assert doc["cube:variables"]["dissic"]["unit"] == "mol m-3" and doc["sci:citation"].startswith("E.U. Copernicus Marine")
  seen = []
  ep.dataset_doc(lambda u: seen.append(u) or {"id": "erddap/dhw_5km"}, "https://storage.example/gazetteer", "dhw_5km")
  assert seen == ["https://storage.example/gazetteer/erddap/dhw_5km/collection.json"]


# ---- USF IMaRS's re-serves of Copernicus Marine are no longer read (2026-12-22) ----

def test_a_usf_reserve_is_a_cmems_id_that_is_not_copernicus_marines_own():
  assert [ep.is_usf_reserve(d) for d in ("cmems_altimetry", "cmems_salinity", "cmems_biogeochem_carbon",
                                         "cmems_mod_glo_phy_anfc_0.083deg_P1D-m", "dhw_5km")] == [True, True, True, False, False]


def test_regression_the_requests_list_s_usf_items_are_skipped_and_named(tmp_path):
  # run 50933699611: the requests list still names Items of `cmems_altimetry` (computed on request before USF dropped it),
  # which wrote `erddap:cmems_altimetry:mlotst:mean`, a metric config no longer has, and the manifest refused the catalog
  usf = entry("cmems_altimetry", "mlotst", "NMS:CINMS", continuous_table(daily_series()))
  base = make_tree(tmp_path / "pub", [sst("NMS:CINMS"), usf], index={"NMS:CINMS": ["places"]})
  summary = ep.run(tmp_path / "cat", base=base, cache=tmp_path / "cache")
  assert summary["usf_reserves"] == ["cmems_altimetry/mlotst/NMS:CINMS"]
  assert sorted({f["indicator"] for f in summary["files"]}) == ["erddap:dhw_5km:CRW_SST:mean"]
  assert not list((tmp_path / "cat").rglob("indicator=erddap:cmems_altimetry*"))
