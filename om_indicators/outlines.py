"""outlines: the places whose values an outside producer computed on an older outline than the gazetteer's.

an adapter reads what a producer published and never recomputes it. when the gazetteer replaces a place's outline and
the producer is not ours to rerun, its values still describe the older outline. that is stated once, here, per place
(`OUTLINE_NOTES`: canonical place id -> the sentence), and the adapters of such producers (eco_indicators, obis)
append the sentence to the provenance `method` of every values file that holds the place (`with_outline_notes()`).
a statistic of ours (erddap-places) is recomputed on the new outline and then needs no note; until it is, the one
published under the place's earlier id is read as the place (om_indicators/adapters/erddap_places.py, `carried`) and
the values file that holds it carries the same sentence. a unit already recomputed (its `ONMS:` Item) never does.
"""
from __future__ import annotations

from typing import Iterable

from om_extract.places import canonical_place_id

#: canonical place id -> what a reader must know about the outline its values were computed on
OUTLINE_NOTES: dict[str, str] = {
  "ONMS:FKNMS": ("Florida Keys National Marine Sanctuary (ONMS:FKNMS): these values were computed on the sanctuary's "
                 "outline from before its 2025 expansion, not on the outline the gazetteer holds now."),
}


def outline_notes(place_ids: Iterable[str]) -> list[str]:
  """the sentences of the places among `place_ids` that have one, by canonical place id (an old id reads as its
  canonical one: `NMS:FKNMS` is `ONMS:FKNMS`), each once."""
  ids = {canonical_place_id(p) for p in place_ids}
  return [OUTLINE_NOTES[p] for p in sorted(ids) if p in OUTLINE_NOTES]


def with_outline_notes(method: str, place_ids: Iterable[str]) -> str:
  """`method` followed by the outline sentence of each place of the values file that has one; unchanged when none has."""
  notes = outline_notes(place_ids)
  if not notes:
    return method
  head = method.rstrip()
  return " ".join([head if head.endswith(".") else head + ".", *notes])
