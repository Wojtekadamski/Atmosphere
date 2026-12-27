import express from 'express';
import path from 'node:path';
import { handle } from './lib/handlers.js';
import { fetchForecastResponse } from './lib/weather.js';
import { independentSources } from './lib/independent-sources.js';
import { gpsLocation, searchCities } from './lib/geocoding.js';
import { fetchMapForecast } from './lib/map-weather-server.js';
import { weatherWarnings } from './lib/imgw-warnings.js';

// Same pure handlers for local Express and Vercel. No second weather engine.
const app = express();
const port = Number(process.env.PORT || 3000);
app.disable('x-powered-by');
app.all('/api/weather', (req,res) => { void handle(req.method,req.query,res,fetchForecastResponse,true); });
app.all('/api/search', (req,res) => { void handle(req.method,req.query,res,searchCities,true); });
app.all('/api/reverse-geocode', (req,res) => { void handle(req.method,req.query,res,gpsLocation); });
app.all('/api/observations', (req,res) => { void handle(req.method,req.query,res,independentSources); });
app.all('/api/map-weather', (req,res) => { void handle(req.method,req.query,res,fetchMapForecast); });
app.all('/api/warnings', (req,res) => { void handle(req.method,req.query,res,weatherWarnings); });
app.use('/api', (_req,res) => { res.status(404).json({error:'Unknown API route'}); });

async function start() {
  if (process.env.NODE_ENV !== 'production' && !process.argv.includes('--production')) {
    const { createServer } = await import('vite');
    const vite = await createServer({ server: { middlewareMode:true }, appType:'spa' });
    app.use(vite.middlewares);
  } else {
    const dist = path.resolve('dist');
    app.use(express.static(dist));
    app.get('*',(_req,res)=>res.sendFile(path.join(dist,'index.html')));
  }
  app.listen(port,'0.0.0.0',()=>console.log(`Atmosphere listening on port ${port}`));
}
start().catch(error=>{console.error(error);process.exitCode=1;});
