import { chromium } from 'playwright'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import test from 'node:test'

test('Local panel connects, selects a language, ignores stopped replies and clears data on logout',async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true})
 try{
 const page=await browser.newPage()
 const src=await readFile(new URL('../public/echo.js',import.meta.url),'utf8')
 await page.addScriptTag({content:src.replace('export function','function')})
 await page.evaluate(()=>{
  window.calls=[]
  mountEcho(async(op,data)=>{
   calls.push({op,data})
   if(op==='echo_companions')return [{id:'fixture',name:'Test companion'}]
   if(op==='echo_profiles')return [{id:'test',name:'Test voice'}]
   if(op==='echo_chat')return new Promise(resolve=>window.reply=resolve)
  })
 })
 await page.click('#echo-launch')
 await page.click('#guest')
 await page.selectOption('#language','Hinglish')
 await page.fill('textarea','Test')
 await page.click('#ask')
 await page.click('#stop')
 await page.evaluate(()=>window.reply('late reply'))
 assert.equal(await page.textContent('#answer'),'')
 await page.click('#ask')
 await page.evaluate(()=>window.reply('fixture response'))
 assert.equal(await page.textContent('#answer'),'fixture response')
 assert.deepEqual(await page.evaluate(()=>window.calls.at(-1).data),{language:'Hinglish',text:'Test'})
 await page.click('#logout')
 assert.equal(await page.textContent('#answer'),'')
 assert.equal(await page.isVisible('#connect'),true)
 }finally{await browser.close()}
})
