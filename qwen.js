(() => {
  if (!/^https?:$/.test(location.protocol)) return;
  const host = document.createElement('suite-qwen');
  const root = host.attachShadow({mode:'open'});
  const base = new URL('.', document.currentScript.src);
  root.innerHTML = `
    <link rel="stylesheet" href="qwen.css">
    <button class="launch" aria-haspopup="dialog" title="Ask Qwen about selected text">Ask Qwen</button>
    <dialog aria-labelledby="title">
      <header><div><small>Purchasing Manager · LOCAL AI</small><h2 id="title">Ask Qwen</h2></div>
      <button class="plain" id="close" aria-label="Close and clear">✕</button></header>
      <p>Only these two fields go to Ollama on the app server. No records will change.</p>
      <label for="excerpt">Excerpt · optional</label>
      <textarea id="excerpt" rows="3" maxlength="2400" placeholder="Select text before opening, or paste details here"></textarea>
      <label for="question">Question</label>
      <textarea id="question" rows="2" maxlength="800" placeholder="Draft a supplier follow-up for 4 missing units on an order for 20." autofocus></textarea>
      <footer><button id="example" class="plain">Use example</button><button id="send">Ask locally</button></footer>
      <div role="status"></div><article tabindex="0" hidden></article>
      <p>Verify answers against the original records. Close to clear.</p>
    </dialog>`;
  root.querySelector('link').href = new URL('qwen.css',base);
  const get = selector => root.querySelector(selector);
  const dialog=get('dialog'), question=get('#question'), excerpt=get('#excerpt');
  const send=get('#send'), answer=get('article'), status=get('[role=status]');
  let request;
  get('.launch').onmousedown = e => e.preventDefault();
  get('.launch').onclick = () => {
    const selected = window.getSelection()?.toString().trim() || '';
    excerpt.value = selected.slice(0,2400);
    status.textContent = selected.length > 2400 ? 'Selection shortened to 2,400 characters.' : '';
    root.append(dialog);
    dialog.showModal();
    question.focus();
  };
  get('#example').onclick = () => { question.value = question.placeholder; question.focus(); };
  get('#close').onclick = () => dialog.close();
  dialog.onclose = () => {
    if (dialog.open) return;
    dialog.remove();
    request?.abort();
    request = null;
    excerpt.value = question.value = answer.textContent = status.textContent = '';
    answer.hidden = true;
    send.disabled = false;
  };
  window.addEventListener('pagehide',()=>dialog.close());
  dialog.addEventListener('keydown', e => {
    e.stopPropagation();
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') send.click();
  });
  send.onclick = async () => {
    if (!question.value.trim()) { status.textContent='Enter a question first.'; question.focus(); return; }
    const controller = request = new AbortController();
    send.disabled = true;
    answer.hidden = true;
    status.textContent = 'Waiting for local Qwen…';
    try {
      const response = await fetch(new URL('api/qwen',base), {
        method:'POST', redirect:'error', signal:controller.signal,
        headers:{'Content-Type':'application/json','X-Suite-Question':'1'},
        body:JSON.stringify({question:question.value,excerpt:excerpt.value})
      });
      const data=await response.json().catch(()=>null);
      if (controller !== request) return;
      if (!response.ok || !data?.answer) {
        status.textContent = response.status===401 ? 'Sign in to use Qwen.' :
          data?.error || 'Qwen unavailable. Check sign-in and the local server.';
        return;
      }
      answer.textContent = data.answer;
      answer.hidden = false;
      status.textContent = data.model + (data.truncated ? ' · Answer shortened' : ' · Suggested answer');
      answer.focus();
      answer.scrollTop = 0;
    } catch {
      if (controller === request) status.textContent='Could not reach the app server. Try again.';
    } finally {
      if (controller === request) send.disabled = false;
    }
  };
  // Keep the closed assistant out of the app's dialog and landmark queries.
  dialog.remove();
  document.body.append(host);
})();
