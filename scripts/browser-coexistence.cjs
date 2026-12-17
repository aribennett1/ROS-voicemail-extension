const {chromium}=require(process.env.PLAYWRIGHT_CORE_PATH || 'playwright-core');
const http=require('node:http');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const assert=require('node:assert/strict');
async function check(mode) {
 const root=path.resolve(__dirname,'../..');
 const server=http.createServer((req,res)=>{res.writeHead(200,{'Content-Type':'audio/wav','Content-Disposition':`attachment; filename="${req.url.startsWith('/voice')?'voicemail.wav':'hash.mp3'}"`});res.end(Buffer.from('test audio'));});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base=`http://127.0.0.1:${server.address().port}`;
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'ta-ros-chrome-'));
 await fs.mkdir(path.join(dir,"Default"));
 await fs.writeFile(path.join(dir,"Default","Preferences"),JSON.stringify({download:{default_directory:path.join(dir,"downloads"),prompt_for_download:false}}));
 let context;
 try {
  const folders=mode==='ta'?['Chrome-TA-Plugin']:mode==='ros'?['ROS-voicemail-extension']:mode==='reverse'?['ROS-voicemail-extension','Chrome-TA-Plugin']:['Chrome-TA-Plugin','ROS-voicemail-extension'];
  const extensions=folders.map(folder=>path.join(root,folder)).join(',');
  context=await chromium.launchPersistentContext(dir,{executablePath:process.env.CHROMIUM_EXECUTABLE_PATH,headless:true,acceptDownloads:true,args:[`--disable-extensions-except=${extensions}`,`--load-extension=${extensions}`]});
  context.setDefaultTimeout(10000);
  if(context.serviceWorkers().length<folders.length) await context.waitForEvent('serviceworker',{predicate:()=>context.serviceWorkers().length>=folders.length});
  const workers=context.serviceWorkers();

  const named=await Promise.all(workers.map(async worker=>({worker,name:await worker.evaluate(()=>chrome.runtime.getManifest().name)})));
  const ta=named.find(w=>w.name==='TorahAnytime Audio Downloader')?.worker;
  const inspector=ta || workers[0];
  const page=await context.newPage();
  // DevTools download overrides bypass extension filename events on macOS.
  // Use normal browser behavior and an isolated profile download directory.
  const cdp=await context.newCDPSession(page);
  await cdp.send('Browser.setDownloadBehavior',{behavior:'default',eventsEnabled:true});
  const errors=[];context.on('console',msg=>{if(msg.type()==='error') errors.push(msg.text());});
  await context.route('https://mail.google.com/**',route=>route.request().url().includes('view=att') ? route.fulfill({headers:{'Content-Type':'audio/wav','Content-Disposition':'attachment; filename="voicemail.wav"'},body:'test voicemail'}) : route.fulfill({contentType:'text/html',body:`<div class="adn"><span class="gD" email="no-reply@storiesinthecloud.com"></span><div class="a3s">Voicemail from 18482221749 - TEST</div><div class="aZo">voicemail.wav <a aria-label="Download" href="https://mail.google.com/mail/u/3/?view=att&amp;attid=0.1">Download</a></div></div>`}));
  await page.goto('https://mail.google.com/mail/u/3/#inbox/test');
  await page.waitForTimeout(200);
  async function lecture(n) {
    const id=await ta.evaluate(async ({url,n})=>{
      const options={url,filename:`Lecture ${n} - 12-17-26.mp3`,conflictAction:'uniquify'};
      // Seed pending metadata, then use the real download API and external messaging.
      await chrome.storage.session.set({["audio-filename:"+url]:{filename:options.filename,expires:Date.now()+60000}});
      return chrome.downloads.download(options);
    },{url:`${base}/hash-${n}.mp3`,n});
    let item;
    for(let i=0;i<100;i++){
      item=await ta.evaluate(async id=>(await chrome.downloads.search({id}))[0],id);
      if(item.state==='complete'||item.state==='interrupted')break;
      await page.waitForTimeout(50);
    }
    assert.equal(item.state,'complete',JSON.stringify(item));
    assert.equal(path.basename(item.filename),`Lecture ${n} - 12-17-26.mp3`);
    console.log('lecture filename:',path.basename(item.filename));
  }
  async function voice(){
    const before=await inspector.evaluate(async()=>(await chrome.downloads.search({})).map(x=>x.id));
    await page.getByRole('link',{name:'Download',exact:true}).click({noWaitAfter:true});
    let item;
    for(let i=0;i<100;i++) {
      item=await inspector.evaluate(async before=>(await chrome.downloads.search({})).find(x=>!before.includes(x.id)),before);
      if(item?.state==='complete'||item?.state==='interrupted')break;
      await page.waitForTimeout(50);
    }
    assert.equal(item?.state,'complete');
    assert.match(path.basename(item.filename),/^Voicemail - 18482221749(?: \(\d+\))?\.wav$/);
    console.log('voicemail filename:',path.basename(item.filename));
  }
  if(mode==='ta') {await lecture(1);await lecture(2);}
  else if(mode==='ros') {await voice();await voice();}
  else {await lecture(1);await voice();await lecture(2);await voice();}
  const extensionsPage=await context.newPage();
  await extensionsPage.goto('chrome://extensions');
  const warnings=await extensionsPage.evaluate(()=>new Promise(resolve=>chrome.developerPrivate.getExtensionsInfo({includeDisabled:true,includeTerminated:true},info=>resolve(info.flatMap(extension=>[...(extension.runtimeWarnings||[]),...(extension.runtimeErrors||[])])))));
  assert.deepEqual(warnings,[],JSON.stringify(warnings));
  assert.deepEqual(errors,[]);
  console.log(`PASS: ${mode}, actual saved filenames and no extension warnings`);
 } finally {if(context)await context.close();server.close();await fs.rm(dir,{recursive:true,force:true});}
}
(async()=>{for(const mode of ['both','reverse','ta','ros']) await check(mode);})().catch(error=>{console.error(error);process.exitCode=1;});
