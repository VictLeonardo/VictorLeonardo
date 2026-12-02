// Dados de demonstração (fictícios). Datas relativas ao momento do seed, como na referência.
import { hashSenha } from './auth.js';
import { precoUnidade, codigoRetirada, addHoras, protocoloChamado, round2 } from './rules.js';
import { criarTorre } from './torres.js';

const H = 3600000, D = 24 * H;

export function seed(db, agora = new Date().toISOString()) {
  const t0 = new Date(agora).getTime();
  const at = (ms) => new Date(t0 + ms).toISOString();
  let semente = 42;
  const rnd = () => ((semente = (semente * 1103515245 + 12345) % 2147483648) / 2147483648);
  const pick = (a) => a[Math.floor(rnd() * a.length)];

  db.tx(() => {
    const empresa = db.run(`INSERT INTO empresa (nome) VALUES (?)`, 'Incorporadora Demonstração').lastInsertRowid;
    const senha = hashSenha('demo123');
    const user = (nome, email, papel, cor = null) =>
      db.run(`INSERT INTO usuario (empresa_id,nome,email,senha_hash,papel,cor) VALUES (?,?,?,?,?,?)`, empresa, nome, email, senha, papel, cor).lastInsertRowid;

    user('Administrador', 'admin@demo.local', 'admin');
    const gestor = user('Gestor Comercial', 'gestor@demo.local', 'gestor');
    const corretores = [
      ['Lívia Ramos', '#7c5cff'], ['Otávio Nunes', '#22b8cf'], ['Renata Alves', '#f59f00'],
      ['Tiago Barros', '#e64980'], ['Sofia Mendes', '#40c057'],
    ].map(([n, c], i) => user(n, i === 0 ? 'corretor@demo.local' : `corretor${i + 1}@demo.local`, 'corretor', c));
    user('Síndica Profissional', 'sindico@demo.local', 'sindico');
    const porteiro = user('Porteiro do Turno', 'porteiro@demo.local', 'porteiro');

    const emp = db.run(
      `INSERT INTO empreendimento (empresa_id,nome,bairro,situacao,entrega,andares,unidades_por_andar,sindico) VALUES (?,?,?,?,?,?,?,?)`,
      empresa, 'Residencial Mirante', 'Orla Norte', 'pronto para morar', '2026-03', 8, 4, 'Síndica Profissional',
    ).lastInsertRowid;
    // Segundo empreendimento (lançamento) para exercitar o multi-empreendimento.
    const emp2 = db.run(
      `INSERT INTO empreendimento (empresa_id,nome,bairro,situacao,entrega,andares,unidades_por_andar,sindico) VALUES (?,?,?,?,?,?,?,?)`,
      empresa, 'Residencial Aurora', 'Centro', 'lançamento', '2028-06', 4, 2, null,
    ).lastInsertRowid;

    const ambA = [['Varanda gourmet', 7.6], ['Estar', 12.8], ['Jantar', 10.4], ['Cozinha', 10.2], ['Área de serviço', 6.4], ['Suíte', 11.9], ['Banho social', 3], ['Banho da suíte', 3.4], ['Quarto 2', 9], ['Quarto 3', 8.1]];
    const ambB = [['Varanda', 5.2], ['Estar/Jantar', 18.4], ['Cozinha', 8.1], ['Área de serviço', 4.2], ['Suíte', 11.2], ['Banho social', 3], ['Banho da suíte', 3.2], ['Quarto 2', 8.6]];
    const planta = (e, cod, nome, q, s, v, area, amb, taxa) => db.run(
      `INSERT INTO planta (empreendimento_id,codigo,nome,quartos,suites,vagas,area,ambientes_json,taxa_condominio) VALUES (?,?,?,?,?,?,?,?,?)`,
      e, cod, nome, q, s, v, area, JSON.stringify(amb.map(([nome, m2]) => ({ nome, m2 }))), taxa,
    ).lastInsertRowid;
    const pA = planta(emp, 'A', '3 quartos (1 suíte)', 3, 1, 2, 98, ambA, 1421.2);
    const pB = planta(emp, 'B', '2 quartos (1 suíte)', 2, 1, 1, 74, ambB, 1104.8);
    const p2A = planta(emp2, 'A', '2 quartos (1 suíte)', 2, 1, 1, 68, ambB, 0);

    const comp = agora.slice(0, 7);
    db.run(`INSERT INTO tabela_preco (empreendimento_id,competencia,base_m2,incremento_andar,agio_vista,ativa) VALUES (?,?,?,?,?,1)`, emp, comp, 14169, 169, 200);
    const tab2 = { base_m2: 11500, incremento_andar: 150, agio_vista: 0 };
    db.run(`INSERT INTO tabela_preco (empreendimento_id,competencia,base_m2,incremento_andar,agio_vista,ativa) VALUES (?,?,?,?,?,1)`, emp2, comp, 11500, 150, 0);
    const tab = { base_m2: 14169, incremento_andar: 169, agio_vista: 200 };

    // Mirante: torre única (rótulos 101…804). Aurora: dois blocos (rótulos A-101…, B-101…).
    const torreMirante = criarTorre(db, emp, { codigo: 'A', nome: 'Torre única', andares: 8, unidades_por_andar: 4 });
    const blocos = [criarTorre(db, emp2, { codigo: 'A', nome: 'Bloco A', andares: 4, unidades_por_andar: 2 }), criarTorre(db, emp2, { codigo: 'B', nome: 'Bloco B', andares: 4, unidades_por_andar: 2 })];
    const unidades = {};
    for (let andar = 1; andar <= 8; andar++) for (let col = 1; col <= 4; col++) {
      const a = col <= 2;
      const numero = `${andar}0${col}`;
      const area = a ? 98 : 74;
      const preco = precoUnidade({ area, andar, frenteMar: a }, tab);
      unidades[numero] = db.run(
        `INSERT INTO unidade (empreendimento_id,torre_id,numero,rotulo,andar,coluna,planta_id,vista,frente_mar,preco) VALUES (?,?,?,?,?,?,?,?,?,?)`,
        emp, torreMirante, numero, numero, andar, col, a ? pA : pB, a ? 'Frente mar' : 'Vista cidade', a ? 1 : 0, preco,
      ).lastInsertRowid;
    }
    blocos.forEach((torre, b) => {
      for (let andar = 1; andar <= 4; andar++) for (let col = 1; col <= 2; col++) {
        db.run(`INSERT INTO unidade (empreendimento_id,torre_id,numero,rotulo,andar,coluna,planta_id,vista,frente_mar,preco) VALUES (?,?,?,?,?,?,?,?,?,?)`,
          emp2, torre, `${andar}0${col}`, `${'AB'[b]}-${andar}0${col}`, andar, col, p2A, b ? 'Vista parque' : 'Vista cidade', b, precoUnidade({ area: 68, andar, frenteMar: !!b }, tab2));
      }
    });

    // --- Vendidos e habitados ---
    const vendidos = ['101', '102', '104', '202', '203', '204', '301', '303', '304', '401', '402', '501', '503', '602', '604', '702', '703'];
    const nomes = ['Carla Matos', 'Bruno Teles', 'Helena Faria', 'Marcos Leite', 'Júlia Campos', 'Rafael Torres', 'Carlos Vieira', 'Paula Duarte',
      'André Pires', 'Beatriz Lopes', 'Fernando Reis', 'Larissa Souza', 'Gustavo Melo', 'Patrícia Rocha', 'Eduardo Lima', 'Mariana Costa', 'Ricardo Assis'];
    const conjuges = ['Pedro', 'Ana', 'Lucas', 'Clara', 'Daniel', 'Laura', 'Vítor', 'Sara'];
    const filhos = ['Miguel', 'Alice', 'Theo', 'Valentina', 'Davi', 'Helena', 'Gael', 'Lívia'];
    const vendasPorMes = [0, 3, 2, 0, 4, 2, 2, 1, 3]; // de 8 meses atrás até o mês corrente
    let iv = 0;
    const lojas = ['Mercado Livre', 'Amazon', 'Shopee', 'Correios', 'Magalu', 'Loggi', 'Farmácia', 'Natura'];

    const pessoasPorUnidade = {};
    vendidos.forEach((num, i) => {
      const uid = unidades[num];
      const u = db.get(`SELECT * FROM unidade WHERE id=?`, uid);
      while (vendasPorMes[iv] === 0) iv++;
      vendasPorMes[iv]--;
      const dataVenda = new Date(t0); dataVenda.setUTCMonth(dataVenda.getUTCMonth() - (8 - iv), 5 + (i % 20));
      const dv = dataVenda.toISOString();
      const corretor = corretores[[0, 0, 1, 0, 2, 1, 0, 3, 1, 4, 2, 0, 3, 1, 4, 2, 3][i]];
      const nome = nomes[i];
      const cli = db.run(
        `INSERT INTO cliente (empreendimento_id,nome,telefone,origem,interesse,etapa,corretor_id,unidade_id,movido_em,criado_em) VALUES (?,?,?,?,?,?,?,?,?,?)`,
        emp, nome, `(85) 9${String(80000000 + i * 7919).slice(0, 4)}-${String(1000 + i * 37).slice(0, 4)}`, pick(['Site', 'Instagram', 'Indicação', 'Plantão de vendas']),
        u.frente_mar ? 'Planta A' : 'Planta B', 'comprador', corretor, uid, dv, dv,
      ).lastInsertRowid;
      db.run(`INSERT INTO venda (unidade_id,cliente_id,corretor_id,valor,data) VALUES (?,?,?,?,?)`, uid, cli, corretor, u.preco * 0.97, dv);
      const inquilino = num === '304' || num === '604';
      const vaga = `G${(i % 2) + 1}-${String(i + 1).padStart(2, '0')}`;
      db.run(`UPDATE unidade SET status='vendido', vaga=? WHERE id=?`, vaga, uid);
      const mudanca = at(-(25 + (16 - i) * 9) * D).slice(0, 7);
      const vinc = inquilino ? 'inquilino' : 'proprietario';
      const pessoas = [db.run(`INSERT INTO pessoa (unidade_id,nome,papel,vinculo,telefone,email,desde) VALUES (?,?,?,?,?,?,?)`,
        uid, inquilino ? `${nome} (inquilino)` : nome, 'Titular', vinc, '(85) 98888-' + String(1000 + i).padStart(4, '0'), `${nome.split(' ')[0].toLowerCase()}@exemplo.com`, mudanca).lastInsertRowid];
      if (i % 3 !== 2) pessoas.push(db.run(`INSERT INTO pessoa (unidade_id,nome,papel,vinculo,desde) VALUES (?,?,?,?,?)`, uid, `${conjuges[i % 8]} ${nome.split(' ')[1]}`, 'Cônjuge', vinc, mudanca).lastInsertRowid);
      if (i % 2 === 0) pessoas.push(db.run(`INSERT INTO pessoa (unidade_id,nome,papel,vinculo,acesso_app,pode_retirar,desde) VALUES (?,?,?,?,0,0,?)`, uid, `${filhos[i % 8]} ${nome.split(' ')[1]}`, 'Filho(a)', vinc, mudanca).lastInsertRowid);
      pessoasPorUnidade[num] = pessoas;
      if (i % 4 === 1) db.run(`INSERT INTO pet (unidade_id,nome,especie) VALUES (?,?,?)`, uid, pick(['Thor', 'Mel', 'Luna', 'Bob']), pick(['Cachorro', 'Gato']));
      const ev = (tipo, desc, d) => db.run(`INSERT INTO evento (unidade_id,tipo,descricao,data) VALUES (?,?,?,?)`, uid, tipo, desc, d);
      ev('visita', 'Visitou o decorado', addHoras(dv, -24 * 12));
      ev('compra', `Comprou com ${db.get(`SELECT nome FROM usuario WHERE id=?`, corretor).nome}`, dv);
      ev('contrato', 'Assinou o contrato de compra e venda', addHoras(dv, 24 * 6));
      ev('chaves', 'Recebeu as chaves', `${mudanca}-02T13:00:00.000Z`);
      ev('mudanca', 'Mudança registrada na portaria', `${mudanca}-09T15:00:00.000Z`);
    });

    // Usuário morador ligado ao titular do 301
    const titular301 = pessoasPorUnidade['301'][0];
    db.run(`INSERT INTO usuario (empresa_id,nome,email,senha_hash,papel,pessoa_id) VALUES (?,?,?,?,?,?)`, empresa, 'Carlos Vieira', 'morador@demo.local', senha, 'morador', titular301);

    // --- Funil de vendas (clientes ativos) ---
    const leads = [
      ['Rafael Siqueira', 'novo', 'Site', 'Planta A', 3], ['Isabela Moura', 'novo', 'Instagram', 'Planta B', 8], ['Henrique Prado', 'novo', 'Portal imobiliário', 'Planta A', 20],
      ['Natália Gomes', 'novo', 'Facebook', 'Planta B', 30], ['Vitor Cardoso', 'novo', 'Indicação', 'Planta A', 50],
      ['Camila Ferraz', 'visita', 'Plantão de vendas', 'Planta A', 26], ['Diego Arantes', 'visita', 'Site', 'Planta B', 40], ['Lorena Batista', 'visita', 'Instagram', 'Planta A', 60],
      ['Sérgio Nogueira', 'visita', 'Indicação', 'Planta B', 72], ['Aline Prates', 'visita', 'Portal imobiliário', 'Planta A', 90],
      ['Murilo Santana', 'proposta', 'Site', 'Planta A', 30], ['Tatiane Dias', 'proposta', 'Plantão de vendas', 'Planta B', 50],
      ['Gabriel Fontes', 'proposta', 'Instagram', 'Planta A', 70], ['Vinícius Prado', 'proposta', 'Indicação', 'Planta A', 21],
      ['Cecília Barros', 'perdido', 'Facebook', 'Planta B', 200], ['Roberto Lins', 'perdido', 'Site', 'Planta A', 300], ['Elisa Furtado', 'perdido', 'Portal imobiliário', 'Planta B', 400],
    ];
    const motivos = ['Comprou em outro empreendimento', 'Sem crédito aprovado', 'Desistiu da mudança'];
    const cliIds = {};
    leads.forEach(([nome, etapa, origem, interesse, horas], i) => {
      cliIds[nome] = db.run(
        `INSERT INTO cliente (empreendimento_id,nome,telefone,origem,interesse,etapa,corretor_id,motivo_perda,movido_em,criado_em) VALUES (?,?,?,?,?,?,?,?,?,?)`,
        emp, nome, `(85) 99${String(100 + i * 13).slice(0, 3)}-${String(2000 + i * 71).slice(0, 4)}`, origem, interesse, etapa, corretores[i % 5],
        etapa === 'perdido' ? motivos[i % 3] : null, at(-horas * H), at(-(horas + 48) * H),
      ).lastInsertRowid;
    });

    // --- Propostas (PR-#####) ---
    const prop = (n, cliNome, num, desc, status, horas) => {
      const u = db.get(`SELECT * FROM unidade WHERE id=?`, unidades[num]);
      const final = round2(u.preco * (1 - desc / 100));
      const criado = at(-horas * H);
      return db.run(
        `INSERT INTO proposta (empreendimento_id,numero,cliente_id,unidade_id,corretor_id,valor_tabela,desconto_pct,valor_final,entrada_pct,parcelas,forma_saldo,status,validade,criado_em) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        emp, `PR-${n}`, cliIds[cliNome], u.id, db.get(`SELECT corretor_id c FROM cliente WHERE id=?`, cliIds[cliNome]).c,
        u.preco, desc, final, 20, 36, 'financiamento', status, addHoras(criado, 24 * 7), criado,
      ).lastInsertRowid;
    };
    prop(26111, 'Murilo Santana', '801', 2, 'enviada', 30);
    prop(26112, 'Tatiane Dias', '403', 0, 'em_analise', 50);
    prop(26113, 'Gabriel Fontes', '701', 3, 'enviada', 70);
    prop(26114, 'Isabela Moura', '603', 1, 'recusada', 120);
    const pAceita = prop(26115, 'Vinícius Prado', '201', 2, 'aceita', 21);

    // Reserva do 201 amarrada à proposta aceita e ao cliente (corrige inconsistências #2 e #3)
    const cliRes = cliIds['Vinícius Prado'];
    db.run(`UPDATE cliente SET etapa='reserva', unidade_id=? WHERE id=?`, unidades['201'], cliRes);
    db.run(`INSERT INTO reserva_unidade (unidade_id,cliente_id,corretor_id,proposta_id,criado_em,expira_em) VALUES (?,?,?,?,?,?)`,
      unidades['201'], cliRes, corretores[3], pAceita, at(-21 * H), at((72 - 21) * H));
    db.run(`UPDATE unidade SET status='reservado' WHERE id=?`, unidades['201']);

    // --- Locais de guarda ---
    const locais = {};
    for (let i = 1; i <= 24; i++) locais[`A-${String(i).padStart(2, '0')}`] = db.run(`INSERT INTO local_guarda (empreendimento_id,codigo,tipo) VALUES (?,?,?)`, emp, `A-${String(i).padStart(2, '0')}`, 'armario').lastInsertRowid;
    locais.Sala = db.run(`INSERT INTO local_guarda (empreendimento_id,codigo,tipo) VALUES (?,?,?)`, emp, 'Sala', 'sala').lastInsertRowid;
    locais.Geladeira = db.run(`INSERT INTO local_guarda (empreendimento_id,codigo,tipo) VALUES (?,?,?)`, emp, 'Geladeira', 'geladeira').lastInsertRowid;
    locais.P1 = db.run(`INSERT INTO local_guarda (empreendimento_id,codigo,tipo) VALUES (?,?,?)`, emp, 'P1', 'porteiro').lastInsertRowid;

    // --- Encomendas aguardando (14 volumes, 12 aptos) ---
    const enc = [
      ['301', 'A-02', 'Amazon', 5], ['301', 'A-03', 'Shopee', 30], ['102', 'Sala', 'Magalu', 80], ['501', 'A-05', 'Mercado Livre', 2],
      ['202', 'A-07', 'Correios', 10], ['203', 'Geladeira', 'Farmácia', 1], ['402', 'A-09', 'Natura', 50], ['503', 'P1', 'Loggi', 3],
      ['602', 'A-11', 'Amazon', 7], ['702', 'A-12', 'Shopee', 90], ['702', 'Sala', 'Mercado Livre', 20], ['104', 'A-14', 'Magalu', 4],
      ['703', 'P1', 'Correios', 6], ['401', 'A-16', 'Amazon', 12],
    ];
    let encSeq = 1031;
    enc.forEach(([num, loc, loja, horas], i) => {
      db.run(
        `INSERT INTO encomenda (empreendimento_id,codigo,unidade_id,pessoa_id,loja,tipo,rastreio,local_id,chegada,recebido_por,codigo_retirada,aviso) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        emp, `ENC-${encSeq++}`, unidades[num], pessoasPorUnidade[num][0], loja, pick(['Caixa', 'Pacote plástico', 'Envelope', 'Sacola']),
        `BR${String(100000000 + i * 7777).slice(0, 9)}`, locais[loc], at(-horas * H), porteiro, codigoRetirada(), ['nao_avisado', 'nao_visto', 'visto'][i % 3],
      );
    });
    // Duas retiradas recentes
    [['204', 'A-20', 'Amazon'], ['304', 'A-21', 'Mercado Livre']].forEach(([num, loc, loja]) => {
      db.run(
        `INSERT INTO encomenda (empreendimento_id,codigo,unidade_id,pessoa_id,loja,tipo,local_id,chegada,recebido_por,codigo_retirada,aviso,entregue_em,entregue_a,entregue_por) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        emp, `ENC-${encSeq++}`, unidades[num], pessoasPorUnidade[num][0], loja, 'Caixa', locais[loc], at(-30 * H), porteiro, codigoRetirada(), 'visto', at(-2 * H), pessoasPorUnidade[num][0], porteiro,
      );
    });

    // --- Chamados ---
    const ch = (tipo, seq, num, titulo, cat, local, desc, horasAtras, prazo, garantia, status, resp) => db.run(
      `INSERT INTO chamado (empreendimento_id,protocolo,unidade_id,tipo,titulo,categoria,local,descricao,prazo_horas,garantia,responsavel,status,aberto_em,iniciado_em,concluido_em) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      emp, protocoloChamado(tipo, agora, seq), num ? unidades[num] : null, tipo, titulo, cat, local, desc, prazo, garantia ? 1 : 0, resp, status,
      at(-horasAtras * H), status !== 'aberto' ? at(-(horasAtras - 4) * H) : null, status === 'concluido' ? at(-(horasAtras - 30) * H) : null,
    );
    ch('chamado', 21, '501', 'Vazamento no cano da cozinha', 'Hidráulica', 'Cozinha', 'Água pingando sob a pia desde ontem.', 101, 72, true, 'andamento', 'Assistência técnica da construtora');
    ch('chamado', 22, '301', 'Porta da varanda travando', 'Esquadrias', 'Varanda', 'Trilho da porta de correr está duro.', 24, 120, true, 'aberto', 'Assistência técnica da construtora');
    ch('chamado', 23, '702', 'Tomada sem energia', 'Elétrica', 'Quarto 2', 'Tomada perto da janela não funciona.', 10, 72, true, 'aberto', 'Assistência técnica da construtora');
    ch('reclamacao', 6, '402', 'Barulho após 22h', 'Convivência', 'Apto 502', 'Som alto recorrente nos fins de semana.', 30, 72, false, 'andamento', 'Síndica');
    ch('chamado', 18, '203', 'Rejunte soltando no banheiro', 'Acabamento', 'Banho social', 'Rejunte do box soltando.', 400, 120, true, 'concluido', 'Assistência técnica da construtora');
    ch('chamado', 19, null, 'Lâmpada queimada na garagem', 'Elétrica', 'Garagem G2', 'Corredor da vaga G2-10.', 200, 48, false, 'concluido', 'Zeladoria');

    // --- Contas: duas competências; 4 unidades em atraso ---
    const mesAtual = new Date(t0);
    const comp1 = new Date(Date.UTC(mesAtual.getUTCFullYear(), mesAtual.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
    const comp0 = new Date(Date.UTC(mesAtual.getUTCFullYear(), mesAtual.getUTCMonth() - 2, 1)).toISOString().slice(0, 7);
    const venc1 = at(-16 * D).slice(0, 10), venc0 = at(-46 * D).slice(0, 10);
    const atraso1 = { '102': ['condominio', 'luz', 'agua', 'gas'], '501': ['condominio'], '303': ['agua'], '702': ['gas'] };
    const atraso0 = { '303': ['agua'], '702': ['gas'] };
    vendidos.forEach((num) => {
      const u = db.get(`SELECT u.id, p.taxa_condominio FROM unidade u JOIN planta p ON p.id=u.planta_id WHERE u.id=?`, unidades[num]);
      for (const [comp, venc, atr] of [[comp0, venc0, atraso0], [comp1, venc1, atraso1]]) {
        const kwh = 120 + Math.floor(rnd() * 200), agua = 6 + Math.floor(rnd() * 10), gas = 3 + Math.floor(rnd() * 8);
        const itens = [['condominio', u.taxa_condominio, null], ['luz', round2(kwh * 0.92), `${kwh} kWh`], ['agua', round2(agua * 11.4), `${agua} m³`], ['gas', round2(gas * 9.8), `${gas} m³`]];
        for (const [tipo, valor, consumo] of itens) {
          const emAtraso = (atr[num] || []).includes(tipo);
          db.run(`INSERT INTO conta (unidade_id,competencia,tipo,valor,consumo,vencimento,pago_em) VALUES (?,?,?,?,?,?,?)`,
            u.id, comp, tipo, valor, consumo, venc, emAtraso ? null : addHoras(`${venc}T12:00:00.000Z`, -24 * Math.floor(rnd() * 5)));
        }
      }
    });

    // --- Áreas comuns e reservas ---
    const areas = [['Salão de festas', '🎉', 60, 250], ['Espaço gourmet', '🍷', 24, 150], ['Churrasqueira', '🔥', 20, 120], ['Quadra poliesportiva', '🏀', 16, 0], ['Sala de cinema', '🎬', 12, 0]]
      .map(([n, i, c, t]) => db.run(`INSERT INTO area_comum (empreendimento_id,nome,icone,capacidade,taxa) VALUES (?,?,?,?,?)`, emp, n, i, c, t).lastInsertRowid);
    const dia = (n) => at(n * D).slice(0, 10);
    db.run(`INSERT INTO reserva_area (area_id,unidade_id,data,inicio,fim,status) VALUES (?,?,?,?,?,?)`, areas[0], unidades['301'], dia(2), 18, 23, 'confirmada');
    db.run(`INSERT INTO reserva_area (area_id,unidade_id,data,inicio,fim,status) VALUES (?,?,?,?,?,?)`, areas[2], unidades['402'], dia(4), 12, 17, 'pendente');
    db.run(`INSERT INTO reserva_area (area_id,unidade_id,data,inicio,fim,status) VALUES (?,?,?,?,?,?)`, areas[1], unidades['702'], dia(6), 19, 23, 'confirmada');
    // Evento do condomínio ocupa a agenda (corrige inconsistência #7)
    db.run(`INSERT INTO reserva_area (area_id,unidade_id,titulo,data,inicio,fim,status) VALUES (?,?,?,?,?,?,?)`, areas[0], null, 'Assembleia geral ordinária', dia(5), 19, 22, 'confirmada');

    // --- Comunicados ---
    const sind = db.get(`SELECT id FROM usuario WHERE papel='sindico'`).id;
    const com = (titulo, texto, publico, fix, horas) =>
      db.run(`INSERT INTO comunicado (empreendimento_id,titulo,texto,publico,autor_id,fixado,criado_em) VALUES (?,?,?,?,?,?,?)`, emp, titulo, texto, publico, sind, fix, at(-horas * H)).lastInsertRowid;
    const c1 = com('Assembleia geral ordinária', `Convocamos todos para a AGO no salão de festas em ${dia(5).split('-').reverse().join('/')}, às 19h.`, 'proprietarios', 1, 48);
    const c2 = com('Manutenção dos elevadores', 'Na próxima terça, das 9h às 12h, um elevador por vez ficará parado.', 'todos', 0, 20);
    com('Coleta seletiva', 'Os novos contêineres de recicláveis estão na garagem G1.', 'todos', 0, 200);
    vendidos.slice(0, 11).forEach((n) => db.run(`INSERT INTO comunicado_leitura (comunicado_id,unidade_id) VALUES (?,?)`, c1, unidades[n]));
    vendidos.slice(0, 14).forEach((n) => db.run(`INSERT INTO comunicado_leitura (comunicado_id,unidade_id) VALUES (?,?)`, c2, unidades[n]));

    db.run(`INSERT INTO auditoria (usuario_id,empreendimento_id,entidade,acao,depois_json) VALUES (?,?,?,?,?)`, gestor, emp, 'sistema', 'seed', JSON.stringify({ empreendimentos: [emp, emp2] }));
  });
}
