/** Official Polish meteorological warnings. No warning jurisdiction is inferred
 * from a nearby station or a location name.
 * API: https://danepubliczne.imgw.pl/apiinfo
 * County coverage: https://imgw.pl/dlaczego-ostrzezenie-imgw-pib-obejmuje-caly-powiat-skoro-burza-przechodzi-tylko-przez-kilka-miejscowosci/
 */
import { IMGW_ATTRIBUTION, IMGW_WARNING_MAP, IMGW_SOURCE_URL } from './imgw.js';
import { countySnapshotCurrent, getBundledPolishCountyCode, PRG_COUNTY_SNAPSHOT } from './prg-counties.js';
import { coordinates, stringParam, type Query, ApiError } from './http.js';
import type { ImgwWarning, ImgwWarningsResult } from '../src/utils/weatherAlerts.js';

export const IMGW_WARNINGS_URL = 'https://danepubliczne.imgw.pl/api/data/warningsmeteo';
const CACHE_MS = 2 * 60_000;
const FAILURE_CACHE_MS = 30_000;
const MAX_BYTES = 2 * 1024 * 1024;
const MAX_ROWS = 1000;
const TIMEOUT_MS = 6000;

type Row = Record<string, unknown>;
type Feed = { rows: Row[]; fetchedAt: string };
type Cached = { expires: number; promise: Promise<Feed> };
const cache = new WeakMap<typeof fetch, Cached>();

const asObject = (value: unknown): Row | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Row : null;

/** Warnings use the Polish civil time shown on official warning PDFs/SMS,
 * not the UTC timestamps of the separate station-observations data feed.
 * The current JSON fields are naive YYYY-MM-DD HH:mm:ss. Compare both modern
 * Poland offsets (CET/CEST) against IANA Europe/Warsaw; reject ambiguous
 * autumn clock changes and nonexistent spring clock times instead of guessing. */
