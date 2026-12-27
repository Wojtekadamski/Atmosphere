import { useEffect, useRef, useState } from 'react';
import type { IndependentSources, Location, StationObservation } from '../types';

interface ObservationState {
  key: string;
  data: IndependentSources | null;
  loading: boolean;
  error: boolean;
}
type RecordObservations = (location: Location, observations: StationObservation[]) => void;

// Single request per displayed forecast location. Changing tabs never triggers
// more upstream requests, including MET Norway. Explicit source refresh stays available.
export function useObservations(location: Location | null, onObservations?: RecordObservations) {
  const [refresh, setRefresh] = useState(0);
  const [state, setState] = useState<ObservationState>({key:'',data:null,loading:false,error:false});
  const callback = useRef(onObservations);
  callback.current = onObservations;
  const key = location ? `${location.latitude},${location.longitude}` : '';
  useEffect(() => {
    if (!location) return;
    const controller = new AbortController();
    const loc = location;
    setState({key,data:null,loading:true,error:false});
    const p = new URLSearchParams({lat:String(loc.latitude),lon:String(loc.longitude)});
    fetch(`/api/observations?${p}`, {signal:controller.signal,cache:'no-store'}).then(async response => {
      if (!response.ok) throw new Error('Station observations unavailable');
      const body: IndependentSources = await response.json();
      if (controller.signal.aborted) return;
      setState({key,data:body,loading:false,error:false});
      try { callback.current?.(loc,body.observations); } catch { /* local history cannot block observations */ }
    }).catch(() => {
      if (!controller.signal.aborted) setState({key,data:null,error:true,loading:false});
    });
    return () => controller.abort();
  }, [key,refresh]);
  const result = state.key === key ? state : {key,data:null,loading:Boolean(key),error:false};
  return { ...result, onRefresh: () => setRefresh(value=>value+1) };
}
