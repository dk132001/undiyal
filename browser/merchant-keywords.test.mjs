import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import ts from 'typescript'
const read=name=>readFileSync(new URL('./app/'+name,import.meta.url),'utf8')
const src=read('localHint.ts').replace('import extended from "./sarvamExtended.json";','const extended='+read('sarvamExtended.json')+';').replace('import keywords from "./sarvamKeywords.json";','const keywords='+read('sarvamKeywords.json')+';')
const {localHint,learnedAliases,checkPayee,historyHints,iciciTitle}=await import('data:text/javascript;base64,'+Buffer.from(ts.transpile(src,{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022})).toString('base64'))
for(const [description,expected] of [['GRCRY','Groceries'],['UPI/TEST/PHARM','Health'],['UPI/TEST/P2P','Personal transfer'],['UPI/Test Person/123',''],['UPI/auto/transfer',''],['UPI/cab/grocery',''],['UPI/unknown/medical123',''],['UPI/XYZ/HPCL','Fuel']]){
 test(description,()=>assert.equal(localHint('Test',[{originalNarration:description}]),expected))
}

test('UPI handle suffix and Tamil terminology',()=>{
 assert.equal(localHint('Shop',[{item:'UPI/DR/123/Shop/BANK/examplemaligai01@demo'}]),'Groceries')
 assert.equal(localHint('Shop',[{item:'UPI/DR/123/Shop/BANK/examplepharmacy@demo'}]),'Health')
})
test('same account explicit corrections only, conflicts abstain',()=>{
 const row={item:'Example Station',accountId:'one',merchantKey:'a',category:'Travel'}
 const rules=[{payee:'a',category:'Travel'},{payee:'b',category:'Food'}]
 const lookup=history=>learnedAliases(history,rules,r=>r.item)
 const other={...row,merchantKey:'b',category:'Food'}
 assert.equal(lookup([row])(other),'Travel')
 assert.equal(lookup([row])({...other,accountId:'two'}),'')
 assert.equal(lookup([row,other])(other),'')
 assert.equal(lookup([{...row,needsReview:true}])(other),'')
 assert.equal(lookup([{...row,deletedAt:'today'}])(other),'')
})

test('uncertain labels require individual review',()=>{
 assert.equal(checkPayee('Mr Example',[{item:'UPI/test'}]).category,'Personal transfer')
 assert.equal(checkPayee('Test Pharm',[{item:'UPI/test'}]).category,'Health')
 assert.equal(checkPayee('Test XYZ',[{item:'UPI/test'}]),undefined)
})

test('ICICI address hints omit routing, payment processors and numbers',()=>{
 const item='UPI/123456789012/UPI/cornerteashop45@upi/Sample Bank/'
 assert.equal(iciciTitle(item),'Cornerteashop')
 assert.equal(localHint(iciciTitle(item),[{item}]),'Food')
 assert.equal(iciciTitle('UPI/987654321/UPI/9876543210@upi/Sample Bank/'),'UPI payee')
 assert.equal(localHint('UPI payee',[{item:'UPI/123456789/UPI/paytm1234@upi/Food Bank/'}]),'')
 assert.equal(localHint('Example',[{item:'UPI/123456789/UPI/freshpharmacy@upi/Sample Bank/'},{item:'UPI/123456789/UPI/cornerteashop@upi/Sample Bank/'}]),'')
})
test('previous categories are isolated, ambiguous history abstains',()=>{
 const row={merchantKey:'account:a|address:example@upi|bank',category:'Food'}
 const other={...row,category:'Shopping'}
 assert.equal(historyHints([row])(row),'Food')
 assert.equal(historyHints([row])({...row,merchantKey:'account:b|address:example@upi|bank'}),'')
 assert.equal(historyHints([row,other])(row),'')
 assert.equal(historyHints([{...row,needsReview:true}])(row),'')
 assert.equal(historyHints([{...row,direction:'credit'}])(row),'')
})
