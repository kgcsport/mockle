import Excel from 'exceljs'
import QR from 'qrcode'
import { createClient } from '@supabase/supabase-js'
import { endpoint, key } from './project.js'

const $ = id => document.getElementById(id)
const modes = {Wordle:1,Dordle:2,Quordle:4,Octordle:8,Connections:0}
const groups = Array.from({length:4},(_,i)=>['Category '+(i+1),'Words '+(i+1)]).flat()
const columns = connections => ['Name','Game','Solve message',...(connections ? groups : Array.from({length:8},(_,i)=>'Word '+(i+1))),'Player link']
const title = p => p.m[0].toUpperCase()+p.m.slice(1)
const cells = p => [p.t,title(p),p.p,...(p.w || p.g.map(([name,words])=>[name,words.join(', ')]).flat())]
function parse(values){
  const [t, game, p, ...rest] = values.map(v=>String(v??'').trim())
  const m = game.toLowerCase()
  const count = modes[game[0]?.toUpperCase()+m.slice(1)]
  if(!t || t.length>40 || p.length>140 || typeof count!=='number') throw Error('Check name (40 max), game and message (140 max).')
  const data = {v:1,m,t,p}
  if(count){
    data.w = rest.slice(0,count).map(v=>v.toUpperCase())
    if(data.w.length!==count || rest.slice(count).some(Boolean) || new Set(data.w).size!==count || data.w.some(w=>!/^[A-Z]{5}$/.test(w))) throw Error('Enter '+count+' different five-letter answers.')
  }else{
    data.g = [0,2,4,6].map(i=>[rest[i], rest[i+1].toUpperCase().split(',').map(w=>w.trim())])
    if(data.g.some(([n,w])=>!n || n.length>50 || w.length!==4 || w.includes('') || w.join(', ').length>120) || new Set(data.g.flatMap(g=>g[1])).size!==16) throw Error('Enter four named groups with four unique words each.')
  }
  return data
}
const db = key && createClient(endpoint,key,{auth:{persistSession:false,detectSessionInUrl:false}})
let items=[], editing, signed=false, generation=0
function link({code,puzzle}){
  const url = new URL('../'+puzzle.m+'/',location.href)
  if(code) url.searchParams.set('g',code)
  else url.hash='play='+btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(puzzle)))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
  return url.href
}
async function workbook(include){
  const book = new Excel.Workbook()
  for(const conn of [false,true]){
    const sheet=book.addWorksheet(conn?'Connections':'Word games')
    sheet.columns=columns(conn).map(header=>({header,width:header.startsWith('Word ')?12:26}))
    sheet.views=[{state:'frozen',ySplit:1}]
    sheet.getRow(1).font={bold:true,color:{argb:'FFFFFFFF'}}
    sheet.getRow(1).eachCell(c=>c.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF16583F'}})
    for(let i=2;i<=201;i++) sheet.getCell('B'+i).dataValidation={type:'list',formulae:[conn?'"Connections"':'"Wordle,Dordle,Quordle,Octordle"']}
    if(include) for(const item of items){
      if(Boolean(item.puzzle.g)!==conn) continue
      const row=cells(item.puzzle)
      while(row.length<11) row.push('')
      sheet.addRow([...row,link(item)])
    }
  }
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([await book.xlsx.writeBuffer()]))
  a.download=include?'Mockle-puzzles.xlsx':'Mockle-template.xlsx'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),10000)
}
async function upload(file){
  if(!file)return
  if(file.size>5000000) throw Error('Choose a workbook under 5 MB.')
  const book=new Excel.Workbook()
  await book.xlsx.load(await file.arrayBuffer())
  const batch=[]
  for(const sheet of book.worksheets){
    const conn=sheet.name==='Connections'
    if(!conn && sheet.name!=='Word games')throw Error('Use the Mockle template tabs.')
    sheet.eachRow((row,n)=>{
      if(n===1)return
      const values=Array.from({length:11},(_,i)=>row.getCell(i+1).text.trim())
      if(!values.some(Boolean))return
      if(conn && !values[1]) values[1]='Connections'
      try{
        const puzzle=parse(values)
        if(Boolean(puzzle.g)!==conn)throw Error('Check the game tab.')
        batch.push({puzzle,published:true})
      }catch(e){throw Error(sheet.name+' row '+n+' · '+e.message)}
    })
  }
  if(!batch.length || batch.length>200)throw Error('Import 1–200 puzzles at a time.')
  await save(batch)
}
async function save(batch,old){
  let result=batch
  if(signed){
    const table=db.from('mockle_puzzles')
    const query=old ? table.update(batch[0]).eq('code',old.code) : table.insert(batch)
    const {data,error}=await query.select('code,puzzle')
    if(error)throw error
    if(data.length!==batch.length)throw Error('Save failed. Sign in again.')
    result=data
  }
  if(old) Object.assign(old,result[0])
  else items.unshift(...result.map(row=>({...row,selected:true})))
  $('editor').hidden=true
  render()
}
function edit(item){
  editing=item
  $('editor').hidden=false
  $('game').value=item?title(item.puzzle):'Wordle'
  $('game').disabled=Boolean(item)
  fields(item?cells(item.puzzle):[])
  $('editor').scrollIntoView()
}
function fields(values){
  const game=$('game').value
  $('fields').replaceChildren()
  columns(game==='Connections').slice(0,3+(modes[game]||8)).forEach((name,i)=>{
    if(i===1)return
    const label=document.createElement('label')
    label.textContent=name
    const input=document.createElement('input')
    input.value=values[i]||''
    input.required=i!==2
    input.maxLength=i===0?40:i===2?140:modes[game]?5:i%2?50:120
    label.append(input)
    $('fields').append(label)
  })
}
function attempt(fn){
  return async event=>{
    event.preventDefault()
    $('status').textContent=''
    try{await fn(event)}catch(e){$('status').textContent=e.message}
  }
}
function render(){
  $('list').hidden=!items.length
  $('rows').replaceChildren()
  for(const item of items){
    const row=document.createElement('div'), label=document.createElement('label'), box=document.createElement('input')
    row.className='row'
    box.type='checkbox'
    box.checked=item.selected
    box.onchange=()=>{item.selected=box.checked;cards()}
    label.append(box,' '+item.puzzle.t+' · '+title(item.puzzle))
    const preview=document.createElement('a')
    preview.href=link(item)
    preview.target='_blank'
    preview.rel='noopener'
    preview.textContent='Preview'
    row.append(label,preview)
    for(const [name,action] of [['Edit',()=>edit(item)],['Copy link',async()=>{await navigator.clipboard.writeText(link(item));$('status').textContent='Player link copied.'}]]){
      const button=document.createElement('button')
      button.textContent=name
      button.onclick=attempt(action)
      row.append(button)
    }
    $('rows').append(row)
  }
  cards()
}
async function cards(){
  const version=++generation
  const chosen=items.filter(i=>i.selected)
  $('all').checked=chosen.length===items.length
  $('all').indeterminate=chosen.length>0 && chosen.length<items.length
  $('print').disabled=true
  $('cards').replaceChildren()
  let sheet
  try{
    for(const [i,item] of chosen.entries()){
      if(i%8===0){
        sheet=document.createElement('div')
        sheet.className='sheet'
        $('cards').append(sheet)
      }
      const card=document.createElement('article'), name=document.createElement('strong'), img=new Image(), hint=document.createElement('small')
      card.className=$('theme').value
      name.textContent=item.puzzle.t
      hint.textContent=({Christmas:'Merry Christmas! · ',Birthday:'Happy birthday! · '}[card.className]||'')+'Scan to play'
      img.alt='Puzzle QR code'
      img.src=await QR.toDataURL(link(item),{scale:6,margin:4})
      await img.decode()
      if(version!==generation)return
      card.append(name,img,hint)
      sheet.append(card)
    }
    $('print').disabled=!chosen.length
  }catch(e){$('status').textContent='QR creation failed. Shorten long messages or groups.'}
}

