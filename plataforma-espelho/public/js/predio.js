// Visualizador do prédio por SEQUÊNCIA DE IMAGENS + MÁSCARAS (Peça 12 — prova de conceito).
//
// Técnica (Etapa 4 da documentação): para cada ângulo existe uma imagem "bonita" e uma máscara em que cada
// unidade tem uma cor lisa e única. O clique lê a cor da máscara para saber a unidade; o status é aplicado
// pintando só os pixels daquela cor.
//
// Duas fontes de quadros com a mesma interface:
//  - FonteProcedural: gera um prédio de teste no próprio navegador (não depende de renders do cliente).
//  - FonteImagens: carrega renders reais `seq/{periodo}/{angulo}.webp` + `seq/mask/{angulo}.png` (caderno da Etapa 4).
//
// Codificação da cor da máscara (caderno da Etapa 4): R = andar, G = coluna, B = 255 (torre 1). Só pixels com
// B exatamente 255 contam: as bordas que o antialiasing mistura com o fundo preto ficam com B < 255 e são ignoradas.

const LARG = 960, ALT = 640;
export const chaveDe = (andar, coluna) => andar * 256 + coluna;

function decodificarMascara(rgba) {
  const n = rgba.length / 4;
  const chaves = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2];
    if (b === 255 && r && g) chaves[i] = chaveDe(r, g);
  }
  return chaves;
}

function agrupar(chaves) {
  const listas = new Map();
  for (let i = 0; i < chaves.length; i++) { const k = chaves[i]; if (k) (listas.get(k) || listas.set(k, []).get(k)).push(i); }
  const grupos = new Map();
  for (const [k, l] of listas) {
    let sx = 0, sy = 0, minY = ALT;
    for (const i of l) { const y = (i / LARG) | 0; sx += i % LARG; sy += y; if (y < minY) minY = y; }
    grupos.set(k, { pixels: Uint32Array.from(l), cx: sx / l.length, cy: sy / l.length, topo: minY });
  }
  return grupos;
}

