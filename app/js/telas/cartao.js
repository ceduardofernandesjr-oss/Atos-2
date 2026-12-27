/* ATOS 2 — imagem do cartão "Versículo do dia", no mesmo visual do cartão da tela Início.
   O texto é o da tradução, sem alteração; palavras acrescentadas pelos tradutores saem em itálico. */
(function (root) {
  'use strict';
  var h = UI.h, ico = UI.icone;

  var COR = { fundo: '#14284B', brilho: 'rgba(233,214,170,', rotulo: '#E2C894', data: '#CBBF9F', texto: '#F4EEE2', ref: '#E9D7AE' };
  var FORMATOS = [
    { id: 'cartao', nome: 'Cartão', w: 1080, h: 0 },          // altura acompanha o texto, como na tela
    { id: 'feed', nome: 'Feed 4:5', w: 1080, h: 1350 },
    { id: 'stories', nome: 'Stories', w: 1080, h: 1920 },
    { id: 'quadrado', nome: 'Quadrado', w: 1080, h: 1080 }
  ];
  var M = 96;                                                    // margem lateral (o cartão da tela usa 20 px em 390)

  // texto com {itálico} → lista de palavras [{t, it}]
  function palavras(versos) {
    var out = [];
    versos.forEach(function (v) {
      String(v.t || '').split(/(\{[^}]*\})/).forEach(function (parte) {
        var it = /^\{.*\}$/.test(parte), txt = it ? parte.slice(1, -1) : parte;
        txt.split(/\s+/).filter(Boolean).forEach(function (w) { out.push({ t: w, it: it }); });
      });
    });
    return out;
  }
  function fonteVerso(tam, it) { return (it ? 'italic ' : '') + '400 ' + tam + 'px "Literata", Georgia, serif'; }
  function quebrar(ctx, ws, tam, largura) {
    var linhas = [], linha = [], x = 0, esp;
    ctx.font = fonteVerso(tam, false); esp = ctx.measureText(' ').width;
    ws.forEach(function (w) {
      ctx.font = fonteVerso(tam, w.it); var lw = ctx.measureText(w.t).width;
      if (linha.length && x + esp + lw > largura) { linhas.push(linha); linha = []; x = 0; }
      if (linha.length) x += esp;
      linha.push({ t: w.t, it: w.it, x: x }); x += lw;
    });
    if (linha.length) linhas.push(linha);
    return linhas;
  }

  async function fontesProntas() {
    if (!document.fonts) return;
    await Promise.race([Promise.all(['400 40px "Literata"', 'italic 400 40px "Literata"', '600 40px "Cormorant Garamond"', '700 40px "Manrope"', '500 40px "Manrope"']
      .map(function (f) { return document.fonts.load(f); })), new Promise(function (r) { setTimeout(r, 2500); })]);
  }
  // ---------------------------------------------------------------- marca d'água (logo + nome do app)
  // Sem faixa nem sombra: só a marca e o nome, na cor que combina com o fundo (claro sobre fundo escuro, azul-marinho sobre fundo claro).
  var CLARO = '#FFFFFF', ESCURO = '#14284B', CREME = '#F1E4C3', marcas = {};
  function marcaImg(cor) {
    if (!marcas[cor]) marcas[cor] = new Promise(function (res) {
      var i = new Image(); i.onload = function () { res(i); }; i.onerror = function () { res(null); };
      i.src = URL.createObjectURL(new Blob([UI.marcaSvg(cor, 240)], { type: 'image/svg+xml' }));
    });
    return marcas[cor];
  }
  function rodapeMarca(ctx, W, H, marca, cor) {
    var u = W / 1080;
    ctx.save();
    ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left'; ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.globalAlpha = 1;
    ctx.font = '700 ' + Math.round(34 * u) + 'px "Manrope", sans-serif';    // algarismos alinhados (o "2" não fica pequeno)
    try { ctx.letterSpacing = Math.round(7 * u) + 'px'; } catch (e) {}
    var nome = 'ATOS 2', tw = ctx.measureText(nome).width, lg = marca ? 76 * u : 0, gap = marca ? 14 * u : 0;
    var x = (W - (lg + gap + tw)) / 2, yc = H - 54 * u;
    if (marca) ctx.drawImage(marca, x, yc - 52 * u, lg, lg);
    ctx.fillStyle = cor;
    ctx.fillText(nome, x + lg + gap, yc);
    ctx.restore();
  }
  function lum(r, g, b) {
    function f(c) { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  }
  // Escolhe branco ou azul-marinho conforme o fundo que há sob o rodapé (esc = pixels do canvas por unidade lógica).
  function corAutomatica(ctx, W, H, esc) {
    try {
      var u = W / 1080, t = document.createElement('canvas'); t.width = 24; t.height = 6;
      var tc = t.getContext('2d');
      tc.drawImage(ctx.canvas, (W / 2 - 300 * u) * esc, (H - 150 * u) * esc, 600 * u * esc, 120 * u * esc, 0, 0, 24, 6);
      var d = tc.getImageData(0, 0, 24, 6).data, soma = 0, n = 0;
      for (var i = 0; i < d.length; i += 4) { soma += lum(d[i], d[i + 1], d[i + 2]); n++; }
      var L = soma / n, contrasteClaro = 1.05 / (L + 0.05), contrasteEscuro = (L + 0.05) / (lum(20, 40, 75) + 0.05);
      return contrasteClaro >= contrasteEscuro ? CLARO : ESCURO;
    } catch (e) { return CLARO; }
  }
  async function rodapeAuto(ctx, W, H, esc) {
    var cor = corAutomatica(ctx, W, H, esc || 1);
    rodapeMarca(ctx, W, H, await marcaImg(cor), cor);
  }

  // ---------------------------------------------------------------- texto → imagem (todo "Compartilhar" do app)
  function limparTexto(t) { return String(t || '').replace(/[{}]/g, '').replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').trim(); }
  function fonteTexto(tam) { return '400 ' + tam + 'px "Literata", Georgia, serif'; }
  // Quebra o texto em linhas {t, ref, vazia}; "— Autor" (linha de referência) sai em dourado.
  function linhasDoTexto(ctx, texto, tam, largura) {
    var out = [];
    limparTexto(texto).split('\n').forEach(function (par) {
      par = par.trim();
      if (!par) { if (out.length && !out[out.length - 1].vazia) out.push({ vazia: true }); return; }
      var ref = /^[—–-]\s/.test(par);
      ctx.font = ref ? '600 ' + Math.round(tam * 0.92) + 'px "Cormorant Garamond", Georgia, serif' : fonteTexto(tam);
      var atual = '';
      par.split(/\s+/).forEach(function (w) {
        var teste = atual ? atual + ' ' + w : w;
        if (atual && ctx.measureText(teste).width > largura) { out.push({ t: atual, ref: ref }); atual = w; } else atual = teste;
      });
      if (atual) out.push({ t: atual, ref: ref });
    });
    while (out.length && out[out.length - 1].vazia) out.pop();
    return out;
  }
  // Devolve as páginas (canvas 1080×1350) do texto, cada uma com o rodapé. Textos longos viram várias imagens.
  async function paginasDoTexto(texto, titulo) {
    await fontesProntas();
    var marca = await marcaImg(CREME), W = 1080, H = 1350, larg = W - 2 * M, topo = 236, base = H - 210;
    var rotulo = String(titulo || '').replace(/^Compartilhar\s*/i, '').trim().toUpperCase();
    var medidor = document.createElement('canvas').getContext('2d');
    var tam = 46, linhas, passo, area = base - topo, paginas;
    function dividir() {
      linhas = linhasDoTexto(medidor, texto, tam, larg); passo = tam * 1.5; paginas = [[]];
      var y = 0;
      linhas.forEach(function (l) {
        var alt = l.vazia ? passo * 0.6 : passo;
        if (y + alt > area && paginas[paginas.length - 1].length) { paginas.push([]); y = 0; if (l.vazia) return; }
        paginas[paginas.length - 1].push(l); y += alt;
      });
    }
    for (tam = 46; tam >= 36; tam -= 2) { dividir(); if (paginas.length === 1) break; }
    if (paginas.length > 1) { tam = 38; dividir(); }
    return paginas.map(function (pg, n) {
      var c = document.createElement('canvas'); c.width = W; c.height = H;
      var ctx = c.getContext('2d');
      ctx.fillStyle = COR.fundo; ctx.fillRect(0, 0, W, H);
      var g = ctx.createRadialGradient(W - 120, 120, 0, W - 120, 120, 640);
      g.addColorStop(0, COR.brilho + '0.24)'); g.addColorStop(0.45, COR.brilho + '0.08)'); g.addColorStop(1, COR.brilho + '0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
      if (rotulo) {
        ctx.font = '700 32px "Manrope", sans-serif'; ctx.fillStyle = COR.rotulo;
        try { ctx.letterSpacing = '5px'; } catch (e) {}
        ctx.fillText(rotulo.length > 34 ? rotulo.slice(0, 33) + '…' : rotulo, M, 150);
        try { ctx.letterSpacing = '0px'; } catch (e) {}
      }
      if (paginas.length > 1) { ctx.font = '500 32px "Manrope", sans-serif'; ctx.fillStyle = COR.data; ctx.textAlign = 'right'; ctx.fillText((n + 1) + '/' + paginas.length, W - M, 150); ctx.textAlign = 'left'; }
      var y = topo;
      pg.forEach(function (l) {
        if (l.vazia) { y += passo * 0.6; return; }
        ctx.font = l.ref ? '600 ' + Math.round(tam * 0.92) + 'px "Cormorant Garamond", Georgia, serif' : fonteTexto(tam);
        ctx.fillStyle = l.ref ? COR.ref : COR.texto;
        ctx.fillText(l.t, M, y + tam); y += passo;
      });
      rodapeMarca(ctx, W, H, marca, CREME);
      return c;
    });
  }
  async function imagensDoTexto(texto, titulo) {
    var cs = await paginasDoTexto(texto, titulo);
    return Promise.all(cs.map(function (c) { return new Promise(function (r) { c.toBlob(r, 'image/png'); }); }));
  }

  // dados: { versos:[{t}], ref:'Romanos 5:8', sigla:'ONBV', data:'3 de novembro' }
  async function desenhar(canvas, dados, formatoId, larguraPx) {
    var F = FORMATOS.filter(function (f) { return f.id === formatoId; })[0] || FORMATOS[0];
    await fontesProntas();
    var marca = await marcaImg(CREME);
    var W = F.w, larg = W - 2 * M, ws = palavras(dados.versos);
    var medidor = document.createElement('canvas').getContext('2d');
    var topoTxt = 236, rodape = 150;                              // cabeçalho e marca
    // tamanho do versículo: no cartão segue a proporção da tela; nos formatos fixos, o maior que couber
    var tam = 58, linhas, altTexto;
    function medir(t) { linhas = quebrar(medidor, ws, t, larg); altTexto = linhas.length * t * 1.5; }
    var H = F.h;
    if (!H) { tam = ws.length > 70 ? 50 : 58; medir(tam); H = topoTxt + altTexto + 40 + 60 + rodape; }
    else {
      var area = H - topoTxt - rodape - 120;
      for (tam = 78; tam > 34; tam -= 2) { medir(tam); if (altTexto <= area) break; }
    }
    var esc = (larguraPx || W) / W;
    canvas.width = Math.round(W * esc); canvas.height = Math.round(H * esc);
    var ctx = canvas.getContext('2d'); ctx.setTransform(esc, 0, 0, esc, 0, 0);

    // fundo como o cartão: azul com brilho dourado no canto superior direito
    ctx.fillStyle = COR.fundo; ctx.fillRect(0, 0, W, H);
    var g = ctx.createRadialGradient(W - 120, 120, 0, W - 120, 120, 640);
    g.addColorStop(0, COR.brilho + '0.24)'); g.addColorStop(0.45, COR.brilho + '0.08)'); g.addColorStop(1, COR.brilho + '0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

    // cabeçalho
    ctx.textBaseline = 'alphabetic';
    ctx.font = '700 34px "Manrope", sans-serif'; ctx.fillStyle = COR.rotulo; ctx.textAlign = 'left';
    try { ctx.letterSpacing = '5px'; } catch (e) {}
    ctx.fillText('VERSÍCULO DO DIA', M, 150);
    try { ctx.letterSpacing = '0px'; } catch (e) {}
    ctx.font = '500 34px "Manrope", sans-serif'; ctx.fillStyle = COR.data; ctx.textAlign = 'right';
    ctx.fillText(dados.data || '', W - M, 150);

    // versículo
    var y0 = F.h ? topoTxt + Math.max(0, (H - topoTxt - rodape - (altTexto + 40 + 60)) / 2) : topoTxt;
    ctx.fillStyle = COR.texto; ctx.textAlign = 'left';
    linhas.forEach(function (l, i) {
      var y = y0 + tam * (1.05 + i * 1.5);
      l.forEach(function (w) { ctx.font = fonteVerso(tam, w.it); ctx.fillText(w.t, M + w.x, y); });
    });
    // referência · tradução
    var yRef = y0 + altTexto + 70;
    ctx.font = '600 46px "Cormorant Garamond", Georgia, serif'; ctx.fillStyle = COR.ref;
    try { ctx.letterSpacing = '2px'; } catch (e) {}
    ctx.fillText(dados.ref + ' · ' + dados.sigla, M, yRef);
    try { ctx.letterSpacing = '0px'; } catch (e) {}

    // rodapé fixo: logo + ATOS 2
    rodapeMarca(ctx, W, H, marca, CREME);
    return { w: W, h: H };
  }

  function nomeArquivo(dados, fmt) {
    return ('atos2-versiculo-do-dia-' + dados.ref + '-' + fmt).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/gi, '-').toLowerCase() + '.png';
  }
  async function gerar(dados, fmt) {
    var c = document.createElement('canvas'); await desenhar(c, dados, fmt);
    return new Promise(function (r) { c.toBlob(r, 'image/png'); });
  }

  // Folha de compartilhamento: prévia, formato, compartilhar a imagem ou baixar. Só sai imagem, com o rodapé do ATOS 2.
  function abrir(dados, textoCitacao) {
    var fmt = 'cartao';
    UI.folha('Compartilhar versículo do dia', function (api) {
      var cv = h('canvas', { style: { width: '100%', maxWidth: '360px', borderRadius: '14px', justifySelf: 'center', boxShadow: 'var(--sombra)' } });
      function previa() { desenhar(cv, dados, fmt, 720); }
      var chips = h('div.chips', { style: { justifyContent: 'center' } }, FORMATOS.map(function (f) {
        return h('button.chip', { 'aria-pressed': String(f.id === fmt), on: { click: function () { fmt = f.id; chips.querySelectorAll('.chip').forEach(function (b) { b.setAttribute('aria-pressed', String(b === this)); }, this); previa(); } } }, f.nome);
      }));
      previa();
      return h('div.form', cv, chips,
        h('div.linha-bts', { style: { justifyContent: 'center' } },
          h('button.bt.pri', { on: { click: async function () { var b = await gerar(dados, fmt); Telas.criar.compartilharImagem(b, nomeArquivo(dados, fmt), textoCitacao); } } }, ico('compartilhar'), 'Compartilhar imagem'),
          h('button.bt', { on: { click: async function () { var b = await gerar(dados, fmt); Telas.criar.salvarImagem(b, nomeArquivo(dados, fmt), dados.ref); } } }, ico('baixar'), 'Baixar')));
    });
  }

  root.A2Cartao = { FORMATOS: FORMATOS, desenhar: desenhar, abrir: abrir, marcaImg: marcaImg, fontesProntas: fontesProntas, rodape: rodapeMarca, rodapeAuto: rodapeAuto, imagensDoTexto: imagensDoTexto, paginasDoTexto: paginasDoTexto };
})(window);
