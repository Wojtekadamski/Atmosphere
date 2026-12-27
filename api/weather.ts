import type { VercelRequest, VercelResponse } from '@vercel/node';
import { handle } from '../lib/handlers.js';
import { fetchForecastResponse } from '../lib/weather.js';

export default function handler(req: VercelRequest, res: VercelResponse) {
  return handle(req.method, req.query, res, fetchForecastResponse, true);
}