for(const game of Object.keys(modes)) $('game').add(new Option(game,game))
$('game').onchange=()=>fields([$('fields').children[0].lastChild.value,'',$('fields').children[1].lastChild.value])
$('edit').onsubmit=attempt(async()=>{
  const values=Array.from($('fields').querySelectorAll('input'),i=>i.value)
  values.splice(1,0,$('game').value)
  await save([{puzzle:parse(values),published:true}],editing)
})
$('new').onclick=()=>edit()
$('cancel').onclick=()=>{$('editor').hidden=true}
$('template').onclick=attempt(()=>workbook(false))
$('export').onclick=attempt(()=>workbook(true))
$('upload').onchange=attempt(e=>{const file=e.target.files[0];e.target.value='';return upload(file)})
$('theme').onchange=cards
$('all').onchange=()=>{items.forEach(i=>i.selected=$('all').checked);render()}
$('print').onclick=()=>window.print()
if(db){
  $('account').hidden=false
  $('login').onsubmit=attempt(async e=>{
    if(items.length)throw Error('Export your local puzzles and reload before signing in.')
    const [email,password]=e.target.elements
    const auth=await db.auth.signInWithPassword({email:email.value,password:password.value})
    password.value=''
    if(auth.error)throw auth.error
    const {data,error}=await db.from('mockle_puzzles').select('code,puzzle').eq('published',true).order('created_at',{ascending:false})
    if(error)throw error
    signed=true
    items=data.map(i=>({...i,selected:true}))
    $('mode').textContent='Signed in · Saved puzzles keep their QR codes after edits.'
    $('login').hidden=true
    $('logout').hidden=false
    render()
  })
  $('logout').onclick=attempt(async()=>{await db.auth.signOut({scope:'local'});location.reload()})
}
