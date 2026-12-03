import { z } from 'zod';
import { env } from 'cloudflare:workers';
import { MealLog, errorMessage } from '@/lib/log';
import { tools, instructions } from '@/lib/tools';
export const dynamic = 'force-dynamic';
export async function POST(request:Request) {
  let body: {jsonrpc:string;id?:string|number|null;method:string;params?:{protocolVersion?:string;name?:string;arguments?:Record<string,unknown>}};
  try { body=z.object({jsonrpc:z.literal('2.0'),id:z.union([z.string(),z.number(),z.null()]).optional(),method:z.string(),params:z.object({protocolVersion:z.string().optional(),name:z.string().optional(),arguments:z.record(z.unknown()).optional()}).passthrough().optional()}).parse(await request.json()); } catch { return Response.json({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Invalid JSON'}},{status:400}); }
  const id=body?.id ?? null;
  const ok=(result:unknown)=>Response.json({jsonrpc:'2.0',id,result},{headers:{'Cache-Control':'no-store'}});
  if (body?.jsonrpc!=='2.0' || typeof body.method!=='string') return Response.json({jsonrpc:'2.0',id,error:{code:-32600,message:'Invalid request'}},{status:400});
  if(body.method==='server/discover') return ok({supportedVersions:['2026-07-28','2025-06-18'],capabilities:{tools:{}},serverInfo:{name:'Meal Log',version:'2.0.0'},instructions});
  if(body.method==='initialize') return ok({protocolVersion:body.params?.protocolVersion==='2026-07-28'?'2026-07-28':'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'Meal Log',version:'2.0.0'},instructions});
  if(body.method.startsWith('notifications/')) return new Response(null,{status:202});
  if(body.method==='ping') return ok({});
  if(body.method==='tools/list') return ok({tools});
  if(body.method==='tools/call') {
    const userId=request.headers.get('oai-authenticated-user-id');
    if(!userId) return ok({isError:true,content:[{type:'text',text:'Sign in to your ChatGPT account to access your food log.'}]});
    try {
      if(!env.DB) throw new Error('Database unavailable');
      const data=await new MealLog(env.DB,userId).call(body.params?.name??'',body.params?.arguments??{});
      return ok({content:[{type:'text',text:JSON.stringify(data)}],structuredContent:data,isError:false});
    } catch(e) {return ok({isError:true,content:[{type:'text',text:errorMessage(e)}]});}
  }
  return Response.json({jsonrpc:'2.0',id,error:{code:-32601,message:'Method not found'}});
}
