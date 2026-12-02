-- Modelo de dados da Fase 1 (MVP).
-- Escrito em SQL portável: roda no SQLite embutido do Node e migra para PostgreSQL
-- trocando INTEGER PRIMARY KEY por BIGSERIAL/IDENTITY e TEXT de datas por TIMESTAMPTZ.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS empresa (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL,
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS usuario (
  id INTEGER PRIMARY KEY,
  empresa_id INTEGER NOT NULL REFERENCES empresa(id),
  nome TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  senha_hash TEXT NOT NULL,
  papel TEXT NOT NULL CHECK (papel IN ('admin','gestor','corretor','sindico','porteiro','morador')),
  cor TEXT,
  pessoa_id INTEGER,               -- morador: vínculo com a pessoa da unidade
  ativo INTEGER NOT NULL DEFAULT 1,
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS sessao (
  token TEXT PRIMARY KEY,
  usuario_id INTEGER NOT NULL REFERENCES usuario(id),
  expira_em TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS empreendimento (
  id INTEGER PRIMARY KEY,
  empresa_id INTEGER NOT NULL REFERENCES empresa(id),
  nome TEXT NOT NULL,
  bairro TEXT,
  situacao TEXT,
  entrega TEXT,
  andares INTEGER NOT NULL,           -- resumo: maior número de andares entre as torres
  unidades_por_andar INTEGER NOT NULL, -- resumo: maior número de unidades por andar entre as torres
  sindico TEXT,
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS planta (
  id INTEGER PRIMARY KEY,
  empreendimento_id INTEGER NOT NULL REFERENCES empreendimento(id),
  codigo TEXT NOT NULL,
  nome TEXT NOT NULL,
  quartos INTEGER, suites INTEGER, vagas INTEGER,
  area REAL NOT NULL,
  ambientes_json TEXT NOT NULL DEFAULT '[]',
  taxa_condominio REAL NOT NULL DEFAULT 0,
  UNIQUE (empreendimento_id, codigo)
);

-- RF-05: tabela de preços versionada por competência, com regra paramétrica.
CREATE TABLE IF NOT EXISTS tabela_preco (
  id INTEGER PRIMARY KEY,
  empreendimento_id INTEGER NOT NULL REFERENCES empreendimento(id),
  competencia TEXT NOT NULL,          -- AAAA-MM
  base_m2 REAL NOT NULL,
  incremento_andar REAL NOT NULL,
  agio_vista REAL NOT NULL,
  ativa INTEGER NOT NULL DEFAULT 0,
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (empreendimento_id, competencia)
);

-- Torres / blocos. Andares e unidades por andar são de cada torre.
CREATE TABLE IF NOT EXISTS torre (
  id INTEGER PRIMARY KEY,
  empreendimento_id INTEGER NOT NULL REFERENCES empreendimento(id),
  codigo TEXT NOT NULL,             -- curto, entra no rótulo da unidade: A, B, 1, T2
  nome TEXT NOT NULL,               -- Torre A, Bloco Jasmim…
  andares INTEGER NOT NULL CHECK (andares BETWEEN 1 AND 200),
  unidades_por_andar INTEGER NOT NULL CHECK (unidades_por_andar BETWEEN 1 AND 40),
  ordem INTEGER NOT NULL DEFAULT 1,
  UNIQUE (empreendimento_id, codigo),
  CHECK (length(codigo) BETWEEN 1 AND 4 AND codigo NOT GLOB '*[^A-Za-z0-9]*')
);

CREATE TABLE IF NOT EXISTS unidade (
  id INTEGER PRIMARY KEY,
  empreendimento_id INTEGER NOT NULL REFERENCES empreendimento(id),
  torre_id INTEGER NOT NULL REFERENCES torre(id),
  numero TEXT NOT NULL,             -- número dentro da torre (101)
  rotulo TEXT NOT NULL,             -- identificação única no empreendimento: "101" (uma torre) ou "A-101"

  andar INTEGER NOT NULL,
  coluna INTEGER NOT NULL,
  planta_id INTEGER NOT NULL REFERENCES planta(id),
  vista TEXT NOT NULL,
  frente_mar INTEGER NOT NULL DEFAULT 0,
  preco REAL,
  status TEXT NOT NULL DEFAULT 'disponivel' CHECK (status IN ('disponivel','reservado','vendido','bloqueado')),
  bloqueio_motivo TEXT,
  bloqueio_por INTEGER REFERENCES usuario(id),
  vaga TEXT,
  UNIQUE (empreendimento_id, rotulo),
  UNIQUE (torre_id, numero),
  UNIQUE (torre_id, andar, coluna),
  -- inconsistência #4: vaga sempre no padrão G<n>-<nn>
  CHECK (vaga IS NULL OR vaga GLOB 'G[0-9]-[0-9][0-9]'),
  -- RF-13: bloqueio exige motivo
  CHECK (status <> 'bloqueado' OR bloqueio_motivo IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS cliente (
  id INTEGER PRIMARY KEY,
  empreendimento_id INTEGER NOT NULL REFERENCES empreendimento(id),
  nome TEXT NOT NULL,
  telefone TEXT,
  origem TEXT,
  interesse TEXT,
  etapa TEXT NOT NULL DEFAULT 'novo' CHECK (etapa IN ('novo','visita','proposta','reserva','comprador','perdido')),
  corretor_id INTEGER REFERENCES usuario(id),
  anotacoes TEXT,
  unidade_id INTEGER REFERENCES unidade(id),
  motivo_perda TEXT,
  movido_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  -- inconsistência #2: cliente em Reserva sempre tem unidade
  CHECK (etapa <> 'reserva' OR unidade_id IS NOT NULL),
  -- RF-23: motivo de perda obrigatório
  CHECK (etapa <> 'perdido' OR motivo_perda IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS interacao (
  id INTEGER PRIMARY KEY,
  cliente_id INTEGER NOT NULL REFERENCES cliente(id),
  usuario_id INTEGER REFERENCES usuario(id),
  tipo TEXT NOT NULL,         -- nota, etapa, whatsapp, visita, tarefa
  texto TEXT NOT NULL,
  em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS proposta (
  id INTEGER PRIMARY KEY,
  empreendimento_id INTEGER NOT NULL REFERENCES empreendimento(id),
  numero TEXT NOT NULL UNIQUE,
  cliente_id INTEGER NOT NULL REFERENCES cliente(id),
  unidade_id INTEGER NOT NULL REFERENCES unidade(id),
  corretor_id INTEGER REFERENCES usuario(id),
  valor_tabela REAL NOT NULL,
  desconto_pct REAL NOT NULL DEFAULT 0,
  valor_final REAL NOT NULL,
  entrada_pct REAL NOT NULL,
  parcelas INTEGER NOT NULL,
  forma_saldo TEXT NOT NULL CHECK (forma_saldo IN ('financiamento','direto')),
  status TEXT NOT NULL DEFAULT 'enviada' CHECK (status IN ('aguardando_aprovacao','enviada','em_analise','aceita','recusada','expirada')),
  aprovado_por INTEGER REFERENCES usuario(id),
  validade TEXT NOT NULL,
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS reserva_unidade (
  id INTEGER PRIMARY KEY,
  unidade_id INTEGER NOT NULL REFERENCES unidade(id),
  cliente_id INTEGER NOT NULL REFERENCES cliente(id),
  corretor_id INTEGER REFERENCES usuario(id),
  proposta_id INTEGER REFERENCES proposta(id),
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  expira_em TEXT NOT NULL,
  prorrogacoes INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'ativa' CHECK (status IN ('ativa','cancelada','expirada','convertida'))
);
-- RF-16 / RNF-06: no máximo uma reserva ativa por unidade, garantido pelo banco.
CREATE UNIQUE INDEX IF NOT EXISTS ux_reserva_ativa ON reserva_unidade(unidade_id) WHERE status = 'ativa';

CREATE TABLE IF NOT EXISTS venda (
  id INTEGER PRIMARY KEY,
  unidade_id INTEGER NOT NULL UNIQUE REFERENCES unidade(id),
  cliente_id INTEGER NOT NULL REFERENCES cliente(id),
  corretor_id INTEGER REFERENCES usuario(id),
  proposta_id INTEGER REFERENCES proposta(id),
  valor REAL NOT NULL,
  data TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS pessoa (
  id INTEGER PRIMARY KEY,
  unidade_id INTEGER NOT NULL REFERENCES unidade(id),
  nome TEXT NOT NULL,
  papel TEXT NOT NULL,              -- Titular, Cônjuge, Filho(a), Familiar, Funcionária(o), Inquilino(a)
  vinculo TEXT NOT NULL DEFAULT 'proprietario' CHECK (vinculo IN ('proprietario','inquilino')),
  telefone TEXT, email TEXT,
  acesso_app INTEGER NOT NULL DEFAULT 1,
  pode_retirar INTEGER NOT NULL DEFAULT 1,
  desde TEXT
);

CREATE TABLE IF NOT EXISTS pet (
  id INTEGER PRIMARY KEY,
  unidade_id INTEGER NOT NULL REFERENCES unidade(id),
  nome TEXT NOT NULL, especie TEXT
);

CREATE TABLE IF NOT EXISTS local_guarda (
  id INTEGER PRIMARY KEY,
  empreendimento_id INTEGER NOT NULL REFERENCES empreendimento(id),
  codigo TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('armario','sala','geladeira','porteiro')),
  UNIQUE (empreendimento_id, codigo)
);

CREATE TABLE IF NOT EXISTS encomenda (
  id INTEGER PRIMARY KEY,
  empreendimento_id INTEGER NOT NULL REFERENCES empreendimento(id),
  codigo TEXT NOT NULL UNIQUE,      -- ENC-####
  unidade_id INTEGER NOT NULL REFERENCES unidade(id),
  pessoa_id INTEGER REFERENCES pessoa(id),
  loja TEXT, tipo TEXT, rastreio TEXT,
  local_id INTEGER NOT NULL REFERENCES local_guarda(id),
  chegada TEXT NOT NULL,
  recebido_por INTEGER REFERENCES usuario(id),
  codigo_retirada TEXT NOT NULL,
  aviso TEXT NOT NULL DEFAULT 'nao_avisado' CHECK (aviso IN ('nao_avisado','nao_visto','visto')),
  entregue_em TEXT,
  entregue_a INTEGER REFERENCES pessoa(id),
  entregue_por INTEGER REFERENCES usuario(id),
  justificativa_sem_codigo TEXT
);

CREATE TABLE IF NOT EXISTS chamado (
  id INTEGER PRIMARY KEY,
  empreendimento_id INTEGER NOT NULL REFERENCES empreendimento(id),
  protocolo TEXT NOT NULL UNIQUE,   -- CH-AAMM-### / RC-AAMM-###
  unidade_id INTEGER REFERENCES unidade(id),
  tipo TEXT NOT NULL CHECK (tipo IN ('chamado','reclamacao')),
  titulo TEXT NOT NULL,
  categoria TEXT, local TEXT, descricao TEXT,
  prazo_horas INTEGER NOT NULL DEFAULT 72,
  garantia INTEGER NOT NULL DEFAULT 0,
  responsavel TEXT,
  status TEXT NOT NULL DEFAULT 'aberto' CHECK (status IN ('aberto','andamento','concluido')),
  aberto_em TEXT NOT NULL,
  iniciado_em TEXT, concluido_em TEXT, visita_em TEXT
);

CREATE TABLE IF NOT EXISTS conta (
  id INTEGER PRIMARY KEY,
  unidade_id INTEGER NOT NULL REFERENCES unidade(id),
  competencia TEXT NOT NULL,        -- AAAA-MM
  tipo TEXT NOT NULL CHECK (tipo IN ('condominio','luz','agua','gas')),
  valor REAL NOT NULL,
  consumo TEXT,
  vencimento TEXT NOT NULL,         -- inconsistência #6: vencimento sempre explícito
  pago_em TEXT,
  UNIQUE (unidade_id, competencia, tipo)
);

CREATE TABLE IF NOT EXISTS area_comum (
  id INTEGER PRIMARY KEY,
  empreendimento_id INTEGER NOT NULL REFERENCES empreendimento(id),
  nome TEXT NOT NULL, icone TEXT, capacidade INTEGER, taxa REAL NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS reserva_area (
  id INTEGER PRIMARY KEY,
  area_id INTEGER NOT NULL REFERENCES area_comum(id),
  unidade_id INTEGER REFERENCES unidade(id),   -- NULL = evento do condomínio (ex.: assembleia)
  titulo TEXT,
  data TEXT NOT NULL, inicio INTEGER NOT NULL, fim INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente','confirmada','cancelada')),
  CHECK (fim > inicio)
);

CREATE TABLE IF NOT EXISTS comunicado (
  id INTEGER PRIMARY KEY,
  empreendimento_id INTEGER NOT NULL REFERENCES empreendimento(id),
  titulo TEXT NOT NULL, texto TEXT NOT NULL,
  publico TEXT NOT NULL DEFAULT 'todos' CHECK (publico IN ('todos','proprietarios','inquilinos')),
  autor_id INTEGER REFERENCES usuario(id),
  fixado INTEGER NOT NULL DEFAULT 0,
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS comunicado_leitura (
  comunicado_id INTEGER NOT NULL REFERENCES comunicado(id) ON DELETE CASCADE,
  unidade_id INTEGER NOT NULL REFERENCES unidade(id),
  em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (comunicado_id, unidade_id)
);

CREATE TABLE IF NOT EXISTS evento (
  id INTEGER PRIMARY KEY,
  unidade_id INTEGER NOT NULL REFERENCES unidade(id),
  tipo TEXT NOT NULL,
  descricao TEXT NOT NULL,
  data TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notificacao_lida (
  usuario_id INTEGER NOT NULL REFERENCES usuario(id),
  chave TEXT NOT NULL,
  PRIMARY KEY (usuario_id, chave)
);

-- RF-47: trilha de auditoria.
CREATE TABLE IF NOT EXISTS auditoria (
  id INTEGER PRIMARY KEY,
  usuario_id INTEGER REFERENCES usuario(id),
  empreendimento_id INTEGER,
  entidade TEXT NOT NULL,
  entidade_id INTEGER,
  acao TEXT NOT NULL,
  antes_json TEXT,
  depois_json TEXT,
  em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
