import { env } from 'cloudflare:workers';
import { getChatGPTUser } from '@/app/chatgpt-auth';
import { MealLog, LogError, errorMessage } from '@/lib/log';
import { z } from 'zod';
export const dynamic='force-dynamic';
async function log() {const user=await getChatGPTUser(); if(!user) throw new LogError('Please sign in.',401); if(!env.DB) throw new Error('Database unavailable'); return new MealLog(env.DB,user.userId);}
function failure(e:unknown) {return Response.json({error:errorMessage(e)},{status:e instanceof LogError?e.status:e instanceof z.ZodError?400:500,headers:{'Cache-Control':'no-store'}});}
export async function GET(request:Request) {try {const params=new URL(request.url).searchParams; const store=await log(); const data=params.has('entry_id')?{changes:await store.history(params.get('entry_id')!)}:await store.dashboard(params.get('date')??undefined); return Response.json(data,{headers:{'Cache-Control':'no-store'}});} catch(e){return failure(e);}}
export async function POST(request:Request) {try {
  if(request.headers.get('origin')!==new URL(request.url).origin) throw new LogError('Please make changes from the tracker page.',403);
  const {name,arguments:args}=z.object({name:z.string(),arguments:z.record(z.unknown())}).parse(await request.json());
  if(!['add_entry','correct_entry','remove_entry','plan_meal','mark_meal_eaten','set_goals'].includes(name)) throw new LogError('Unsupported action.');
  return Response.json(await (await log()).call(name,args),{headers:{'Cache-Control':'no-store'}});
} catch(e){return failure(e);}}
