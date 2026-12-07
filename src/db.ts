import Dexie,{type Table} from 'dexie';
export type Property={id?:number;name:string;type:string;archivedAt?:number|null;deletedAt?:number|null};
export type Unit={id?:number;propertyId:number;name:string;archivedAt?:number|null};
export type Tenant={id?:number;unitId:number;propertyId:number;name:string;phone?:string;startMonth:string;endMonth?:string|null;dueDay:number;rent:{fromMonth:string;amount:number}[]};
export type Charge={id?:number;tenantId:number;month:string;amountDue:number;dueDate:string;tenantName:string;propertyName:string;unitName:string;propertyId:number};
export type Bill={id?:number;propertyId:number;number:string;paid:boolean;paidAt?:number|null;archivedAt?:number|null};
export type Payment={id?:number;chargeId:number;amount:number;receivedOn:string;recordedAt:number;voidedAt?:number|null};
class DB extends Dexie{properties!:Table<Property,number>;units!:Table<Unit,number>;tenants!:Table<Tenant,number>;charges!:Table<Charge,number>;payments!:Table<Payment,number>;bills!:Table<Bill,number>;meta!:Table<{key:string;value:any},string>;
constructor(){super('rentbook');this.version(1).stores({properties:'++id',units:'++id,propertyId',tenants:'++id,unitId',charges:'++id,&[tenantId+month],month',payments:'++id,chargeId',meta:'key'});
// v2 adds bills only. Existing tables and data are untouched.
this.version(2).stores({bills:'++id,propertyId'})}}
export const db=new DB();
const CORE=['properties','units','tenants','charges','payments'] as const;const TABLES=[...CORE,'bills'] as const;
export const thisMonth=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`};
export const addMonths=(m:string,n:number)=>{const d=new Date(+m.slice(0,4),+m.slice(5)-1+n,1);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`};
export const today=()=>{const d=new Date();return `${thisMonth()}-${String(d.getDate()).padStart(2,'0')}`};
export const rentFor=(t:Tenant,m:string)=>[...t.rent].filter(r=>r.fromMonth<=m).sort((a,b)=>a.fromMonth<b.fromMonth?-1:1).pop()?.amount??t.rent[0].amount;
// One rent record per tenant per month. The unique index [tenantId+month] blocks duplicates.
export async function ensureCharges(m:string){await db.transaction('rw',[db.tenants,db.units,db.properties,db.charges],async()=>{
for(const t of await db.tenants.toArray()){if(t.startMonth>m||(t.endMonth&&t.endMonth<m))continue;
const u=await db.units.get(t.unitId),p=await db.properties.get(t.propertyId);if(!u||!p||u.archivedAt||p.archivedAt)continue;
if(await db.charges.where('[tenantId+month]').equals([t.id!,m]).count())continue;
const y=+m.slice(0,4),mo=+m.slice(5),day=Math.min(t.dueDay,new Date(y,mo,0).getDate());
await db.charges.add({tenantId:t.id!,propertyId:p.id!,month:m,amountDue:rentFor(t,m),dueDate:`${m}-${String(day).padStart(2,'0')}`,tenantName:t.name,propertyName:p.name,unitName:u.name})}})}
export type Row={c:Charge;paid:number;st:'pending'|'partial'|'received'};
export const rowsFor=async(m:string):Promise<Row[]>=>{const cs=await db.charges.where('month').equals(m).toArray();const ps=(await db.payments.toArray()).filter(p=>!p.voidedAt);
return cs.map(c=>{const paid=ps.filter(p=>p.chargeId===c.id).reduce((s,p)=>s+p.amount,0);return{c,paid,st:paid<=0?'pending':paid<c.amountDue?'partial':'received'}})};
export const recordPayment=async(chargeId:number,amount:number,receivedOn:string)=>{await db.transaction('rw',[db.charges,db.payments],async()=>{const c=await db.charges.get(chargeId);if(!c)throw new Error('Missing record');
const paid=(await db.payments.where('chargeId').equals(chargeId).toArray()).filter(p=>!p.voidedAt).reduce((t,p)=>t+p.amount,0);
if(paid>=c.amountDue)throw new Error('Already received');await db.payments.add({chargeId,amount,receivedOn,recordedAt:Date.now()})});await bump()};
const unpaid=async(tid:number,from:string)=>{const cs=await db.charges.where('tenantId').equals(tid).filter(c=>c.month>=from).toArray();const ps=await db.payments.toArray();return cs.filter(c=>!ps.some(p=>p.chargeId===c.id&&!p.voidedAt))};
export async function ensureUnit(propertyId:number){const u=await db.units.where('propertyId').equals(propertyId).first();return u?.id??db.units.add({propertyId,name:'Main'})}
export async function addTenant(propertyId:number,name:string,rent:number){const unitId=await ensureUnit(propertyId);const m=thisMonth();await db.tenants.add({unitId,propertyId,name,startMonth:m,dueDay:1,rent:[{fromMonth:m,amount:rent}]});await bump()}
// Rent changes start next month. Past and current records never change; only unpaid future records are refreshed.
export async function editTenant(id:number,name:string,rent:number){const t=await db.tenants.get(id);if(!t)return;const nx=addMonths(thisMonth(),1);const cur=rentFor(t,nx);
const list=rent!==cur?[...t.rent.filter(r=>r.fromMonth<nx),{fromMonth:nx,amount:rent}]:t.rent;await db.tenants.update(id,{name,rent:list});
for(const c of await unpaid(id,thisMonth()))await db.charges.update(c.id!,{tenantName:name,...(c.month>=nx?{amountDue:rentFor({...t,rent:list},c.month)}:{})});await bump()}
// Removing ends the tenancy. Records with payments stay; only empty current/future records go.
export async function removeTenant(id:number){await db.tenants.update(id,{endMonth:addMonths(thisMonth(),-1)});for(const c of await unpaid(id,thisMonth()))await db.charges.delete(c.id!);await bump()}
// Undo never deletes: the payment is marked void and kept.
export const undoPayments=async(chargeId:number)=>{await db.payments.where('chargeId').equals(chargeId).filter(p=>!p.voidedAt).modify({voidedAt:Date.now()});await bump()};
export const bump=async()=>{const r=await db.meta.get('changes');await db.meta.put({key:'changes',value:(r?.value??0)+1})};
export async function exportData(){const o:any={app:'rent-notebook',version:1,exportedAt:new Date().toISOString()};for(const t of TABLES)o[t]=await (db as any)[t].toArray();
await db.meta.bulkPut([{key:'lastBackup',value:Date.now()},{key:'changes',value:0}]);return JSON.stringify(o,null,1)}
export function validateBackup(t:string){let o:any;try{o=JSON.parse(t)}catch{throw new Error('This file is not a valid backup.')}
if(o?.app!=='rent-notebook')throw new Error('This file is not a Rent Notebook backup.');
o.bills??=[];for(const k of TABLES)if(!Array.isArray(o[k]))throw new Error('The backup is incomplete ('+k+' missing).');
const ids=(k:string)=>new Set(o[k].map((x:any)=>x.id));const P=ids('properties'),U=ids('units'),T=ids('tenants'),C=ids('charges');
if(o.units.some((u:any)=>!P.has(u.propertyId))||o.tenants.some((x:any)=>!U.has(x.unitId)||!Array.isArray(x.rent))||o.charges.some((c:any)=>!T.has(c.tenantId)||typeof c.amountDue!=='number')||o.bills.some((b:any)=>!P.has(b.propertyId)||typeof b.number!=='string')||o.payments.some((p:any)=>!C.has(p.chargeId)||typeof p.amount!=='number'))throw new Error('The backup has broken records, so it was not used.');
return o}
export const counts=(o:any)=>({tenants:o.tenants.length,payments:o.payments.filter((p:any)=>!p.voidedAt).length});
export async function restore(o:any){const snap:any={};for(const t of TABLES)snap[t]=await (db as any)[t].toArray();
await db.meta.put({key:'safetySnapshot',value:{at:Date.now(),data:snap}}); // kept so a wrong restore can be recovered
await db.transaction('rw',[...TABLES.map(t=>(db as any)[t]),db.meta],async()=>{for(const t of TABLES){await (db as any)[t].clear();await (db as any)[t].bulkAdd(o[t]??[])}await db.meta.bulkPut([{key:'lastBackup',value:Date.now()},{key:'changes',value:0}])})}

// Delete hides the property everywhere. Its rent records stay so history and backups remain complete.
export async function deleteProperty(id:number){for(const t of (await db.tenants.toArray()).filter(t=>t.propertyId===id&&!t.endMonth))await removeTenant(t.id!);
await db.bills.where('propertyId').equals(id).modify({archivedAt:Date.now()});await db.properties.update(id,{archivedAt:Date.now(),deletedAt:Date.now()});await bump()}
