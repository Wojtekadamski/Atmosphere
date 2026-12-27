import type { VercelRequest, VercelResponse } from '@vercel/node';
import { handle } from '../lib/handlers';
import { independentSources } from '../lib/independent-sources';

export default function handler(req: VercelRequest, res: VercelResponse) {
  return handle(req.method, req.query, res, independentSources);
}
