const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
function worker(store = {}, environment = {}) {
  let messageListener, listener;
  const chrome = {
    runtime:{id:'ros',onMessage:{addListener(fn){messageListener=fn;}}},
    storage:{session:{async get(){return structuredClone(store);},async set(value){Object.assign(store,structuredClone(value));}}},
    downloads:{onDeterminingFilename:{addListener(fn){listener=fn;}}}
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('../background.js'),'utf8'), {chrome,URL,Date,console,TextEncoder,setTimeout,clearTimeout,...environment});
  return {
    store, runtime: chrome.runtime,
    arm(phone='18482221749', url='https://mail.google.com/mail/u/3/', id='ros') {
      return new Promise(resolve => messageListener({type:'arm-native-voicemail',phone},{id,tab:{id:1},url},resolve));
    },
    run(item) {return new Promise(resolve=>listener(item,value=>resolve(value)));}
  };
}
const item = {filename:'voicemail.wav',url:'https://mail-attachment.googleusercontent.com/attachment/file',referrer:'https://mail.google.com/mail/u/3/'};
test('arm, rename once, then pass subsequent downloads through',async()=>{
  const w=worker();
  assert.equal((await w.arm()).ok,true);
  const result=await w.run(item);
  assert.equal(result.filename,'Voicemail - 18482221749.wav');
  assert.equal(result.conflictAction,'uniquify');
  assert.equal(await w.run(item),undefined);
});
test('unrelated downloads finish without a filename override or consuming the intent',async()=>{
  for(const change of [{byExtensionId:'torah-anytime',filename:'lecture.mp3'},{filename:'report.pdf'},{referrer:'https://example.com/'},{referrer:'https://mail.google.com/mail/u/0/'}]) {
    const w=worker();await w.arm();
    assert.equal(await w.run({...item,...change}),undefined);
    assert.equal((await w.run(item)).filename,'Voicemail - 18482221749.wav');
  }
});
test('pending renames survive a service worker restart',async()=>{
  const w=worker();await w.arm();
  const restarted=worker(w.store);
  assert.equal((await restarted.run(item)).filename,'Voicemail - 18482221749.wav');
});
test('expired intents and invalid requests do not rename files',async()=>{
  const w=worker();
  assert.equal((await w.arm('../bad')).ok,false);
  assert.equal((await w.arm('18482221749','https://evil.com/')).ok,false);
  assert.equal((await w.arm('18482221749','https://mail.google.com/','foreign')).ok,false);
  await w.arm();w.store.voicemailIntents[0].expires=0;
  assert.equal(await w.run(item),undefined);
});
test('ambiguous simultaneous voicemail intents are not guessed',async()=>{
  const w=worker();await w.arm();await w.arm('12125551234');
  assert.equal(await w.run(item),undefined);
});
test('repeat clicks for the same caller both rename',async()=>{
  const w=worker();await Promise.all([w.arm(),w.arm()]);
  const results=await Promise.all([w.run(item),w.run(item)]);
  assert.equal(results.length,2);
  for(const result of results) assert.equal(result.filename,'Voicemail - 18482221749.wav');
});
test('attachment URL is used when Gmail omits the referrer',async()=>{
  const w=worker();await w.arm();
  assert.equal((await w.run({...item,referrer:''})).filename,'Voicemail - 18482221749.wav');
});

test('missing companion and invalid filenames let downloads continue',async()=>{
  const lecture={byExtensionId:'ta',byExtensionName:'TorahAnytime Audio Downloader',url:'https://example.com/hash.mp3',filename:'hash.mp3'};
  const w=worker();
  for(const filename of [undefined,'','../unsafe.mp3','folder/file.mp3','a'.repeat(256)]) {
    w.runtime.sendMessage=async()=>({filename});
    assert.equal(await w.run(lecture),undefined);
  }
  w.runtime.sendMessage=async()=>{throw new Error('No receiver');};
  assert.equal(await w.run(lecture),undefined);
});
test('unresponsive companion times out without holding the download',async()=>{
  let timeout;
  const w=worker({}, {setTimeout(fn){timeout=fn;return 1;},clearTimeout(){}});
  w.runtime.sendMessage=()=>new Promise(()=>{});
  const result=w.run({byExtensionId:'ta',byExtensionName:'TorahAnytime Audio Downloader',url:'https://example.com/hash.mp3'});
  timeout();
  assert.equal(await result,undefined);
});
