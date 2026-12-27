import { useCallback, useEffect, useRef, useState } from 'react';
import type { Location, StationObservation, WeatherAggregatedData } from '../types';
import {
  ACCURACY_KEY, accuracyLocationKey, boundAccuracyStore, captureForecast, compareObservations,
  decodeAccuracyStore, deleteAccuracyLocation, emptyAccuracyStore, setAccuracyEnabled, type AccuracyStore
} from '../utils/accuracy';

export type AccuracyError = 'storage'|'corrupt'|'limit';
type HistoryState = { store:AccuracyStore; error:AccuracyError|null };

function readLocal():HistoryState {
  try {
    const raw=localStorage.getItem(ACCURACY_KEY);
    const decoded=decodeAccuracyStore(raw);
    if(!decoded)return {store:emptyAccuracyStore(),error:'corrupt'};
    return {store:boundAccuracyStore(decoded,Date.now()),error:null};
  }catch{return {store:emptyAccuracyStore(),error:'storage'};}
}

/** App-level, no network requests. Stable callbacks record only successful API retrievals.
 * Read the persisted value before each mutation to avoid a stale React state closure.
 */
export function useAccuracyHistory() {
  const [state,setState]=useState<HistoryState>(readLocal);
  const stateRef=useRef(state);
  const publish=useCallback((value:HistoryState)=>{
    stateRef.current=value;setState(value);
  },[]);
  const mutate=useCallback((operation:(store:AccuracyStore,now:number)=>AccuracyStore|null):boolean=>{
    try {
      const now=Date.now();
      const raw=localStorage.getItem(ACCURACY_KEY);
      const decoded=decodeAccuracyStore(raw);
      if(!decoded){publish({store:emptyAccuracyStore(),error:'corrupt'});return false;}
      const bounded=boundAccuracyStore(decoded,now);
      const result=operation(bounded,now);
      if(!result){publish({store:bounded,error:'limit'});return false;}
      // With no opt-in and no prior data, never create a new persisted key.
      const next=boundAccuracyStore(result,now);
      if(next.locations.length===0){
        if(raw!==null)localStorage.removeItem(ACCURACY_KEY);
      }else if(JSON.stringify(next)!==raw){
        localStorage.setItem(ACCURACY_KEY,JSON.stringify(next));
      }
      publish({store:next,error:null});return true;
    } catch {publish({store:stateRef.current.store,error:'storage'});return false;}
  },[publish]);
  // Purge expired entries upon opening, and reflect changes from another open tab.
  // This is best-effort client storage; there is no background collector.
  useEffect(()=>{
    mutate(store=>store);
    const listener=(e:StorageEvent)=>{if(e.key===ACCURACY_KEY||e.key===null)publish(readLocal());};
    window.addEventListener('storage',listener);
    return ()=>window.removeEventListener('storage',listener);
  },[mutate,publish]);

  const recordForecast=useCallback((location:Location,data:WeatherAggregatedData)=>{
    if(!stateRef.current.store.locations.some(l=>l.enabled&&l.key===accuracyLocationKey(location)))return;
    mutate((store,now)=>captureForecast(store,location,data,now));
  },[mutate]);
  const recordObservations=useCallback((location:Location,observations:StationObservation[])=>{
    if(!stateRef.current.store.locations.some(l=>l.enabled&&l.key===accuracyLocationKey(location)))return;
    mutate((store,now)=>compareObservations(store,location,observations,now));
  },[mutate]);
  const enable=useCallback((location:Location,enabled:boolean)=>
    mutate(store=>setAccuracyEnabled(store,location,enabled)),[mutate]);
  const remove=useCallback((location:Location)=>mutate(store=>deleteAccuracyLocation(store,location)),[mutate]);
  // Explicit action also lets the user recover from corrupt/oversize storage.
  const clearAll=useCallback(()=>{
    try{localStorage.removeItem(ACCURACY_KEY);publish({store:emptyAccuracyStore(),error:null});return true;}
    catch{publish({store:stateRef.current.store,error:'storage'});return false;}
  },[publish]);
  return {store:state.store,error:state.error,enable,remove,clearAll,recordForecast,recordObservations};
}
export type AccuracyHistory=ReturnType<typeof useAccuracyHistory>;
