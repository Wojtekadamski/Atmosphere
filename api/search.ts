import type { VercelRequest, VercelResponse } from '@vercel/node';
import { handle } from '../lib/handlers';
import { searchCities } from '../lib/geocoding';

export default function handler(req: VercelRequest, res: VercelResponse) {
  return handle(req.method, req.query, res, searchCities, true);
}