export class FonteProcedural {
  constructor({ andares, colunas, passo = 10 }) {
    // Metade das colunas fica na fachada da frente, o resto nos fundos.
    const frente = Math.ceil(colunas / 2);
    Object.assign(this, { andares, colunas, passo, total: 360 / passo, cache: new Map(), frente,
      colsFrente: Array.from({ length: frente }, (_, i) => i + 1), colsFundos: Array.from({ length: colunas - frente }, (_, i) => frente + i + 1) });
  }
  async quadro(i, periodo) {
    const k = `${periodo}:${i}`;
    if (!this.cache.has(k)) this.cache.set(k, this.gerar(i, periodo));
    return this.cache.get(k);
  }
  gerar(i, periodo) {
    const noite = periodo === 'noite';
    const th = (i * this.passo * Math.PI) / 180;
    const cos = Math.cos(th), sin = Math.sin(th);
    const W = Math.max(3.4, 1.6 * Math.max(this.colsFrente.length, this.colsFundos.length)), D = 2.3, terreo = 0.75, fh = 0.52, H = terreo + this.andares * fh;
    const s = Math.min(LARG / (W + 3.8), (ALT - 90) / (H + 1.4)), k = 0.28, cx = LARG / 2, base = ALT - 70;
    const P = (x, y, z) => [cx + (x * cos + z * sin) * s, base - y * s + (-x * sin + z * cos) * s * k];
    const foto = new OffscreenCanvas(LARG, ALT), fc = foto.getContext('2d');
    const masc = new OffscreenCanvas(LARG, ALT), mc = masc.getContext('2d', { willReadFrequently: true });

    // céu e chão
    const ceu = fc.createLinearGradient(0, 0, 0, ALT);
    if (noite) { ceu.addColorStop(0, '#060b1a'); ceu.addColorStop(0.7, '#16213e'); ceu.addColorStop(1, '#1e293b'); }
    else { ceu.addColorStop(0, '#8ec5ff'); ceu.addColorStop(0.7, '#dcefff'); ceu.addColorStop(1, '#eef4f0'); }
    fc.fillStyle = ceu; fc.fillRect(0, 0, LARG, ALT);
    if (noite) { fc.fillStyle = '#fff'; for (let n = 0; n < 60; n++) fc.fillRect((n * 137) % LARG, (n * 59) % 260, 1.5, 1.5); }
    fc.fillStyle = noite ? '#1b2a22' : '#9fc59a';
    poly(fc, [P(-6, 0, -5), P(6, 0, -5), P(6, 0, 5), P(-6, 0, 5)]);
    fc.fillStyle = noite ? '#2b2f36' : '#8a8f98'; // rua em frente
    poly(fc, [P(-6, 0, 2.6), P(6, 0, 2.6), P(6, 0, 3.8), P(-6, 0, 3.8)]);
    fc.fillStyle = 'rgba(0,0,0,.25)';
    poly(fc, [P(-W / 2 - .3, 0, -D / 2 - .3), P(W / 2 + .3, 0, -D / 2 - .3), P(W / 2 + .3, 0, D / 2 + .3), P(-W / 2 - .3, 0, D / 2 + .3)]);

    // faces: frente (z+) com a primeira metade das colunas, fundos (z−) com o resto; laterais decorativas
    const faces = [
      { n: [0, 1], o: [-W / 2, D / 2], u: [1, 0], w: W, cols: this.colsFrente },
      { n: [1, 0], o: [W / 2, D / 2], u: [0, -1], w: D, cols: [] },
      { n: [0, -1], o: [W / 2, -D / 2], u: [-1, 0], w: W, cols: this.colsFundos },
      { n: [-1, 0], o: [-W / 2, -D / 2], u: [0, 1], w: D, cols: [] },
    ];
    const sol = noite ? [0.2, 0.4] : [0.55, 0.8];
    const visiveis = faces.filter((f) => -f.n[0] * sin + f.n[1] * cos > 0.001);
    for (const f of visiveis) {
      const pt = (u, y, recuo = 0) => P(f.o[0] + f.u[0] * u - f.n[0] * recuo, y, f.o[1] + f.u[1] * u - f.n[1] * recuo);
      const luz = 0.55 + 0.45 * Math.max(0, f.n[0] * sol[0] + f.n[1] * sol[1]);
      fc.fillStyle = noite ? shade('#3a4256', luz) : shade('#e9e4da', luz);
      poly(fc, [pt(0, 0), pt(f.w, 0), pt(f.w, H), pt(0, H)]);
      // térreo / pilotis
      fc.fillStyle = noite ? '#141a26' : shade('#6b7280', luz);
      poly(fc, [pt(0.1, 0), pt(f.w - 0.1, 0), pt(f.w - 0.1, terreo - 0.08), pt(0.1, terreo - 0.08)]);
      // platibanda
      fc.fillStyle = noite ? '#2a3142' : shade('#cfc8ba', luz);
      poly(fc, [pt(-0.05, H), pt(f.w + 0.05, H), pt(f.w + 0.05, H + 0.25), pt(-0.05, H + 0.25)]);

      for (let andar = 1; andar <= this.andares; andar++) {
        const v0 = terreo + (andar - 1) * fh;
        if (!f.cols.length) { // janelas laterais (sem unidade)
          fc.fillStyle = noite ? (andar % 3 ? '#1d2433' : '#f5c96b') : shade('#7aa3c2', luz);
          poly(fc, [pt(f.w * 0.35, v0 + 0.14), pt(f.w * 0.65, v0 + 0.14), pt(f.w * 0.65, v0 + fh - 0.14), pt(f.w * 0.35, v0 + fh - 0.14)]);
          continue;
        }
        f.cols.forEach((col, b) => {
          const bw = f.w / f.cols.length, u0 = b * bw + 0.1, u1 = (b + 1) * bw - 0.1;
          // máscara: toda a área visível da unidade (vidro + varanda + guarda-corpo)
          mc.fillStyle = `rgb(${andar},${col},255)`;
          poly(mc, [pt(u0, v0 + 0.03), pt(u1, v0 + 0.03), pt(u1, v0 + fh - 0.03), pt(u0, v0 + fh - 0.03)]);
          // vidro
          const aceso = noite && ((andar * 7 + col * 3) % 5 < 3);
          const g = fc.createLinearGradient(...pt(u0, v0 + fh), ...pt(u1, v0));
          if (noite) { g.addColorStop(0, aceso ? '#ffd88a' : '#1a2234'); g.addColorStop(1, aceso ? '#f2a94a' : '#2a3550'); }
          else { g.addColorStop(0, shade('#4b7fa8', luz)); g.addColorStop(0.5, shade('#a7cbe6', luz)); g.addColorStop(1, shade('#5a8db5', luz)); }
          fc.fillStyle = g;
          poly(fc, [pt(u0 + 0.06, v0 + 0.1), pt(u1 - 0.06, v0 + 0.1), pt(u1 - 0.06, v0 + fh - 0.08), pt(u0 + 0.06, v0 + fh - 0.08)]);
          // varanda (laje + guarda-corpo de vidro)
          fc.fillStyle = noite ? '#4a5368' : shade('#f7f4ee', luz);
          poly(fc, [pt(u0 - 0.04, v0 + 0.02), pt(u1 + 0.04, v0 + 0.02), pt(u1 + 0.04, v0 + 0.08), pt(u0 - 0.04, v0 + 0.08)]);
          fc.fillStyle = noite ? 'rgba(160,180,220,.18)' : 'rgba(255,255,255,.28)';
          poly(fc, [pt(u0, v0 + 0.08), pt(u1, v0 + 0.08), pt(u1, v0 + 0.24), pt(u0, v0 + 0.24)]);
        });
      }
    }
    // árvores em primeiro plano (não tapam unidades na máscara — regra do caderno)
    for (const [tx, tz] of [[-(W / 2 + 0.9), 2.2], [W / 2 + 1, 2.1], [-(W / 2 + 1.2), -1.8], [W / 2 + 1.2, -1.5]]) {
      const [x, y] = P(tx, 0, tz);
      const rz = -tx * sin + tz * cos;
      if (rz < 0) continue;
      fc.fillStyle = noite ? '#0f2418' : '#3f7d4f';
      fc.beginPath(); fc.arc(x, y - s * 0.55, s * 0.32, 0, Math.PI * 2); fc.fill();
      fc.fillStyle = noite ? '#1d140c' : '#6b4f2f'; fc.fillRect(x - 2, y - s * 0.3, 4, s * 0.3);
    }
    const chaves = decodificarMascara(mc.getImageData(0, 0, LARG, ALT).data);
    return { foto, chaves, grupos: agrupar(chaves) };
  }
}

