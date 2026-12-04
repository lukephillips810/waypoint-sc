import {createHash} from 'node:crypto';

export interface ActiveHostScope {tenantId:string;projectId:string;sessionId:string;taskRevision:string;repositoryRevision:string}
export const ACTIVE_HOST_STATUSES = {
 host_lifecycle:['started','running','completed','cancelled','failed','unavailable','gap','resynced'],
 notification:['requested','accepted','rejected','suppressed'],
 tool_called:['called'],tool_completed:['completed','failed','cancelled','unknown','declined'],
 assessment:['suspected','quiet','abstained','rejected'],route_candidate:['rejected','selected','abstained'],
 resource_read:['read','rejected'],status_read:['read','rejected'],acknowledgement:['acknowledged','rejected'],
 verification_claim:['passed','failed','unknown'],
} as const;
export type ActiveHostReceiptKind=keyof typeof ACTIVE_HOST_STATUSES;
export const ACTIVE_HOST_REASONS=['none','unsupported','unavailable','no_active_turn','turn_mismatch','scope_mismatch','revision_mismatch','expired','revoked','duplicate','capacity','cancelled','host_rejected','host_accepted','unchanged','quiet','no_fit','missing_authority','missing_review','missing_input','refusal_unobserved','ineligible','assessment_available','router_abstained','route_selected','candidate_rejected','tool_failed','host_reported','parse_error','gap','resync','not_configured'] as const;
interface ReceiptBase {
 schemaVersion:1;executionSource:'codex-app-server'|'fixture-app-server';eventId:string;sourceSequence:number;observedAt:string;scopeHash:string;executableSha256:string;
 instanceId:string;sessionId:string;turnId:string;itemId?:string;reason?:typeof ACTIVE_HOST_REASONS[number];causalIds?:string[];
 tool?:string;assessmentId?:string;observationId?:string;resourceId?:string;resourceVersion?:string;contentHash?:string;policyHash?:string;grantId?:string;count?:number;
}
export type ActiveHostReceipt={ [K in ActiveHostReceiptKind]:ReceiptBase & {kind:K;status:typeof ACTIVE_HOST_STATUSES[K][number]} }[ActiveHostReceiptKind];
const tokens=['instanceId','sessionId','turnId','itemId','tool','assessmentId','observationId','resourceId','resourceVersion','grantId'] as const;
const hashes=['eventId','scopeHash','executableSha256','contentHash','policyHash'] as const;
const fields=['executionSource','schemaVersion','sourceSequence','observedAt','kind','status','reason','causalIds','count',...tokens,...hashes];
const token=(v:unknown)=>typeof v==='string'&&/^[A-Za-z0-9_.:-]{1,160}$/.test(v)&&!/(?:^|:)(?:sk-|ghp_|github_pat_|xox[baprs]-|AKIA[0-9A-Z]{16})/i.test(v);
const hash=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const boundedCount=(v:unknown)=>Number.isSafeInteger(v)&&Number(v)>=0&&Number(v)<=1_000_000_000;
export function activeHostScopeHash(scope:ActiveHostScope):string {
 if(!scope||Object.keys(scope).length!==5||!['tenantId','projectId','sessionId','taskRevision','repositoryRevision'].every(k=>token(scope[k as keyof ActiveHostScope])))throw new Error('invalid_active_host_scope');
 return createHash('sha256').update(JSON.stringify([scope.tenantId,scope.projectId,scope.sessionId,scope.taskRevision,scope.repositoryRevision])).digest('hex');
}
/** Closed metadata grammar. No arguments, result bodies, prose or verification authority. */
export function parseActiveHostReceipt(value:unknown):ActiveHostReceipt|null {
 if(!value||typeof value!=='object'||Array.isArray(value))return null;const r=value as Record<string,unknown>;
 if(Object.keys(r).some(k=>!fields.includes(k))||r.schemaVersion!==1||!['codex-app-server','fixture-app-server'].includes(String(r.executionSource))||!boundedCount(r.sourceSequence)||typeof r.observedAt!=='string'||r.observedAt.length>32)return null;
 if(!Number.isFinite(Date.parse(r.observedAt))||new Date(r.observedAt).toISOString()!==r.observedAt)return null;
 if(!Object.hasOwn(ACTIVE_HOST_STATUSES,String(r.kind))||!(ACTIVE_HOST_STATUSES[r.kind as ActiveHostReceiptKind] as readonly unknown[]).includes(r.status))return null;
 if(['eventId','scopeHash','executableSha256'].some(k=>!hash(r[k]))||['instanceId','sessionId','turnId'].some(k=>!token(r[k])))return null;
 if(tokens.some(k=>r[k]!==undefined&&!token(r[k]))||hashes.some(k=>r[k]!==undefined&&!hash(r[k])))return null;
 if(r.reason!==undefined&&!ACTIVE_HOST_REASONS.includes(r.reason as typeof ACTIVE_HOST_REASONS[number]))return null;
 if(r.count!==undefined&&!boundedCount(r.count))return null;
 if(r.causalIds!==undefined&&(!Array.isArray(r.causalIds)||r.causalIds.length>16||r.causalIds.some(v=>!token(v))))return null;
 if(['tool_called','tool_completed'].includes(String(r.kind))&&(!r.itemId||!r.tool))return null;
 if(r.kind==='resource_read'&&(!r.resourceId||!r.resourceVersion))return null;
 if(r.kind==='acknowledgement'&&!r.assessmentId)return null;
 if((r.resourceId===undefined)!==(r.resourceVersion===undefined))return null;
 return r as unknown as ActiveHostReceipt;
}
export interface ActiveHostMetadata {scope:ActiveHostScope;receipt:ActiveHostReceipt}
export function parseActiveHostMetadata(value:unknown):ActiveHostMetadata|null {
 if(!value||typeof value!=='object'||Array.isArray(value))return null;const row=value as Record<string,unknown>;
 if(Object.keys(row).length!==2||!Object.hasOwn(row,'scope')||!Object.hasOwn(row,'receipt'))return null;
 const receipt=parseActiveHostReceipt(row.receipt);if(!receipt)return null;
 try {const scope=row.scope as ActiveHostScope;if(activeHostScopeHash(scope)!==receipt.scopeHash||scope.sessionId!==receipt.sessionId)return null;return {scope:{...scope},receipt:{...receipt,causalIds:[...(receipt.causalIds??[])]}};}catch{return null;}
}
