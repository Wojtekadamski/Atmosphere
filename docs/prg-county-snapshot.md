# Offline county verification for IMGW warnings

Atmosphere uses a conservative local snapshot of the **Główny Urząd Geodezji i Kartografii (GUGiK) – Państwowy Rejestr Granic (PRG)**. This avoids dependence on the Geoportal runtime API and avoids sending the user's coordinates to it. Meteorological warnings themselves are still retrieved from the official, nationwide IMGW-PIB warning feed; a boundary match does not imply that the warning feed is current or that there is no danger.

Official sources:
- [GUGiK PRG technical documentation and download links](https://www.geoportal.gov.pl/pl/dane/panstwowy-rejestr-granic-prg/)
- [Official 2026 PRG update and free public reuse](https://www.geoportal.gov.pl/aktualnosci/aktualizacja-danych-prg-na-1-stycznia-2026-r/)
- [GUGiK data provided free without an application under Article 40a (2)](https://www.gov.pl/web/gugik/dane-udostepniane-bez-platnie-do-pobrania-z-serwisu-wwwgeoportalgovpl)
- [Official administrative-unit SHP ZIP](https://opendata.geoportal.gov.pl/prg/granice/00_jednostki_administracyjne.zip)

## Snapshot and validation

- Downloaded 2026-12-27. Official archive Last-Modified: 2026-12-18 14:21:05 UTC; ETag `6b254151-16793387`.
- County layer `A02_Granice_powiatow`, DBF layer date 2026-12-03, 380 official county features (TERYT `JPT_KOD_JE`), geographic ETRS89 EPSG:4258, longitude/latitude traditional GIS order. The entire county SHP/DBF and companion files were extracted with ZIP CRC verification (standard partial HTTP range retrieval of only the relevant ZIP entries).
- Source SHA-256: SHP `632741c12cc47ade315d64697f943ca5c23c74f339f65f0d39126f66173b49b3`; DBF `7f2440c1df26c7743c434621cc48c955b286a3d202b74b8566f300b491d2a000`.
- All 380 counties successfully generated. Each stored county is a topology-preserving, inward, quantized interior; **not** a replacement for the official boundaries. The final quantized geometry was verified using GEOS to be valid, strictly contained in its original county, at least 0.001° from the original county boundary (roughly at least 64 m in Poland), and not intersect any other original county polygon. This margin is more than the modern ETRS89/WGS84 coordinate-frame difference. Unknown source geometry or overlapping polygons are deliberately excluded rather than repaired.
- 86,935 retained vertices, verified minimum clearance 0.0010013754553702678°. Encoded as signed delta varints, gzip and base64 with SHA-256 validation; 295,653-byte gzip, split text blobs for repository transport.
- Runtime reports a county only if the requested point is strictly inside exactly one such verified interior. Any point near the official boundary, outside the verified interiors, in ambiguous/malformed data, or on an inner boundary is **unknown**. This may omit some legitimate county areas; it avoids attributing the wrong county's warning.

County boundaries may change through administrative changes, particularly on January 1. This snapshot expires at 2027-01-01 00:00 Polish time (2026-12-31T23:00:00Z). Until a newer official county layer is reviewed and rebuilt, Atmosphere fails closed and links to the official IMGW warning map. The date/expiry is exposed in the warning API and UI. In-year changes may not be reflected in any static snapshot; check the official map for consequential decisions.

## Rebuild

Do not change the date simply to extend validity. Download the updated official ZIP, extract the `A02_Granice_powiatow.{shp,shx,dbf,prj,cpg}` members and verify the source layer/date. Run:

```bash
# With GDAL Python bindings compiled with GEOS (e.g. Debian python3-gdal)
/usr/bin/python3 scripts/generate-prg-counties.py /path/to/A02_Granice_powiatow.shp lib/prg-data YYYY-MM-DD
npm run lint
npm test
npm run test:api-runtime
```

The generator obtains the layer date from the official DBF metadata, checks the county count, validates original/quantized geometry, clearance, and cross-county non-overlap, and creates a new review date of January 1 of the following layer year. If the official number of counties changes, review the new TERYT codes and update the generator/test expectations intentionally. Refresh date-specific border fixtures from the current official layer if any county boundaries changed. Remove old generated part files no longer needed (generator does this). Review the generated provenance metadata and sample matches before releasing.

The official data is attributed in the source metadata and UI; warning text remains unchanged from IMGW-PIB with its separate attribution.