export class FonteImagens {
  /** base: pasta com {periodo}/{angulo 3 dígitos}.webp e mask/{angulo}.png */
  constructor({ base, passo = 10, frente = 2 }) { Object.assign(this, { base, passo, frente, total: 360 / passo, cache: new Map() }); }
  async quadro(i, periodo) {
    const k = `${periodo}:${i}`;
    if (!this.cache.has(k)) this.cache.set(k, (async () => {
      const ang = String(i * this.passo).padStart(3, '0');
      const [foto, m] = await Promise.all([carregar(`${this.base}/${periodo}/${ang}.webp`), carregar(`${this.base}/mask/${ang}.png`)]);
      const c = new OffscreenCanvas(LARG, ALT).getContext('2d', { willReadFrequently: true });
      c.imageSmoothingEnabled = false; c.drawImage(m, 0, 0, LARG, ALT);
      const chaves = decodificarMascara(c.getImageData(0, 0, LARG, ALT).data);
      return { foto, chaves, grupos: agrupar(chaves) };
    })());
    return this.cache.get(k);
  }
}
const carregar = (src) => new Promise((ok, erro) => { const im = new Image(); im.onload = () => ok(im); im.onerror = erro; im.src = src; });

function poly(ctx, pts) { ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.fill(); }
function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const c = (v) => Math.max(0, Math.min(255, Math.round(v * f)));
  return `rgb(${c(n >> 16)},${c((n >> 8) & 255)},${c(n & 255)})`;
}

export const CORES_STATUS = { disponivel: [34, 197, 94], reservado: [245, 179, 1], vendido: [239, 68, 68], bloqueado: [148, 163, 184] };

