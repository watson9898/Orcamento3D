// Agente IA de ajuda do Orca3D (chave API proprio usuario: Gemini, Groq, OpenAI, Claude, OpenRouter)
(function (root) {
  'use strict';

  const GEMINI_API = 'https://generativelanguage.googleapis.com/v1beta';
  const MODEL_PRIORITY = [
    'gemini-2.5-flash-lite',
    'gemini-2.5-flash',
    'gemini-2.0-flash',
    'gemini-flash-lite-latest',
    'gemini-flash-latest',
  ];
  const EXCLUDE_MODEL_RE = /(embedding|imagen|tts|audio|veo|robotics|aqa|learnlm|computer-use|image-generation|live)/i;

  function detectAiProvider(rawKey) {
    const k = String(rawKey || '').trim();
    if (!k) {
      return {
        id: 'none',
        nome: 'Nenhuma chave informada',
        model: 'gemini-2.5-flash-lite',
        fallbacks: MODEL_PRIORITY,
        desc: 'Cole uma chave do Google Gemini (grátis), Groq (grátis), OpenAI, Claude ou OpenRouter.',
      };
    }
    if (/^(AIza|AQ\.)/i.test(k)) {
      return {
        id: 'gemini',
        nome: 'Google Gemini',
        model: 'gemini-2.5-flash-lite',
        fallbacks: MODEL_PRIORITY,
        desc: 'Rápido e gratuito pelo Google AI Studio.',
      };
    }
    if (/^sk-ant-/i.test(k)) {
      return {
        id: 'anthropic',
        nome: 'Anthropic (Claude)',
        model: 'claude-3-5-haiku-latest',
        fallbacks: ['claude-3-5-haiku-latest'],
        desc: 'Claude rápido e econômico.',
      };
    }
    if (/^gsk_/i.test(k)) {
      return {
        id: 'groq',
        nome: 'Groq',
        model: 'llama-3.3-70b-versatile',
        fallbacks: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'],
        desc: 'Muito rápido e com cota gratuita.',
      };
    }
    if (/^sk-or-/i.test(k)) {
      return {
        id: 'openrouter',
        nome: 'OpenRouter',
        model: 'google/gemini-2.5-flash-lite',
        fallbacks: ['google/gemini-2.5-flash-lite', 'meta-llama/llama-3.3-70b-instruct:free'],
        desc: 'Vários modelos em uma única chave.',
      };
    }
    if (/^sk-/i.test(k)) {
      return {
        id: 'openai',
        nome: 'OpenAI (ChatGPT)',
        model: 'gpt-4o-mini',
        fallbacks: ['gpt-4o-mini', 'gpt-4.1-mini'],
        desc: 'ChatGPT rápido e econômico.',
      };
    }
    return {
      id: 'unknown',
      nome: 'Formato não reconhecido',
      model: '',
      fallbacks: [],
      desc: 'Confira se copiou a chave inteira (Gemini começa com AIza... ou AQ...., Groq com gsk_..., OpenAI com sk-..., Claude com sk-ant-...).',
    };
  }

  function errorHelp(provName, status, msg) {
    if (status === 401 || status === 403 || /invalid.*key|API key/i.test(msg || '')) {
      return `Chave da ${provName} inválida ou sem permissão. Confira em Ajustes e toque em "Testar chave". Para usar grátis, crie uma chave em aistudio.google.com/apikey.`;
    }
    if (status === 429 || /quota|credit|billing|insufficient/i.test(msg || '')) {
      return `Limite/cota da ${provName} atingido agora. Aguarde ~1 minuto ou use uma chave alternativa (Google Gemini ou Groq). O cálculo de STL, orçamento e PDF continuam funcionando 100% offline!`;
    }
    if (status === 404) {
      return `Modelo não liberado nesta chave. Toque em "Testar chave" em Ajustes para escolher automaticamente um modelo compatível.`;
    }
    if (status >= 500) return `${provName} está instável agora. Tente de novo em instantes.`;
    return `Erro da ${provName} (${status}): ${msg || 'falha na requisição'}`;
  }

  async function listGeminiModels(key) {
    const out = [];
    let page = '';
    do {
      const r = await fetch(`${GEMINI_API}/models?pageSize=200${page ? '&pageToken=' + page : ''}`, {
        headers: { 'x-goog-api-key': key },
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(errorHelp('Google Gemini', r.status, j?.error?.message));
      (j.models || []).forEach(m => {
        if ((m.supportedGenerationMethods || []).includes('generateContent')) {
          out.push(m.name.replace('models/', ''));
        }
      });
      page = j.nextPageToken || '';
    } while (page);
    const usable = out.filter(m => m.startsWith('gemini') && !EXCLUDE_MODEL_RE.test(m));
    return usable.sort((a, b) => {
      const ia = MODEL_PRIORITY.indexOf(a), ib = MODEL_PRIORITY.indexOf(b);
      if (ia >= 0 || ib >= 0) return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
      const la = /lite/i.test(a) ? 0 : 1, lb = /lite/i.test(b) ? 0 : 1;
      if (la !== lb) return la - lb;
      return b.localeCompare(a);
    });
  }

  async function testApiKey(rawKey) {
    const key = String(rawKey || '').trim();
    if (!key) throw new Error('Cole a chave da API primeiro.');
    const prov = detectAiProvider(key);
    if (prov.id === 'unknown') throw new Error(prov.desc);

    if (prov.id === 'gemini') {
      const models = await listGeminiModels(key);
      if (!models.length) throw new Error('Chave do Gemini válida, mas sem modelos disponíveis.');
      let working = models[0];
      for (const m of models.slice(0, 5)) {
        try {
          const pr = await fetch(`${GEMINI_API}/models/${encodeURIComponent(m)}:generateContent`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
            body: JSON.stringify({
              contents: [{ role: 'user', parts: [{ text: 'ok' }] }],
              generationConfig: { maxOutputTokens: 12 },
            }),
          });
          if (pr.ok) { working = m; break; }
        } catch (e) { /* tenta proximo */ }
      }
      return { prov, model: working, models, msg: `✓ ${prov.nome} funcionando! Modelo: ${working}` };
    }

    if (prov.id === 'anthropic') {
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': key,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
        },
        body: JSON.stringify({ model: prov.model, max_tokens: 10, messages: [{ role: 'user', content: 'oi' }] }),
      });
      if (!r.ok) {
        const j = await r.json().catch(() => ({}));
        throw new Error(errorHelp(prov.nome, r.status, j?.error?.message));
      }
      return { prov, model: prov.model, models: prov.fallbacks, msg: `✓ ${prov.nome} funcionando! Modelo: ${prov.model}` };
    }

    const url = prov.id === 'groq'
      ? 'https://api.groq.com/openai/v1/models'
      : prov.id === 'openrouter'
        ? 'https://openrouter.ai/api/v1/models'
        : 'https://api.openai.com/v1/models';
    const r = await fetch(url, { headers: { Authorization: `Bearer ${key}` } });
    if (!r.ok) {
      const j = await r.json().catch(() => ({}));
      throw new Error(errorHelp(prov.nome, r.status, j?.error?.message));
    }
    return { prov, model: prov.model, models: prov.fallbacks, msg: `✓ ${prov.nome} funcionando! Modelo: ${prov.model}` };
  }

  function buildSystemPrompt(ctx) {
    return `Você é o Especialista 3D do app Orçamento 3D, um agente de ajuda em último caso para o dono de uma impressora 3D (Bambu Lab A1) no Brasil.
Responda em português do Brasil, de forma direta, prática e amigável (sem enrolação).
Você ajuda com:
1. Precificação de peças 3D (margem, descontos, cupons, pedidos em lote, Shopee/Mercado Livre/Hotmart vs venda direta).
2. Análise do arquivo STL/3MF anexado (peso, tempo, preenchimento ideal, necessidade de suportes, orientação na mesa, risco de falha).
3. Mensagens prontas de WhatsApp para fechar venda ou responder cliente que pediu desconto.
4. Dúvidas técnicas rápidas de impressão 3D (PLA, PETG, ABS, TPU, bico, adesão, acabamento/pintura).

REGRAS OFICIAIS DE PRECIFICAÇÃO DO NEGÓCIO (SEMPRE USE ESTE RACIOCÍNIO):
- PLA padrão: R$ 100,00/kg (R$ 0,10/g). Energia Bambu Lab A1: 0,15 kWh/h × R$ 0,95/kWh.
- Desgaste + manutenção: (R$ 2.500 ÷ 4.000 h) + R$ 0,15/h = R$ 0,775/h.
- Reserva para falhas: 10% sobre (filamento + energia + máquina) → fator +11,11%.
- Mão de obra padrão: 15 min (0,25 h) × R$ 20,00/h = R$ 5,00 por peça.
- Lucro alvo: 100% sobre o custo total (Custo × 2).
- Fórmula por canal: Preço = (Custo × 2 + TaxaFixa) ÷ (1 − TaxaPct):
  • Direto (Pix): 0% + R$ 0,00
  • Shopee: 20% + R$ 4,00
  • Mercado Livre Clássico (sem frete grátis / STL): 13% + R$ 6,50
  • Mercado Livre Premium + Frete Grátis (peça física): 16,5% + R$ 14,45
  • Hotmart (STL/combos digitais): 9,9% + R$ 1,00
- Peças Montáveis Multi-Partes (2 paredes + 15% Grid) consomem em média +47% de PLA e mais horas que Peça Única (Oca Reforçada: 3 paredes + Lightning 8%); sempre precifique pelo peso (g) e tempo (h) reais do fatiador.

Use valores em Real (R$ 0,00) e baseie suas respostas nos dados reais abaixo quando existirem.

DADOS ATUAIS DO APP:
${ctx || 'Nenhum orçamento preenchido no momento.'}`;
  }

  async function callGeminiChat(key, model, sysText, history, question, tried) {
    const contents = (history || []).slice(-8).map(m => ({
      role: m.role === 'user' ? 'user' : 'model',
      parts: [{ text: String(m.text || '').slice(0, 1200) }],
    }));
    while (contents.length && contents[0].role === 'model') contents.shift();
    contents.push({ role: 'user', parts: [{ text: question }] });

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 30000);
    let r;
    try {
      r = await fetch(`${GEMINI_API}/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: sysText }] },
          contents,
          generationConfig: { maxOutputTokens: 1200, temperature: 0.5 },
        }),
        signal: ctrl.signal,
      });
    } catch (e) {
      throw new Error(e.name === 'AbortError' ? 'A IA demorou demais para responder. Tente novamente.' : 'Sem conexão com a internet.');
    } finally {
      clearTimeout(timer);
    }

    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      if (r.status === 404 || r.status === 429 || r.status >= 500) {
        const seen = new Set([...(tried || []), model]);
        const next = MODEL_PRIORITY.find(m => !seen.has(m));
        if (next && seen.size < 4) {
          return callGeminiChat(key, next, sysText, history, question, [...seen]);
        }
      }
      throw new Error(errorHelp('Google Gemini', r.status, j?.error?.message));
    }
    const text = (j.candidates?.[0]?.content?.parts || []).filter(p => p.text && !p.thought).map(p => p.text).join('').trim();
    if (!text) throw new Error('O Gemini não retornou resposta. Tente reformular sua pergunta.');
    return { text, model };
  }

  async function askAgent({ apiKey, model, history, question, context }) {
    const key = String(apiKey || '').trim();
    const prov = detectAiProvider(key);
    if (prov.id === 'none') throw new Error('Cole sua chave da API em Ajustes (ou aqui na tela de Ajuda IA) para usar o agente.');
    if (prov.id === 'unknown') throw new Error(prov.desc);

    const sysText = buildSystemPrompt(context);

    if (prov.id === 'gemini') {
      const useModel = /^gemini-/i.test(model || '') ? model : prov.model;
      return callGeminiChat(key, useModel, sysText, history, question, []);
    }

    const msgs = (history || []).slice(-8).map(m => ({
      role: m.role === 'user' ? 'user' : 'assistant',
      content: String(m.text || '').slice(0, 1200),
    }));
    msgs.push({ role: 'user', content: question });

    if (prov.id === 'anthropic') {
      const useModel = prov.fallbacks.includes(model) ? model : prov.model;
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': key,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
        },
        body: JSON.stringify({ model: useModel, max_tokens: 1200, system: sysText, messages: msgs }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(errorHelp(prov.nome, r.status, j?.error?.message));
      const text = (j.content || []).map(p => p.text || '').join('').trim();
      if (!text) throw new Error(`${prov.nome} não retornou resposta.`);
      return { text, model: useModel };
    }

    const useModel = prov.fallbacks.includes(model) ? model : prov.model;
    const url = prov.id === 'groq'
      ? 'https://api.groq.com/openai/v1/chat/completions'
      : prov.id === 'openrouter'
        ? 'https://openrouter.ai/api/v1/chat/completions'
        : 'https://api.openai.com/v1/chat/completions';
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: useModel,
        max_tokens: 1200,
        messages: [{ role: 'system', content: sysText }, ...msgs],
      }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(errorHelp(prov.nome, r.status, j?.error?.message));
    const text = (j.choices?.[0]?.message?.content || '').trim();
    if (!text) throw new Error(`${prov.nome} não retornou resposta.`);
    return { text, model: useModel };
  }

  const api = { detectAiProvider, testApiKey, askAgent };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.OrcaAI = api;
})(this);
