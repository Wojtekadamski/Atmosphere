import { type Query, errorResponse, noCache, privateCache } from './http.js';

type Response = {
  status(code: number): Response;
  setHeader(name:string,value:string): unknown;
  json(body: unknown): unknown;
};
export async function handle(method: string | undefined, query: Query, res: Response,
  action: (query: Query)=>Promise<unknown>, cacheable = false) {
  res.setHeader('Cache-Control', noCache);
  if (method !== 'GET') {
    res.setHeader('Allow','GET');
    return res.status(405).json({error:'Method not allowed'});
  }
  try {
    const body = await action(query);
    if (cacheable) res.setHeader('Cache-Control',privateCache);
    return res.status(200).json(body);
  } catch (error) {
    const result = errorResponse(error);
    return res.status(result.status).json(result.body);
  }
}
