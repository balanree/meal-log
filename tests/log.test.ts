import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MealLog, today, weekStart } from '../lib/log';
// SQLite-backed D1 adapter exercises the real generated migration, SQL, transactions and persistence.
function adapter(sql:DatabaseSync){
 class Statement {
  params:any[]=[];constructor(public query:string){} bind(...v:any[]){this.params=v;return this;}
  async all(){return {results:sql.prepare(this.query).all(...this.params)};}
  async first(){return sql.prepare(this.query).get(...this.params)??null;}
  async run(){return sql.prepare(this.query).run(...this.params);}
 }
 return {prepare:(q:string)=>new Statement(q),batch:async(statements:Statement[])=>{sql.exec('BEGIN');try{const out=[];for(const s of statements)out.push(await s.run());sql.exec('COMMIT');return out;}catch(e){sql.exec('ROLLBACK');throw e;}}} as unknown as D1Database;
}
function migrate(sql:DatabaseSync){for(const name of readdirSync(new URL('../drizzle/',import.meta.url)).filter(n=>n.endsWith('.sql')).sort())sql.exec(readFileSync(new URL('../drizzle/'+name,import.meta.url),'utf8'));}
function setup(){const sql=new DatabaseSync(':memory:');migrate(sql);const db=adapter(sql);return {sql,db,log:new MealLog(db,'test-user-a')};}
const meal={date:'2026-12-01',meal:'lunch',food:'Chicken bowl',portion:'1 bowl',calories:650,source:'photo_estimate',notes:'Estimated rice and sauce.',request_id:'meal-unique-0001'};
test('a new chat sees saved meals; corrections update both summaries and preserve history',async()=>{
 const {db,log}=setup();const a=await log.add(meal);const freshChat=new MealLog(db,'test-user-a');assert.equal((await freshChat.dashboard('2026-12-01')).daily_calories,650);
 await freshChat.change({entry_id:a.entry.id,expected_version:1,request_id:'edit-unique-0001',changes:{calories:325,portion:'half a bowl'}});
 const summary=await log.dashboard('2026-12-01');assert.equal(summary.daily_calories,325);assert.equal(summary.weekly_calories,325);assert.equal(summary.logged_days,1);assert.equal(summary.average_per_logged_day,325);
 const hist=await log.history(a.entry.id);assert.equal(hist.length,2);assert.equal(hist[1].before?.calories,650);assert.equal(hist[1].after.calories,325);
});
test('save and correction retries are idempotent, and stale changes cannot overwrite',async()=>{
 const {log}=setup();const a=await log.add(meal);const retry=await log.add(meal);assert.equal(a.entry.id,retry.entry.id);assert.equal((await log.list('2026-12-01','2026-12-01')).length,1);
 const change={entry_id:a.entry.id,expected_version:1,request_id:'correction-0001',changes:{calories:500}};
 await log.change(change);assert.equal((await log.change(change)).already_saved,true);
 await assert.rejects(log.change({...change,request_id:'correction-0002',changes:{calories:400}}),/changed in another chat/);
 await assert.rejects(log.add({...meal,calories:800}),/different data/);
 assert.equal((await log.dashboard('2026-12-01')).daily_calories,500);
});
test('another account cannot read, edit or remove a meal',async()=>{
 const {db,log}=setup();const a=await log.add(meal);const other=new MealLog(db,'someone-else');assert.equal((await other.dashboard('2026-12-01')).weekly_calories,0);
 await assert.rejects(other.entry(a.entry.id),/not found/);await assert.rejects(other.history(a.entry.id),/not found/);
 await assert.rejects(other.change({entry_id:a.entry.id,expected_version:1,request_id:'attack-0001',changes:{calories:0}}),/not found/);
});
test('moving an entry across weeks and removing it recalculates totals',async()=>{
 const {log}=setup();const a=await log.add(meal);
 await log.change({entry_id:a.entry.id,expected_version:1,request_id:'move-00001',changes:{date:'2026-12-07'}});
 assert.equal((await log.dashboard('2026-12-01')).weekly_calories,0);assert.equal((await log.dashboard('2026-12-07')).weekly_calories,650);
 const removal={entry_id:a.entry.id,expected_version:2,request_id:'delete-0001'};
 await log.change(removal,true);assert.equal((await log.change(removal,true)).already_saved,true);
 assert.equal((await log.dashboard('2026-12-07')).weekly_calories,0);assert.equal((await log.history(a.entry.id)).length,3);
});
test('dates, empty weeks, and local midnight behave correctly',async()=>{
 const {log}=setup();assert.equal(today(new Date('2026-12-02T03:00:00Z')),'2026-12-01');
 assert.equal(today(new Date('2026-03-09T06:59:00Z')),'2026-03-08');assert.equal(today(new Date('2026-03-09T07:00:00Z')),'2026-03-09');
 assert.equal(weekStart('2026-12-06'),'2026-11-30');assert.equal(weekStart('2026-12-07'),'2026-12-07');
 const empty=await log.dashboard('2026-12-01');assert.equal(empty.average_per_logged_day,null);assert.equal(empty.days.length,7);assert.ok(empty.days.every(d=>!d.has_entries));
 await assert.rejects(log.add({...meal,date:'2026-02-30'}));await assert.rejects(log.add({...meal,calories:-1}));await assert.rejects(log.add({...meal,calories:3.3}));await assert.rejects(log.add({...meal,food:' '}));
});
test('records survive a database close and reopen (not chat or process memory)',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'meal-log-test-'));const path=join(dir,'data.sqlite');
 try{let sql=new DatabaseSync(path);migrate(sql);await new MealLog(adapter(sql),'test-user-a').add(meal);sql.close();
 sql=new DatabaseSync(path);assert.equal((await new MealLog(adapter(sql),'test-user-a').dashboard('2026-12-01')).daily_calories,650);sql.close();}finally{rmSync(dir,{recursive:true});}
});

