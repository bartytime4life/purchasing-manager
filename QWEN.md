# Ask Qwen in Purchasing Manager

Run Ollama on the same computer as the application server. Check `ollama list` for `qwen4:latest`. To use the smaller installed model, set `SUITE_QWEN_MODEL=qwen2.5-coder:latest` in the server environment before starting the app. Set it to `off` and restart to disable this assistant. The app never downloads a model. No API key is required.

Open **Ask Qwen**. Select page text before opening to prefill the optional excerpt, or paste it yourself. Remove private details and enter a question. Try “Draft a supplier follow-up for 4 missing units on an order for 20.” Choose **Ask locally**. Each request is independent. Close the dialog to clear it.

The assistant sends only the question (800 characters), optional excerpt (2,400 characters) and fixed guidance to the app server and its local Ollama service at 127.0.0.1:11434. On shared installations this is the server computer. Use trusted servers and HTTPS for remote access. Never paste credentials. No automatic database access, actions, chat history, remote inference fallback or record updates. Check answers against source documents. Existing local AI features with separate settings are independent.

If no answer appears, check the installed model, server memory and Ollama service. The first request can take several minutes. To verify offline behavior, stop Ollama on a test machine and confirm that normal app features remain available.
