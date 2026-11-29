// Leitura e escrita de planilhas .xlsx sem dependências (zip + XML do Office Open XML).
// Escreve: abas com cabeçalho destacado, primeira linha congelada, larguras e listas suspensas.
// Lê: o essencial que Excel, Google Sheets e LibreOffice gravam (shared strings, inline strings, números, booleanos).
import { deflateRawSync, inflateRawSync, crc32 } from 'node:zlib';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const desesc = (s) => s.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (_, e) => {
  if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
  return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e.toLowerCase()];
});
export const letraColuna = (i) => { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = (i - m - 1) / 26; } return s; };
const indiceColuna = (ref) => { let n = 0; for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };

// ------------------------------------------------------------------ zip
function zipar(arquivos) {
  const locais = [], centrais = [];
  let offset = 0;
  for (const { nome, dados } of arquivos) {
    const nomeBuf = Buffer.from(nome, 'utf8');
    const bruto = Buffer.isBuffer(dados) ? dados : Buffer.from(dados, 'utf8');
    const comp = deflateRawSync(bruto);
    const crc = crc32(bruto);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(0, 10); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(bruto.length, 22);
    lh.writeUInt16LE(nomeBuf.length, 26); lh.writeUInt16LE(0, 28);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(0, 12); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(bruto.length, 24);
    ch.writeUInt16LE(nomeBuf.length, 28); ch.writeUInt32LE(offset, 42);
    locais.push(lh, nomeBuf, comp);
    centrais.push(ch, nomeBuf);
    offset += 30 + nomeBuf.length + comp.length;
  }
  const central = Buffer.concat(centrais);
  const fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0); fim.writeUInt16LE(arquivos.length, 8); fim.writeUInt16LE(arquivos.length, 10);
  fim.writeUInt32LE(central.length, 12); fim.writeUInt32LE(offset, 16);
  return Buffer.concat([...locais, central, fim]);
}

function deszipar(buf) {
  let fim = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { fim = i; break; }
  if (fim < 0) throw new Error('Arquivo não é uma planilha .xlsx válida.');
  const total = buf.readUInt16LE(fim + 10);
  let p = buf.readUInt32LE(fim + 16);
  const arquivos = new Map();
  for (let n = 0; n < total; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('Planilha corrompida.');
    const metodo = buf.readUInt16LE(p + 10), tamComp = buf.readUInt32LE(p + 20);
    const lenNome = buf.readUInt16LE(p + 28), lenExtra = buf.readUInt16LE(p + 30), lenCom = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    const nome = buf.toString('utf8', p + 46, p + 46 + lenNome);
    const ini = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28);
    const dados = buf.subarray(ini, ini + tamComp);
    arquivos.set(nome, () => (metodo === 0 ? dados : inflateRawSync(dados)).toString('utf8'));
    p += 46 + lenNome + lenExtra + lenCom;
  }
  return arquivos;
}

// ------------------------------------------------------------------ escrita
/**
 * abas: [{ nome, colunas: [{ titulo, largura?, lista?: string[] }], linhas: any[][], texto?: boolean }]
 * Uma aba com `texto: true` é de instruções (sem cabeçalho destacado).
 */