export class Predio {
  constructor(el, { fonte, aoSelecionar }) {
    this.el = el; this.fonte = fonte; this.aoSelecionar = aoSelecionar;
    this.i = 0; this.periodo = 'dia'; this.modo = 'vendas'; this.subfiltro = null; this.cores = true; this.zoom = 1;
    this.unidades = new Map(); this.filtro = () => true; this.sel = null; this.giro = false;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'predio-canvas';
    this.canvas.setAttribute('role', 'img');
    this.canvas.setAttribute('aria-label', 'Prédio: arraste para girar, clique numa janela para abrir a unidade');
    this.canvas.tabIndex = 0;
    el.append(this.canvas);
    this.overlay = new OffscreenCanvas(LARG, ALT);
    this.ro = new ResizeObserver(() => this.desenhar());
    this.ro.observe(el);
    this.ligarEventos();
  }
  destruir() { this.ro.disconnect(); this.parar(); }
  /** Troca a sequência de imagens (ex.: outra torre), mantendo o ângulo quando possível. */
  setFonte(fonte) { if (fonte === this.fonte) return; this.fonte = fonte; this.i = this.i % fonte.total; this.desenhar(); }
  setUnidades(lista) { this.unidades = new Map(lista.map((u) => [chaveDe(u.andar, u.coluna), u])); this.desenhar(); }
  setFiltro(fn) { this.filtro = fn; this.desenhar(); }
  setSelecionada(id) { this.sel = id; this.desenhar(); }
  setModo(m, sub = null) { this.modo = m; this.subfiltro = sub; this.desenhar(); }
  alternarPeriodo() { this.periodo = this.periodo === 'dia' ? 'noite' : 'dia'; this.desenhar(); }
  alternarCores() { this.cores = !this.cores; this.desenhar(); }
  irPara(angulo) { this.i = Math.round(angulo / this.fonte.passo) % this.fonte.total; this.desenhar(); }
  setZoom(z) { this.zoom = Math.max(0.8, Math.min(2.2, z)); this.desenhar(); }
  alternarGiro() { this.giro ? this.parar() : this.girar(); return this.giro; }
  girar() { this.giro = true; const t = () => { if (!this.giro) return; this.i = (this.i + 1) % this.fonte.total; this.desenhar(); this.timer = setTimeout(t, 110); }; t(); }
  parar() { this.giro = false; clearTimeout(this.timer); }

  /** Centraliza o ângulo em que a unidade aparece (frente ou fundos). */
  mostrarUnidade(u) { if (!u) return; const alvo = u.coluna <= (this.fonte.frente ?? 2) ? 0 : 180; const atual = this.i * this.fonte.passo; if (Math.abs(((atual - alvo + 540) % 360) - 180) > 60) this.irPara(alvo); }

  geometria() {
    const r = this.el.getBoundingClientRect(), dpr = devicePixelRatio || 1;
    const esc = Math.min(r.width / LARG, r.height / ALT) * this.zoom;
    return { r, dpr, esc, ox: (r.width - LARG * esc) / 2, oy: (r.height - ALT * esc) / 2 };
  }

