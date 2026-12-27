// Generated official PRG snapshot metadata and compressed interior polygons.
import part0 from './prg-counties-part0.js';
import part1 from './prg-counties-part1.js';
import part2 from './prg-counties-part2.js';
import part3 from './prg-counties-part3.js';
import part4 from './prg-counties-part4.js';
export const PRG_COUNTY_METADATA = {
  "dataset": "Państwowy Rejestr Granic (PRG), Główny Urząd Geodezji i Kartografii",
  "sourceUrl": "https://opendata.geoportal.gov.pl/prg/granice/00_jednostki_administracyjne.zip",
  "documentationUrl": "https://www.geoportal.gov.pl/pl/dane/panstwowy-rejestr-granic-prg/",
  "sourceLayerDate": "2026-12-03",
  "retrievedDate": "2026-12-27",
  "sourceCrs": "EPSG:4258",
  "scale": 100000,
  "minimumClearanceDegrees": 0.001,
  "verifiedMinimumClearanceDegrees": 0.0010013754553702678,
  "sourceFeatures": 380,
  "verifiedCounties": 380,
  "excludedCountyCodes": [],
  "shpSha256": "632741c12cc47ade315d64697f943ca5c23c74f339f65f0d39126f66173b49b3",
  "dbfSha256": "7f2440c1df26c7743c434621cc48c955b286a3d202b74b8566f300b491d2a000",
  "format": "PRG1 zigzag delta varints, gzip, base64",
  "dataSha256": "5b122ffcf9ee8647cf9b7cf1077e0d9aa96d3fda6aa62ad8f79bc9881c7f72ad",
  "reviewDate": "2027-01-01"
} as const;
export const PRG_COUNTY_DATA = [part0, part1, part2, part3, part4].join('');
