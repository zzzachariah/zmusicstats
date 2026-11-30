import test, {type TestContext} from "node:test";
import assert from "node:assert/strict";
import {createImportCompletionGate,importNotificationPermission,reportImportStage,requestImportNotifications,sendImportNotification} from "./import-notifications.ts";

function globalValue(t:TestContext,key:string,value:unknown){
 const previous=Object.getOwnPropertyDescriptor(globalThis,key);
 Object.defineProperty(globalThis,key,{configurable:true,value});
 t.after(()=>{if(previous)Object.defineProperty(globalThis,key,previous);else Reflect.deleteProperty(globalThis,key);});
}
function desktop(t:TestContext){globalValue(t,"navigator",{userAgent:"Desktop fixture",platform:"MacIntel",maxTouchPoints:0});globalValue(t,"isSecureContext",true);}

test("only final success after actual work notifies once; failures, cancellations and initial restored data never do",()=>{
 const gate=createImportCompletionGate();
 assert.equal(gate("complete"),false);
 assert.equal(gate("running"),false);assert.equal(gate("pending"),false);
 assert.equal(gate("running"),false);assert.equal(gate("complete"),true);assert.equal(gate("complete"),false);
 gate("running");gate("failed");assert.equal(gate("complete"),false);
 gate("running");gate("idle");assert.equal(gate("complete"),false);
 gate("running");assert.equal(gate("complete"),true);
});

test("months finishing cannot announce success while metadata, history or genuine errors remain",()=>{
 const complete={active:true,error:false,reading:false,metadata:"done" as const,ready:true,hasData:true};
 assert.equal(reportImportStage(complete),"complete");
 assert.equal(reportImportStage({...complete,reading:true}),"running");
 assert.equal(reportImportStage({...complete,metadata:"loading"}),"running");
 assert.equal(reportImportStage({...complete,error:true}),"failed");
 assert.equal(reportImportStage({...complete,metadata:"error"}),"failed");
 assert.equal(reportImportStage({...complete,active:false}),"idle");
 assert.equal(reportImportStage({...complete,hasData:false}),"pending");
});

test("reading support never requests permission; explicit enable preserves the tap gesture",async t=>{
 desktop(t);let requests=0;
 globalValue(t,"Notification",{permission:"default",requestPermission:()=>{requests++;return Promise.resolve("granted");}});
 assert.equal(importNotificationPermission(),"off");assert.equal(requests,0);
 const result=requestImportNotifications();assert.equal(requests,1);
 assert.equal(await result,"enabled");
});

test("denied permission and unsupported mobile/HTTP contexts use the page fallback without prompting",async t=>{
 desktop(t);let requests=0;
 globalValue(t,"Notification",{permission:"denied",requestPermission:()=>{requests++;return Promise.resolve("granted");}});
 assert.equal(await requestImportNotifications(),"denied");
 globalValue(t,"navigator",{userAgent:"iPhone",platform:"iPhone",maxTouchPoints:5});
 assert.equal(await requestImportNotifications(),"unsupported");
 globalValue(t,"navigator",{userAgent:"Desktop fixture",platform:"MacIntel",maxTouchPoints:0});
 globalValue(t,"isSecureContext",false);assert.equal(await requestImportNotifications(),"unsupported");
 assert.equal(requests,0);
});

test("notifications contain no listening data, send only with granted permission, and gracefully fall back on browser failure",t=>{
 desktop(t);const shown:Array<{title:string;options:NotificationOptions}>=[];
 class FixtureNotification {
  static permission="default";
  onclick?:()=>void;
  constructor(title:string,options:NotificationOptions){shown.push({title,options});}
  close(){}
 }
 globalValue(t,"Notification",FixtureNotification);
 assert.equal(sendImportNotification("zh"),false);assert.equal(shown.length,0);
 FixtureNotification.permission="granted";assert.equal(sendImportNotification("zh"),true);
 assert.equal(shown.length,1);assert.equal(shown[0].options.tag,"zmusicstats-report-ready");
 globalValue(t,"Notification",class{static permission="granted";constructor(){throw new TypeError("Mobile context");}});
 assert.equal(sendImportNotification("zh"),false);
});
