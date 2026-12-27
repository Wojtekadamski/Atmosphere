export interface Location {
  id: string | number;
  name: string;
  region: string;
  country: string;
  countryCode: string;
  latitude: number;
  longitude: number;
  timezone: string;
  population?: number;
}

export type ProviderId = 'ecmwf' | 'gfs' | 'ukmo' | 'icon' | 'gem' | 'jma' | 'metno' | 'meteofrance';

export interface WeatherProvider {
  id: ProviderId;
  name: string;
  shortName: string;
  organization: string;
  color: string;
  accentBg: string;
  badgeBorder: string;
  description: string;
}

// Additional hourly fields from the actual Open-Meteo model responses.
export type AdvancedMetricKey = 'dewPoint' | 'pressureMsl' | 'uvIndex' | 'visibility' | 'windGusts';
export type AdvancedProviderData = Record<AdvancedMetricKey, number | null>;
export interface AdvancedMetric {
  mean: number | null;
  min: number | null;
  max: number | null;
  count: number;
  models: ProviderId[];
}
export type AdvancedWeatherMetrics = Record<AdvancedMetricKey, AdvancedMetric>;

// A null is unavailable data, not a zero or an inferred value.
export interface ProviderHourData {
  temp: number | null;
  feelsLike: number | null;
  rainProb: number | null;
  rainAmount: number | null;
  humidity: number | null;
  windSpeed: number | null;
  windDirection: number | null;
  // Optional for compatibility with stored forecasts and clients predating this feature.
  // dewPoint °C, pressureMsl hPa, uvIndex unitless, visibility m, windGusts km/h.
  advanced?: AdvancedProviderData;
}

export interface ModelCounts {
  temperature: number;
  rainProb: number;
  rainAmount: number;
  wind: number;
}

export interface HourlyPoint {
  time: string; // Absolute UTC ISO timestamp; labels use location timezone
  localDate: string;
  displayTime: string;
  hour: number;
  dayName: string;
  formattedDate: string;
  providers: Record<ProviderId, ProviderHourData>;
  averageTemp: number | null;
  medianTemp: number | null;
  minTemp: number | null;
  maxTemp: number | null;
  averageRainProb: number | null;
  averageRainAmount: number | null;
  maxRainProb: number | null;
  averageHumidity: number | null;
  averageFeelsLike: number | null;
  averageWindSpeed: number | null;
  averageWindDirection: number | null;
  weatherCode: number | null;
  modelCounts: ModelCounts;
  advanced?: AdvancedWeatherMetrics;
}

export interface DailyPoint {
  date: string;
  dayOfWeek: string;
  highTemp: number | null;
  lowTemp: number | null;
  rainProb: number | null;
  weatherCode: number | null;
  providers: Record<ProviderId, { highTemp: number | null; lowTemp: number | null; rainProb: number | null; hours: number }>;
}

export interface CurrentConditions {
  time: string;
  localTime: string;
  temp: number | null;
  feelsLike: number | null;
  rainProb: number | null;
  humidity: number | null;
  windSpeed: number | null;
  windDirection: number | null;
  weatherCode: number | null;
  providerTemps: Record<ProviderId, number | null>;
  spreadDeg: number | null;
  modelCounts: ModelCounts;
  advanced?: AdvancedWeatherMetrics;
}

export interface WeatherAggregatedData {
  location: Location;
  current: CurrentConditions;
  hourly: HourlyPoint[];
  daily: DailyPoint[];
  fetchedAt: string;
}

export type TempUnit = 'C' | 'F';
export type WindUnit = 'kmh' | 'mph';
export type Language = 'en' | 'pl';
export type GraphViewMode = 'aggregated' | 'all' | 'rain' | 'combined' | 'wind';
export type TimeRange = 24 | 48 | 72; // hours

export interface WeatherCodeInfo {
  description: string;
  iconName: string;
}

export interface StationObservation {
  source: 'IMGW' | 'NOAA METAR';
  station: string;
  latitude: number;
  longitude: number;
  distanceKm: number;
  observedAt: string;
  temperature: number | null;
  humidity: number | null;
  humidityDerived?: boolean;
  windSpeed: number | null;
  windDirection: number | null;
  precipitation?: number | null;
  precipitationPeriod?: string;
  fieldObservedAt?: Partial<Record<'temperature'|'humidity'|'windSpeed'|'windDirection'|'precipitation', string>>;
}

export interface ExternalForecast {
  source: 'MET Norway';
  validAt: string;
  fetchedAt: string;
  temperature: number | null;
  humidity: number | null;
  windSpeed: number | null;
  windDirection: number | null;
  precipitation: number | null;
  precipitationPeriod: string | null;
  explanation?: string;
}

export interface IndependentSources {
  observations: StationObservation[];
  metNorway: {status: 'available'|'unavailable'|'disabled'; forecast: ExternalForecast | null};
  imgw: {status: 'available'|'unavailable'; attribution:string; warningMap:string; sourceUrl:string};
  metar: {status: 'available'|'unavailable'; sourceUrl:string};
}