export function parsePolishWarningTime(raw: unknown): string | null {
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(raw)) return null;
  const naive = Date.parse(raw.replace(' ', 'T') + 'Z');
  if (!Number.isFinite(naive) || new Date(naive).toISOString().slice(0,19).replace('T',' ') !== raw) return null;
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone:'Europe/Warsaw', year:'numeric', month:'2-digit', day:'2-digit',
    hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle:'h23',
  });
  const matches = [1,2].map(offset=>naive-offset*3600_000).filter(ms=>{
    const parts = Object.fromEntries(formatter.formatToParts(ms).map(p=>[p.type,p.value]));
    return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}` === raw;
  });
  return matches.length === 1 ? new Date(matches[0]).toISOString() : null;
}

function readText(value: unknown, limit: number, optional = false): string | null {
  if (optional && (value === undefined || value === null)) return '';
  // Retain original official wording, including line breaks.
  return typeof value === 'string' && value.length <= limit && (optional || !!value.trim()) ? value : null;
}

async function download(fetcher: typeof fetch): Promise<Feed> {
  const controller = new AbortController();
  let timeout: ReturnType<typeof setTimeout>;
  const deadline = new Promise<never>((_,reject)=>{
    timeout = setTimeout(()=>{controller.abort();reject(new Error('IMGW warnings timed out'));},TIMEOUT_MS);
  });
  const request = async () => {
    const response = await fetcher(IMGW_WARNINGS_URL,{signal:controller.signal,headers:{Accept:'application/json'}});
    if (!response.ok || !response.body || Number(response.headers.get('content-length')) > MAX_BYTES)
      throw new Error('IMGW warnings feed unavailable');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let bytes = 0, json = '';
    try {
      while (true) {
        const {done,value} = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > MAX_BYTES) {controller.abort();throw new Error('IMGW warnings response too large');}
        json += decoder.decode(value,{stream:true});
      }
      json += decoder.decode();
    } finally {reader.releaseLock();}
    const parsed: unknown = JSON.parse(json);
    if (!Array.isArray(parsed) || parsed.length >= MAX_ROWS) throw new Error('Invalid/incomplete IMGW warning feed');
    const rows = parsed.map(asObject);
    // Even an unknown/invalid TERYT list could refer to the current county; fail closed.
    if (rows.some(row=>!row || !Array.isArray(row.teryt) || !row.teryt.length ||
      row.teryt.some(code=>typeof code!=='string' || !/^\d{4}$/.test(code))))
      throw new Error('Unverifiable warning jurisdiction');
    return {rows:rows as Row[],fetchedAt:new Date().toISOString()};
  };
  try {return await Promise.race([request(),deadline]);}
  finally {clearTimeout(timeout!);}
}

function loadFeed(fetcher: typeof fetch): Promise<Feed> {
  const existing = cache.get(fetcher);
  if (existing && existing.expires>Date.now()) return existing.promise;
  const entry: Cached = {
    expires:Date.now()+CACHE_MS,
    promise:download(fetcher).catch(error=>{entry.expires=Date.now()+FAILURE_CACHE_MS;throw error;}),
  };
  cache.set(fetcher,entry);
  return entry.promise;
}

function readWarning(row: Row, now: number): ImgwWarning | null {
  const id=readText(row.id,128), event=readText(row.nazwa_zdarzenia,200), text=readText(row.tresc,12000);
  const office=readText(row.biuro,300,true), comment=readText(row.komentarz,4000,true);
  const validFrom = parsePolishWarningTime(row.obowiazuje_od);
  const validUntil = parsePolishWarningTime(row.obowiazuje_do);
  const publishedAt = parsePolishWarningTime(row.opublikowano);
  const degree=typeof row.stopien==='string' && /^[123]$/.test(row.stopien) ? Number(row.stopien) :
    typeof row.stopien==='number' && [1,2,3].includes(row.stopien) ? row.stopien : null;
  if (!id || !event || !text || office===null || comment===null || !validFrom || !validUntil ||
    !publishedAt || degree===null || Date.parse(validUntil)<=Date.parse(validFrom) ||
    Date.parse(publishedAt)>now+60_000) return null;
  const rawProbability=row.prawdopodobienstwo;
  const probability=typeof rawProbability==='string' && /^\d{1,3}$/.test(rawProbability) ?
    Number(rawProbability) : typeof rawProbability==='number' ? rawProbability : null;
  return {id,event,degree:degree as 1|2|3,text,comment,office,validFrom,validUntil,publishedAt,
    probability:probability!==null && Number.isFinite(probability) && probability>=0 && probability<=100 ? probability : null};
}

function result(status: ImgwWarningsResult['status'], countyCode: string|null = null,
  checkedAt: string|null = null, warnings: ImgwWarning[] = [],
  jurisdictionReason?:ImgwWarningsResult['jurisdictionReason']): ImgwWarningsResult {
  return {status,countyCode,checkedAt,warnings,sourceUrl:IMGW_SOURCE_URL,warningMap:IMGW_WARNING_MAP,attribution:IMGW_ATTRIBUTION,
    countyBoundary:PRG_COUNTY_SNAPSHOT,...(jurisdictionReason?{jurisdictionReason}:{})};
}

export async function getImgwWarnings(lat:number, lon:number, countryCode = '', fetcher:typeof fetch = fetch): Promise<ImgwWarningsResult> {
  const code = countryCode.trim().toUpperCase();
  if (code && code !== 'PL') return result('outsidePoland');
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return result('jurisdictionUnknown');
  if (lat<49 || lat>55 || lon<14 || lon>24.3)
    return result(code==='PL' ? 'jurisdictionUnknown' : 'outsidePoland');
  // Deterministic lookup in independently certified inner polygons. No Geoportal
  // network call and no user coordinates sent to any boundary provider.
  if (!countySnapshotCurrent()) return result('jurisdictionUnknown',null,null,[],'snapshotExpired');
  const countyCode = getBundledPolishCountyCode(lat,lon);
  if (!countyCode) return result('jurisdictionUnknown',null,null,[],'outsideVerifiedInterior');
  try {
    const feed = await loadFeed(fetcher);
    const now = Date.now();
    // The fetch may straddle Polish midnight. Revalidate before returning any
    // county-specific list, including a cached feed or an empty list.
    if (!countySnapshotCurrent(now)) return result('jurisdictionUnknown',null,null,[],'snapshotExpired');
    const warnings: ImgwWarning[]=[];
    const ids = new Set<string>();
    for (const row of feed.rows) {
      if (!(row.teryt as string[]).includes(countyCode)) continue;
      const warning = readWarning(row,now);
      if (!warning || ids.has(warning.id)) throw new Error('Invalid/ambiguous warning for this county');
      ids.add(warning.id);
      if (Date.parse(warning.validUntil)>now) warnings.push(warning);
    }
    warnings.sort((a,b)=>a.validFrom.localeCompare(b.validFrom)||b.degree-a.degree);
    return result('available',countyCode,feed.fetchedAt,warnings);
  } catch {
    return result('unavailable',countyCode);
  }
}

export function weatherWarnings(query: Query): Promise<ImgwWarningsResult> {
  const {latitude,longitude}=coordinates(query);
  const country=stringParam(query,'countryCode',2).toUpperCase();
  if (country && !/^[A-Z]{2}$/.test(country)) throw new ApiError(400,'Invalid countryCode');
  return getImgwWarnings(latitude,longitude,country);
}
