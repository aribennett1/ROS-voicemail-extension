const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const root=path.resolve(__dirname,'../../Chrome-TA-Plugin');

for (const order of [['ta','ros'],['ros','ta']]) {
  test(`both workers rename only their own downloads (${order.join(', ')})`, {skip:!fs.existsSync(path.join(root,'background.js'))}, async()=>{
    const helpers=await import(pathToFileURL(path.join(root,'lecture.mjs')));
    const names=await import(pathToFileURL(path.join(root,'download-names.mjs')));
    const metadata={title:'Test Lecture',date_recorded:'2026-10-21',audio_url:'https://example.com/hash.mp3'};
    const workers={};
    function start(id,store={}) {
      const worker={store};
      worker.chrome={
        runtime:{id,onMessage:{addListener(fn){worker.message=fn;}}},
        storage:{session:{
          async get(key){return key===null?{...store}:{[key]:store[key]};},
          async set(values){Object.assign(store,values);},
          async remove(keys){for(const key of keys) delete store[key];}
        }},
        downloads:{
          onDeterminingFilename:{addListener(fn){worker.determine=fn;}},
          async download(options){worker.options=options;return 1;}
        }
      };
      const filename=id==='ta'?path.join(root,'background.js'):require.resolve('../background.js');
      const source=fs.readFileSync(filename,'utf8').replace(/^import .*;\n/gm,'');
      vm.runInNewContext(source,{...helpers,...names,chrome:worker.chrome,URL,Date,console,AbortSignal,fetch:async()=>({ok:true,json:async()=>metadata})});
      workers[id]=worker;
      return worker;
    }
    for(const id of order) start(id);
    const reply=(id,message,sender)=>new Promise(resolve=>workers[id].message(message,sender,resolve));
    assert.equal((await reply('ros',{type:'arm-native-voicemail',phone:'18482221749'},{id:'ros',tab:{id:1},url:'https://mail.google.com/mail/u/3/'})).ok,true);
    assert.equal((await reply('ta',{type:'download-lecture',id:'123'},{id:'ta',url:'https://torahanytime.com/lectures/123'})).ok,true);
    const options=workers.ta.options;
    assert.equal(options.filename,'Test Lecture - 10-21-26.mp3');
    assert.ok(JSON.parse(fs.readFileSync(path.join(root,'manifest.json'))).permissions.includes('storage'));
    // Discard the download() filename, as Chrome does when any listener exists.
    // Restart both workers before the events to exercise persisted intents.
    for(const id of order) start(id,workers[id].store);
    async function determine(item,owner,expected) {
      const suggestions=[];
      for(const id of order) {
        const value=await new Promise(resolve=>workers[id].determine(item,resolve));
        if(id!==owner) assert.equal(value,undefined,`${id} must not override this download`);
        if(value) suggestions.push(value.filename);
      }
      assert.deepEqual(suggestions,expected?[expected]:[]);
    }
    await determine({byExtensionId:'ta',url:options.url,finalUrl:'https://cdn.example/hash.mp3',filename:'hash.mp3'},'ta',options.filename);
    await determine({url:'https://mail-attachment.googleusercontent.com/file',referrer:'https://mail.google.com/mail/u/3/',filename:'voicemail.wav'},'ros','Voicemail - 18482221749.wav');
    await determine({url:'https://example.com/file',filename:'report.pdf'},null);
    await determine({byExtensionId:'third-extension',url:options.url,filename:'voicemail.wav',referrer:'https://mail.google.com/mail/u/3/'},null);
  });
}
