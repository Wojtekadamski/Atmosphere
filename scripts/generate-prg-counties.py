#!/usr/bin/env python3
"""Build a conservative offline county lookup from the official GUGiK PRG SHP.

Requires GDAL Python bindings with GEOS (/usr/bin/python3 on Debian).
Download the official administrative-units ZIP:
https://opendata.geoportal.gov.pl/prg/granice/00_jednostki_administracyjne.zip
Extract A02_Granice_powiatow.{shp,shx,dbf,prj,cpg}; point this script at the shp.

The PRG county source is ETRS89 (EPSG:4258, longitude/latitude traditional
GIS order). ETRS89/WGS84 modern coordinate-frame offset is small compared
with the deliberately conservative 0.001° minimum boundary clearance.
We never infer an entire county by nearest town or simplified outline.
Each stored polygon is an inward approximation, quantized to 1e-5° and
GEOS-validated as strictly contained by the original, with clearance
of at least 0.001° from the original polygon boundary. Points not inside
exactly one stored interior must remain unknown. No geometry repair or
approximate fallback for invalid/unverifiable source polygons.
"""
import base64
import gzip
import hashlib
import json
import pathlib
import sys
import re
from osgeo import ogr
from datetime import datetime, timezone

ogr.UseExceptions()
SCALE = 100000
CLEARANCE = 0.001
EXPECTED_COUNT = 380

def quantized(g):
    """Return rounded polygon coordinates, deleting consecutive duplicates."""
    name = g.GetGeometryName()
    if name not in ("POLYGON", "MULTIPOLYGON") or g.IsEmpty():
        return None
    polygons = [g] if name == "POLYGON" else [g.GetGeometryRef(i) for i in range(g.GetGeometryCount())]
    coords = []
    for p in polygons:
        rings = []
        for j in range(p.GetGeometryCount()):
            points = []
            for x,y,*_ in p.GetGeometryRef(j).GetPoints():
                point = [round(x*SCALE), round(y*SCALE)]
                if not points or point != points[-1]:
                    points.append(point)
            if points and points[0] != points[-1]:
                points.append(points[0])
            if len(points)<4 or len(set(map(tuple,points)))<3:
                # A collapsed exterior or hole must not silently expand the polygon.
                return None
            rings.append(points)
        if not rings:
            return None
        coords.append(rings)
    return coords

def as_ogr(coords):
    return ogr.CreateGeometryFromJson(json.dumps({"type":"MultiPolygon","coordinates":[[[[x/SCALE,y/SCALE] for x,y in ring] for ring in polygon] for polygon in coords]}))

def encode(coords):
    output=[]
    for polygon in coords:
        rings=[]
        for ring in polygon:
            x0,y0=ring[0]
            flat=[x0,y0]
            prev_x,prev_y=x0,y0
            for x,y in ring[1:]:
                flat.extend([x-prev_x,y-prev_y])
                prev_x,prev_y=x,y
            rings.append(flat)
        output.append(rings)
    return output

