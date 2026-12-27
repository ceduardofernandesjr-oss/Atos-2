/* ATOS 2 — Explorar: assistente bíblico com IA, quiz bíblico e mural de curiosidades (95 Teses). */
(function (root) {
  'use strict';
  var h = UI.h, ico = UI.icone;
  var Telas = root.Telas;

  function cabecalho(titulo, selo) {
    return h('header.cab', h('button.bt-ico', { 'aria-label': 'Voltar ao início', on: { click: function () { App.ir('inicio'); } } }, ico('esquerda')),
      h('h1', titulo), selo || null, h('div.esp'));
  }
  function sigla() { return Biblia.versao(Biblia.padrao()).sigla; }
  function refCurta(r) { return A2Ref.formatar(r, true); }
  function linkRef(r, rotulo) {
    return h('button.link-ref', { on: { click: function () { App.abrirBiblia(r.livro, r.cap, r.v1); } } }, rotulo || A2Ref.formatar(r));
  }
  // Texto com referências “Livro cap:vers” clicáveis
  function textoComRefs(s) {
    var frag = document.createDocumentFragment(), pos = 0;
    A2Assistente.referenciasNoTexto(s, function (x) { return Biblia.interpretar(x); }).forEach(function (m) {
      if (m.inicio < pos) return;
      frag.appendChild(document.createTextNode(s.slice(pos, m.inicio)));
      frag.appendChild(linkRef(m.ref, s.slice(m.inicio, m.fim)));
      pos = m.fim;
    });
    frag.appendChild(document.createTextNode(s.slice(pos)));
    return frag;
  }
  async function versosEl(r, max) {
    var vs = await Biblia.textoDe(r), el = h('p.trecho');
    vs.slice(0, max || 40).forEach(function (x, i) {
      if (i) el.appendChild(document.createTextNode(' '));
      el.appendChild(h('sup', x.v)); el.appendChild(UI.textoComItalico(x.t));
    });
    if (max && vs.length > max) el.appendChild(h('span.sub', ' … (' + (vs.length - max) + ' versículos a mais na Bíblia)'));
    return el;
  }
  async function obterSample() {
    try { return root.claude && root.claude.use ? await root.claude.use('sample') : null; } catch (e) { return null; }
  }
  function erroIA(e) {
    if (e && e.code === 'rate_limited') return 'Muitos pedidos seguidos. Aguarde um pouco e tente de novo.';
    if (e && e.code === 'not_granted') return 'O uso da IA não foi autorizado nesta visualização.';
    return (e && e.message) || 'Não foi possível concluir agora. Tente de novo.';
  }
  function hash(s) { var x = 2166136261; for (var i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619); } return (x >>> 0).toString(36); }

  // ====================================================================== ASSISTENTE
  var livrosCache = {}, estudoStrongs = {};
  async function livrosDe(v) { return livrosCache[v] || (livrosCache[v] = await Biblia.todosOsLivros(v)); }

  // Ferramentas que a IA usa para ler a Bíblia dentro do app (o texto vem sempre da tradução)
  function ferramentas(status) {
    var v = Biblia.padrao();
    return [
      { name: 'ler_passagem', description: 'Lê o texto bíblico de uma referência na tradução do usuário (ex.: "Jo 3:1-21", "Rm 8", "Sl 23:1"). Use para a passagem e para o capítulo inteiro.',
        inputSchema: { type: 'object', properties: { referencia: { type: 'string' } }, required: ['referencia'] },
        execute: async function (i) {
          var r = Biblia.interpretar(String(i.referencia || ''));
          if (!r.ok) throw new Error('Referência inválida: ' + r.erro);
          status('Lendo ' + A2Ref.formatar(r.ref) + '…');
          var vs = await Biblia.textoDe(r.ref, v);
          return { referencia: A2Ref.formatar(r.ref), traducao: sigla(), versiculos: vs.slice(0, 90).map(function (x) { return x.cap + ':' + x.v + ' ' + UI.plano(x.t); }).join('\n'), cortado: vs.length > 90 };
        } },
      { name: 'introducao_livro', description: 'Ficha curada do livro bíblico (autoria, época, tema), redigida pela equipe do app com cautela onde há debate.',
        inputSchema: { type: 'object', properties: { livro: { type: 'string', description: 'Nome ou abreviação do livro, ex.: "Romanos", "1 Co"' } }, required: ['livro'] },
        execute: async function (i) {
          var l = A2Ref.lerLivro(String(i.livro || '') + ' 1');
          if (!l) throw new Error('Livro não reconhecido.');
          status('Consultando a ficha de ' + A2Ref.POR_ID[l.id].nome + '…');
          return Object.assign({ nome: A2Ref.POR_ID[l.id].nome }, A2Assistente.INTRODUCOES[l.id]);
        } },
      { name: 'referencias_cruzadas', description: 'Referências cruzadas impressas na edição Almeida de 1911 para os versículos indicados. As abreviações são antigas (ex.: Psa. = Salmos, Act. = Atos, Pro. = Provérbios; "cap." e "ver." indicam o mesmo livro).',
        inputSchema: { type: 'object', properties: { referencia: { type: 'string' } }, required: ['referencia'] },
        execute: async function (i) {
          var r = Biblia.interpretar(String(i.referencia || ''));
          if (!r.ok) throw new Error('Referência inválida.');
          status('Buscando referências cruzadas…');
          await Biblia.indice('alm1911');
          var lv = await Biblia.livro(r.ref.livro, 'alm1911'), out = [];
          A2Ref.versiculosDa(r.ref, Biblia.contagemSinc('alm1911')).slice(0, 30).forEach(function (x) {
            ((lv.notas || {})[x[1] + ':' + x[2]] || []).forEach(function (n) { if (n.tipo === 'ref') out.push(x[1] + ':' + x[2] + ' → ' + n.t); });
          });
          return { referencia: A2Ref.formatar(r.ref), referencias: out.slice(0, 40) };
        } },
      { name: 'palavras_originais', description: 'Palavras do texto original (grego do Textus Receptus ou hebraico de Leningrado) de uma passagem de até 8 versículos: original, transliteração, número de Strong, morfologia em português e tradução palavra por palavra em inglês (STEPBible, CC BY).',
        inputSchema: { type: 'object', properties: { referencia: { type: 'string' } }, required: ['referencia'] },
        execute: async function (i) {
          var r = Biblia.interpretar(String(i.referencia || ''));
          if (!r.ok) throw new Error('Referência inválida.');
          status('Lendo o texto original…');
          var out = [], lista = A2Ref.versiculosDa(r.ref, Biblia.contagemSinc(Biblia.padrao())).slice(0, 8);
          for (var k = 0; k < lista.length; k++) {
            var ws = await Teologia.Orig.palavras(lista[k][0], lista[k][1], lista[k][2]);
            ws.forEach(function (w) { estudoStrongs[w.strong] = 1; });
            out.push(lista[k][1] + ':' + lista[k][2] + ' ' + ws.map(function (w) { return w.original + ' (' + w.translit + ', ' + w.strong + ', ' + w.morfologia + ', "' + w.traducao + '")'; }).join(' | '));
          }
          return { referencia: A2Ref.formatar(r.ref), palavras: out };
        } },
      { name: 'lexico', description: 'Entrada de léxico de uma palavra pelo número de Strong (ex.: G5485, H2617A): lema, transliteração, classe, sentido básico em inglês, explicação em português quando houver e número de ocorrências.',
        inputSchema: { type: 'object', properties: { strong: { type: 'string' } }, required: ['strong'] },
        execute: async function (i) {
          var e = await Teologia.Orig.entrada(String(i.strong || '').trim());
          if (!e) throw new Error('Strong não encontrado.');
          return { strong: e.strong, lema: e.lema, translit: e.translit, classe: e.classe, sentido_ingles: e.glosa, explicacao_pt: e.termo || '', ocorrencias: e.total, exemplos: e.refs.slice(0, 15) };
        } },
      { name: 'doutrina', description: 'Tema doutrinário curado pelo app (definição, passagens conferidas, leituras das tradições cristãs, objeções e conclusão equilibrada). Informe o tema em palavras (ex.: "batismo", "dízimo", "milênio").',
        inputSchema: { type: 'object', properties: { tema: { type: 'string' } }, required: ['tema'] },
        execute: async function (i) {
          var d = A2Doutrinas.procurar(String(i.tema || ''), A2Busca.normalizar)[0];
          if (!d) return { encontrado: false, temas_disponiveis: A2Doutrinas.DOUTRINAS.map(function (x) { return x.nome; }) };
          status('Consultando o tema “' + d.nome + '”…');
          return { encontrado: true, nome: d.nome, definicao: d.definicao, passagens: d.p.map(function (x) { return x[0] + ' — ' + x[2]; }), contexto: d.contexto,
            leituras: d.leituras.map(function (l) { return l.nome + ' (' + l.quem + '): ' + l.resumo + ' Textos: ' + l.textos.join(', '); }), objecoes: d.objecoes, conclusao: d.conclusao };
        } },
      { name: 'buscar_texto', description: 'Pesquisa palavras no texto bíblico da tradução do usuário (sem acentos; aspas para expressão exata). Devolve até 25 versículos e o total encontrado.',
        inputSchema: { type: 'object', properties: { consulta: { type: 'string' } }, required: ['consulta'] },
        execute: async function (i) {
          status('Pesquisando “' + String(i.consulta).slice(0, 40) + '” na Bíblia…');
          var res = A2Busca.pesquisar(await livrosDe(v), String(i.consulta || ''), { limite: 25, grafiaAntiga: /^alm1911/.test(v) });
          return { total: res.total, resultados: res.resultados.map(function (x) { return A2Ref.formatar({ livro: x.livro, cap: x.cap, v1: x.v, v2: x.v }, true) + ' ' + x.texto; }) };
        } }
    ];
  }

  function guardar(id, doc) {
    Dados.salvar('assistente', id, Object.assign({ criadoEm: new Date().toISOString(), versao: Biblia.padrao() }, doc));
    var todos = Dados.todos('assistente').sort(function (a, b) { return (b._t || 0) - (a._t || 0); });
    todos.slice(30).forEach(function (x) { Dados.excluir('assistente', x.id); });
  }

  var assist = { area: null, status: null };

  var MODOS = [['estudar', 'Estudar', 'livro'], ['bereano', 'Modo Bereano', 'escudo'], ['doutrinas', 'Doutrinas', 'colecao'], ['original', 'Grego e hebraico', 'texto']];
  function nivel() { return App.config().nivelEstudo || 'intermediario'; }
  function renderAssistente(tela) {
    tela.appendChild(cabecalho('Assistente Atos 2', App.temIA ? h('span.selo.ia', 'IA') : null));
    var modo = App.estado.assistenteModo || 'estudar';
    tela.appendChild(h('div.chips.modos-estudo', { role: 'tablist' }, MODOS.map(function (m) {
      return h('button.chip', { role: 'tab', 'aria-selected': String(modo === m[0]), 'aria-pressed': String(modo === m[0]), on: { click: function () { App.estado.assistenteModo = m[0]; App.estado.doutrinaAberta = null; App.recarregar(); } } }, ico(m[2]), m[1]);
    })));
    if (modo === 'bereano') return renderBereano(tela);
    if (modo === 'doutrinas') { var ad = h('div.assist-area'); tela.appendChild(ad); if (App.estado.doutrinaAberta) Teologia.abrirDoutrina(App.estado.doutrinaAberta, ad); else Teologia.listaDoutrinas(ad); return; }
    if (modo === 'original') return renderOriginal(tela);
    var entrada = h('textarea.entrada#assist-q', { rows: 2, maxlength: 300, placeholder: 'Ex.: versículos sobre ansiedade · o que a Bíblia diz sobre perdão · Rm 8:28' });
    var bt = h('button.bt.pri', { on: { click: enviar } }, ico('brilho'), 'Perguntar');
    entrada.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); enviar(); } });
    function enviar() {
      var q = entrada.value.trim();
      if (!q) { entrada.focus(); return; }
      var r = Biblia.interpretar(q);
      pronto.then(function () {
        if (r.ok) (assist.guia ? estudarGuia : estudar)(A2Ref.formatar(r.ref, true)); else (assist.guia ? pesquisarGuia : pesquisar)(q);
      });
    }
    tela.appendChild(h('div.cartao.assist-caixa',
      h('p.sub', 'Pesquise versículos por tema ou digite uma passagem (ex.: Rm 8:28) para estudar o contexto, o texto original e o sentido. Escolha a profundidade.'),
      h('label.sr', { for: 'assist-q' }, 'Pergunta ou passagem'), entrada,
      h('div.linha-bts', bt, h('div.esp'), h('div.niveis', { role: 'group', 'aria-label': 'Profundidade' }, [['basico', 'Básico'], ['intermediario', 'Intermediário'], ['avancado', 'Avançado']].map(function (n) {
        return h('button.chip.peq', { 'aria-pressed': String(nivel() === n[0]), title: 'Profundidade do estudo', on: { click: function () { App.salvarConfig({ nivelEstudo: n[0] }); App.recarregar(); } } }, n[1]);
      }))),
      h('div.chips', ['Versículos sobre ansiedade', 'O que a Bíblia diz sobre perdão', 'Promessas de Deus para a família', 'Jo 3:1-16', 'Sl 23', 'At 2:42'].map(function (x) {
        return h('button.chip', { on: { click: function () { entrada.value = x; enviar(); } } }, x);
      }))));
    assist.status = h('p.sub.assist-status', { role: 'status', 'aria-live': 'polite' });
    assist.area = h('div.assist-area');
    tela.appendChild(assist.status); tela.appendChild(assist.area);
    var aviso = h('div.aviso-ia', ico('brilho'), h('span', 'As respostas são geradas por IA a partir do texto bíblico lido pelo app. Cada referência é conferida, o texto dos versículos é sempre o da tradução e as obras sugeridas vêm de uma lista fixa. Mesmo assim, examine tudo nas Escrituras, como os bereanos (At 17:11).'));
    tela.appendChild(aviso);
    assist.guia = false;
    var pronto = obterSample().then(function (s) {
      if (s) return;
      assist.guia = true;
      bt.replaceChildren(ico('busca'), 'Buscar');
      UI.trocar(aviso, ico('livro'), h('span', 'Modo guia: aqui o assistente não usa IA. Ele encontra passagens pelos temas curados e pela busca no texto e, para cada passagem, reúne a ficha do livro, o capítulo e sua estrutura, outras traduções, as palavras no grego ou hebraico e as referências cruzadas da Almeida 1911. Confira tudo nas Escrituras (At 17:11).'));
    });
    historicoAssist(tela);
    var pedido = App.estado.assistentePedido; App.estado.assistentePedido = null;
    if (pedido) { entrada.value = pedido.ref; pronto.then(function () { if (assist.guia) estudarGuia(pedido.ref); else estudar(pedido.ref, pedido.foco); }); }
  }

  function historicoAssist(tela) {
    var itens = Dados.todos('assistente').sort(function (a, b) { return (b._t || 0) - (a._t || 0); });
    if (!itens.length) return;
    tela.appendChild(h('div.secao', h('h2', 'Recentes')));
    tela.appendChild(h('div.lista', itens.slice(0, 12).map(function (x) {
      return h('button.item', { on: { click: function () { window.scrollTo(0, 0); if (x.tipo === 'estudo') mostrarEstudo(x.ref, x.estudo, x.id, x.conversa || []); else mostrarPesquisa(x.pergunta, x.resultado); } } },
        ico(x.tipo === 'estudo' ? 'livro' : 'busca'),
        h('div.corpo', h('span.titulo', x.tipo === 'estudo' ? x.ref + (x.estudo && x.estudo.titulo ? ' — ' + x.estudo.titulo : '') : x.pergunta),
          h('span.meta', (x.tipo === 'estudo' ? 'Estudo' : 'Pesquisa') + ' · ' + UI.dataCurta(x.criadoEm || ''))));
    })));
  }

  async function pesquisar(pergunta) {
    var id = 'p' + hash(Biblia.padrao() + '|' + pergunta.toLowerCase());
    var salvo = Dados.obter('assistente', id);
    if (salvo) { mostrarPesquisa(pergunta, salvo.resultado); return; }
    if (A2Assistente.sinalDeCrise(pergunta)) mostrarApoio();
    var sample = await obterSample();
    if (!sample) { assist.status.textContent = 'A IA não está disponível nesta visualização.'; return; }
    UI.trocar(assist.area, h('div.carregando', h('div.giro')));
    assist.status.textContent = 'Procurando nas Escrituras…';
    try {
      var j = await sample.json(A2Assistente.promptPesquisa(pergunta, sigla()), { tools: ferramentas(function (s) { assist.status.textContent = s; }), modelTier: 'default' });
      var res = A2Assistente.validarPesquisa(j, function (s) { return Biblia.interpretar(s); });
      if (!res.versiculos.length) throw new Error('Não encontrei passagens conferidas para esse pedido. Tente dizer de outro jeito.');
      res.versiculos = res.versiculos.map(function (x) { return { ref: refCurta(x.ref), motivo: x.motivo }; });
      guardar(id, { tipo: 'pesquisa', pergunta: pergunta, resultado: res });
      App.registrar('busca', { titulo: 'Assistente: ' + pergunta.slice(0, 60) });
      mostrarPesquisa(pergunta, res);
    } catch (e) { assist.area.replaceChildren(); assist.status.textContent = erroIA(e); }
  }

  function mostrarPesquisa(pergunta, res) {
    assist.status.textContent = res.descartadas && res.descartadas.length ? res.descartadas.length + ' referência(s) sugerida(s) pela IA não existiam e foram descartadas.' : '';
    var lista = h('div.lista');
    res.versiculos.forEach(function (x) {
      var r = Biblia.interpretar(x.ref); if (!r.ok) return;
      var corpo = h('div.corpo', h('span.titulo', A2Ref.formatar(r.ref)), h('span.texto-vers', '…'), x.motivo ? h('span.meta', x.motivo) : null);
      lista.appendChild(h('div.item.res-assist', ico('livro'), corpo,
        h('div.res-acoes', h('button.bt.peq', { on: { click: function () { window.scrollTo(0, 0); (assist.guia ? estudarGuia : estudar)(x.ref); } } }, ico(assist.guia ? 'livro' : 'brilho'), 'Estudar'),
          h('button.bt.peq', { on: { click: function () { App.abrirBiblia(r.ref.livro, r.ref.cap, r.ref.v1); } } }, 'Abrir'))));
      Biblia.textoDe(r.ref).then(function (vs) { corpo.querySelector('.texto-vers').textContent = vs.map(function (v) { return UI.plano(v.t); }).join(' ') + ' (' + sigla() + ')'; });
    });
    UI.trocar(assist.area,
      h('div.secao', h('h2', pergunta)),
      res.resumo ? h('div.cartao', h('p', textoComRefs(res.resumo))) : null,
      lista,
      res.sugestoes && res.sugestoes.length ? h('div.chips', { style: { marginTop: '10px' } }, res.sugestoes.map(function (s) { return h('button.chip', { on: { click: function () { pesquisar(s); } } }, s); })) : null);
  }

  async function estudar(refStr, foco) {
    var r = Biblia.interpretar(refStr);
    if (!r.ok) { assist.status.textContent = r.erro; return; }
    var ref = refCurta(r.ref), id = 'e' + hash(Biblia.padrao() + '|' + ref + '|' + (foco || '') + '|' + nivel());
    var salvo = Dados.obter('assistente', id);
    if (salvo) { mostrarEstudo(salvo.ref, salvo.estudo, id, salvo.conversa || []); return; }
    var sample = await obterSample();
    if (!sample) { assist.status.textContent = 'A IA não está disponível nesta visualização.'; return; }
    UI.trocar(assist.area, h('div.cartao', h('b', A2Ref.formatar(r.ref)), await versosEl(r.ref, 30)), h('div.carregando', h('div.giro')));
    assist.status.textContent = 'Preparando o estudo…';
    try {
      estudoStrongs = {};
      var j = await sample.json(A2Assistente.promptEstudo(A2Ref.formatar(r.ref), sigla(), foco, nivel()), { tools: ferramentas(function (s) { assist.status.textContent = s; }), modelTier: 'complex' });
      var v = A2Assistente.validarEstudo(j, function (s) { return Biblia.interpretar(s); }, estudoStrongs);
      var estudo = Object.assign({}, v.estudo, { ligacoes: v.estudo.ligacoes.map(function (l) { return { ref: refCurta(l.ref), nota: l.nota }; }), descartadas: v.descartadas });
      guardar(id, { tipo: 'estudo', ref: ref, foco: foco || '', estudo: estudo, conversa: [] });
      App.registrar('estudo', { titulo: 'Assistente: ' + A2Ref.formatar(r.ref) });
      mostrarEstudo(ref, estudo, id, []);
    } catch (e) { assist.status.textContent = erroIA(e); var g = assist.area.querySelector('.carregando'); if (g) g.remove(); }
  }

  function secao(titulo, conteudo) { return conteudo ? h('section.estudo-sec', h('h3', titulo), conteudo) : null; }
  function par(s) { return s ? h('p', textoComRefs(s)) : null; }

  async function mostrarEstudo(ref, e, id, conversa) {
    var r = Biblia.interpretar(ref).ref, intro = A2Assistente.INTRODUCOES[r.livro];
    assist.status.textContent = e.descartadas && e.descartadas.length ? e.descartadas.length + ' referência(s) sugerida(s) pela IA não existiam e foram descartadas.' : '';
    var ligacoes = e.ligacoes && e.ligacoes.length ? h('div.lista', e.ligacoes.map(function (l) {
      var rr = Biblia.interpretar(l.ref); if (!rr.ok) return null;
      var txt = h('span.texto-vers');
      var it = h('button.item', { on: { click: function () { App.abrirBiblia(rr.ref.livro, rr.ref.cap, rr.ref.v1); } } }, h('div.corpo', h('span.titulo', A2Ref.formatar(rr.ref)), txt, l.nota ? h('span.meta', l.nota) : null));
      Biblia.textoDe(rr.ref).then(function (vs) { txt.textContent = vs.slice(0, 4).map(function (v) { return UI.plano(v.t); }).join(' ') + (vs.length > 4 ? ' …' : ''); });
      return it;
    })) : null;
    var conversaEl = h('div.conversa');
    (conversa || []).forEach(function (c) { conversaEl.appendChild(bolha(c)); });
    var perg = h('input.entrada#assist-perg', { type: 'text', maxlength: 240, placeholder: 'Pergunte algo sobre esta passagem' });
    var btPerg = h('button.bt', { on: { click: perguntar } }, 'Enviar');
    perg.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); perguntar(); } });
    async function perguntar() {
      var q = perg.value.trim(); if (!q) return;
      if (A2Assistente.sinalDeCrise(q)) mostrarApoio();
      var sample = await obterSample();
      if (!sample) { assist.status.textContent = 'A IA não está disponível nesta visualização.'; return; }
      btPerg.disabled = true; perg.value = '';
      var item = { p: q, r: '' }, el = bolha(item); conversaEl.appendChild(el);
      try {
        var out = await sample(A2Assistente.promptPergunta(A2Ref.formatar(r), e, q, conversa), { tools: ferramentas(function (s) { el.querySelector('.r').textContent = s; }), modelTier: 'default', cache: false });
        item.r = A2Assistente.txt(out && out.text, 1600);
        conversa = (conversa || []).concat([item]).slice(-8);
        var doc = Dados.obter('assistente', id); if (doc) Dados.salvar('assistente', id, Object.assign({}, doc, { conversa: conversa }));
        el.replaceWith(bolha(item));
      } catch (er) { el.querySelector('.r').textContent = erroIA(er); }
      finally { btPerg.disabled = false; }
    }
    function bolha(c) { return h('div.bolha', h('p.p', c.p), h('p.r', c.r ? textoComRefs(c.r) : 'Pensando…')); }

    UI.trocar(assist.area,
      h('div.estudo-topo', h('span.rotulo', 'Estudo · ' + sigla()), h('h2', A2Ref.formatar(r) + (e.titulo ? ' — ' + e.titulo : ''))),
      h('div.cartao.trecho-cartao', await versosEl(r, 30), h('div.linha-bts', h('button.bt.peq', { on: { click: function () { App.abrirBiblia(r.livro, r.cap, r.v1); } } }, ico('livro'), 'Ler no capítulo'))),
      secao('Em resumo', par(e.resumo)),
      secao('Contexto histórico', par(e.contexto_historico)),
      secao('Cultura e costumes', par(e.cultura)),
      secao('O sentido no texto', par(e.sentido)),
      e.exegese && (e.exegese.literario || e.exegese.estrutura) ? secao('Exegese', h('div',
        e.exegese.literario ? h('p', h('b', 'Contexto literário: '), textoComRefs(e.exegese.literario)) : null,
        e.exegese.estrutura ? h('p', h('b', 'Estrutura: '), textoComRefs(e.exegese.estrutura)) : null,
        e.exegese.intencao ? h('p', h('b', 'Destinatários e intenção do autor: '), textoComRefs(e.exegese.intencao)) : null,
        e.exegese.canonico ? h('p', h('b', 'No conjunto da Bíblia: '), textoComRefs(e.exegese.canonico)) : null)) : null,
      secao('Palavras-chave', e.palavras && e.palavras.length ? h('dl.palavras', e.palavras.map(function (p) {
        return [h('dt', p.strong ? h('button.link-ref', { on: { click: function () { Teologia.abrirPalavra(p.strong); } } }, p.termo) : p.termo), h('dd', p.explicacao)];
      })) : null),
      secao('Passagens relacionadas', ligacoes),
      secao('Leituras entre cristãos', e.interpretacoes && e.interpretacoes.length ? h('div', h('p.sub', 'Cristãos que respeitam as Escrituras entendem este ponto de maneiras diferentes:'),
        e.interpretacoes.map(function (x) { return h('p', h('b', x.leitura + ': '), x.explicacao); })) : null),
      secao('Para a vida', par(e.aplicacao)),
      secao('Para refletir', e.perguntas && e.perguntas.length ? h('ul', e.perguntas.map(function (p) { return h('li', p); })) : null),
      intro ? secao('Ficha do livro de ' + A2Ref.POR_ID[r.livro].nome, h('div', h('p', h('b', 'Autoria: '), intro.autoria), h('p', h('b', 'Época: '), intro.epoca), h('p', h('b', 'Tema: '), intro.tema),
        h('p.sub', 'Ficha redigida pela equipe do ATOS 2.'))) : null,
      secao('Para aprofundar', e.obras && e.obras.length ? h('ul.obras', e.obras.map(function (o) { var x = A2Assistente.OBRA_POR_ID[o]; return x ? h('li', h('i', x.titulo), ' — ', x.autor, ' (', x.editora, ')') : null; })) : null),
      h('div.linha-bts',
        h('button.bt', { on: { click: function () { salvarComoEstudo(r, e); } } }, ico('nota'), 'Salvar nos estudos'),
        h('button.bt', { on: { click: function () { App.compartilhar(estudoEmTexto(r, e), 'Compartilhar estudo'); } } }, ico('compartilhar'), 'Compartilhar'),
        h('button.bt', { on: { click: function () { var d = Dados.obter('assistente', id) || {}; Dados.excluir('assistente', id); window.scrollTo(0, 0); estudar(ref, d.foco || ''); } } }, ico('historico'), 'Refazer')),
      h('section.estudo-sec', h('h3', 'Perguntas sobre a passagem'), conversaEl, h('div.pergunta-linha', h('label.sr', { for: 'assist-perg' }, 'Sua pergunta'), perg, btPerg)));
  }

  function estudoEmTexto(r, e) {
    var l = [A2Ref.formatar(r) + (e.titulo ? ' — ' + e.titulo : ''), ''];
    [['Resumo', e.resumo], ['Contexto histórico', e.contexto_historico], ['Cultura e costumes', e.cultura], ['Sentido no texto', e.sentido], ['Para a vida', e.aplicacao]].forEach(function (x) { if (x[1]) l.push(x[0] + ': ' + x[1], ''); });
    if (e.ligacoes && e.ligacoes.length) l.push('Passagens relacionadas: ' + e.ligacoes.map(function (x) { return x.ref; }).join('; '), '');
    l.push('Estudo gerado com IA no app ATOS 2. Confira nas Escrituras (At 17:11).');
    return l.join('\n');
  }
  function salvarComoEstudo(r, e) {
    var id = UI.uid(), corpo = estudoEmTexto(r, e);
    Dados.salvar('estudos', id, { titulo: (A2Ref.formatar(r) + (e.titulo ? ' — ' + e.titulo : '')).slice(0, 120), categoria: 'Assistente (IA)', corpo: corpo,
      refs: [{ ref: A2Ref.formatar(r), nota: 'Passagem estudada' }].concat((e.ligacoes || []).map(function (x) { return { ref: A2Ref.formatar(Biblia.interpretar(x.ref).ref), nota: x.nota }; })),
      origem: 'ia', criadoEm: new Date().toISOString(), atualizadoEm: new Date().toISOString() });
    UI.aviso('Salvo em Biblioteca › Estudos.');
  }
  function mostrarApoio() {
    UI.folha('Você não está sozinho', h('div.form',
      h('p', 'Se você está pensando em se ferir ou em tirar a própria vida, fale agora com alguém. No Brasil, o CVV atende de graça, 24 horas, pelo telefone 188 ou pelo site cvv.org.br. Em emergência, ligue 192 (SAMU).'),
      h('p', 'Procure também alguém de confiança: um familiar, um amigo, seu pastor ou um profissional de saúde.'),
      h('a.bt.pri', { href: 'tel:188' }, 'Ligar 188')));
  }


  // ---------------------------------------------------------------- modo guia (sem IA)
  async function pesquisarGuia(pergunta) {
    UI.trocar(assist.area, h('div.carregando', h('div.giro')));
    assist.status.textContent = 'Procurando nas Escrituras…';
    try {
      var temas = A2Assistente.temasDaPergunta(pergunta, A2Conteudo.TEMAS, A2Busca.normalizar);
      var termos = A2Assistente.termosDaPergunta(pergunta, A2Busca.normalizar);
      var v = Biblia.padrao(), livros = termos.length ? await livrosDe(v) : [], opc = { limite: 400, grafiaAntiga: /^alm1911/.test(v) };
      var busca = termos.length ? A2Busca.pesquisar(livros, termos.join(' '), opc) : { total: 0, resultados: [] };
      if (!busca.total && termos.length > 1) {                      // nenhuma passagem com todas as palavras: tenta cada uma
        var junto = { total: 0, resultados: [] };
        termos.forEach(function (t) { var r = A2Busca.pesquisar(livros, t, opc); junto.total += r.total; junto.resultados = junto.resultados.concat(r.resultados); });
        busca = junto;
      }
      var vistos = {}, versiculos = [];
      temas.forEach(function (t) { t.refs.forEach(function (s) { var r = Biblia.interpretar(s); if (r.ok && !vistos[s]) { vistos[s] = 1; versiculos.push({ ref: refCurta(r.ref), motivo: 'Tema: ' + t.nome }); } }); });
      busca.resultados.slice(0, 400).forEach(function (x) {
        if (versiculos.length >= 24) return;
        var s = A2Ref.formatar({ livro: x.livro, cap: x.cap, v1: x.v, v2: x.v }, true);
        if (!vistos[s]) { vistos[s] = 1; versiculos.push({ ref: s, motivo: '' }); }
      });
      if (!versiculos.length) { assist.area.replaceChildren(); assist.status.textContent = 'Não encontrei passagens com essas palavras. Tente outra palavra ou um dos temas abaixo.'; mostrarTemas(); return; }
      App.registrar('busca', { titulo: 'Assistente: ' + pergunta.slice(0, 60) });
      mostrarPesquisa(pergunta, { resumo: '', versiculos: versiculos, sugestoes: [] });
      assist.status.textContent = (temas.length ? 'Temas: ' + temas.map(function (t) { return t.nome; }).join(', ') + '. ' : '') + (busca.total ? busca.total + ' versículo(s) com essas palavras.' : '');
      assist.area.appendChild(h('p.sub', { style: { marginTop: '6px' } }, 'Passagens dos temas curados vêm primeiro; depois, as que contêm as palavras pesquisadas. Abra cada uma no capítulo para ler o contexto.'));
      if (busca.total > versiculos.length) assist.area.appendChild(h('button.bt.peq', { on: { click: function () { Telas.pesquisa.abrir(termos.join(' ')); } } }, ico('busca'), 'Ver todos os ' + busca.total + ' versículos na pesquisa'));
    } catch (e) { assist.area.replaceChildren(); assist.status.textContent = 'Não foi possível pesquisar agora: ' + e.message; }
  }
  function mostrarTemas() {
    assist.area.appendChild(h('div.chips', A2Conteudo.TEMAS.map(function (t) { return h('button.chip', { on: { click: function () { pesquisarGuia(t.nome); } } }, t.nome); })));
  }

  async function estudarGuia(refStr) {
    var r = Biblia.interpretar(refStr);
    if (!r.ok) { assist.status.textContent = r.erro; return; }
    var ref = r.ref, v = Biblia.padrao(), lv = A2Ref.POR_ID[ref.livro], intro = A2Assistente.INTRODUCOES[ref.livro];
    if (ref.v1 == null) { ref = Object.assign({}, ref, { v1: 1, v2: Biblia.contagemSinc(v)(ref.livro)[ref.cap - 1], cap2: ref.cap }); }
    assist.status.textContent = '';
    UI.trocar(assist.area, h('div.carregando', h('div.giro')));
    App.registrar('estudo', { titulo: 'Guia: ' + A2Ref.formatar(ref) });
    // outras traduções
    var outras = h('div');
    Biblia.ativas().filter(function (x) { return x.id !== v && x.id !== 'alm1911'; }).forEach(function (x) {
      Biblia.indice(x.id).then(function () { return Biblia.textoDe(ref, x.id); }).then(function (vs) {
        var p = h('p.trecho'); vs.slice(0, 12).forEach(function (y, i) { if (i) p.appendChild(document.createTextNode(' ')); p.appendChild(h('sup', y.v)); p.appendChild(UI.textoComItalico(y.t)); });
        outras.appendChild(h('div.cartao.outra-trad', h('span.rotulo', x.nome + ' (' + x.sigla + ')'), p));
      }).catch(function () {});
    });
    // capítulo ao redor
    var nVs = Biblia.contagemSinc(v)(ref.livro)[ref.cap - 1], de = Math.max(1, ref.v1 - 3), ate = Math.min(nVs, (ref.cap2 === ref.cap ? ref.v2 : nVs) + 3);
    var redor = await Biblia.textoDe({ livro: ref.livro, cap: ref.cap, v1: de, v2: ate, cap2: ref.cap }, v);
    var redorEl = h('p.trecho');
    redor.forEach(function (y, i) {
      if (i) redorEl.appendChild(document.createTextNode(' '));
      var dentro = y.v >= ref.v1 && (ref.cap2 !== ref.cap || y.v <= ref.v2);
      var sp = h('span' + (dentro ? '.alvo' : '')); sp.appendChild(h('sup', y.v)); sp.appendChild(UI.textoComItalico(y.t)); redorEl.appendChild(sp);
    });
    // referências cruzadas (Almeida 1911, grafia atualizada) e notas da tradução
    var cruzadas = [], notas = [], estrutura = [];
    try {
      await Biblia.indice('alm1911at');
      var l1911 = await Biblia.livro(ref.livro, 'alm1911at'), vistos = {};
      A2Ref.versiculosDa(ref, Biblia.contagemSinc('alm1911at')).slice(0, 20).forEach(function (x) {
        ((l1911.notas || {})[x[1] + ':' + x[2]] || []).forEach(function (n) {
            if (n.tipo !== 'ref') return;
          A2Assistente.refsDaNota1911(n.t, lv.abrev, x[1]).forEach(function (s) { var rr = Biblia.interpretar(s); if (rr.ok && !rr.soLivro && !vistos[s] && cruzadas.length < 12) { vistos[s] = 1; cruzadas.push(rr.ref); } });
        });
      });
      var lAtual = await Biblia.livro(ref.livro, v);
      A2Ref.versiculosDa(ref, Biblia.contagemSinc(v)).slice(0, 20).forEach(function (x) {
        ((lAtual.notas || {})[x[1] + ':' + x[2]] || []).forEach(function (n) { if (n.tipo !== 'ref') notas.push({ v: x[2], t: n.t, k: n.k }); });
      });
      // estrutura do capítulo: subtítulos da Almeida 1911 (grafia atualizada)
      var cabs = l1911.cab || {};
      Object.keys(cabs).forEach(function (k) { var cv = k.split(':'); if (+cv[0] === ref.cap) cabs[k].forEach(function (c) { estrutura.push({ v: +cv[1], t: c.t }); }); });
      estrutura.sort(function (a, b) { return a.v - b.v; });
    } catch (e) { /* sem internet: seções opcionais ficam de fora */ }
    var niv = nivel();
    var termosEl = null, interEl = null;
    if (niv !== 'basico') {
      try {
        var termos = await Teologia.termosDaPassagem(ref);
        if (termos.length) termosEl = h('div.lista', termos.slice(0, 8).map(function (w) {
          return h('button.item', { on: { click: function () { Teologia.abrirPalavra(w.strong, w); } } }, h('div.corpo', h('span.titulo', h('span.or-inline', w.original), ' · ', w.translit), h('span', A2Originais.termo(w.strong))));
        }));
      } catch (e) { /* originais indisponíveis offline */ }
    }
    if (niv === 'avancado') { interEl = h('div', h('div.carregando', h('div.giro'))); Teologia.interlinear(ref, interEl).catch(function (e) { UI.trocar(interEl, h('p.sub', e.message)); }); }
    var doutrinas = A2Doutrinas.DOUTRINAS.filter(function (d) { return d.p.some(function (x) { var rr = Biblia.interpretar(x[0]); return rr.ok && rr.ref.livro === ref.livro && rr.ref.cap === ref.cap; }); });
    var listaCruz = cruzadas.length ? h('div.lista', cruzadas.map(function (rr) {
      var txt = h('span.texto-vers');
      Biblia.textoDe(rr).then(function (vs) { txt.textContent = vs.slice(0, 3).map(function (y) { return UI.plano(y.t); }).join(' ') + (vs.length > 3 ? ' …' : ''); });
      return h('button.item', { on: { click: function () { App.abrirBiblia(rr.livro, rr.cap, rr.v1); } } }, h('div.corpo', h('span.titulo', A2Ref.formatar(rr)), txt));
    })) : null;
    // temas e personagens ligados à passagem
    var ligados = [];
    A2Conteudo.TEMAS.forEach(function (t) { if (t.refs.some(function (s) { var rr = Biblia.interpretar(s); return rr.ok && rr.ref.livro === ref.livro && rr.ref.cap === ref.cap; })) ligados.push({ nome: 'Tema: ' + t.nome, acao: function () { pesquisarGuia(t.nome); } }); });
    A2Conteudo.PERSONAGENS.forEach(function (p) { if (p.refs.some(function (s) { var rr = Biblia.interpretar(s); return rr.ok && rr.ref.livro === ref.livro && rr.ref.cap === ref.cap; })) ligados.push({ nome: p.nome, acao: function () { Telas.pesquisa.abrir(p.nome); } }); });
    var nt = A2Ref.LIVROS.map(function (l) { return l.id; }).indexOf(ref.livro) >= 39;
    var obras = ['ndb', nt ? 'chc-nt' : 'chc-at', nt ? 'int-nt' : 'int-at', 'fee'].map(function (id) { return A2Assistente.OBRA_POR_ID[id]; });

    UI.trocar(assist.area,
      h('div.estudo-topo', h('span.rotulo', 'Guia de estudo · ' + sigla() + ' · ' + { basico: 'básico', intermediario: 'intermediário', avancado: 'avançado' }[niv]), h('h2', A2Ref.formatar(ref))),
      h('div.cartao.trecho-cartao', await versosEl(ref, 30), h('div.linha-bts',
        h('button.bt.peq', { on: { click: function () { App.abrirBiblia(ref.livro, ref.cap, ref.v1); } } }, ico('livro'), 'Ler no capítulo'),
        h('button.bt.peq', { on: { click: function () { Teologia.abrirInterlinear(ref); } } }, ico('texto'), 'No original'),
        h('button.bt.peq', { on: { click: async function () { App.compartilhar(Biblia.citacao(await Biblia.textoDe(ref), ref, sigla()), 'Compartilhar passagem'); } } }, ico('compartilhar'), 'Compartilhar'))),
      intro ? secao('Sobre o livro de ' + lv.nome, h('div', h('p', h('b', 'Autoria: '), intro.autoria), h('p', h('b', 'Época: '), intro.epoca), h('p', h('b', 'Tema: '), intro.tema), h('p.sub', 'Ficha redigida pela equipe do ATOS 2.'))) : null,
      secao('No capítulo', h('div', h('p.sub', 'Os versículos ao redor ajudam a entender o sentido: leia o que vem antes e depois.'), redorEl)),
      niv !== 'basico' && estrutura.length ? secao('Estrutura do capítulo ' + ref.cap, h('div', h('p.sub', 'Subtítulos da edição Almeida de 1911, que dividem o capítulo em partes.'),
        h('ol.estrutura', estrutura.map(function (x) { return h('li', h('button.link-ref', { on: { click: function () { App.abrirBiblia(ref.livro, ref.cap, x.v); } } }, 'v. ' + x.v), ' ', x.t); })))) : null,
      niv !== 'basico' ? secao('Em outras traduções', h('div', h('p.sub', 'Comparar traduções ajuda a perceber o sentido das palavras.'), outras)) : null,
      termosEl ? secao('Palavras importantes no original', h('div', h('p.sub', 'Palavras desta passagem com explicação em português. Toque para ver onde mais aparecem.'), termosEl)) : null,
      interEl ? secao('Texto original', h('div', h('p.sub', 'Palavra por palavra (até 6 versículos). A linha de baixo é a tradução palavra por palavra em inglês da fonte.'), interEl, Teologia.creditoEl())) : null,
      niv !== 'basico' && notas.length ? secao('Notas da tradução', h('div', notas.slice(0, 8).map(function (n) { return h('p', h('b', 'v. ' + n.v + (n.k ? ' “' + n.k + '”' : '') + ': '), n.t); }))) : null,
      doutrinas.length ? secao('Doutrinas ligadas a este capítulo', h('div.chips', doutrinas.map(function (d) { return h('button.chip', { on: { click: function () { App.estado.assistenteModo = 'doutrinas'; App.estado.doutrinaAberta = d.id; App.recarregar(); } } }, d.nome); }))) : null,
      niv !== 'basico' && listaCruz ? secao('Referências cruzadas', h('div', h('p.sub', 'Indicadas pela edição Almeida de 1911: passagens que tratam do mesmo assunto.'), listaCruz)) : null,
      ligados.length ? secao('Temas e personagens', h('div.chips', ligados.map(function (x) { return h('button.chip', { on: { click: x.acao } }, x.nome); }))) : null,
      secao('Para aprofundar', h('ul.obras', obras.map(function (x) { return h('li', h('i', x.titulo), ' — ', x.autor, ' (', x.editora, ')'); }))));
  }

  // ---------------------------------------------------------------- modo Bereano
  function renderBereano(tela) {
    var entrada = h('textarea.entrada#bereano-q', { rows: 3, maxlength: 400, placeholder: 'Escreva o ensino, a frase de uma pregação ou a afirmação que você quer examinar.' });
    entrada.value = App.estado.bereanoTexto || '';
    var bt = h('button.bt.pri', { on: { click: examinar } }, ico('escudo'), 'Examinar nas Escrituras');
    var area = h('div.assist-area'), status = h('p.sub.assist-status', { role: 'status', 'aria-live': 'polite' });
    tela.appendChild(h('div.cartao.assist-caixa',
      h('p', h('b', 'Modo Bereano'), ' — “examinavam cada dia as Escrituras para ver se estas coisas eram assim” (At 17:11).'),
      h('p.sub', 'Mostra se a afirmação está escrita, quais textos falam do assunto, o contexto, as leituras cristãs e o que é texto e o que é interpretação.'),
      h('label.sr', { for: 'bereano-q' }, 'Afirmação'), entrada, h('div.linha-bts', bt),
      h('div.chips', ['O dízimo é obrigatório para o cristão', 'Quem morre vai direto para o céu', 'Jesus é Deus', 'O cristão não pode perder a salvação', 'Todo cristão deve falar em línguas'].map(function (x) {
        return h('button.chip', { on: { click: function () { entrada.value = x; examinar(); } } }, x);
      }))));
    tela.appendChild(status); tela.appendChild(area);
    async function examinar() {
      var q = entrada.value.trim(); if (!q) { entrada.focus(); return; }
      App.estado.bereanoTexto = q;
      if (A2Assistente.sinalDeCrise(q)) mostrarApoio();
      var sample = await obterSample();
      if (!sample) { status.textContent = ''; Teologia.bereanoGuia(q, area); return; }
      bt.disabled = true; UI.trocar(area, h('div.carregando', h('div.giro'))); status.textContent = 'Examinando nas Escrituras…';
      try {
        var j = await sample.json(A2Assistente.promptBereano(q, sigla()), { tools: ferramentas(function (s) { status.textContent = s; }), modelTier: 'complex' });
        var b = A2Assistente.validarBereano(j, function (s) { return Biblia.interpretar(s); });
        status.textContent = b.descartadas.length ? b.descartadas.length + ' referência(s) sugerida(s) pela IA não existiam e foram descartadas.' : '';
        var conferencia = h('div');
        UI.trocar(area,
          h('div.cartao.bereano-afirmacao', h('span.rotulo', 'Afirmação examinada'), h('p', h('b', '“' + (b.afirmacao || q) + '”')),
            h('p.selo-bereano.' + b.classificacao, A2Assistente.CLASSES_BEREANO[b.classificacao])),
          secao('Resposta', par(b.resposta)),
          b.a_favor.length ? secao('Textos usados para apoiar', listaRefs(b.a_favor)) : null,
          b.limites.length ? secao('Textos que equilibram ou limitam', listaRefs(b.limites)) : null,
          secao('Contexto', par(b.contexto)),
          b.leituras.length ? secao('Leituras entre cristãos', h('div', b.leituras.map(function (x) { return h('p', h('b', x.leitura + ': '), x.explicacao); }))) : null,
          secao('O que está escrito e o que é interpretação', par(b.explicito)),
          b.perguntas.length ? secao('Para continuar examinando', h('ul', b.perguntas.map(function (x) { return h('li', x); }))) : null,
          h('div.aviso-ia', ico('brilho'), h('span', 'Análise gerada por IA com os textos lidos pelo app. As referências foram conferidas; a classificação é uma ajuda, não um veredito. Abaixo, a conferência feita pelo próprio app.')),
          h('div.secao', h('h2', 'Conferência pelo app')), conferencia);
        Teologia.bereanoGuia(q, conferencia);
      } catch (e) { status.textContent = erroIA(e); Teologia.bereanoGuia(q, area); }
      finally { bt.disabled = false; }
    }
    if (entrada.value) examinar();
  }
  function listaRefs(l) {
    return h('div.lista', l.map(function (x) {
      var t = h('span.texto-vers', '…');
      Biblia.textoDe(x.ref).then(function (vs) { t.textContent = vs.slice(0, 4).map(function (y) { return UI.plano(y.t); }).join(' ') + (vs.length > 4 ? ' …' : ''); });
      return h('button.item', { on: { click: function () { App.abrirBiblia(x.ref.livro, x.ref.cap, x.ref.v1); } } }, h('div.corpo', h('span.titulo', A2Ref.formatar(x.ref)), t, x.nota ? h('span.meta', x.nota) : null));
    }));
  }

  // ---------------------------------------------------------------- grego e hebraico
  function renderOriginal(tela) {
    var entrada = h('input.entrada#orig-q', { type: 'search', placeholder: 'Palavra (amor, graça), passagem (Jo 3:16), Strong (G5485) ou termo grego/hebraico' });
    var area = h('div.assist-area'), status = h('p.sub.assist-status', { role: 'status' });
    async function buscar() {
      var q = entrada.value.trim(); if (!q) return;
      var r = Biblia.interpretar(q);
      if (r.ok && !r.soLivro) {
        var ref = r.ref.v1 == null ? Object.assign({}, r.ref, { v1: 1, v2: Math.min(6, Biblia.contagemSinc(Biblia.padrao())(r.ref.livro)[r.ref.cap - 1]), cap2: r.ref.cap }) : r.ref;
        status.textContent = ''; UI.trocar(area, h('div.carregando', h('div.giro')));
        var el = h('div'); 
        try { await Teologia.interlinear(ref, el); UI.trocar(area, h('div.estudo-topo', h('span.rotulo', 'Texto original'), h('h2', A2Ref.formatar(ref))), await versosEl(ref, 6), el, Teologia.creditoEl()); }
        catch (e) { UI.trocar(area, h('p', e.message)); }
        return;
      }
      status.textContent = 'Procurando…';
      try {
        var res = await Teologia.procurarPalavra(q);
        status.textContent = res.length ? '' : 'Nada encontrado. Tente uma palavra-chave (amor, fé, graça, paz, aliança), um Strong (G5485) ou uma passagem.';
        UI.trocar(area, h('div.lista', res.map(function (x) {
          return h('button.item', { on: { click: function () { Teologia.abrirPalavra(x.strong); } } }, h('div.corpo', h('span.titulo', h('span.or-inline', x.lema), ' · ', x.translit),
            h('span', A2Originais.termo(x.strong) ? A2Originais.termo(x.strong).split('.')[0] + '.' : x.glosa + ' (inglês)'), h('span.meta', x.strong + ' · ' + x.total + ' ocorrências')));
        })));
      } catch (e) { status.textContent = e.message; }
    }
    entrada.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); buscar(); } });
    var chaves = ['amor', 'graça', 'fé', 'paz', 'aliança', 'justiça', 'espírito', 'arrepender-se', 'santo', 'glória', 'coração', 'alma'];
    tela.appendChild(h('div.cartao.assist-caixa',
      h('p.sub', 'Veja as palavras do texto original: grego do Novo Testamento (Textus Receptus) e hebraico do Antigo (Códice de Leningrado), com transliteração, gramática em português e onde mais aparecem.'),
      h('label.sr', { for: 'orig-q' }, 'Buscar'), entrada, h('div.linha-bts', h('button.bt.pri', { on: { click: buscar } }, ico('busca'), 'Buscar')),
      h('div.chips', chaves.map(function (c) { return h('button.chip', { on: { click: function () { entrada.value = c; buscar(); } } }, c); }))));
    tela.appendChild(status); tela.appendChild(area);
    tela.appendChild(h('p.sub', { style: { marginTop: '12px' } }, 'Dica: na Bíblia, selecione um versículo e toque em “Original”.'));
  }

  Telas.assistente = { render: renderAssistente, estudar: function (ref, foco) { App.estado.assistentePedido = { ref: ref, foco: foco || '' }; if (App.estado.aba === 'assistente') App.recarregar(); else App.ir('assistente'); } };

  // ====================================================================== QUIZ + JORNADA DA SABEDORIA
  var jogo = null;
  function estatQuiz() { return Object.assign({ jogos: 0, pontos: 0, melhor: 0, acertos: 0, respondidas: 0, vistas: [], desafios: {} }, Dados.obter('quiz', 'estatisticas') || {}); }

  function renderQuiz(tela) {
    tela.appendChild(cabecalho('Quiz bíblico'));
    var area = h('div.quiz');
    tela.appendChild(area);
    if (jogo && !jogo.fim) { desenharPergunta(area); return; }
    jogo = null;
    if (!A2Quiz.BANCO.length) UI.trocar(area, h('p.sub.quiz-carregando', 'Carregando o banco de perguntas…'));
    A2Quiz.pronto().then(function () {
      if (!area.isConnected || jogo) return;
      menuQuiz(area);
      Jornada.carregar();
    }, function () {
      if (!area.isConnected) return;
      UI.trocar(area, h('div.vazio', h('b', 'Não foi possível carregar o banco de perguntas.'), h('span', 'Verifique a conexão e tente de novo.'),
        h('button.bt', { on: { click: function () { App.recarregar(); } } }, 'Tentar de novo')));
    });
  }

  function chips(opcoes, valor, aoEscolher, multiplo) {
    return h('div.chips', opcoes.map(function (o) {
      var on = multiplo ? (o[0] === '' ? !valor.length : valor.indexOf(o[0]) >= 0) : valor === o[0];
      return h('button.chip', { 'aria-pressed': String(on), on: { click: function () { aoEscolher(o[0], on); } } }, o[1]);
    }));
  }

  function menuQuiz(area) {
    var e = estatQuiz(), hoje = UI.hoje(), feito = e.desafios[hoje];
    var f = App.estado.quizFiltro = Object.assign({ secoes: [], dificuldade: 0, formatos: [] }, App.estado.quizFiltro || {});
    if (f.cats) { f.secoes = []; delete f.cats; delete f.nivel; }
    var j = Jornada.estado(), desafios = Jornada.desafiosAtivos();
    var diario = Jornada.desafiosAtivos().filter(function (d) { return d.id === 'desafio-do-dia'; })[0];
    var avancadoFeito = !!((j.diario[hoje] || {}).avancado);
    var cartaoJornada = h('div#jornada-quiz', Jornada.cartao({ medalhas: true }));
    var desl = Jornada.ouvir(function () { if (cartaoJornada.isConnected) UI.trocar(cartaoJornada, Jornada.cartao({ medalhas: true })); });
    App.aoSair(desl);
    function recarregar() { menuQuiz(area); }
    function multi(campo) { return function (v, on) { f[campo] = v === '' ? [] : on ? f[campo].filter(function (x) { return x !== v; }) : f[campo].concat([v]); recarregar(); }; }
    var ultimo = function (d) { return d.periodo === 'unico' ? 'Uma única vez · +' + d.pontos + ' pontos' : 'Uma vez por dia · +' + d.pontos + ' pontos'; };
    UI.trocar(area,
      cartaoJornada,
      h('div.cartao.quiz-desafio',
        h('span.rotulo', 'Desafio do dia'), h('h2', feito ? 'Feito: ' + feito.acertos + ' de 5' : '5 perguntas de cinco partes da Bíblia'),
        h('p.sub', feito ? 'Volte amanhã para um novo desafio. Você pode jogar outras rodadas à vontade.' : 'As mesmas perguntas para todos hoje' + (diario ? ' · acerte 3 e ganhe +' + diario.pontos + ' pontos.' : '.')),
        feito ? null : h('button.bt.ouro#comecar-desafio', { on: { click: function () { iniciar(A2Quiz.desafioDoDia(hoje), 'desafio'); } } }, ico('estrela'), 'Começar desafio')),
      h('div.secao', h('h2', 'Jogar')),
      h('div.quiz-modos',
        h('button.cartao.quiz-modo#rodada-inteligente', { on: { click: function () { iniciar(A2Quiz.selecionar(semente(), Jornada.perfilSorteio(), { n: 10 }), 'livre'); } } },
          h('span.acesso-ico', ico('play')), h('div', h('b', 'Rodada da jornada'), h('small', '10 perguntas escolhidas para você: prioriza as inéditas, revisa as que você errou e acompanha o seu nível.'))),
        h('button.cartao.quiz-modo#desafio-avancado', { disabled: avancadoFeito, on: { click: function () {
          var p = A2Quiz.selecionar(semente(), Jornada.perfilSorteio(), { n: 10, dificuldadeMin: 3 });
          iniciar(p, 'avancado');
        } } }, h('span.acesso-ico', ico('chama')), h('div', h('b', 'Desafio avançado'), h('small', avancadoFeito ? 'Concluído hoje. Volte amanhã!' : '10 perguntas difíceis e de especialista. Acerte 7 e ganhe +30 pontos (uma vez por dia).')))),
      desafios.filter(function (d) { return d.id !== 'desafio-do-dia'; }).length ? h('div.secao', h('h2', 'Desafios especiais')) : null,
      h('div.quiz-modos', desafios.filter(function (d) { return d.id !== 'desafio-do-dia'; }).map(function (d) {
        return h('button.cartao.quiz-modo.especial', { 'data-especial': d.id, disabled: d.feito, on: { click: function () {
          var p = A2Quiz.selecionar(semente(), Jornada.perfilSorteio(), { n: d.perguntas, secoes: d.secoes || null, dificuldadeMin: d.dificuldadeMin || 0 });
          if (p.length < d.perguntas) { UI.aviso('Ainda não há perguntas suficientes para este desafio.', true); return; }
          iniciar(p, 'especial', d);
        } } }, h('span.acesso-ico', ico(d.feito ? 'ok' : 'estrela')), h('div', h('b', d.titulo), h('small', d.feito ? 'Conquistado' + (d.periodo === 'unico' ? '' : ' hoje') + '. Parabéns!' : d.descricao), h('small.quiz-modo-pts', ultimo(d))));
      })),
      h('div.secao', h('h2', 'Rodada livre')),
      h('p.sub', 'Partes da Bíblia'),
      chips([['', 'Todas']].concat(A2Quiz.SECOES.map(function (s) { return [s.id, s.curto]; })), f.secoes, multi('secoes'), true),
      h('p.sub', { style: { marginTop: '10px' } }, 'Dificuldade'),
      chips([[0, 'Misto'], [1, 'Fácil'], [2, 'Intermediário'], [3, 'Difícil'], [4, 'Especialista']], f.dificuldade, function (v) { f.dificuldade = v; recarregar(); }),
      h('p.sub', { style: { marginTop: '10px' } }, 'Formato'),
      chips([['', 'Todos']].concat(Object.keys(A2Quiz.FORMATOS).map(function (k) { return [k, A2Quiz.FORMATOS[k]]; })), f.formatos, multi('formatos'), true),
      h('div.linha-bts', { style: { marginTop: '14px' } }, h('button.bt.pri#jogar-livre', { on: { click: function () {
        var p = A2Quiz.selecionar(semente(), Jornada.perfilSorteio(), { secoes: f.secoes, dificuldade: f.dificuldade, formatos: f.formatos, n: 10 });
        if (!p.length) { UI.aviso('Nenhuma pergunta com esses filtros.', true); return; }
        iniciar(p, 'livre');
      } } }, ico('play'), 'Jogar ' + Math.min(10, A2Quiz.filtrar({ secoes: f.secoes, dificuldade: f.dificuldade, formatos: f.formatos }).length) + ' perguntas')),
      h('div.secao', h('h2', 'Seu desempenho')),
      h('div.grade.g3.quiz-numeros',
        numero(e.jogos, 'partidas'), numero(e.respondidas ? UI.pct(100 * e.acertos / e.respondidas) : '—', 'de acertos'), numero(e.melhor, 'melhor pontuação')),
      h('p.sub', { style: { marginTop: '12px' } }, Jornada.fmt(A2Quiz.BANCO.length) + ' perguntas em 10 partes da Bíblia. Cada resposta foi conferida no texto bíblico e vem com explicação e referência.'));
  }
  function numero(n, r) { return h('div.cartao.numero-cartao', h('b', String(n)), h('span', r)); }
  function semente() { return Date.now() + ':' + Math.random(); }

  function iniciar(perguntas, modo, especial) {
    jogo = { perguntas: perguntas, i: 0, respostas: [], modo: modo, especial: especial || null, fim: false, seq: 0 };
    App.recarregar();
  }

  function rotuloModo() {
    return jogo.modo === 'desafio' ? 'Desafio do dia' : jogo.modo === 'avancado' ? 'Desafio avançado' : jogo.especial ? jogo.especial.titulo : 'Resultado';
  }

  function enunciado(p) {
    if (p.formato === 'complete') {
      var m = /^Complete o versículo: “([\s\S]*)”$/.exec(p.pergunta), partes = (m ? m[1] : p.pergunta).split('______');
      var resto = partes.slice(1).join('______') + '”', cola = /^[^\s]*/.exec(resto)[0];
      return h('div', h('span.quiz-instrucao', 'Complete o versículo'), h('h2.quiz-pergunta.quiz-versiculo', '“' + partes[0],
        h('span.lacuna-junto', h('span.lacuna', { 'aria-label': 'lacuna' }, '______'), cola), resto.slice(cola.length)));
    }
    if (p.formato === 'quem-sou-eu') return h('div', h('span.quiz-instrucao', 'Quem sou eu?'), h('h2.quiz-pergunta', p.pergunta.replace(/\s*Quem sou eu\?$/, '')));
    if (p.formato === 'vf') return h('div', h('span.quiz-instrucao', 'Verdadeiro ou falso?'), h('h2.quiz-pergunta', p.pergunta));
    if (p.formato === 'relacione') return h('div', h('span.quiz-instrucao', 'Relacione'), h('h2.quiz-pergunta', p.pergunta));
    return h('h2.quiz-pergunta', p.pergunta);
  }
  function textoOpcao(p, o) {
    if (p.formato !== 'relacione') return h('span', o);
    return h('span.opcao-pares', o.split(' · ').map(function (par) { var x = par.split(' → '); return h('span', h('b', x[0]), ' → ', x[1]); }));
  }

  async function desenharPergunta(area) {
    var p = jogo.perguntas[jogo.i], sec = A2Quiz.secao(p.secao);
    var feedback = h('div.quiz-feedback', { 'aria-live': 'polite' });
    var vf = p.formato === 'vf';
    var botoes = p.opcoes.map(function (o, k) {
      return h('button.opcao' + (vf ? '.opcao-vf' : '') + (p.formato === 'relacione' ? '.opcao-rel' : ''), { 'data-opcao': o, on: { click: function () { responder(k); } } },
        h('span.letra', vf ? (k ? 'F' : 'V') : 'ABCD'[k]), textoOpcao(p, o));
    });
    UI.trocar(area,
      h('div.quiz-topo', { 'data-pergunta': p.id }, h('span', 'Pergunta ' + (jogo.i + 1) + ' de ' + jogo.perguntas.length), h('div.esp'),
        sec ? h('span.selo', sec.curto) : null, h('span.selo.dif-' + p.dificuldade, A2Quiz.DIFICULDADES[p.dificuldade])),
      h('div.barra', { role: 'progressbar', 'aria-valuenow': jogo.i, 'aria-valuemin': 0, 'aria-valuemax': jogo.perguntas.length }, h('i', { style: { width: (100 * jogo.i / jogo.perguntas.length) + '%' } })),
      enunciado(p),
      h('div.opcoes' + (vf ? '.opcoes-vf' : ''), botoes), feedback,
      h('div.linha-bts', h('button.bt', { on: { click: function () { UI.confirmar('Sair da rodada?', 'As respostas desta rodada não serão contadas.', 'Sair').then(function (ok) { if (ok) { jogo = null; App.recarregar(); } }); } } }, 'Sair')));
    function responder(k) {
      var certo = k === p.certa, ineditoCerto = certo && !Jornada.jaAcertou(p.id) && !jogo.respostas.some(function (x) { return x.id === p.id; });
      botoes.forEach(function (b, i) { b.disabled = true; if (i === p.certa) b.classList.add('certa'); else if (i === k) b.classList.add('errada'); });
      jogo.respostas.push({ id: p.id, certo: certo, dificuldade: p.dificuldade, escolha: p.opcoes[k] });
      jogo.seq = certo ? jogo.seq + 1 : 0;
      var r = Biblia.interpretar(p.ref), txt = h('p.trecho', '…');
      UI.trocar(feedback, h('div.cartao.' + (certo ? 'ok' : 'erro'),
        h('div.quiz-veredito', h('b', certo ? 'Isso mesmo!' : 'Resposta certa: ' + p.resposta),
          ineditoCerto ? h('span.selo.ouro.quiz-ganho', '+10') : null,
          certo && jogo.seq > 0 && jogo.seq % 5 === 0 ? h('span.selo.ouro.quiz-ganho', '5 seguidos') : null),
        h('p.quiz-explicacao', p.explicacao),
        r.ok ? h('p.sub', A2Ref.formatar(r.ref) + ' · ' + sigla()) : null, txt,
        h('div.linha-bts', r.ok ? h('button.bt.peq', { on: { click: function () { App.abrirBiblia(r.ref.livro, r.ref.cap, r.ref.v1); } } }, ico('livro'), 'Ler') : null,
          h('button.bt.pri#quiz-proxima', { on: { click: proxima } }, jogo.i + 1 < jogo.perguntas.length ? 'Próxima' : 'Ver resultado'))));
      if (r.ok) versosEl(r.ref, 8).then(function (el) { txt.replaceWith(el); });
      setTimeout(function () { var b = feedback.querySelector('.bt.pri'); if (b) b.focus(); }, 50);
    }
    function proxima() { jogo.i++; if (jogo.i >= jogo.perguntas.length) concluir(area); else desenharPergunta(area); window.scrollTo(0, 0); }
  }

  function concluir(area) {
    jogo.fim = true;
    var res = A2Quiz.pontuar(jogo.respostas), e = estatQuiz();
    e.jogos++; e.pontos += res.pontos; e.melhor = Math.max(e.melhor, res.pontos); e.acertos += res.acertos; e.respondidas += res.total;
    e.vistas = e.vistas.concat(jogo.perguntas.map(function (p) { return p.id; })).slice(-60);
    if (jogo.modo === 'desafio') { var d = Object.assign({}, e.desafios); d[UI.hoje()] = { acertos: res.acertos, pontos: res.pontos }; var ks = Object.keys(d).sort(); ks.slice(0, Math.max(0, ks.length - 60)).forEach(function (k) { delete d[k]; }); e.desafios = d; }
    Dados.salvar('quiz', 'estatisticas', e);
    App.registrar('quiz', { titulo: (jogo.modo === 'desafio' ? 'Desafio do dia' : jogo.modo === 'avancado' ? 'Desafio avançado' : 'Quiz') + ': ' + res.acertos + '/' + res.total });

    // Jornada da Sabedoria: prévia no aparelho; com conta, o servidor confirma
    var modo = jogo.modo === 'desafio' ? 'especial' : jogo.modo, especial = jogo.modo === 'desafio' ? 'desafio-do-dia' : jogo.especial && jogo.especial.id;
    var reg = null;
    try { reg = Jornada.registrarRodada(modo, especial, jogo.respostas.map(function (r) { return { p: r.id, r: r.escolha }; })); }
    catch (err) { UI.aviso(err.message, true); }
    var antes = reg ? A2Sabedoria.progresso(reg.antes.pontos, reg.antes.nivel) : null;
    var ganhosEl = h('div.quiz-ganhos'), statusEl = h('small.quiz-servidor');
    function desenharGanhos(g, eventos) {
      UI.trocar(ganhosEl, g.length ? g.map(function (x) { return h('div.quiz-ganho-linha', h('span', x.rotulo), h('b', '+' + x.pontos)); }) : h('p.sub', 'Sem pontos novos nesta rodada: as perguntas já acertadas antes não pontuam de novo.'),
        (eventos || []).filter(function (x) { return x.tipo === 'medalha'; }).map(function (x) {
          var m = A2Sabedoria.medalhas(Jornada.estado()).filter(function (y) { return y.id === x.id; })[0];
          return m ? h('div.quiz-medalha-nova', Jornada.medalhaEl(m, 40), h('div', h('span.rotulo', 'Medalha conquistada'), h('b', m.nome), h('small', m.descricao))) : null;
        }));
    }
    var mostrouNivel = false;
    function nivelSubiu(eventos) { var ev = (eventos || []).filter(function (x) { return x.tipo === 'nivel'; })[0]; if (ev && !mostrouNivel) { mostrouNivel = true; setTimeout(function () { Jornada.celebrarNivel(ev.para); }, 700); } }
    if (reg) {
      desenharGanhos(reg.ganhos, reg.eventos);
      UI.trocar(statusEl, reg.servidor ? 'Confirmando seus pontos no servidor…' : Dados.estado.tipo === 'nuvem' ? 'Entre na sua conta para guardar seus pontos no servidor.' : '');
      nivelSubiu(reg.eventos);
      reg.confirmacao.then(function (s) {
        if (!statusEl.isConnected && !s) return;
        if (s && !s.erro) { desenharGanhos(s.ganhos || [], s.eventos); UI.trocar(statusEl, ico('ok'), 'Pontos confirmados pelo servidor.'); nivelSubiu(s.eventos); }
        else if (s && s.erro) UI.trocar(statusEl, 'O servidor não aceitou esta rodada: ' + s.erro);
        else if (reg.servidor) UI.trocar(statusEl, 'Sem conexão agora: seus pontos serão enviados assim que possível.');
      });
    }
    var texto = 'Fiz ' + res.acertos + ' de ' + res.total + ' no ' + (jogo.modo === 'desafio' ? 'desafio bíblico do dia' : 'quiz bíblico') + ' do ATOS 2. Topa o desafio?';
    var perguntas = jogo.perguntas, respostas = jogo.respostas;
    var depois = Jornada.estado(), progDepois = A2Sabedoria.progresso(depois.pontos, depois.nivel);
    UI.trocar(area,
      h('div.cartao.quiz-final', h('span.rotulo', rotuloModo()),
        h('div.placar', h('b', res.acertos + '/' + res.total), h('span', reg ? '+' + reg.pontos + ' pontos na jornada' : res.pontos + ' pontos')),
        h('p', A2Quiz.mensagem(res.acertos, res.total)),
        res.melhorSequencia >= 3 ? h('p.sub', 'Melhor sequência: ' + res.melhorSequencia + ' acertos seguidos.') : null),
      reg ? h('section.cartao.quiz-jornada',
        h('div.jornada-topo', Jornada.emblemaEl(progDepois.nivel.n, 48), h('div.jornada-id', h('span.rotulo', 'Jornada da Sabedoria'), h('b.jornada-nivel', progDepois.nivel.nome), h('small', h('strong', Jornada.fmt(depois.pontos)), ' pontos'))),
        Jornada.barraNivel(progDepois, antes && antes.nivel.n === progDepois.nivel.n ? antes.pct : 0),
        ganhosEl, statusEl,
        h('div.linha-bts', h('button.bt.peq', { on: { click: function () { Jornada.abrir(); } } }, 'Ver minha jornada'))) : null,
      h('div.lista', perguntas.map(function (p, i) {
        var r = Biblia.interpretar(p.ref), ok = respostas[i] && respostas[i].certo;
        return h('button.item', { on: { click: function () { if (r.ok) App.abrirBiblia(r.ref.livro, r.ref.cap, r.ref.v1); } } }, h('span.marca-res.' + (ok ? 'ok' : 'erro'), ok ? '✓' : '✗'),
          h('div.corpo', h('span', p.formato === 'complete' ? p.pergunta.replace(/^Complete o versículo: /, '') : p.pergunta), h('span.meta', p.resposta + (r.ok ? ' · ' + A2Ref.formatar(r.ref) : ''))));
      })),
      h('div.linha-bts', h('button.bt.pri#jogar-de-novo', { on: { click: function () { jogo = null; App.recarregar(); } } }, 'Jogar de novo'),
        h('button.bt', { on: { click: function () { App.compartilhar(texto, 'Compartilhar resultado'); } } }, ico('compartilhar'), 'Compartilhar')));
    jogo = null;
  }

  Telas.quiz = { render: renderQuiz };

  // ====================================================================== MURAL
  function renderMural(tela) {
    tela.appendChild(cabecalho('Mural de curiosidades'));
    var aba = App.estado.muralAba || 'curiosidades';
    tela.appendChild(h('div.chips', [['curiosidades', 'Curiosidades'], ['teses', '95 Teses de Lutero'], ['numeros', 'Números da Bíblia']].map(function (x) {
      return h('button.chip', { 'aria-pressed': String(aba === x[0]), on: { click: function () { App.estado.muralAba = x[0]; App.recarregar(); } } }, x[1]);
    })));
    var area = h('div.mural');
    tela.appendChild(area);
    if (aba === 'teses') muralTeses(area); else if (aba === 'numeros') muralNumeros(area); else muralCuriosidades(area);
  }

  function cardCuriosidade(c, destaque) {
    return h('article.cartao.curio' + (destaque ? '.destaque' : ''),
      h('span.selo', c.tema), h('h3', c.titulo), h('p', c.texto),
      c.refs.length ? h('div.chips', c.refs.map(function (s) { var r = Biblia.interpretar(s); return r.ok ? linkRef(r.ref) : null; })) : null,
      h('p.fonte', 'Fonte: ' + c.fontes.join('; ')),
      h('div.linha-bts', h('button.bt.peq', { on: { click: function () { App.compartilhar(c.titulo + '\n\n' + c.texto + '\n\nFonte: ' + c.fontes.join('; ') + '\n— Mural de curiosidades, ATOS 2', 'Compartilhar curiosidade'); } } }, ico('compartilhar'), 'Compartilhar')));
  }

  function muralCuriosidades(area) {
    var lista = A2Mural.CURIOSIDADES, topicos = A2Mural.TOPICOS, sel = App.estado.muralTopico || '';
    if (sel && topicos.indexOf(sel) < 0) sel = '';
    var dia = Math.floor(Date.parse(UI.hoje()) / 864e5) % lista.length;
    function conta(t) { return lista.filter(function (c) { return c.topico === t; }).length; }
    area.appendChild(h('div.chips', [['', 'Todas ' + lista.length]].concat(topicos.map(function (t) { return [t, t + ' ' + conta(t)]; })).map(function (x) {
      return h('button.chip', { 'aria-pressed': String(sel === x[0]), on: { click: function () { App.estado.muralTopico = x[0]; App.recarregar(); } } }, x[1]);
    })));
    if (!sel) {
      area.appendChild(h('div.secao', h('h2', 'Curiosidade do dia')));
      area.appendChild(cardCuriosidade(lista[dia], true));
    }
    if (!sel || sel === 'Reforma') area.appendChild(h('div.cartao.curio.teses-chamada', h('span.selo', 'Reforma'), h('h3', 'As 95 Teses de Martinho Lutero'),
      h('p', 'O documento de 1517 que deu início à Reforma Protestante, em tradução própria para o português, com contexto, glossário e as passagens bíblicas citadas.'),
      h('button.bt.ouro', { on: { click: function () { App.estado.muralAba = 'teses'; App.recarregar(); } } }, 'Ler as 95 Teses')));
    (sel ? [sel] : topicos).forEach(function (t) {
      var itens = lista.filter(function (c, i) { return c.topico === t && (sel || i !== dia); });
      if (!itens.length) return;
      area.appendChild(h('div.secao', h('h2', t)));
      itens.forEach(function (c) { area.appendChild(cardCuriosidade(c)); });
    });
    area.appendChild(h('p.sub', { style: { marginTop: '12px' } }, 'As curiosidades históricas foram conferidas nas fontes indicadas. Datas antigas costumam ser aproximadas.'));
  }

  function muralTeses(area) {
    var I = A2Mural.TESES_INTRO, grupo = App.estado.tesesGrupo || 0, busca = App.estado.tesesBusca || '';
    area.appendChild(h('div.teses-capa', h('span.rotulo', 'Wittenberg, 1517'), h('h2', I.titulo), h('p', h('i', I.original)), h('p.sub', I.traducaoTitulo)));
    var contexto = h('details.cartao.contexto', h('summary', 'Contexto histórico'), I.paragrafos.map(function (p) { return h('p', p); }));
    if (!busca && !grupo) contexto.open = true;
    area.appendChild(contexto);
    area.appendChild(h('div.linha-bts', h('button.bt.peq', { on: { click: glossario } }, ico('info'), 'Glossário'),
      h('button.bt.peq', { on: { click: function () { App.compartilhar(A2Mural.TESES.map(function (t, i) { return (i + 1) + '. ' + t.t; }).join('\n'), 'Compartilhar as 95 Teses'); } } }, ico('copiar'), 'Copiar todas')));
    var campo = h('input.entrada#teses-busca', { type: 'search', placeholder: 'Procurar nas teses (ex.: evangelho, pobre, cruz)', value: busca });
    var lista = h('ol.teses');
    function desenhar() {
      var q = A2Busca.normalizar(campo.value.trim()), g = A2Mural.TESES_GRUPOS[grupo - 1];
      lista.replaceChildren();
      A2Mural.TESES.forEach(function (t, i) {
        var n = i + 1;
        if (g && (n < g.de || n > g.ate)) return;
        if (q && A2Busca.normalizar(t.t).indexOf(q) < 0) return;
        A2Mural.TESES_GRUPOS.forEach(function (gr) { if (gr.de === n && !q) lista.appendChild(h('li.grupo', { 'aria-hidden': 'true' }, gr.nome)); });
        lista.appendChild(h('li.tese', { value: n },
          h('span.n', String(n)), h('div', h('p', t.t),
            h('div.tese-acoes', (t.refs || []).map(function (s) { var r = Biblia.interpretar(s); return r.ok ? linkRef(r.ref, 'Ver ' + A2Ref.formatar(r.ref, true)) : null; }),
              h('button.bt-ico.peq', { 'aria-label': 'Compartilhar tese ' + n, on: { click: function () { App.compartilhar('Tese ' + n + ' de Martinho Lutero (1517):\n“' + t.t + '”\n— 95 Teses, tradução ATOS 2', 'Compartilhar tese'); } } }, ico('compartilhar'))))));
      });
      if (!lista.children.length) lista.appendChild(h('li.vazio', 'Nenhuma tese encontrada.'));
    }
    campo.addEventListener('input', function () { App.estado.tesesBusca = campo.value; desenhar(); });
    area.appendChild(h('label.sr', { for: 'teses-busca' }, 'Procurar nas teses'));
    area.appendChild(campo);
    area.appendChild(h('div.chips', { style: { marginTop: '10px' } }, h('button.chip', { 'aria-pressed': String(!grupo), on: { click: function () { App.estado.tesesGrupo = 0; App.recarregar(); } } }, 'Todas'),
      A2Mural.TESES_GRUPOS.map(function (g, i) { return h('button.chip', { 'aria-pressed': String(grupo === i + 1), on: { click: function () { App.estado.tesesGrupo = i + 1; App.recarregar(); } } }, g.de + '–' + g.ate + ' · ' + g.nome); })));
    area.appendChild(lista);
    desenhar();
    area.appendChild(h('p.sub.traducao-nota', I.traducao));
  }
  function glossario() {
    UI.folha('Glossário das Teses', h('dl.palavras', A2Mural.GLOSSARIO.map(function (g) { return [h('dt', g.termo), h('dd', g.def)]; })));
  }

  async function muralNumeros(area) {
    var v = Biblia.padrao(), ix = await Biblia.indice(v), s = A2Mural.estatisticas(ix), nome = function (id) { return A2Ref.POR_ID[id].nome; };
    var fmt = function (n) { return n.toLocaleString('pt-BR'); };
    area.appendChild(h('p.sub', 'Números calculados a partir da ' + Biblia.versao(v).nome + ' (' + sigla() + '). Outras traduções podem dividir alguns versículos de outro modo.'));
    area.appendChild(h('div.grade.g3.quiz-numeros', numero(s.livros, 'livros'), numero(fmt(s.capitulos), 'capítulos'), numero(fmt(s.versiculos), 'versículos')));
    var fatos = [
      ['Antigo e Novo Testamento', s.at.livros + ' livros e ' + fmt(s.at.versiculos) + ' versículos no Antigo; ' + s.nt.livros + ' livros e ' + fmt(s.nt.versiculos) + ' versículos no Novo.'],
      ['Maior capítulo', nome(s.maiorCapitulo.livro) + ' ' + s.maiorCapitulo.cap + ', com ' + s.maiorCapitulo.n + ' versículos.', { livro: s.maiorCapitulo.livro, cap: s.maiorCapitulo.cap }],
      ['Menor capítulo', nome(s.menorCapitulo.livro) + ' ' + s.menorCapitulo.cap + ', com ' + s.menorCapitulo.n + ' versículos.', { livro: s.menorCapitulo.livro, cap: s.menorCapitulo.cap }],
      ['Capítulo do meio', (s.capitulosDoMeio.length === 1 ? nome(s.capitulosDoMeio[0].livro) + ' ' + s.capitulosDoMeio[0].cap + ' fica exatamente no meio dos ' : 'Os capítulos do meio são ' + s.capitulosDoMeio.map(function (x) { return nome(x.livro) + ' ' + x.cap; }).join(' e ') + ', entre os ') + fmt(s.capitulos) + ' capítulos.', s.capitulosDoMeio[0]],
      ['Versículos do meio', (s.versiculosDoMeio.length === 2 ? 'Com ' + fmt(s.versiculos) + ' versículos (número par), o meio cai entre ' : 'O versículo do meio é ') + s.versiculosDoMeio.map(function (x) { return A2Ref.formatar({ livro: x.livro, cap: x.cap, v1: x.v, v2: x.v }); }).join(' e ') + '. Cuidado com listas que circulam por aí: o resultado depende da contagem de cada tradução.', { livro: s.versiculosDoMeio[0].livro, cap: s.versiculosDoMeio[0].cap, v: s.versiculosDoMeio[0].v }],
      ['Livro com mais capítulos', nome(s.livroMaisCapitulos.livro) + ', com ' + s.livroMaisCapitulos.n + '.'],
      ['Livro com mais versículos', nome(s.livroMaisVersiculos.livro) + ', com ' + fmt(s.livroMaisVersiculos.n) + '.'],
      ['Livro com menos versículos', nome(s.livroMenosVersiculos.livro) + ', com ' + s.livroMenosVersiculos.n + '.', { livro: s.livroMenosVersiculos.livro, cap: 1 }]
    ];
    area.appendChild(h('div.lista', fatos.map(function (f) {
      return h(f[2] ? 'button.item' : 'div.item', f[2] ? { on: { click: function () { App.abrirBiblia(f[2].livro, f[2].cap, f[2].v); } } } : null, ico('info'), h('div.corpo', h('span.titulo', f[0]), h('span', f[1])));
    })));
    var extremos = h('div');
    area.appendChild(h('div.secao', h('h2', 'No texto')));
    area.appendChild(extremos);
    UI.trocar(extremos, h('button.bt', { on: { click: analisar } }, ico('busca'), 'Analisar o texto completo'), h('p.sub', 'Descobre o versículo mais longo e os mais curtos. Na primeira vez, carrega todos os livros.'));
    async function analisar() {
      UI.trocar(extremos, h('p.sub', 'Carregando os livros…'));
      try {
        var livros = await Biblia.todosOsLivros(v, function (i, n) { extremos.firstChild.textContent = 'Carregando os livros… ' + i + ' de ' + n; });
        livrosCache[v] = livros;
        var x = A2Mural.extremosDoTexto(livros, UI.plano), ref = function (y) { return { livro: y.livro, cap: y.cap, v1: y.v, v2: y.v }; };
        UI.trocar(extremos, h('div.lista',
          h('button.item', { on: { click: function () { App.abrirBiblia(x.maisLongo.livro, x.maisLongo.cap, x.maisLongo.v); } } }, ico('texto'), h('div.corpo', h('span.titulo', 'Versículo mais longo'), h('span', A2Ref.formatar(ref(x.maisLongo)) + ', com ' + x.maisLongo.n + ' palavras.'))),
          h('div.item', ico('texto'), h('div.corpo', h('span.titulo', 'Versículos mais curtos (' + x.maisCurto.n + ' palavras)'), h('span', x.maisCurtos.slice(0, 8).map(function (y) { return A2Ref.formatar(ref(y), true); }).join(', ') + '.'))),
          h('div.item', ico('texto'), h('div.corpo', h('span.titulo', 'Total de palavras'), h('span', 'Cerca de ' + fmt(Math.round(x.palavras / 1000) * 1000) + ' palavras nesta tradução.')))));
      } catch (e) { UI.trocar(extremos, h('p.sub', 'Não foi possível carregar agora: ' + e.message)); }
    }
    // Contador de palavras
    area.appendChild(h('div.secao', h('h2', 'Quantas vezes aparece?')));
    var campo = h('input.entrada#mural-palavra', { type: 'search', placeholder: 'Digite uma palavra, ex.: amor, graça, fé' }), saida = h('div');
    var form = h('form.pergunta-linha', { on: { submit: async function (e) {
      e.preventDefault(); var q = campo.value.trim(); if (!q) return;
      saida.textContent = 'Contando…';
      try {
        var res = A2Busca.pesquisar(await livrosDe(v), q, { limite: 1, grafiaAntiga: /^alm1911/.test(v) });
        var top = Object.keys(res.porLivro).sort(function (a, b) { return res.porLivro[b] - res.porLivro[a]; }).slice(0, 3);
        UI.trocar(saida, h('div.cartao', h('p', h('b', '“' + q + '”'), ' aparece em ', h('b', fmt(res.total)), ' versículo' + (res.total === 1 ? '' : 's') + ' da ' + sigla() + '.'),
          top.length ? h('p.sub', 'Mais frequente em: ' + top.map(function (id) { return nome(id) + ' (' + res.porLivro[id] + ')'; }).join(', ') + '.') : null,
          res.total ? h('button.bt.peq', { type: 'button', on: { click: function () { Telas.pesquisa.abrir(q); } } }, ico('busca'), 'Ver os versículos') : null));
      } catch (er) { saida.textContent = 'Não foi possível contar agora.'; }
    } } }, h('label.sr', { for: 'mural-palavra' }, 'Palavra'), campo, h('button.bt.pri', { type: 'submit' }, 'Contar'));
    area.appendChild(form); area.appendChild(saida);
  }

  Telas.mural = { render: renderMural };
})(window);
