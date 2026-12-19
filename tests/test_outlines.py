# the outline notes: one sentence per place whose values an outside producer computed on an older outline.
from om_indicators import outlines as o

FK = o.OUTLINE_NOTES["ONMS:FKNMS"]


def test_florida_keys_is_the_only_place_named():
  assert list(o.OUTLINE_NOTES) == ["ONMS:FKNMS"]
  assert "before its 2025 expansion" in FK and FK.endswith(".")


def test_a_set_of_places_without_one_has_no_note_and_the_method_is_unchanged():
  assert o.outline_notes(["ONMS:CINMS", "MRGID:8439"]) == []
  assert o.with_outline_notes("the mean of the cells", ["ONMS:CINMS"]) == "the mean of the cells"


def test_the_note_follows_the_method_as_its_own_sentence_once():
  assert o.outline_notes(["ONMS:FKNMS", "ONMS:CINMS", "ONMS:FKNMS"]) == [FK]
  assert o.with_outline_notes("the mean of the cells", ["ONMS:CINMS", "ONMS:FKNMS"]) == "the mean of the cells. " + FK
  assert o.with_outline_notes("the mean of the cells.", ["ONMS:FKNMS"]) == "the mean of the cells. " + FK


def test_an_old_id_of_the_place_reads_as_the_same_place():
  # the alias: NMS:FKNMS is ONMS:FKNMS (om_extract.places), so a file still written under the old id is told too
  assert o.outline_notes(["NMS:FKNMS"]) == [FK]


def test_the_retired_long_id_of_the_unit_rows_is_not_the_place():
  # the 47 unit rows noaa_sanctuaries held before 2.0.0 are retired, never aliased
  assert o.outline_notes(["ONMS:florida-keys-national-marine-sanctuary"]) == []