def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def main():
    if len(sys.argv)!=4:
        raise SystemExit("usage: generate-prg-counties.py SOURCE.shp OUTPUT_DIRECTORY RETRIEVED_YYYY-MM-DD")
    shp=pathlib.Path(sys.argv[1]); out=pathlib.Path(sys.argv[2]); retrieved=sys.argv[3]
    assert re.fullmatch(r"\d{4}-\d{2}-\d{2}",retrieved)
    ds=ogr.Open(str(shp)); layer=ds.GetLayer()
    assert layer.GetSpatialRef().GetAuthorityCode(None)=="4258","Unexpected source CRS"
    assert layer.GetFeatureCount()==EXPECTED_COUNT,"Unexpected county count; review data before publishing"
    date=layer.GetMetadataItem("DBF_DATE_LAST_UPDATE")
    assert date and re.fullmatch(r"\d{4}-\d{2}-\d{2}",date),"Source date required"
    counties={}; excluded=[]; min_distance=float("inf"); nverts=0
    originals={}; quantized_geometries={}
    for feature in layer:
        code=feature.GetField("JPT_KOD_JE")
        name=feature.GetField("JPT_NAZWA_")
        if not isinstance(code,str) or not re.fullmatch(r"\d{4}",code) or code in counties or code in excluded:
            raise RuntimeError(f"Bad or duplicate TERYT code {code!r}")
        original=feature.GetGeometryRef().Clone()
        originals[code]=original
        if not original.IsValid():
            excluded.append(code); print("invalid source, excluded",code,name,file=sys.stderr); continue
        boundary=original.Boundary()
        found=None
        # Coarse topology-preserving simplification then inward erosion.
        # The only accepted output is the final quantized geometry proven
        # contained/clear by the original geometry, not an assumed tolerance.
        for first,inset,last in [(0.0015,0.0030,0.0008),(0.0015,0.0040,0.0008),
                                 (0.0010,0.0030,0.0005),(0.0007,0.0025,0.0003),(0.0005,0.0020,0.0002)]:
            smoothed=original.SimplifyPreserveTopology(first)
            inset_geom=smoothed.Buffer(-inset,2)
            if inset_geom.IsEmpty():continue
            candidate=inset_geom.SimplifyPreserveTopology(last)
            coords=quantized(candidate)
            if not coords:continue
            rounded=as_ogr(coords)
            if not rounded.IsValid() or not original.Contains(rounded):continue
            distance=boundary.Distance(rounded)
            if distance<CLEARANCE:continue
            found=(coords,distance)
            break
        if not found:
            excluded.append(code); print("no verified interior, excluded",code,name,file=sys.stderr);continue
        coords,distance=found
        counties[code]=encode(coords)
        quantized_geometries[code]=as_ogr(coords)
        nverts+=sum(len(ring) for poly in coords for ring in poly)
        min_distance=min(min_distance,distance)
    # A source topology issue must not create a false county assignment.
    # Prove each accepted inner geometry also intersects no other official
    # county geometry. The envelope prefilter is only an optimization.
    for code, candidate in list(quantized_geometries.items()):
        x0,x1,y0,y1=candidate.GetEnvelope()
        for other, original in originals.items():
            if other==code:continue
            u0,u1,v0,v1=original.GetEnvelope()
            if x1<u0 or u1<x0 or y1<v0 or v1<y0:continue
            try:
                intersects=candidate.Intersects(original)
            except RuntimeError:
                intersects=True # unverifiable source geometry: fail closed
            if intersects:
                excluded.append(code)
                del counties[code]
                print("possible overlap with source county, excluded",code,other,file=sys.stderr)
                break
    assert len(counties)+len(excluded)==EXPECTED_COUNT
    assert len(counties)>=370,"Too many unverifiable counties, review inputs"
    assert min_distance>=CLEARANCE
    out.mkdir(parents=True,exist_ok=True)
    metadata={"dataset":"Państwowy Rejestr Granic (PRG), Główny Urząd Geodezji i Kartografii",
              "sourceUrl":"https://opendata.geoportal.gov.pl/prg/granice/00_jednostki_administracyjne.zip",
              "documentationUrl":"https://www.geoportal.gov.pl/pl/dane/panstwowy-rejestr-granic-prg/",
              "sourceLayerDate":date,"retrievedDate":retrieved,"sourceCrs":"EPSG:4258",
              "scale":SCALE,"minimumClearanceDegrees":CLEARANCE,"verifiedMinimumClearanceDegrees":min_distance,
              "sourceFeatures":EXPECTED_COUNT,"verifiedCounties":len(counties),"excludedCountyCodes":excluded,
              "shpSha256":sha(shp),"dbfSha256":sha(shp.with_suffix(".dbf"))}
    # Zigzag/unsigned variable-length integer stream reduces transport size.
    # Format PRG1: count, then code, polygon count, each polygon ring count,
    # each ring point count, then zigzag x/y delta pairs (first point absolute).
    raw=bytearray(b"PRG1")
    def uint(value):
        assert value>=0
        while value>=128:
            raw.append((value&127)|128)
            value>>=7
        raw.append(value)
    def sint(value):
        uint(value*2 if value>=0 else -value*2-1)
    uint(len(counties))
    for code,polys in sorted(counties.items()):
        uint(int(code)); uint(len(polys))
        for poly in polys:
            uint(len(poly))
            for ring in poly:
                uint(len(ring)//2)
                for value in ring:sint(value)
    metadata["format"]="PRG1 zigzag delta varints, gzip, base64"
    metadata["dataSha256"]=hashlib.sha256(raw).hexdigest()
    metadata["reviewDate"]=str(int(date[:4])+1)+"-01-01"
    binary=gzip.compress(raw,compresslevel=9,mtime=0)
    encoded=base64.b64encode(binary).decode()
    # Split into independently transportable text blobs if necessary; no
    # filesystem dependency or separate binary assets at server runtime.
    chunk_size=80000
    chunks=[encoded[i:i+chunk_size] for i in range(0,len(encoded),chunk_size)]
    for existing in out.glob("prg-counties-part*.ts"):existing.unlink()
    for i,chunk in enumerate(chunks):
        (out/f"prg-counties-part{i}.ts").write_text("// Generated from official GUGiK PRG by scripts/generate-prg-counties.py; do not edit.\nexport default '"+chunk+"';\n",encoding="utf-8")
    index="// Generated official PRG snapshot metadata and compressed interior polygons.\n"
    index+="\n".join(f"import part{i} from './prg-counties-part{i}.js';" for i in range(len(chunks)))+"\n"
    index+="export const PRG_COUNTY_METADATA = "+json.dumps(metadata,ensure_ascii=False,indent=2)+" as const;\n"
    index+="export const PRG_COUNTY_DATA = ["+", ".join(f"part{i}" for i in range(len(chunks)))+"].join('');\n"
    (out/"prg-counties-data.ts").write_text(index,encoding="utf-8")
    print("verified",len(counties),"excluded",excluded,"vertices",nverts,"min-clearance",min_distance)
    print("raw",len(raw),"gzip",len(binary),"base64",len(encoded),"chunks",len(chunks))

if __name__=="__main__":
    main()