  async desenhar() {
    const q = await this.fonte.quadro(this.i, this.periodo);
    const { r, dpr, esc, ox, oy } = this.geometria();
    if (!r.width) return;
    const cv = this.canvas;
    if (cv.width !== Math.round(r.width * dpr)) { cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr); }
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, r.width, r.height);
    ctx.drawImage(q.foto, ox, oy, LARG * esc, ALT * esc);

    // camada de status: pinta só os pixels de cada unidade
    const oc = this.overlay.getContext('2d');
    const img = oc.createImageData(LARG, ALT), d = img.data;
    for (const [k, g] of q.grupos) {
      const u = this.unidades.get(k);
      if (!u) continue;
      let cor = null, a = 0;
      const passa = this.filtro(u);
      if (!passa) { cor = [10, 14, 24]; a = 170; }
      else if (this.modo === 'vendas' && this.cores) { cor = CORES_STATUS[u.status]; a = 150; }
      else if (this.modo === 'condominio') {
        if (u.habitada) { cor = [255, 214, 128]; a = this.periodo === 'noite' ? 120 : 70; }
        else { cor = [10, 14, 24]; a = 110; }
        if (this.subfiltro === 'encomendas' && u.encomendas) { cor = [96, 165, 250]; a = 170; }
        if (this.subfiltro === 'chamados' && u.chamados) { cor = [249, 115, 22]; a = 170; }
        if (this.subfiltro === 'financeiro' && u.atraso) { cor = [239, 68, 68]; a = 170; }
      }
      if (u.id === this.sel) { cor = cor || [255, 255, 255]; a = Math.max(a, 120); }
      if (!cor) continue;
      for (const p of g.pixels) { const j = p * 4; d[j] = cor[0]; d[j + 1] = cor[1]; d[j + 2] = cor[2]; d[j + 3] = a; }
    }
    oc.putImageData(img, 0, 0);
    ctx.drawImage(this.overlay, ox, oy, LARG * esc, ALT * esc);

    // rótulos e selos
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    for (const [k, g] of q.grupos) {
      const u = this.unidades.get(k);
      if (!u || g.pixels.length < 40) continue;
      const x = ox + g.cx * esc, y = oy + g.cy * esc;
      if (this.modo === 'condominio' && u.habitada) {
        const selos = [u.encomendas && `📦${u.encomendas}`, u.chamados && `🔧${u.chamados}`, u.atraso && '💸'].filter(Boolean).join(' ');
        if (selos) pilula(ctx, x, oy + g.topo * esc - 4, selos, 'rgba(15,23,42,.85)', '#fff');
      }
      if (u.id === this.sel) pilula(ctx, x, y - 2, `Apto ${u.numero}`, '#fff', '#0f172a');
    }
  }

  ligarEventos() {
    let ini = null, i0 = 0, moveu = false;
    const cv = this.canvas;
    cv.addEventListener('pointerdown', (e) => { ini = e.clientX; i0 = this.i; moveu = false; cv.setPointerCapture(e.pointerId); this.parar(); });
    cv.addEventListener('pointermove', async (e) => {
      if (ini !== null) {
        const dx = e.clientX - ini;
        if (Math.abs(dx) > 4) moveu = true;
        const novo = ((i0 - Math.round(dx / 14)) % this.fonte.total + this.fonte.total) % this.fonte.total;
        if (novo !== this.i) { this.i = novo; this.desenhar(); }
        return;
      }
      const u = await this.acertar(e);
      cv.style.cursor = u ? 'pointer' : 'grab';
      cv.title = u ? `Apto ${u.numero}` : '';
    });
    cv.addEventListener('pointerup', async (e) => {
      const foiClique = ini !== null && !moveu;
      ini = null;
      if (foiClique) { const u = await this.acertar(e); if (u) this.aoSelecionar?.(u); }
    });
    cv.addEventListener('wheel', (e) => { e.preventDefault(); this.setZoom(this.zoom * (e.deltaY < 0 ? 1.08 : 0.93)); }, { passive: false });
    cv.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') { this.i = (this.i + this.fonte.total - 1) % this.fonte.total; this.desenhar(); }
      if (e.key === 'ArrowRight') { this.i = (this.i + 1) % this.fonte.total; this.desenhar(); }
    });
  }

  async acertar(e) {
    const q = await this.fonte.quadro(this.i, this.periodo);
    const { r, esc, ox, oy } = this.geometria();
    const x = Math.floor((e.clientX - r.left - ox) / esc), y = Math.floor((e.clientY - r.top - oy) / esc);
    if (x < 0 || y < 0 || x >= LARG || y >= ALT) return null;
    return this.unidades.get(q.chaves[y * LARG + x]) || null;
  }

  salvarImagem(nome) {
    const a = document.createElement('a');
    a.href = this.canvas.toDataURL('image/png'); a.download = nome; a.click();
  }
}

function pilula(ctx, x, y, texto, fundo, cor) {
  const w = ctx.measureText(texto).width + 14;
  ctx.fillStyle = fundo;
  ctx.beginPath(); ctx.roundRect(x - w / 2, y - 18, w, 20, 10); ctx.fill();
  ctx.fillStyle = cor; ctx.fillText(texto, x, y - 4);
}
