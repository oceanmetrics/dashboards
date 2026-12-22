"""a fake of Copernicus Marine's STAC for one dataset (the product and the item of its newest version), as JSON by URL; the
query string (the client tag) is ignored and every URL asked is logged."""
DS = "cmems_mod_glo_bgc-car_anfc_0.25deg_P1M-m"
PRODUCT = "GLOBAL_ANALYSISFORECAST_BGC_001_028"
ROOT = f"https://stac.marine.copernicus.eu/metadata/{PRODUCT}/"
ITEM = f"{ROOT}{DS}_202311/dataset.stac.json"
DOCS = {
  f"{ROOT}product.stac.json": {
    "id": PRODUCT, "title": "Global Ocean Biogeochemistry Analysis and Forecast", "sci:doi": "10.48670/moi-00015",
    "providers": [{"name": "Mercator Ocean International", "roles": ["producer"]},
                  {"name": "Copernicus Marine Service", "roles": ["host", "processor"], "url": "https://marine.copernicus.eu"}],
    "links": [{"rel": "item", "href": f"{DS}_202211/dataset.stac.json"}, {"rel": "item", "href": f"{DS}_202311/dataset.stac.json"},
              {"rel": "license", "href": "https://marine.copernicus.eu/user-corner/service-commitments-and-licence"}]},
  ITEM: {"id": f"{DS}_202311", "properties": {
    "start_datetime": "2021-10-01T00:00:00Z", "end_datetime": "2026-11-01T00:00:00Z",
    "cube:variables": {"dissic": {"unit": "mol m-3", "standardName": "mole_concentration_of_dissolved_inorganic_carbon_in_sea_water",
                                  "name": {"en": "Dissolved inorganic carbon"}}}},
    "assets": {"geoChunked": {"href": f"https://s3.example/arco/{PRODUCT}/{DS}_202311/geoChunked.zarr"}}},
}


def fetch_json(log=None):
  def fetch(url):
    bare = url.split("?")[0]
    if log is not None:
      log.append(url)
    if bare not in DOCS:
      raise FileNotFoundError(bare)
    return DOCS[bare]
  return fetch
