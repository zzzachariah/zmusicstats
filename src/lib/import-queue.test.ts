import test from "node:test";
import assert from "node:assert/strict";
import { runImportQueue } from "./import-queue.ts";

test("two requests overlap and every item finishes exactly once", async () => {
  let inFlight=0, maximum=0;
  const done:number[]=[];
  await runImportQueue(Array.from({length:66},(_,i)=>i), async value=>{
    maximum=Math.max(maximum,++inFlight);
    await new Promise(resolve=>setImmediate(resolve));
    done.push(value);inFlight--;
  });
  assert.equal(maximum,2);
  assert.deepEqual(done.sort((a,b)=>a-b),Array.from({length:66},(_,i)=>i));
});

test("stopping prevents queued requests from starting and drains both active workers", async()=>{
  let active=true;
  const started:number[]=[];
  const release:Array<()=>void>=[];
  const pending=runImportQueue([1,2,3,4],async value=>{started.push(value);await new Promise<void>(resolve=>release.push(resolve));},()=>active);
  assert.deepEqual(started,[1,2]);
  active=false;release.forEach(resolve=>resolve());await pending;
  assert.deepEqual(started,[1,2]);
});

test("a fatal worker failure waits for outstanding work before rejecting",async()=>{
  let release!:()=>void, secondFinished=false;
  const started:number[]=[];
  const pending=runImportQueue([1,2,3],async value=>{
    started.push(value);
    if(value===1)throw Error("AUTH_EXPIRED");
    await new Promise<void>(resolve=>{release=resolve;});secondFinished=true;
  });
  release();await assert.rejects(pending,{message:"AUTH_EXPIRED"});
  assert.ok(secondFinished);assert.deepEqual(started,[1,2]);
});