export function escreverXlsx(abas) {
  const arquivos = [];
  const sheets = abas.map((a, i) => {
    const cab = a.texto ? [] : [a.colunas.map((c) => c.titulo)];
    const linhas = [...cab, ...a.linhas];
    const xmlLinhas = linhas.map((l, r) => `<row r="${r + 1}">${l.map((v, c) => celula(v, `${letraColuna(c)}${r + 1}`, !a.texto && r === 0 ? 1 : a.texto && c === 0 && v && r === 0 ? 2 : 0)).join('')}</row>`).join('');
    const cols = (a.colunas || []).map((c, j) => `<col min="${j + 1}" max="${j + 1}" width="${c.largura || 18}" customWidth="1"/>`).join('');
    const validacoes = (a.colunas || []).map((c, j) => c.lista ? `<dataValidation type="list" allowBlank="1" showErrorMessage="1" errorTitle="Valor inválido" error="Escolha um valor da lista." sqref="${letraColuna(j)}2:${letraColuna(j)}2000"><formula1>"${esc(c.lista.join(','))}"</formula1></dataValidation>` : '').filter(Boolean);
    const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<sheetViews><sheetView workbookViewId="0"${i === 0 ? ' tabSelected="1"' : ''}>${a.texto ? '' : '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>'}</sheetView></sheetViews>
${cols ? `<cols>${cols}</cols>` : ''}<sheetData>${xmlLinhas}</sheetData>${validacoes.length ? `<dataValidations count="${validacoes.length}">${validacoes.join('')}</dataValidations>` : ''}</worksheet>`;
    arquivos.push({ nome: `xl/worksheets/sheet${i + 1}.xml`, dados: xml });
    return `<sheet name="${esc(a.nome)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`;
  });
  arquivos.unshift(
    { nome: '[Content_Types].xml', dados: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${abas.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>` },
    { nome: '_rels/.rels', dados: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { nome: 'xl/workbook.xml', dados: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.join('')}</sheets></workbook>` },
    { nome: 'xl/_rels/workbook.xml.rels', dados: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${abas.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${abas.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { nome: 'xl/styles.xml', dados: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="14"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0F9F8F"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf xfId="0"/><xf xfId="0" fontId="1" fillId="2" applyFont="1" applyFill="1"/><xf xfId="0" fontId="2" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>` },
  );
  return zipar(arquivos);
}

function celula(v, ref, estilo) {
  const s = estilo ? ` s="${estilo}"` : '';
  if (v === null || v === undefined || v === '') return estilo ? `<c r="${ref}"${s}/>` : '';
  if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}"${s}><v>${v}</v></c>`;
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
}

// ------------------------------------------------------------------ leitura
/** Retorna { [nomeDaAba]: linhas[][] } com valores string, number ou boolean. */
export function lerXlsx(buf) {
  const z = deszipar(buf);
  const ler = (n) => { const f = z.get(n); return f ? f() : null; };
  const wb = ler('xl/workbook.xml');
  if (!wb) throw new Error('Arquivo não é uma planilha .xlsx válida.');
  const rels = Object.fromEntries([...(ler('xl/_rels/workbook.xml.rels') || '').matchAll(/<Relationship\b[^>]*>/g)].map(([t]) => [attr(t, 'Id'), attr(t, 'Target')]));
  const ss = [...(ler('xl/sharedStrings.xml') || '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map(([, si]) => textos(si));
  const out = {};
  for (const [tag] of wb.matchAll(/<sheet\b[^>]*>/g)) {
    const nome = desesc(attr(tag, 'name'));
    let alvo = rels[attr(tag, 'r:id')] || '';
    alvo = alvo.startsWith('/') ? alvo.slice(1) : 'xl/' + alvo.replace(/^\.\//, '');
    const xml = ler(alvo);
    if (!xml) continue;
    const linhas = [];
    for (const [, rAttrs, corpo] of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const r = Number(attr(rAttrs, 'r')) || linhas.length + 1;
      const linha = [];
      for (const [, cAttrs, cCorpo] of (corpo || '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = attr(cAttrs, 'r');
        const col = ref ? indiceColuna(ref) : linha.length;
        const t = attr(cAttrs, 't');
        const v = (cCorpo || '').match(/<v>([\s\S]*?)<\/v>/)?.[1];
        let valor = null;
        if (t === 's') valor = ss[Number(v)] ?? '';
        else if (t === 'inlineStr') valor = textos(cCorpo || '');
        else if (t === 'str' || t === 'e') valor = v !== undefined ? desesc(v) : '';
        else if (t === 'b') valor = v === '1';
        else if (v !== undefined) valor = Number(v);
        linha[col] = valor;
      }
      linhas[r - 1] = Array.from(linha, (x) => (x === undefined ? null : x));
    }
    out[nome] = Array.from(linhas, (l) => l || []);
  }
  return out;
}
const attr = (tag, nome) => tag.match(new RegExp(`\\s${nome.replace(':', '\\:')}="([^"]*)"`))?.[1] ?? null;
const textos = (xml) => desesc([...xml.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(''));
