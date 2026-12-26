import test from "node:test"
import assert from "node:assert/strict"
import {check,paise} from "./afford.ts"
test("decimal precision and invalid entries",()=>{
 assert.equal(paise("81.09"),8109)
 for(const x of ["", "-10","10.456","10e2","NaN","1,00","0xF"])assert.equal(paise(x),null)
})
test("budget, goal, pending bills and boundary",()=>{
 assert.equal(check("16000","25000","0","0",1750000,241500)?.after,-91500)
 assert.equal(check("16000","25000","10000","500",1750000,241500)?.after,-391500)
 assert.equal(check("12085","25000","10000","500",0,241500)?.after,0)
 assert.equal(check("0.01","100","80","20",0,0)?.after,-1)
 assert.equal(check("5","","0","0",0,0),null)
 assert.equal(check("5","100","120","0",0,0)?.after,-2500)
})
