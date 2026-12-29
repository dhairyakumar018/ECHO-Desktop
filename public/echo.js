export function mountEcho(send) {
  const launch = document.createElement('button')
  launch.id = 'echo-launch'
  launch.textContent = '◉  ECHO companion'
  const panel = document.createElement('dialog')
  panel.id = 'echo-panel'
  panel.innerHTML = `
    <header><strong>ECHO</strong><button id="dismiss">Close</button></header>
    <h2>ECHO � Gemini API</h2>
    <form id="connect"><input type="email" placeholder="Email" aria-label="Email" required>
    <input type="password" placeholder="Password" aria-label="Password" required>
    <input placeholder="Verification code if enabled" aria-label="Verification code">
    <div><button>Sign in</button> <button type="button" id="guest">Local profile</button></div></form>
    <section hidden>

      <label>AI voice<select id="speaker"><option value="">Text only</option></select></label>
      <label>Language<select id="language"><option>Auto</option><option>English</option><option>Hindi</option><option>Hinglish</option></select></label>
      <p id="answer" aria-live="polite"></p>
      <textarea rows="3" maxlength="2400" placeholder="Ask a question" aria-label="Message"></textarea>
      <div><button id="record">Record</button> <button id="ask">Ask ECHO</button> <button id="stop">Stop</button> <button id="logout">Sign out</button></div>
    </section><p role="status">Only this PC · Temporary chat</p>`
  document.body.append(launch,panel)
  const q = s => panel.querySelector(s)
  const status = text => {q('[role=status]').textContent = text}
  let epoch=0, audio, recorder, timer, busy=false
  function stop() {
    epoch++
    clearTimeout(timer)
    if(recorder?.state==='recording') recorder.stop()
    recorder?.stream.getTracks().forEach(track=>track.stop())
    recorder=null
    audio?.pause()
    audio=null
    q('#record').textContent='Record'
    status('Stopped')
  }
  async function run(fn) {
    if(busy) return
    busy=true
    const id=++epoch
    const current=()=>id===epoch
    try {await fn(current)} catch(e){if(current())status(String(e))}
    finally {busy=false}
  }
  launch.onclick=()=>panel.showModal()
  q('#dismiss').onclick=()=>panel.close()
  panel.onclose=stop
  q('#stop').onclick=stop
  const form=q('form')
  function connect(guest) {
    run(async current=>{
      status('Connecting…')
      const [email,password,code]=form.querySelectorAll('input')
      const data=guest?{}:{email:email.value,password:password.value,code:code.value}
      form.reset()
      await send(guest?'echo_guest':'echo_login',data)

      const profiles=await send('echo_profiles')
      if(!current())return
      const choices=rows=>rows.map(r=>new Option(r.name,r.id))

      q('#speaker').replaceChildren(new Option('Text only',''),...choices(profiles))
      form.hidden=true
      q('section').hidden=false
      status('Connected · Temporary chat')
    })
  }
  form.onsubmit=e=>{e.preventDefault();connect(false)}
  q('#guest').onclick=()=>connect(true)
  q('#logout').onclick=async()=>{
    stop()
    q('#answer').textContent=q('textarea').value=''
    form.hidden=false
    q('section').hidden=true
    try{await send('echo_logout');status('Signed out')}catch{status('Could not confirm logout')}
  }
  const encode = blob=>new Promise((resolve,reject)=>{
    const reader=new FileReader()
    reader.onload=()=>resolve(reader.result.split(',')[1])
    reader.onerror=reject
    reader.readAsDataURL(blob)
  })
  q('#record').onclick=()=>{
    if(recorder?.state==='recording'){recorder.stop();return}
    run(async current=>{
      audio?.pause()
      const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true}})
      if(!current()){stream.getTracks().forEach(t=>t.stop());return}
      try{
        const rec=recorder=new MediaRecorder(stream,{mimeType:'audio/webm'})
        const chunks=[]
        rec.ondataavailable=e=>chunks.push(e.data)
        rec.onstop=()=>{
          stream.getTracks().forEach(t=>t.stop())
          if(!current())return
          clearTimeout(timer)
          q('#record').textContent='Record'
          recorder=null
          run(async valid=>{
            status('Transcribing…')
            const result=await send('echo_transcribe',{audio:await encode(new Blob(chunks))})
            if(valid()){
              q('textarea').value=result.segments.map(s=>s.text.trim()).join(' ')
              status('Review before sending')
            }
          })
        }
        rec.start()
        q('#record').textContent='Finish'
        status('Recording · 30 second limit')
        timer=setTimeout(()=>{if(rec.state==='recording')rec.stop()},30000)
      }catch(e){stream.getTracks().forEach(t=>t.stop());recorder=null;throw e}
    })
  }
  q('#ask').onclick=()=>{
    const text=q('textarea').value.trim()
    if(!text||recorder)return
    run(async current=>{
      audio?.pause()
      const language=q('#language').value,voice=q('#speaker').value
      status('Thinking…')
      const answer=await send('echo_chat',{text,language})
      if(!current())return
      q('#answer').textContent=answer
      q('textarea').value=''
      if(!voice){status('Gemini � Temporary chat');return}
      status('Generating AI voice…')
      const wav=await send('echo_speak',{voice,language,text:Array.from(answer).slice(0,700).join('')})
      if(!current())return
      audio=new Audio('data:audio/wav;base64,'+wav)
      audio.onended=()=>{if(current())status('Ready')}
      await audio.play()
      if(current())status('Speaking · AI-generated voice')
    })
  }
}
