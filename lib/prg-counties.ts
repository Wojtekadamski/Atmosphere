/** Server-only deterministic county lookup against the verified official PRG
 * snapshot. No location coordinate is sent to Geoportal at runtime. The
 * stored polygons are strict interiors, not approximate expanded boundaries.
 */
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {PRG_COUNTY_DATA, PRG_COUNTY_METADATA} from './prg-data/prg-counties-data.js';

export const PRG_COUNTY_SNAPSHOT={
  source:'GUGiK – Państwowy Rejestr Granic (PRG)',
  sourceUrl:PRG_COUNTY_METADATA.sourceUrl,
  documentationUrl:PRG_COUNTY_METADATA.documentationUrl,
  layerDate:PRG_COUNTY_METADATA.sourceLayerDate,
  retrievedDate:PRG_COUNTY_METADATA.retrievedDate,
  reviewDate:PRG_COUNTY_METADATA.reviewDate,
  method:'verified conservative interior',
  verifiedCounties:PRG_COUNTY_METADATA.verifiedCounties,
  // Jan 1 at Polish midnight. Never silently treat the previous year's
  // snapshot as a current administrative boundary after annual changes.
  expiresAt:new Date(PRG_COUNTY_METADATA.reviewDate+'T00:00:00+01:00').toISOString(),
} as const;

type Point=[number,number];
type Bounds=[minX:number,minY:number,maxX:number,maxY:number];
interface Polygon {rings:Point[][];bounds:Bounds}
interface County {code:string;polygons:Polygon[]}

let decoded:County[]|null|undefined;
const MAX_DATA_BYTES=1_000_000;
const MIN_X=14*PRG_COUNTY_METADATA.scale,MAX_X=25*PRG_COUNTY_METADATA.scale;
const MIN_Y=48*PRG_COUNTY_METADATA.scale,MAX_Y=56*PRG_COUNTY_METADATA.scale;

function decodeCounties():County[]|null {
  if(decoded!==undefined)return decoded;
  try {
    const raw=gunzipSync(Buffer.from(PRG_COUNTY_DATA,'base64'),{maxOutputLength:MAX_DATA_BYTES});
    if(raw.subarray(0,4).toString('ascii')!=='PRG1' ||
       createHash('sha256').update(raw).digest('hex')!==PRG_COUNTY_METADATA.dataSha256)throw Error('Invalid PRG interior data');
    let index=4;
    function uint():number {
      let n=0,factor=1;
      for(let i=0;i<5;i++){
        if(index>=raw.length)throw Error('Truncated PRG data');
        const b=raw[index++];n+=(b&127)*factor;
        if(b<128){if(!Number.isSafeInteger(n)||n>0xffffffff)throw Error('Invalid PRG integer');return n;}
        factor*=128;
      }
      throw Error('Invalid PRG integer');
    }
    function sint():number {const n=uint();return n%2===0?n/2:-(n+1)/2;}
    const count=uint();
    if(count!==PRG_COUNTY_METADATA.verifiedCounties)throw Error('Incomplete PRG interior data');
    const counties:County[]=[];const codes=new Set<string>();
    for(let i=0;i<count;i++){
      const code=String(uint()).padStart(4,'0'),polygonCount=uint();
      if(!/^\d{4}$/.test(code)||codes.has(code)||polygonCount<1||polygonCount>200)throw Error('Invalid PRG county');
      codes.add(code);
      const polygons:Polygon[]=[];
      for(let j=0;j<polygonCount;j++){
        const countRings=uint();
        if(countRings<1||countRings>200)throw Error('Invalid PRG polygon');
        const bounds:Bounds=[Infinity,Infinity,-Infinity,-Infinity],rings:Point[][]=[];
        for(let k=0;k<countRings;k++){
          const countPoints=uint();
          if(countPoints<4||countPoints>50_000)throw Error('Invalid PRG ring');
          const ring:Point[]=[];let x=0,y=0;
          for(let p=0;p<countPoints;p++){
            x+=sint();y+=sint();
            if(x<MIN_X||x>MAX_X||y<MIN_Y||y>MAX_Y)throw Error('Invalid PRG coordinate');
            ring.push([x,y]);
            if(k===0){bounds[0]=Math.min(bounds[0],x);bounds[1]=Math.min(bounds[1],y);
              bounds[2]=Math.max(bounds[2],x);bounds[3]=Math.max(bounds[3],y);}
          }
          if(ring.at(-1)![0]!==ring[0][0]||ring.at(-1)![1]!==ring[0][1])throw Error('Open PRG ring');
          rings.push(ring);
        }
        polygons.push({rings,bounds});
      }
      counties.push({code,polygons});
    }
    if(index!==raw.length)throw Error('Trailing PRG data');
    decoded=counties;
  }catch{decoded=null;}
  return decoded;
}

/** 1 inside, 0 outside, -1 along a verified inner polygon boundary. */
function ringContains(ring:Point[],x:number,y:number):number {
  let inside=false;
  // Coordinates use integer units of 1e-5°; requested point stays unrounded.
  for(let i=0,j=ring.length-2;i<ring.length-1;j=i++){
    const [xi,yi]=ring[i],[xj,yj]=ring[j];
    const dx=xj-xi,dy=yj-yi,len=dx*dx+dy*dy;
    if(len>0){
      const t=((x-xi)*dx+(y-yi)*dy)/len;
      if(t>=0&&t<=1&&Math.hypot(x-(xi+t*dx),y-(yi+t*dy))<1e-6)return -1;
    }
    if((yi>y)!==(yj>y)&&x<(xj-xi)*(y-yi)/(yj-yi)+xi)inside=!inside;
  }
  return inside?1:0;
}
function polygonContains(p:Polygon,x:number,y:number):number {
  const [minX,minY,maxX,maxY]=p.bounds;
  if(x<minX||x>maxX||y<minY||y>maxY)return 0;
  const outer=ringContains(p.rings[0],x,y);
  if(outer!==1)return outer;
  for(const hole of p.rings.slice(1)){
    const state=ringContains(hole,x,y);if(state<0)return -1;if(state===1)return 0;
  }
  return 1;
}

export function countySnapshotCurrent(now=Date.now()):boolean {
  return Number.isFinite(now)&&now>=Date.parse(PRG_COUNTY_SNAPSHOT.layerDate+'T00:00:00+01:00')&&
    now<Date.parse(PRG_COUNTY_SNAPSHOT.expiresAt);
}

/** Return a TERYT code only for a point verified inside the conservative
 * interior of exactly one official snapshot county. Near any border,
 * unverified points, invalid/outdated data, and outside Poland return null.
 */
export function getBundledPolishCountyCode(lat:number,lon:number,now=Date.now()):string|null {
  if(!countySnapshotCurrent(now)||!Number.isFinite(lat)||!Number.isFinite(lon)||lat<49||lat>55||lon<14||lon>24.3)return null;
  const counties=decodeCounties();
  if(!counties)return null;
  const x=lon*PRG_COUNTY_METADATA.scale,y=lat*PRG_COUNTY_METADATA.scale;
  let found:string|null=null;
  for(const county of counties){
    for(const polygon of county.polygons){
      const result=polygonContains(polygon,x,y);
      if(result===-1)return null;
      if(result===1){
        if(found!==null&&found!==county.code)return null;
        found=county.code;
      }
    }
  }
  return found;
}
