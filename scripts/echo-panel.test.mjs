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

test('Standalone Gemini uses no local account, bounds chat and asks before sharing audio', async () => {
 const browser=await chromium.launch({channel:'chrome',headless:true})
 try {
  const page=await browser.newPage()
  const src=await readFile(new URL('../public/echo.js',import.meta.url),'utf8')
  await page.addScriptTag({content:src.replace('export function','function')})
  await page.evaluate(()=>{
    window.calls=[]
    // A silent WAV sample exercises the same audio decoding path without a real microphone.
    const buf=new ArrayBuffer(364), view=new DataView(buf)
    for(const [offset,tag] of [[0,'RIFF'],[8,'WAVEfmt '],[36,'data']]){
      for(let i=0;i<tag.length;i++) view.setUint8(offset+i,tag.charCodeAt(i))
    }
    for(const [offset,n] of [[4,356],[16,16],[24,16000],[28,32000],[40,320]])view.setUint32(offset,n,true)
    for(const [offset,n] of [[20,1],[22,1],[32,2],[34,16]])view.setUint16(offset,n,true)
    Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>({getTracks:()=>[]})}})
    window.MediaRecorder=class {
      constructor(stream){this.stream=stream}
      start(){this.state='recording'}
      stop(){this.state='inactive';this.ondataavailable({data:new Blob([buf])});this.onstop()}
    }
    mountEcho(async(op,data)=>{calls.push({op,data});return op==='echo_dictate'?'draft':'response'})
  })
  await page.click('#echo-launch')
  await page.click('#standalone')
  for(let i=0;i<5;i++){
    await page.fill('textarea','Test '+i)
    await page.click('#ask')
  }
  const calls=await page.evaluate(()=>window.calls)
  assert.ok(calls.every(c=>c.op==='echo_chat'))
  assert.equal(calls.at(-1).data.turns.length,3)
  assert.equal(calls.at(-1).data.turns[0].question,'Test 1')
  for(const approve of [false,true]){
    await page.click('#record')
    page.once('dialog',dialog=>approve?dialog.accept():dialog.dismiss())
    await page.click('#record')
    if(!approve) assert.equal(await page.evaluate(()=>window.calls.length),5)
  }
  await page.waitForFunction(()=>document.querySelector('textarea').value==='draft')
  const clip=await page.evaluate(()=>window.calls.at(-1))
  assert.equal(clip.op,'echo_dictate')
  assert.ok(clip.data.audio.startsWith('UklGR'))
  await page.click('#logout')
  await page.click('#standalone')
  await page.fill('textarea','new')
  await page.click('#ask')
  assert.equal(await page.evaluate(()=>window.calls.at(-1).data.turns),undefined)
 }finally{await browser.close()}
})

test('A single frame stops capture before preview and is sent only once after consent',async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true})
 try{
  const page=await browser.newPage()
  page.setDefaultTimeout(5000)
  const src=await readFile(new URL('../public/echo.js',import.meta.url),'utf8')
  await page.addScriptTag({content:src.replace('export function','function')})
  await page.evaluate(()=>{
    window.calls=[]
    Object.defineProperty(navigator,'mediaDevices',{value:{getDisplayMedia:async()=>{
      const canvas=document.createElement('canvas')
      canvas.width=200;canvas.height=120
      const ctx=canvas.getContext('2d')
      ctx.fillStyle='orange';ctx.fillRect(0,0,200,120)
      window.stream=canvas.captureStream(15)
      return stream
    }}})
    mountEcho(async(op,data)=>{calls.push({op,data});return 'response'})
  })
  await page.click('#echo-launch')
  await page.click('#standalone')
  await page.fill('textarea','Describe')
  for(const accept of [false,true]){
    await page.click('#capture')
    await page.waitForSelector('#snapshot img')
    assert.equal(await page.evaluate(()=>window.stream.getTracks()[0].readyState),'ended')
    assert.equal(await page.evaluate(()=>window.calls.length),0)
    page.once('dialog',d=>accept?d.accept():d.dismiss())
    await page.click('#ask')
    assert.equal(await page.isVisible('#snapshot'),false)
  }
  assert.ok((await page.evaluate(()=>window.calls[0].data.image)).startsWith('/9j/'))
  await page.fill('textarea','Continue')
  await page.click('#ask')
  assert.equal(await page.evaluate(()=>window.calls[1].data.image),undefined)
  await page.click('#capture')
  await page.waitForSelector('#snapshot img')
  await page.click('#stop')
  assert.equal(await page.getAttribute('#snapshot img','src'),null)
 }finally{await browser.close()}
})
