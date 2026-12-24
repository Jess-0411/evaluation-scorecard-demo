'use strict';
// Offline regression. The temporary browser profile owns all templates and downloads.
const {chromium}=require('playwright');
const {PDFDocument,PDFName}=require('pdf-lib');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
const {inflateSync}=require('node:zlib');
const url=pathToFileURL(path.resolve(__dirname,'../index.html')).href;
const compact=s=>s.replace(/\s+/g,'');
async function run(p){
 const errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 p.on('request',r=>{if(/^https?:/i.test(r.url()))errors.push('Remote request '+r.url())});
 p.setDefaultTimeout(5000);
 const el=id=>p.locator('#'+id),click=id=>el(id).click(),value=id=>el(id).inputValue();
 const fill=(id,v)=>el(id).fill(String(v));
 const summary=async n=>assert.match(compact(await el('sheetCount').innerText()),new RegExp('^\\D*'+n+'页'));
 const pager=async(level,total)=>{const t=compact(await el('proofNumber').textContent());assert.match(t,new RegExp('^\\d+/'+total+level));return Number(t.split('/')[0])};
 const goFirst=async()=>{for(let i=0;i<11&&await el('proofPrev').isEnabled();i++)await click('proofPrev')};
 async function painted(ratio){
  await p.waitForFunction(r=>{
   const canvas=document.getElementById('proofPage');
   return canvas.offsetWidth>0&&Math.abs(canvas.width/canvas.height-r)<.015;
  },ratio);
  await p.evaluate(async()=>{for(let i=0;i<3;i++)await new Promise(requestAnimationFrame)});
 }
 // Sample both card faces at the centre of each row. Empty rows on a partial sheet must stay white.
 async function proofSheet(w,h,capacity,onPage){
  await painted(w/h);
  const rows=await el('proofPage').evaluate((canvas,[w,h,cap])=>{
   const ctx=canvas.getContext('2d'),top=(h-cap*54-(cap-1)*3)/2;
   return Array.from({length:cap},(_,i)=>[.3,.7].map(x=>{
    const y=(top+27+i*57)/h;
    const rgb=ctx.getImageData(Math.round(x*canvas.width),Math.round(y*canvas.height),1,1).data;
    return Math.min(...rgb.slice(0,3))<247;
   }));
  },[w,h,capacity]);
  assert.deepEqual(rows,Array.from({length:capacity},(_,i)=>[i<onPage,i<onPage]),'Rendered card rows do not match the current PDF sheet');
  for(const id of ['faceCaption','gapBand','gapKey','foldLine'])assert(!await el(id).isVisible(),id+' must not overlay an A4 sheet');
 }
 async function exported(w,h,groups){
  const [d]=await Promise.all([p.waitForEvent('download'),click('makePdf')]);
  const chunks=[];for await(const chunk of await d.createReadStream())chunks.push(chunk);
  const pdf=await PDFDocument.load(Buffer.concat(chunks));await d.delete();
  assert.equal(pdf.getPageCount(),groups.length);
  const allCodes=new Set();
  for(const [idx,page] of pdf.getPages().entries()){
   assert(Math.abs(page.getWidth()*25.4/72-w)<.01&&Math.abs(page.getHeight()*25.4/72-h)<.01,'Wrong page size/orientation');
   const content=page.node.Contents(),objects=page.node.Resources().lookup(PDFName.of('XObject'));
   let ops=Buffer.from(content.getContents()),faces=0,codes=0;
   if(String(content.dict.get(PDFName.of('Filter'))).includes('FlateDecode'))ops=inflateSync(ops);
   for(const match of ops.toString('latin1').matchAll(/cm\s+\/(I\d+)\s+Do/g)){
    const img=objects.lookup(PDFName.of(match[1]));
    if(String(img.dict.get(PDFName.of('BitsPerComponent')))==='1'){
     codes++;allCodes.add(Buffer.from(img.getContents()).toString('base64'));
    }else faces++;
   }
   assert.deepEqual([faces,codes],[groups[idx]*2,groups[idx]],'PDF faces and QR count, page '+(idx+1));
  }
  assert.equal(allCodes.size,10);console.log('PDF pass',w,h,groups);
 }
 await p.goto(url);await el('checkPage').check();await click('openPrint');
 assert.deepEqual((await p.locator('.layouts label').allTextContents()).map(compact),['4张排版','9张排版','20张排版','自定义尺寸','校内模板']);
 assert(await el('layout9').isChecked());
 for(const [id,n] of [['layout9',2],['layout4',3],['layout20',1]]){
  await click(id);await summary(n);assert.equal(await pager('页',n),1);await painted(210/297);
 }
 await el('sideBack').check();assert(await el('layout20').isDisabled());assert(await el('layout9').isChecked());
 await click('layoutCustom');assert(!await el('templateLibrary').isVisible());
 await click('previewCard');assert.equal(await pager('张',10),1);
 assert.deepEqual(await Promise.all(['cardWidth','cardHeight','foldGap'].map(value)),['85.6','54','2']);
 await painted(173.2/54);await summary(3);assert(await el('gapBand').isVisible());
 await click('proofNext');assert.equal(await pager('张',10),2);
 await click('previewA4');await goFirst();assert.equal(await pager('页',3),1);
 await proofSheet(210,297,4,4);
 const fitted=await el('proofPage').evaluate(c=>c.offsetWidth);
 await click('zoomMore');await p.waitForFunction(w=>document.querySelector('#proofPage').offsetWidth>w,fitted);
 await click('zoomFit');await p.waitForFunction(w=>Math.abs(document.querySelector('#proofPage').offsetWidth-w)<2,fitted);
 await click('proofNext');await click('proofNext');assert.equal(await pager('页',3),3);
 assert(await el('proofNext').isDisabled());await proofSheet(210,297,4,2);await exported(210,297,[4,4,2]);
 await fill('cardWidth',100);await summary(4);await goFirst();assert.equal(await pager('页',4),1);
 await proofSheet(297,210,3,3);await exported(297,210,[3,3,3,1]);
 await fill('cardWidth',85.6);await fill('foldGap',105.9);
 assert(await el('makePdf').isDisabled());assert(!await el('proofPage').isVisible());assert.match(await el('dimError').innerText(),/A4/);
 assert.equal(await value('cardWidth'),'85.6');await fill('foldGap',2);await summary(3);
 await click('previewCard');await painted(173.2/54);
 await click('saveToSchool');await fill('templateName','预览复用测试');await click('saveTemplate');
 const tpl=p.locator('.use-template').filter({hasText:'预览复用测试'});
 await tpl.waitFor();assert(await el('layoutSchool').isChecked());assert.equal(await tpl.getAttribute('aria-pressed'),'true');
 await fill('cardWidth',100);await summary(4);await tpl.click();await summary(3);assert.equal(await value('cardWidth'),'85.6');
 await click('previewA4');await goFirst();await proofSheet(210,297,4,4);
 await click('previewCard');await painted(173.2/54);await pager('张',10);
 await click('layoutCustom');assert(!await el('templateLibrary').isVisible());assert(await el('cardWidth').isVisible());
 await click('layoutSchool');await tpl.click();await click('previewA4');await goFirst();await proofSheet(210,297,4,4);
 await click('layout4');await summary(3);assert(!await el('sizeConfig').isVisible());
 assert.deepEqual(errors,[]);console.log('PASS: five layouts, custom and shared card/A4 views, zoom, last sheet, oversize, template reuse, PDF geometry and unique codes');
}
(async()=>{
 const b=await chromium.launch({headless:true});
 try{await run(await b.newPage({offline:true,acceptDownloads:true,viewport:{width:1366,height:768}}))}
 finally{await b.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
