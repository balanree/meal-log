import { z } from 'zod';
export const TIMEZONE = 'America/Los_Angeles';
export function today(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
export function shiftDate(date: string, days: number) {
  const d = new Date(date + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0,10);
}
export function weekStart(date: string) { const n = new Date(date + 'T12:00:00Z').getUTCDay(); return shiftDate(date, -((n + 6) % 7)); }
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v => { const d = new Date(v + 'T12:00:00Z'); return !isNaN(+d) && d.toISOString().slice(0,10) === v; }, 'Use a real calendar date (YYYY-MM-DD).');
const grams = z.number().finite().min(0).max(5000).nullable();
const fields = z.object({
  date: dateSchema, meal: z.enum(['breakfast','lunch','dinner','snack']), food: z.string().trim().min(1).max(200),
  portion: z.string().trim().min(1).max(200), calories: z.number().int().min(0).max(20000),
  protein_g: grams.default(null), carbs_g: grams.default(null), fat_g: grams.default(null),
  status: z.enum(['eaten','planned']).default('eaten'),
  source: z.enum(['photo_estimate','description_estimate','label','manual']), notes: z.string().trim().max(2000).default(''),
}).strict();
const requestId = z.string().min(8).max(120);
const addSchema = fields.extend({ request_id: requestId });
const editSchema = z.object({ entry_id: z.string().min(1).max(100), expected_version: z.number().int().positive(), request_id: requestId, changes: fields.partial().strict().refine(x => Object.keys(x).length > 0, 'Supply at least one change.') }).strict();
const removeSchema = editSchema.omit({changes: true});
export type Entry = { id: string; user_id: string; request_id: string; date: string; meal: string; food: string; portion: string; calories: number; protein_g:number|null;carbs_g:number|null;fat_g:number|null;status:'eaten'|'planned';source: string; notes: string; version: number; deleted: number; created_at: string; updated_at: string };
export class LogError extends Error { constructor(message: string, public status = 400) { super(message); } }
export function publicEntry(e: Entry) { const { user_id, request_id, ...rest } = e; return {...rest,protein_g:e.protein_g??null,carbs_g:e.carbs_g??null,fat_g:e.fat_g??null,status:e.status??'eaten'}; }
export const nutrients=['calories','protein_g','carbs_g','fat_g'] as const;
export type Nutrient=typeof nutrients[number];
export type Nutrition=Record<Nutrient,{total:number|null;known_total:number;missing_entries:number}>;
export type Remaining={target:number|null;consumed:number|null;known_consumed:number;missing_entries:number;remaining:number|null;planned:number|null;remaining_after_plan:number|null};
const round=(n:number)=>Math.round((n+Number.EPSILON)*10)/10;
export function nutrition(rows:Array<Pick<Entry,Nutrient>>):Nutrition {
  return Object.fromEntries(nutrients.map(key=>{const missing=rows.filter(e=>e[key]===null||e[key]===undefined).length;const known=round(rows.reduce((a,e)=>a+(e[key]??0),0));return [key,{total:missing?null:known,known_total:known,missing_entries:missing}];})) as Nutrition;
}
const goalSchema=z.object({effective_date:dateSchema,expected_version:z.number().int().min(0),request_id:requestId,targets:z.object({calories:z.number().int().min(1).max(20000).nullable(),protein_g:grams,carbs_g:grams,fat_g:grams}).strict(),notes:z.string().trim().max(2000).default('')}).strict();
type Goal={id:string;user_id:string;request_id:string;effective_date:string;version:number;calories:number|null;protein_g:number|null;carbs_g:number|null;fat_g:number|null;notes:string;created_at:string};
function publicGoal(g:Goal){const {user_id,request_id,...out}=g;return out;}
export class MealLog {
  constructor(private db: D1Database, private userId: string) { if (!userId) throw new LogError('Sign in to view your food log.', 401); }
  async list(start: string, end: string) {
    dateSchema.parse(start); dateSchema.parse(end);
    if (end < start || end > shiftDate(start, 366)) throw new LogError('Choose a date range of up to 367 days.');
    const r = await this.db.prepare('SELECT * FROM entries WHERE user_id=? AND date>=? AND date<=? AND deleted=0 ORDER BY date, created_at, id').bind(this.userId,start,end).all<Entry>();
    return r.results.map(publicEntry);
  }
  async entry(id: string) {
    const e = await this.db.prepare('SELECT * FROM entries WHERE user_id=? AND id=?').bind(this.userId,id).first<Entry>();
    if (!e) throw new LogError('Entry not found in your food log.',404); return e;
  }
  async dashboard(date: string = today()) {
    dateSchema.parse(date);
    const start=weekStart(date), end=shiftDate(start,6);
    const all=await this.list(start,end), entries=all.filter(e=>e.status==='eaten'), selected=entries.filter(e=>e.date===date), plans=all.filter(e=>e.status==='planned'&&e.date===date);
    const goalState=await this.getGoals(date), goals=goalState.active;
    const daily=nutrition(selected), weekly=nutrition(entries), planned=nutrition(plans);
    const days=Array.from({length:7},(_,i)=>{const d=shiftDate(start,i), rows=entries.filter(e=>e.date===d);return {date:d,calories:rows.reduce((a,e)=>a+e.calories,0),entry_count:rows.length,has_entries:rows.length>0,nutrition:nutrition(rows)};});
    const logged=days.filter(d=>d.has_entries).length;
    const remaining=Object.fromEntries(nutrients.map(key=>{const target=goals?.[key]??null, consumed=daily[key].total, pending=planned[key].total;
      return [key,{target,consumed,known_consumed:daily[key].known_total,missing_entries:daily[key].missing_entries,remaining:target!==null&&consumed!==null?round(target-consumed):null,planned:pending,remaining_after_plan:target!==null&&consumed!==null&&pending!==null?round(target-consumed-pending):null}];})) as Record<Nutrient,Remaining>;
    return {timezone:TIMEZONE,date,today:today(),week_start:start,week_end:end,daily_calories:daily.calories.total!,weekly_calories:weekly.calories.total!,logged_days:logged,average_per_logged_day:logged?Math.round(weekly.calories.total!/logged):null,days,entries:selected,planned_entries:plans,daily_nutrition:daily,weekly_nutrition:weekly,planned_nutrition:planned,goals:goalState,remaining,
      note:'Remaining = active goal minus logged food. Negative values mean over the goal. Planned food is excluded from eaten totals. Unknown macros are null, never zero; known_total is partial when missing_entries > 0. Empty days are unlogged.'};
  }
  async getGoals(date:string=today()) {
    dateSchema.parse(date);
    const active=await this.db.prepare('SELECT * FROM goal_sets WHERE user_id=? AND effective_date<=? ORDER BY effective_date DESC,version DESC LIMIT 1').bind(this.userId,date).first<Goal>();
    const exact=await this.db.prepare('SELECT MAX(version) AS version FROM goal_sets WHERE user_id=? AND effective_date=?').bind(this.userId,date).first<{version:number|null}>();
    return {date,active:active?publicGoal(active):null,version_for_date:exact?.version??0};
  }
  async setGoals(raw:unknown) {
    const p=goalSchema.parse(raw);
    const find=()=>this.db.prepare('SELECT * FROM goal_sets WHERE user_id=? AND request_id=?').bind(this.userId,p.request_id).first<Goal>();
    const matches=(g:Goal)=>g.effective_date===p.effective_date&&g.version===p.expected_version+1&&g.notes===p.notes&&nutrients.every(k=>g[k]===p.targets[k]);
    const prior=await find();
    if(prior){if(!matches(prior))throw new LogError('This request ID was already used for a different goal change.');return {goals:publicGoal(prior),already_saved:true};}
    const id=crypto.randomUUID();
    await this.db.prepare('INSERT INTO goal_sets (id,user_id,request_id,effective_date,version,calories,protein_g,carbs_g,fat_g,notes,created_at) SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE COALESCE((SELECT MAX(version) FROM goal_sets WHERE user_id=? AND effective_date=?),0)=? ON CONFLICT(user_id,request_id) DO NOTHING').bind(id,this.userId,p.request_id,p.effective_date,p.expected_version+1,p.targets.calories,p.targets.protein_g,p.targets.carbs_g,p.targets.fat_g,p.notes,new Date().toISOString(),this.userId,p.effective_date,p.expected_version).run();
    const saved=await find();
    if(!saved)throw new LogError('Goals changed in another chat. Read get_goals for this effective date before saving again.',409);
    if(!matches(saved))throw new LogError('This request ID was already used for a different goal change.',409);
    return {goals:publicGoal(saved),already_saved:saved.id!==id};
  }
  async previous(request: string) { return this.db.prepare('SELECT * FROM changes WHERE user_id=? AND request_id=?').bind(this.userId,request).first<{entry_id:string;action:string;after_json:string}>(); }
  async add(raw: unknown) {
    const p = addSchema.parse(raw); const prior = await this.previous(p.request_id);
    if (prior) {
      const old = JSON.parse(prior.after_json);
      if (prior.action !== 'add' || Object.keys(fields.shape).some(k => (old[k]??(k==='status'?'eaten':k.endsWith('_g')?null:old[k])) !== p[k as keyof typeof p])) throw new LogError('This request ID was already used for different data. Use a new request ID.');
      return {entry:publicEntry(await this.entry(prior.entry_id)),already_saved:true};
    }
    const now = new Date().toISOString(); const id = crypto.randomUUID(); const {request_id,...data} = p;
    const e:Entry = {id,user_id:this.userId,request_id,...data,version:1,deleted:0,created_at:now,updated_at:now};
    await this.db.batch([
      this.db.prepare('INSERT INTO entries (id,user_id,request_id,date,meal,food,portion,calories,protein_g,carbs_g,fat_g,status,source,notes,version,deleted,created_at,updated_at) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,0,?,? WHERE NOT EXISTS (SELECT 1 FROM changes WHERE user_id=? AND request_id=?) ON CONFLICT(user_id,request_id) DO NOTHING').bind(id,this.userId,request_id,p.date,p.meal,p.food,p.portion,p.calories,p.protein_g,p.carbs_g,p.fat_g,p.status,p.source,p.notes,now,now,this.userId,request_id),
      this.db.prepare("INSERT INTO changes (id,user_id,request_id,entry_id,action,before_json,after_json,created_at) SELECT ?,?,?,id,'add',NULL,?,? FROM entries WHERE id=? AND user_id=? ON CONFLICT(user_id,request_id) DO NOTHING").bind(crypto.randomUUID(),this.userId,request_id,JSON.stringify(e),now,id,this.userId),
    ]);
    const saved = await this.previous(request_id);
    if (!saved) throw new LogError('Save did not complete. Retry with the same request ID.',409);
    const original = JSON.parse(saved.after_json);
    if (saved.action !== 'add' || Object.keys(fields.shape).some(k => (original[k]??(k==='status'?'eaten':k.endsWith('_g')?null:original[k])) !== p[k as keyof typeof p])) throw new LogError('Request ID collision. Use a new request ID.',409);
    return {entry:publicEntry(await this.entry(saved.entry_id)),already_saved:saved.entry_id!==id};
  }
  async change(raw: unknown, deleting = false) {
    const p: {entry_id:string;expected_version:number;request_id:string;changes?:Partial<z.infer<typeof fields>>} = deleting ? removeSchema.parse(raw) : editSchema.parse(raw);
    const prior = await this.previous(p.request_id);
    const action = deleting?'delete':'edit';
    if (prior) {
      const after = JSON.parse(prior.after_json);
      const diff = p.changes ?? {};
      if (prior.entry_id !== p.entry_id || prior.action !== action || after.version !== p.expected_version+1 || Object.entries(diff).some(([k,v])=>after[k]!==v)) throw new LogError('This request ID was already used for another change. Use a new request ID.');
      return {entry:publicEntry(await this.entry(p.entry_id)),already_saved:true};
    }
    const old = await this.entry(p.entry_id);
    if (old.version !== p.expected_version || old.deleted) throw new LogError('This entry changed in another chat or was removed. Read it again before editing.',409);
    const diff = p.changes ?? {};
    const next:Entry = {...old,...diff,deleted:deleting?1:0,version:old.version+1,updated_at:new Date().toISOString()};
    await this.db.batch([
      this.db.prepare('INSERT INTO changes (id,user_id,request_id,entry_id,action,before_json,after_json,created_at) SELECT ?,?,?,?,?,?,?,? FROM entries WHERE id=? AND user_id=? AND version=? AND deleted=0').bind(crypto.randomUUID(),this.userId,p.request_id,p.entry_id,action,JSON.stringify(old),JSON.stringify(next),next.updated_at,p.entry_id,this.userId,p.expected_version),
      this.db.prepare('UPDATE entries SET date=?,meal=?,food=?,portion=?,calories=?,protein_g=?,carbs_g=?,fat_g=?,status=?,source=?,notes=?,version=?,deleted=?,updated_at=? WHERE id=? AND user_id=? AND version=? AND deleted=0').bind(next.date,next.meal,next.food,next.portion,next.calories,next.protein_g,next.carbs_g,next.fat_g,next.status,next.source,next.notes,next.version,next.deleted,next.updated_at,p.entry_id,this.userId,p.expected_version),
    ]);
    if (!await this.previous(p.request_id)) throw new LogError('This entry changed in another chat. Read it again before editing.',409);
    return {entry:publicEntry(await this.entry(p.entry_id)),already_saved:false};
  }
  async history(id: string) {
    await this.entry(id);
    const rows=await this.db.prepare('SELECT action,before_json,after_json,created_at FROM changes WHERE user_id=? AND entry_id=? ORDER BY created_at,id').bind(this.userId,id).all<{action:string;before_json:string|null;after_json:string;created_at:string}>();
    return rows.results.map(r=>({action:r.action,before:r.before_json?publicEntry(JSON.parse(r.before_json)):null,after:publicEntry(JSON.parse(r.after_json)),created_at:r.created_at}));
  }
  async call(name:string, args:Record<string,unknown>) {
    switch(name) {
      case 'get_tracker': return this.dashboard(z.object({date:dateSchema.optional()}).strict().parse(args).date);
      case 'find_entries': { const p=z.object({start_date:dateSchema,end_date:dateSchema}).strict().parse(args); return {entries:await this.list(p.start_date,p.end_date)}; }
      case 'add_entry': return this.add({...args,status:'eaten'});
      case 'plan_meal': return this.add({...args,status:'planned'});
      case 'get_goals': return this.getGoals(z.object({date:dateSchema.optional()}).strict().parse(args).date);
      case 'set_goals': return this.setGoals(args);
      case 'get_meal_plan': {const p=z.object({start_date:dateSchema,end_date:dateSchema}).strict().parse(args);return {entries:(await this.list(p.start_date,p.end_date)).filter(e=>e.status==='planned')};}
      case 'mark_meal_eaten': {const p=editSchema.extend({changes:fields.partial().strict().optional()}).parse(args);return this.change({...p,changes:{...p.changes,status:'eaten'}});}
      case 'correct_entry': return this.change(args);
      case 'remove_entry': return this.change(args,true);
      case 'entry_history': return {changes:await this.history(z.object({entry_id:z.string().min(1)}).strict().parse(args).entry_id)};
      default: throw new LogError('Unknown tracker tool.');
    }
  }
}
export function errorMessage(e: unknown) { return e instanceof z.ZodError ? e.issues.map(i=>`${i.path.join('.')}: ${i.message}`).join('; ') : e instanceof LogError ? e.message : 'The tracker could not complete this request. Please retry.'; }
