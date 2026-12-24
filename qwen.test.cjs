const test = require('node:test');
const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');
process.env.SUITE_QWEN_MODEL = 'qwen4:latest';
const ask = require('./local-qwen.cjs');

test('Qwen sends only reviewed fields to the installed model and refuses cloud aliases', async t => {
  const calls = [];
  let remote = false;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push([url,JSON.parse(options.body),options.redirect]);
    return {ok:true,json:async()=>url.endsWith('/show')
      ? {details:{format:'gguf'},remote_model:remote?'cloud':undefined}
      : {message:{content:'Three units'}}};
  });
  async function run(data, marker='1') {
    const res = Object.assign(new EventEmitter(),{
      writeHead(code){this.code=code;}, end(text){this.json=JSON.parse(text);}
    });
    await ask({method:'POST',headers:{origin:'http://127.0.0.1','content-type':'application/json','x-suite-question':marker}},res,data);
    return res;
  }
  assert.equal((await run({question:' '})).code,400);
  assert.equal((await run({question:'x',excerpt:'a'.repeat(2401)})).code,400);
  assert.equal((await run({question:'x'},'0')).code,403);
  assert.equal(calls.length,0);
  const data={question:'How many?',excerpt:'3 units'};
  const res=await run({...data,model:'override',other:'ignored'});
  assert.equal(res.json.answer,'Three units');
  assert.equal(calls[1][1].model,'qwen4:latest');
  assert.deepEqual(JSON.parse(calls[1][1].messages[1].content),data);
  assert.deepEqual(calls.map(([url,,redirect])=>[url,redirect]),['show','chat'].map(path=>['http://127.0.0.1:11434/api/'+path,'error']));
  remote=true;
  assert.equal((await run(data)).code,503);
  assert.equal(calls.length,3);
});
