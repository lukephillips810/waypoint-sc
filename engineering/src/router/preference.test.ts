import {describe,it,expect} from 'vitest';
import {route} from './index.js';
import {localProviders,type Providers} from '@waypoint/providers';
import {makeCandidate,makeQuery} from './testHelpers.js';
import type {CandidateRow} from './types.js';
const candidate=(id:string,extra:Partial<CandidateRow>={})=>makeCandidate({waypoint_id:id,version_id:id,slug:id,...extra});
const run=(rows:CandidateRow[],scores:Record<string,number>={},explicit=false)=>route(makeQuery({explicit}),{recall:async()=>rows,providers:{...localProviders(),rerank:{name:'fixed',rerank:async(_q,items)=>items.map(item=>({id:item.id,score:scores[item.id]??.9}))}} as Providers,random:()=>1});
describe('saved tool preference is an exact tie-break',()=>{
 it('chooses a preferred verified candidate on an exact score tie without modifying confidence',async()=>{const result=await run([candidate('first'),candidate('saved',{saved_tool_preference:true})]);expect(result.bundle[0].slug).toBe('saved');expect(result.confidence).toBe(.9);});
 it('never overrides a better score',async()=>{expect((await run([candidate('first'),candidate('saved',{saved_tool_preference:true})],{first:.95,saved:.9})).bundle[0].slug).toBe('first');});
 it('cannot bypass background verification or freshness',async()=>{for(const extra of [{verified:false},{next_review_at:'2020-01-01T00:00:00Z'}])expect((await run([candidate('first'),candidate('saved',{saved_tool_preference:true,...extra})])).bundle[0].slug).toBe('first');});
 it('cannot lift a candidate past the threshold',async()=>{expect((await run([candidate('saved',{saved_tool_preference:true})],{saved:.4})).abstained).toBe(true);});
 it('cannot give an unverified explicit candidate preference priority',async()=>{expect((await run([candidate('first'),candidate('saved',{saved_tool_preference:true,verified:false})],{},true)).bundle[0].slug).toBe('first');});
 it('does not defeat the token budget',async()=>{expect((await run([candidate('saved',{saved_tool_preference:true,est_tokens:100000}),candidate('fits')])).bundle[0].slug).toBe('fits');});
});
