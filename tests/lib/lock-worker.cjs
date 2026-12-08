"use strict";
const {acquire}=require("../../src/engine/core/lock.cjs");
process.once("message",state=>{
  try {
    const owner=acquire(state,"test");
    process.send({ownerId:owner.ownerId,pid:process.pid});
    process.once("message",()=>{owner.release();process.disconnect();});
  } catch(error) {process.send({code:error.code});process.disconnect();}
});