const targets={calories:2200,protein_g:150,carbs_g:250,fat_g:70};
const completeMeal={...meal,protein_g:40,carbs_g:70,fat_g:20};
const goal={effective_date:'2026-12-01',expected_version:0,request_id:'goal-set-0001',targets,notes:'Test targets, not recommendations.'};
test('macros persist across chats and remaining updates on corrections',async()=>{
 const {db,log}=setup();await log.setGoals(goal);const a=await log.add(completeMeal);
 const second=new MealLog(db,'test-user-a');let d=await second.dashboard('2026-12-01');
 assert.equal(d.remaining.calories.remaining,1550);assert.equal(d.remaining.protein_g.remaining,110);assert.equal(d.weekly_nutrition.carbs_g.total,70);
 await second.change({entry_id:a.entry.id,expected_version:1,request_id:'edit-macros-0001',changes:{protein_g:55.5,fat_g:18}});
 d=await log.dashboard('2026-12-01');assert.equal(d.remaining.protein_g.remaining,94.5);assert.equal(d.daily_nutrition.fat_g.total,18);
});
test('unknown legacy macros are incomplete, never treated as zero',async()=>{
 const {log}=setup();await log.setGoals(goal);await log.add(meal);await log.add({...completeMeal,request_id:'second-meal-0001'});
 const d=await log.dashboard('2026-12-01');assert.equal(d.daily_nutrition.protein_g.total,null);assert.equal(d.daily_nutrition.protein_g.known_total,40);assert.equal(d.daily_nutrition.protein_g.missing_entries,1);assert.equal(d.remaining.protein_g.remaining,null);assert.equal(d.remaining.calories.remaining,900);
});
test('planned food stays separate until eaten and does not double count on retries',async()=>{
 const {log}=setup();await log.setGoals(goal);
 const result=await log.call('plan_meal',completeMeal) as {entry:ReturnType<typeof import('../lib/log').publicEntry>};
 let d=await log.dashboard('2026-12-01');assert.equal(d.daily_calories,0);assert.equal(d.weekly_calories,0);assert.equal(d.remaining.protein_g.remaining,150);assert.equal(d.remaining.protein_g.remaining_after_plan,110);assert.equal(d.planned_entries.length,1);
 const eaten={entry_id:result.entry.id,expected_version:1,request_id:'ate-plan-0001',changes:{calories:325,protein_g:20,carbs_g:35,fat_g:10,portion:'half a bowl'}};
 await log.call('mark_meal_eaten',eaten);await log.call('mark_meal_eaten',eaten);
 d=await log.dashboard('2026-12-01');assert.equal(d.daily_calories,325);assert.equal(d.planned_entries.length,0);assert.equal(d.entries.length,1);assert.equal(d.entries[0].id,result.entry.id);assert.equal(d.remaining.protein_g.remaining,130);assert.equal(d.remaining.protein_g.remaining_after_plan,130);
});
test('goals are effective-dated, versioned, idempotent, and isolated by user',async()=>{
 const {db,log}=setup();await log.setGoals(goal);await log.setGoals(goal);
 assert.equal((await log.getGoals('2026-11-30')).active,null);assert.equal((await log.getGoals('2026-12-02')).active?.calories,2200);
 assert.equal((await log.getGoals('2026-12-02')).version_for_date,0);
 await log.setGoals({...goal,effective_date:'2026-12-07',request_id:'future-goal-0001',targets:{...targets,calories:2400}});
 assert.equal((await log.getGoals('2026-12-06')).active?.calories,2200);assert.equal((await log.getGoals('2026-12-07')).active?.calories,2400);
 await assert.rejects(log.setGoals({...goal,request_id:'stale-goal-0001'}),/changed in another chat/);
 await assert.rejects(log.setGoals({...goal,targets:{...targets,calories:2600}}),/different goal change/);
 await log.setGoals({...goal,expected_version:1,request_id:'revised-goal-0001',targets:{...targets,calories:2300}});
 assert.equal((await log.getGoals('2026-12-01')).active?.calories,2300);assert.equal((await new MealLog(db,'other').getGoals('2026-12-01')).active,null);
});
test('over target values are negative and no goal does not fabricate remaining',async()=>{
 const {log}=setup();await log.add(completeMeal);assert.equal((await log.dashboard('2026-12-01')).remaining.calories.remaining,null);
 await log.setGoals({...goal,targets:{calories:500,protein_g:30,carbs_g:null,fat_g:0}});
 const d=await log.dashboard('2026-12-01');assert.equal(d.remaining.calories.remaining,-150);assert.equal(d.remaining.protein_g.remaining,-10);assert.equal(d.remaining.carbs_g.remaining,null);assert.equal(d.remaining.fat_g.remaining,-20);
 await assert.rejects(log.add({...completeMeal,request_id:'invalid-macro-0001',protein_g:-1}));
});
test('migration preserves existing meals and marks old macros unknown',async()=>{
 const sql=new DatabaseSync(':memory:');sql.exec(readFileSync(new URL('../drizzle/0000_woozy_kabuki.sql',import.meta.url),'utf8'));
 sql.prepare('INSERT INTO entries VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run('old','test-user-a','old-request','2026-12-01','lunch','Old meal','1 bowl',400,'manual','',1,0,'now','now');
 sql.exec(readFileSync(new URL('../drizzle/0001_productive_maginty.sql',import.meta.url),'utf8'));
 const log=new MealLog(adapter(sql),'test-user-a');const d=await log.dashboard('2026-12-01');assert.equal(d.daily_calories,400);assert.equal(d.entries[0].status,'eaten');assert.equal(d.entries[0].protein_g,null);assert.equal(d.daily_nutrition.protein_g.missing_entries,1);
});
test('multi-day plans support revising and cancelling, with account isolation',async()=>{
 const {db,log}=setup();const a=await log.call('plan_meal',completeMeal) as {entry:{id:string}};
 await log.call('plan_meal',{...completeMeal,date:'2026-12-02',request_id:'plan-nextday-0001'});
 const p=await log.call('get_meal_plan',{start_date:'2026-12-01',end_date:'2026-12-02'}) as {entries:unknown[]};assert.equal(p.entries.length,2);
 const other=await new MealLog(db,'other').call('get_meal_plan',{start_date:'2026-12-01',end_date:'2026-12-02'}) as {entries:unknown[]};assert.equal(other.entries.length,0);
 await log.change({entry_id:a.entry.id,expected_version:1,request_id:'revise-plan-0001',changes:{calories:500,protein_g:30}});
 assert.equal((await log.dashboard('2026-12-01')).planned_nutrition.protein_g.total,30);
 await log.change({entry_id:a.entry.id,expected_version:2,request_id:'cancel-plan-0001'},true);
 assert.equal((await log.dashboard('2026-12-01')).planned_entries.length,0);
});
