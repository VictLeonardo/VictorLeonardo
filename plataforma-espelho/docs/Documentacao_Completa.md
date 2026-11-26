# Prisma · Documentação completa do projeto

Análise do sistema de referência **Prisma · Espelho de Vendas** (prisma-predio-3d.vercel.app, demo "Prisma Beira-Mar") e plano de execução para construir um sistema similar, com melhorias.

19/11/2026 · Victor

## Sumário

- **Parte 1 — Análise de requisitos e funcionalidades:** resumo, perfis e arquitetura, mapa de navegação, ciclo de vida, módulos Vendas e Condomínio, recursos transversais, modelo de dados, regras e cálculos, inconsistências e lacunas, requisitos funcionais e não funcionais, roadmap.
- **Parte 2 — Guia de execução do projeto:** como usar, visão das etapas, quando criar cada peça, Etapas 0 a 6, o 3D a partir de imagens, diferenciais.
- **Parte 3 — Perguntas frequentes:** se o documento basta para começar, como fazer o 3D a partir de imagens e o que ficou de fora.

> Os diagramas estão em Mermaid: aparecem desenhados no GitHub, GitLab, Notion, Obsidian e VS Code (com extensão de preview).

---

# Parte 1 — Análise de requisitos e funcionalidades

## Resumo executivo

O Prisma é uma plataforma única que acompanha o empreendimento do lançamento à pós-entrega: vende as unidades num espelho 3D e, depois das chaves, administra o condomínio no mesmo prédio 3D. A demo analisada ("Prisma Beira-Mar") tem 1 empreendimento, 8 andares × 4 unidades = 32 apartamentos, 2 plantas, 5 corretores, 19 leads ativos e 17 apartamentos já habitados.

O sistema tem dois domínios num único menu lateral:

- **Vendas** (incorporadora / imobiliária): Espelho 3D, Visão geral, Unidades, Clientes (CRM kanban), Propostas.
- **Condomínio** (síndico / administradora / portaria): Portaria, Chamados, Financeiro, Reservas, Comunicados, Moradores — mais um "App do morador" simulado.

O diferencial central é o **prédio 3D como interface de navegação**: cada janela é colorida pelo status da unidade (vendas) ou recebe selos de encomendas, chamados e atraso (condomínio). Clicar numa janela abre a ficha da unidade, que muda conforme a unidade esteja à venda, reservada ou habitada.

Principais conclusões:

1. O escopo funcional é amplo e bem amarrado (lead → proposta → reserva → venda → morador → portaria/financeiro), mas é uma **demo front-end**: sem login, sem backend, dados fictícios salvos só no navegador.
2. Há inconsistências de dados entre telas (contagens do funil, clientes em "Reserva" sem unidade reservada, vaga fora do padrão) que mostram a falta de regras de integridade.
3. Lacunas relevantes para um produto real: perfis e permissões, multi-empreendimento, boletos/Pix reais, contratos e assinatura digital, controle de visitantes (citado no título da Portaria, mas inexistente), auditoria, app do morador real e integrações (WhatsApp API, portais, ERP).

O restante do documento detalha cada tela, campo, ação e regra observada, o modelo de dados inferido, os problemas encontrados e os requisitos — com melhorias — para construir o sistema similar.

## Perfis, escopo e arquitetura técnica

Na demo não existe login: todos os perfis enxergam tudo. Pelas ações disponíveis, os perfis implícitos são estes:

| Perfil | O que faz no sistema | Telas principais |
| --- | --- | --- |
| Diretor / gestor comercial | Acompanha VGV, vendas, funil e ranking | Geral, Espelho 3D, Unidades |
| Corretor(a) | Atende leads, gera propostas, reserva unidades, envia WhatsApp | Espelho 3D, Clientes, Propostas |
| Síndico(a) / administradora | Chamados, financeiro, comunicados, reservas, quitação | Condomínio (todas) |
| Porteiro / zelador | Registra e entrega encomendas, avisa moradores | Portaria |
| Morador (titular e familiares) | Vê encomendas com QR, boletos e avisos | App do morador (simulado) |
| Construtora (assistência técnica) | Responsável por chamados na garantia | Chamados (como responsável) |

**Arquitetura observada (engenharia reversa pelo navegador):**

- SPA em JavaScript puro com módulos ES, sem framework, hospedada na Vercel (`predio.html`). Roteamento por hash (`#/espelho`, `#/espelho/801`, `#/geral`…).
- Arquivos: `app.js` (\~114 KB, telas e regras), `data.js` (\~24 KB, dados demo + "store"), `viewer.js` (prédio), `planviewer.js` (apartamento 3D), `photos.js` (fotos das encomendas e plantas), `fx.js` / `textures.js` (efeitos), `app.css` + `fx.css`.
- **"3D" do prédio = sequências de imagens pré-renderizadas**, não um modelo em tempo real: pastas `seq/tarde` (36 quadros, 1 a cada 10°), `seq/giro_tarde` (\~180 quadros, 1 a cada 2° para o giro suave), `aerea_dia`, `topo_dia`, `longe_tarde`, `perto_tarde`. Cada quadro WebP tem uma **máscara PNG** correspondente (`seq/mask`, `seq/mask_giro`) que mapeia pixel → unidade; é ela que permite colorir janelas e detectar o clique.
- Three.js 0.169 (via CDN jsDelivr) é usado para o apartamento 3D (planta humanizada com ambientes clicáveis) e efeitos.
- Persistência: `localStorage` (chave `prisma-beira-mar-v1`). "Ajustes › Restaurar demonstração" volta ao estado inicial; "Exportar dados (JSON)" baixa tudo.
- Datas relativas ("há 3 h", "vence em 2 dias") são calculadas a partir do relógio atual: a demo "rejuvenesce" a cada acesso.

Para o novo sistema, a arquitetura precisa de backend com banco, autenticação e API; o truque de imagens + máscaras vale ser mantido, porque entrega visual fotorrealista com custo baixo de GPU no celular.

## Mapa de navegação

Um menu lateral fixo (ícones + rótulo) agrupa 12 telas em dois blocos, com sino de notificações no topo e Ajustes no rodapé. Os itens de Condomínio exibem contadores (badges) de pendências.

| Grupo | Item do menu | Rota | Badge na demo | Conteúdo |
| --- | --- | --- | --- | --- |
| Topo | Notificações (sino) | painel suspenso | 11 | Alertas de leads, reservas, chamados, encomendas e atrasos |
| Vendas | Espelho 3D | `#/espelho` e `#/espelho/{apto}` | — | Prédio 3D + painel lateral (empreendimento ou unidade) |
| Vendas | Geral | `#/geral` | — | Dashboard de KPIs, vendas por mês, funil, ranking |
| Vendas | Unidades | `#/unidades` | — | Tabela de unidades com filtros e busca |
| Vendas | Clientes | `#/clientes` | — | CRM kanban + lista de moradores-clientes |
| Vendas | Propostas | `#/propostas` | — | Lista de propostas com aceitar/recusar |
| Condomínio | Portaria | `#/portaria` | 14 (volumes) | Encomendas, armários, entrega com código |
| Condomínio | Chamados | `#/chamados` | 4 (ativos) | Chamados e reclamações com SLA |
| Condomínio | Financeiro | `#/financeiro` | — | Contas do mês por apartamento |
| Condomínio | Reservas | `#/reservas` | — | Áreas comuns, grade de 14 dias, lista |
| Condomínio | Comunicados | `#/comunicados` | — | Avisos para o app, com taxa de leitura |
| Condomínio | Moradores | `#/moradores` | 17 (aptos habitados) | Cartões por morador com selos |
| Rodapé | Ajustes | `#/ajustes` | — | Preferências 3D, nome, exportar e restaurar dados |

**Padrões de interface recorrentes:**

- Tema escuro azul-violeta, cartões com cantos arredondados, emojis como ícones, chips de status coloridos (verde = disponível/pago/em dia, amarelo = reservado/pendente, vermelho = vendido/atraso, cinza = bloqueado).
- Ações em modais centralizados (formulários curtos de 3 a 8 campos) com Cancelar/Confirmar; Esc fecha.
- Toda entidade tem atalho para o prédio ("Ver no 3D", "Ver no prédio") e para o WhatsApp.
- Links cruzados entre telas: Moradores → "Abrir CRM" (ficha da unidade), Financeiro → "CRM", painel do condomínio → "Portaria →", "Ver todos →", "Financeiro →".
- Deep link por unidade (`#/espelho/301`) permite compartilhar a ficha de um apartamento.

## Ciclo de vida do cliente e da unidade

O Prisma acompanha duas trilhas paralelas: a do cliente no CRM e a da unidade no espelho. Elas se encontram na reserva e na venda — e é exatamente aí que a demo perde a sincronia (3 clientes em "Reserva" para 1 unidade reservada).

```mermaid
flowchart TB
    subgraph CRM["Cliente · CRM"]
        N[Novo contato] --> V[Visita agendada] --> P[Proposta]
        P -->|proposta aceita| R[Reserva] --> C[Comprador / morador]
        P -.->|desiste em qualquer etapa| L[Perdido]
    end
    subgraph UN["Unidade · Espelho"]
        B[Bloqueado] <-->|bloquear / liberar| D[Disponível]
        D -->|"reservar (48 h, 72 h, 7 dias)"| RS[Reservado]
        RS -->|cancela ou expira| D
        RS -->|fechar venda| VD[Vendido] -->|chaves + mudança| H["Habitado (condomínio)"]
    end
    R <-.->|mesma reserva| RS
    C <-.->|mesma venda| VD
```

No novo sistema, mover o cliente para Reserva deve exigir a unidade e reservá-la na mesma transação; fechar a venda deve marcar a unidade como Vendida e criar o morador titular.

## Módulo Vendas

### Espelho 3D — visualizador do prédio

Tela principal: o prédio ocupa \~70% da largura e um painel lateral à direita mostra o contexto. Janelas coloridas por status, rótulo flutuante com o número da unidade selecionada e contorno branco na unidade ativa.

- **Alternador de modo** (topo esquerdo): 💎 Vendas | 🏛️ Condomínio. No modo Condomínio aparecem os subfiltros 📦 Encomendas, 🔧 Chamados, 💳 Financeiro.
- **Filtro de planta** (topo direito): Todas as plantas / Planta A · 3 quartos (1 suíte) · 98 m² / Planta B · 2 quartos (1 suíte) · 74 m². Unidades fora do filtro ficam esmaecidas no prédio e no espelho.
- **Barra de câmeras** (esquerda): Vista 3D livre, Vista aérea (segundo clique = de cima), Lado esquerdo, Lado direito, Frente, Fundos, Aproximar, Afastar, indicador de zoom (88% a 210%).
- **Barra de ferramentas** (direita): Girar automaticamente, Mostrar/ocultar cores nas janelas, Dia/noite, Salvar imagem (PNG), Centralizar, Tela cheia.
- **Legenda com contadores** (rodapé): Disponível 14 · Reservado 1 · Vendido 17 · Bloqueado 0. No modo Condomínio: Com morador 17 · Encomendas 14 · Chamados 4 · Em atraso 4.
- Interações: arrastar gira, roda do mouse dá zoom, clicar numa janela abre a unidade (a URL muda para `#/espelho/{apto}`), cenário com árvores, rua e carros em movimento.

**Painel lateral sem unidade selecionada (Vendas):** nome do empreendimento, bairro, situação ("pronto para morar · entregue em mar/2026"), cartões Famílias morando (17 de 32), VGV (R$ 40,94 mi), Vendido (R$ 22,19 mi · 54%), Unidades (32 · 14 disponíveis), barra de progresso colorida, **espelho de vendas em grade** (andar × coluna, células coloridas e clicáveis), botões ☰ Tabela de unidades e ⬇ Exportar espelho.

### Ficha da unidade (muda conforme o status)

| Status | Cabeçalho | Conteúdo | Ações |
| --- | --- | --- | --- |
| Disponível | Apto, chip verde, tipologia · área · andar · vista | Preço de tabela, R$/m² ("tabela de novembro"), imagem da planta humanizada, cartões Quartos/Suítes/Vagas/Área | 📝 Gerar proposta, Reservar, 🔒 Bloquear para venda, 🧊 Abrir apartamento em 3D, 💬 Enviar ao cliente (WhatsApp com preço, planta e condições) |
| Reservado | Chip amarelo | "⏳ Reservado para {cliente} · Corretor(a) {nome} · criada há 21 h · vence em 2 dias" + dados da unidade | ✅ Fechar venda, +48 h (prorrogar), Cancelar reserva, Gerar proposta, WhatsApp |
| Vendido / habitado | "🏠 3º andar · Frente mar · desde ago/2026", chip 🔑 Proprietário, "contas em dia" | Ficha do morador (ver Módulo Condomínio) | WhatsApp, Ver no prédio, App do morador, Avisar/Entregar encomenda, Abrir chamado, Quitação, Adicionar pessoa |

**Modal Gerar proposta** (simulador): Unidade (somente disponíveis e com preço), Cliente ("+ Novo cliente…" ou lead existente com etapa), Nome do novo cliente, Corretor(a), Desconto (%), Entrada (%, padrão 20), Parcelas mensais até as chaves (padrão 36), Saldo (Financiamento bancário | Direto com a construtora). Resumo em tempo real: Valor final, Entrada, 36x mensais (15% do saldo), Financiamento. Ex.: Apto 801 R$ 1.524.000 → entrada R$ 304.800, 36× R$ 5.080,00, financiamento R$ 1.036.320.

**Modal Reservar Apto {n}:** Cliente (novo ou existente), Nome do novo cliente, Corretor(a), Validade (48 horas | 72 horas | 7 dias). Botão 🔒 Confirmar reserva.

### Apartamento em 3D

Tela cheia com a planta humanizada em perspectiva (Three.js). Cabeçalho "Prisma Beira-Mar · Apto 801 — 3 quartos (1 suíte) · 98 m²"; controles − / 100% / +, Parar giro, Visão geral, Salvar imagem, Fechar. Lista lateral de **ambientes com área** (Planta A: Varanda gourmet 7,6 · Estar 12,8 · Jantar 10,4 · Cozinha 10,2 · Área de serviço 6,4 · Suíte 11,9 · Banho social 3 · Banho da suíte 3,4 · Quarto 2 9 · Quarto 3 8,1 m²); clicar num ambiente o destaca. Rodapé: área privativa 98 m² ("inclui circulação e paredes; mobiliário ilustrativo"), preço e botão Gerar proposta.

### Visão geral (dashboard)

Cabeçalho "Prisma Incorporadora · Novembro de 2026 · 1 empreendimento · 32 unidades" e botão ⬇ Exportar relatório.

- KPIs: VGV lançado (R$ 40,94 mi), VGV vendido (R$ 22,19 mi · 54%), Disponíveis (14 · R$ 17,32 mi em estoque), Reservas ativas (1 · "0 vencem em 24 h"), Conversão (44% leads → vendas).
- Gráfico de barras **Vendas por mês** (unidades, 2026): mar 0, abr 3, mai 2, jun 0, jul 4, ago 2, set 2, out 1, nov 3.
- **Funil de clientes** (22 em atendimento): Novo contato 6, Visita agendada 6, Proposta 4, Reserva 3, Perdido 3.
- **Empreendimentos**: cartão por empreendimento com barra de progresso e contagem por status.
- **Ranking de corretores** (desde o início): Marina Freitas 5, Paulo Costa 4, Caio Moreira 3, Diego Lima 3, Bruna Prado 2.

### Unidades (tabela)

Filtros em chips com contagem (Todas 32, Disponível 14, Reservado 1, Vendido 17, Bloqueado 0), seletor de planta e busca ("apto, morador…"). Colunas: Apto, Andar, Planta, Área, Vista (Frente mar / Vista cidade), Preço, R$/m², Status, Cliente/Morador, ação "Ver no 3D →". Ordenada do 8º ao 1º andar.

### Clientes (CRM)

Kanban com 5 colunas e contador: **Novo contato → Visita agendada → Proposta → Reserva → Perdido**; os cartões são arrastáveis entre etapas. Cartão: nome, empreendimento · interesse (tipologia), chip da unidade (quando há proposta/reserva), origem e tempo desde o último movimento.

- Origens: Site, Instagram, Portal imobiliário, Indicação, Plantão de vendas, Facebook.
- **Modal do cliente:** nome, origem · etapa · tempo, telefone, corretor(a), interesse, seletor de Etapa, campo Anotações ("preferências, objeções, próximos passos"), botões WhatsApp, Proposta e Salvar.
- **Modal + Novo cliente:** Nome, Telefone, Origem, Interesse (tipologia), Corretor(a).
- Abaixo do kanban, seção **Moradores · clientes que já compraram**: nome, apto, proprietário/inquilino, mês de mudança e "Comprou com {corretor}" — o pós-venda dentro do CRM.

### Propostas

Lista com contador ("5 propostas · 1 aceita") e botão + Nova proposta. Colunas: Nº (PR-26111…26115), Cliente, Apto, Valor, Entrada (%), Corretor, Criada (relativo), Status (enviada | em análise | aceita | recusada), ações Ver, Aceitar, Recusar (somem quando aceita).

**Documento da proposta** (Ver): cabeçalho da incorporadora, "Proposta comercial PR-26114", emissão e validade (7 dias), cliente, corretor, imóvel (empreendimento · apto · andar · vista · tipologia · área · vagas), imagem da planta, quadro de valores (tabela, proposto, entrada, parcelas, saldo e forma) e aviso "valores sujeitos à análise de crédito e disponibilidade". Ações: 🖨️ Imprimir / PDF, 💬 Enviar no WhatsApp, Fechar.

## Módulo Condomínio

### Modo Condomínio no prédio 3D

As janelas deixam de ter cor de status: apartamentos habitados ficam iluminados e recebem **selos flutuantes** (📦 2 · 🔧 1 · 💸) com encomendas, chamados e atraso. Os subfiltros 📦 / 🔧 / 💳 isolam cada tipo.

**Painel sem unidade selecionada:** "Condomínio Prisma Beira-Mar · entregue em mar/2026 · Helena Duarte, síndica profissional · 17 apartamentos com morador"; cartões Portaria (14 volumes), Chamados (4 · 1 fora do prazo), Atraso (R$ 3.083,81 · 4 aptos); **Mapa do condomínio** (grade andar × coluna, habitados em destaque); listas Encomendas por apartamento (apto, morador, volumes) com atalho Portaria →, Chamados abertos (apto, título, situação) com Ver todos →, Contas em atraso (apto, nº de contas, dias, valor) com Financeiro →.

### Ficha da unidade habitada ("CRM do morador")

Blocos, de cima para baixo (exemplo Apto 301):

1. Cabeçalho: andar, vista, "desde ago/2026", chip Proprietário/Inquilino, tipologia e situação financeira ("contas em dia").
2. Cartão do titular: avatar com iniciais, papel, data de mudança, nº de moradores, pets, vaga de garagem (G2-08), telefone, e-mail, botões WhatsApp e Ver no prédio.
3. Indicadores: 📦 Portaria (qtde + armário), 🔧 Chamados (qtde + "no prazo"), 💸 Em atraso (R$).
4. Botão **Ver o app do morador** (prévia do celular).
5. Encomendas na portaria: foto, loja, tipo, destinatário, há quanto tempo chegou, quem recebeu, código ENC + rastreio, local, código de retirada, status do aviso no app (Visto/Não visto); ações Avisar e Entregar.
6. Chamados da unidade + botão Abrir chamado.
7. **Contas do mês** (outubro): Condomínio, Luz (kWh), Água (m³), Gás (m³) — valor, status e data de pagamento; botão 📄 Quitação; histórico "Condomínio · meses anteriores" com "Ver mais".
8. **Histórico (linha do tempo)** que une venda e condomínio: Visitou o decorado → Comprou com {corretor} → Assinou o contrato de compra e venda → Recebeu as chaves → Mudança registrada na portaria.
9. Pessoas da unidade: nome, parentesco (Titular, Cônjuge, Filho(a)…), toggles ✓ App e ✓ Retira (autorizado a retirar encomendas), pets; + Adicionar (Nome, Parentesco: Familiar / Cônjuge / Filho(a) / Funcionária(o) / Inquilino(a), checkbox pode retirar).
10. **Mensagem pronta para o WhatsApp**: texto gerado com o contexto da unidade (ex.: aviso de encomenda com código), editável; Enviar no WhatsApp e Copiar.

### Portaria

Título "encomendas e visitantes" e turno atual ("turno de Joaquim 06h–14h · depois Rubens").

- Painel "Na portaria agora": 14 volumes para 12 apartamentos, 8 avisos não vistos, distribuição por local (9 armários, 2 com o porteiro, 2 na sala, 1 na geladeira).
- Indicadores: Armários ocupados (9 de 24), Chegaram hoje (8), Retiradas hoje (2), Paradas há mais de 3 dias (2).
- Ações globais: + Registrar encomenda, 💬 Avisar não vistos (lote).
- Galeria "Correspondências com foto da portaria" com abas Aguardando / Paradas há +3 dias / Chegaram hoje / Aviso não visto e busca (apto, loja, nome, código). Cartão: foto, apto, local (🗄️ A-02, 📦 Sala, ❄️ Geladeira, 🧍 P1), status do aviso (Não avisado / Aviso não visto / Visto no app), loja, tempo, destinatário, código de retirada, ENC-nº; Avisar e Entregar.
- **Registrar encomenda:** Apartamento (só habitados), Para (pessoas da unidade), Loja (Mercado Livre, Amazon, Shopee, Correios, Magalu, Loggi, Farmácia, Natura), Tipo (Caixa, Pacote plástico, Envelope, Sacola), Local (só armários livres A-01…A-24, Sala de encomendas, Geladeira, P1 com o porteiro), ☑ Avisar no app agora; foto "gerada automaticamente pela câmera da portaria" (simulada).
- **Entregar encomenda:** foto, Quem está retirando (pessoas autorizadas), Código de retirada (4 dígitos, que o morador vê no app com QR); Confirmar entrega ou Entregar sem código.
- Retiradas recentes: ENC, apto, loja, quem retirou, data/hora.

### Chamados e reclamações

Contador ("4 ativos · 1 fora do prazo"), abas Ativos / Fora do prazo / Concluídos / Todos, + Abrir chamado. Cartão: apto, morador, Ver no 3D, foto, título, protocolo (CH-2611-024 para chamado, RC-2611-006 para reclamação), categoria · local, tipo, prazo ("prazo em 4 dias" / "fora do prazo há 29 h"), descrição, **linha de etapas** Aberto (data/hora) → Em andamento → Concluído, selo 🛡️ "Na garantia da construtora · sem custo para o morador", Responsável (Assistência técnica da construtora, Zeladoria, Síndica), Visita (a agendar ou data/hora); ações ▶ Iniciar / ✓ Concluir e 📅 Agendar visita.

**Abrir chamado:** Apartamento, Tipo (Chamado | Reclamação), Título, Categoria (Hidráulica, Elétrica, Esquadrias, Impermeabilização, Acabamento, Convivência), Local, Descrição, Prazo em horas (padrão 72), Na garantia da construtora? (Sim/Não).

### Financeiro

"Contas de outubro/2026 · condomínio, luz, água e gás"; ações ⬇ Exportar CSV e 💬 Cobrar inadimplentes (lote). KPIs: Emitido R$ 30.116,45, Recebido R$ 27.126,06 (barra), Em atraso atualizado R$ 3.083,81, Inadimplência 23,5% das unidades. Filtros: Todos / Com conta em aberto / Em atraso. Tabela: Apto, Morador, Condomínio, Luz, Água, Gás (cada célula com valor e "pago" ou valor atualizado em vermelho + Marcar pago), Situação (Em dia / N dias), ações Cobrar e CRM.

### Reservas de áreas comuns

Cartões por área com capacidade e taxa: Salão de festas (60 pessoas · R$ 250), Espaço gourmet (24 · R$ 150), Churrasqueira (20 · R$ 120), Quadra poliesportiva (16 · sem taxa), Sala de cinema (12 · sem taxa). **Grade dos próximos 14 dias** (área × dia) com "+" para reservar e o nº do apto nos dias ocupados. Lista de reservas: área, apto, data e horário, status (confirmada | pendente), Confirmar / Cancelar. **Nova reserva:** Área, Apartamento, Data, Início (h), Fim (h).

### Comunicados

"Enviados para o app de 17 apartamentos". Cartão: 📌 Fixado, público (Todos / Proprietários / Inquilinos), autor e tempo, título, texto, **barra de leitura** ("lido por 14 de 17"); Fixar/Desafixar, WhatsApp, Excluir. **Novo comunicado:** Título, Texto, Público, ☑ Fixar.

### Moradores

"17 apartamentos com morador · 42 pessoas", busca por nome ou apartamento. Cartão por unidade: avatar, nome, apto, proprietário/inquilino, desde quando, selos 👥 pessoas, 🐾 pets, 🚗 vaga, 📦 encomendas, 🔧 chamados, 💸 atraso; Abrir CRM e WhatsApp.

### App do morador (prévia)

Modal com moldura de celular: "Olá, Carlos 👋 · Apto 301"; encomendas na portaria com foto, local e **QR code + código de retirada**; Boletos (Condomínio, Luz, Água, Gás com status); Avisos (comunicados). É apenas uma simulação do que o morador veria — não existe app real.

## Recursos transversais

**Notificações (sino, badge 11).** Painel suspenso com "Marcar todas como lidas". Tipos gerados automaticamente a partir dos dados:

| Tipo | Gatilho | Exemplo |
| --- | --- | --- |
| ✨ Novo lead | Cliente criado | "Novo lead: Rafael Siqueira (Site)" |
| ⏳ Reserva vencendo | Reserva de unidade perto da validade | "Reserva do Apto 201 (Vinícius Prado) vence em 2 dias" |
| 🔧 Chamado fora do prazo | SLA estourado | "Vazamento no cano da cozinha · Apto 501 fora do prazo há 29 h" |
| 📦 Encomenda parada | Mais de 3 dias na portaria | "Encomenda Magalu parada há 3 dias · Apto 102" |
| 💸 Conta em atraso | Conta vencida e não paga | "Apto 102 com 1 conta(s) em atraso · R$ 1.463,36" |

**WhatsApp em todo lugar.** Botões abrem o WhatsApp (link `wa.me`) com mensagem pronta: enviar unidade ao cliente (preço, planta, condições), proposta, aviso de encomenda, cobrança, comunicado. Não há integração via API: o envio depende do usuário.

**Documentos gerados no navegador:** Proposta comercial (com planta e quadro de valores, imprimir/PDF), Declaração de quitação ("a unidade 301 … não possui débitos condominiais até outubro/2026", assinada pela síndica com data; Imprimir), imagem do prédio (Salvar imagem) e imagem do apartamento 3D.

**Exportações:** Exportar espelho, Exportar relatório (Geral), Exportar CSV (Financeiro), Exportar dados (JSON) em Ajustes.

**Ajustes (salvos no navegador):**

- Visualização 3D: Brilho das cores nas janelas (halo, liga/desliga), Giro automático ao abrir (liga/desliga), Qualidade Alta / Média / Baixa (na baixa o giro troca de imagem sem transição).
- Condomínio: Nome exibido + Salvar nome.
- Dados: Exportar dados (JSON), ↺ Restaurar demonstração.

## Modelo de dados inferido

São 17 entidades; a **Unidade** é o eixo que liga vendas e condomínio. Os atributos abaixo foram observados nas telas; os marcados com \* são sugeridos para o novo sistema.

| Entidade | Atributos observados | Relacionamentos |
| --- | --- | --- |
| Incorporadora | nome | 1:N Empreendimento |
| Empreendimento | nome, bairro, entrega (mês/ano), situação, nº de andares, unidades por andar, síndico(a), porteiro e turno | N:1 Incorporadora; 1:N Unidade, Planta, Área comum, Comunicado |
| Planta (tipologia) | id (A/B), nome, quartos, suítes, vagas, área m², descrição, imagem, ambientes (nome + m²) | 1:N Unidade |
| Unidade | número, andar, coluna, planta, área, vista, preço de tabela, R$/m², status (disponível, reservado, vendido, bloqueado), vaga de garagem | N:1 Empreendimento, Planta; 1:N Proposta, Reserva, Encomenda, Chamado, Conta, Pessoa, Evento |
| Corretor(a) | id, nome, cor | 1:N Cliente, Proposta, Reserva, Venda |
| Cliente (lead) | nome, telefone, origem, interesse (tipologia), etapa do funil, corretor(a), anotações, data do último movimento, unidade vinculada | N:1 Corretor; 1:N Proposta; 0..1 Reserva |
| Proposta | nº (PR-#####), cliente, unidade, valor de tabela, desconto %, valor proposto, entrada %, nº de parcelas, forma do saldo, corretor(a), criação, validade (7 dias), status | N:1 Cliente, Unidade, Corretor |
| Reserva de unidade | unidade, cliente, corretor(a), criação, validade (48 h / 72 h / 7 dias), prorrogações (+48 h) | N:1 Unidade, Cliente, Corretor |
| Venda\* | unidade, comprador, corretor(a), data, valor, contrato\* | gera Morador e Eventos |
| Morador / Pessoa | nome, papel (titular, cônjuge, filho(a), familiar, funcionária(o), inquilino(a)), proprietário ou inquilino, desde (mês), telefone, e-mail, acesso ao app, autorizado a retirar | N:1 Unidade |
| Pet | nome, espécie | N:1 Unidade |
| Encomenda | código ENC-####, rastreio, loja, tipo, destinatário, local (armário/sala/geladeira/porteiro), foto, chegada, recebido por, código de retirada (4 dígitos), status do aviso (não avisado, não visto, visto), retirada (quem, quando) | N:1 Unidade, Pessoa, Local |
| Local de guarda | id (A-01…A-24, Sala, Geladeira, P1/P2), tipo, ocupado | 0..1 Encomenda |
| Chamado / Reclamação | protocolo (CH-/RC-AAMM-###), tipo, título, categoria, local, descrição, foto, prazo (h), garantia (s/n), responsável, status (aberto, em andamento, concluído), datas por etapa, visita agendada | N:1 Unidade |
| Conta (cobrança) | competência (mês), tipo (condomínio, luz, água, gás), valor, consumo (kWh/m³), vencimento\*, status, data de pagamento | N:1 Unidade |
| Área comum e Reserva de área | área: nome, ícone, capacidade, taxa · reserva: área, unidade, data, início, fim, status (pendente, confirmada) | N:1 Área, Unidade |
| Comunicado | título, texto, público (todos, proprietários, inquilinos), autor, data, fixado, leituras | N:N Pessoa (leitura) |
| Evento (histórico) e Notificação | evento: unidade, tipo (visita, compra, contrato, chaves, mudança), data · notificação: tipo, texto, referência, lida | N:1 Unidade / Usuário |

Campos de configuração (Ajustes) e preferências 3D ficam por usuário. No novo sistema, todas as entidades precisam de `id`, `empreendimento_id` (multi-tenant), `criado_por`, `criado_em` e `atualizado_em` para auditoria.

## Regras de negócio e cálculos

As regras abaixo foram deduzidas conferindo os números exibidos; todas bateram com os valores da demo.

**1. Tabela de preços por andar e vista.** O preço por m² sobe R$ 169 por andar, e a frente mar (Planta A) custa R$ 200/m² a mais que a vista cidade (Planta B). O preço é arredondado para o milhar.

```math
Preco = \mathrm{arred}_{1000}\big(Area \times (14169 + 169 \times (andar - 1) + 200 \times frenteMar)\big)
```

Conferência: Apto 101 (A) = 98 × 14.369 ≈ R$ 1.408.000; Apto 103 (B) = 74 × 14.169 ≈ R$ 1.049.000; Apto 801 (A) = 98 × 15.552 ≈ R$ 1.524.000.

**2. Simulação da proposta.** Valor final = tabela × (1 − desconto). Entrada = E% do valor final (padrão 20%). As parcelas até as chaves somam 15% do restante, divididas em N meses (padrão 36). O saldo (85% do restante) vai para financiamento bancário ou direto com a construtora. Ex.: 1.524.000 → entrada 304.800; 15% × 1.219.200 / 36 = 5.080,00 por mês; saldo 1.036.320.

**3. Multa e juros sobre contas em atraso.** Multa de 2% + juros de 1% ao mês pro rata die sobre o valor original.

```math
Atualizado = Valor \times \left(1 + 0{,}02 + 0{,}01 \times \frac{dias}{30}\right)
```

Conferência: 1.421,20 com 29 dias = 1.463,36 (Apto 102); com 38 dias = 1.467,63 (Apto 501).

**4. Demais regras e parâmetros observados:**

| Regra | Parâmetro na demo |
| --- | --- |
| Validade da reserva de unidade | 48 h, 72 h (padrão) ou 7 dias; prorrogação em blocos de +48 h; alerta "vencem em 24 h" no dashboard |
| Validade da proposta | 7 dias a partir da emissão |
| Conversão do funil | vendidos ÷ (vendidos + clientes no funil, inclusive perdidos) = 17 ÷ 39 = 44% |
| Inadimplência | unidades com conta vencida ÷ unidades habitadas = 4 ÷ 17 = 23,5% |
| Taxa de condomínio | valor fixo por planta: A R$ 1.421,20, B R$ 1.104,80 (outubro/2026) |
| Encomenda "parada" | mais de 3 dias na portaria → aba própria + notificação |
| Código de retirada | 4 dígitos por encomenda, exibido no app com QR; entrega sem código é permitida (exceção) |
| Retirada | só por pessoas da unidade com "✓ Retira" |
| Local de guarda | 24 armários + sala + geladeira (perecíveis/farmácia) + com o porteiro; o formulário só oferece armários livres |
| SLA de chamado | prazo em horas definido na abertura (padrão 72 h); vira "fora do prazo" com contagem de horas |
| Garantia | chamado na garantia → responsável = assistência técnica da construtora, sem custo ao morador |
| Protocolos | proposta PR-#####; encomenda ENC-####; chamado CH-AAMM-###; reclamação RC-AAMM-### |
| Reserva de área comum | janela de 14 dias na grade; status pendente → confirmada; taxa por área (de zero a R$ 250) |
| Comunicado | público-alvo filtra quem recebe; métrica "lido por X de Y" |
| Quitação | emitida quando não há débito até a competência atual, assinada pela síndica |
| Selos no prédio | 📦 encomendas aguardando, 🔧 chamados ativos, 💸 qualquer conta em atraso |

## Inconsistências e lacunas encontradas

Foram encontradas 7 inconsistências de dados e 16 lacunas funcionais; nenhuma impede a demo, mas todas precisam estar resolvidas num produto real.

**Inconsistências de dados (bugs ou falta de integridade):**

| # | Onde | O que acontece | Causa provável / correção |
| --- | --- | --- | --- |
| 1 | Geral × Clientes | Funil diz "22 em atendimento"; o kanban diz "19 clientes em atendimento" | Um conta "Perdido", o outro não. Definir uma única regra de cálculo |
| 2 | Clientes × Unidades | 3 clientes na etapa Reserva, mas só 1 unidade reservada (Camila Ferreira e Camila Teixeira sem apto) | Etapa do CRM não está amarrada ao status da unidade. Exigir unidade ao mover para Reserva |
| 3 | Propostas | Proposta PR-26115 "aceita" e unidade 201 apenas reservada; outras propostas abertas ficam sem vínculo com a reserva | Aceite deve disparar reserva/venda automaticamente |
| 4 | Moradores | Vaga do Apto 501 = "07-14", fora do padrão G1-xx / G2-xx | Cadastro de vagas como entidade com validação |
| 5 | Apto 301 | Encomenda ENC-1040 mostra "Retirada: 2026" (é o código de retirada, não um ano) e o código coincide com o ano | Rótulo ambíguo; gerar códigos aleatórios e rotular "Código" |
| 6 | Financeiro | 303 e 702 aparecem com 38 dias de atraso, mas a conta em aberto é de água/gás; o atraso não mostra vencimento | Exibir competência e vencimento por conta |
| 7 | Reservas de área | AGO marcada no salão de festas em 20/11 (comunicado), mas a grade não mostra o salão ocupado nesse dia | Eventos do condomínio devem bloquear a agenda |

**Lacunas funcionais:**

- Sem autenticação, perfis ou permissões: porteiro vê o financeiro, corretor vê chamados.
- Sem backend: dados só no navegador, sem colaboração entre usuários nem histórico de alterações.
- Um único empreendimento; o dashboard já prevê vários, mas não há cadastro nem seletor.
- Sem cadastro de empreendimento, plantas, unidades, tabela de preços, corretores, áreas comuns ou armários (tudo vem do arquivo de dados).
- **Portaria sem controle de visitantes**, prestadores e entregadores, apesar do título "encomendas e visitantes".
- Foto da encomenda simulada; sem câmera real nem leitura de código de barras/etiqueta.
- Financeiro sem geração de boletos/Pix, conciliação bancária, acordos, prestação de contas, rateio de despesas ou leitura de medidores.
- Vendas sem contrato, assinatura digital, análise de crédito, fluxo de pagamento pós-venda (parcelas até as chaves), comissões ou distrato.
- CRM sem agenda de visitas/tarefas, histórico de interações, motivo de perda, e-mail, nem captura automática de leads (site, portais, Meta).
- Chamados sem anexos do morador, chat, avaliação do atendimento, custos ou fornecedores.
- Reservas sem regras (antecedência, limite por mês, bloqueio de inadimplente, lista de convidados, termo de uso), e a taxa não vira cobrança.
- Sem assembleias, enquetes, documentos do condomínio (regimento, atas), achados e perdidos, ocorrências/multas, manutenção preventiva.
- App do morador é só uma prévia; não há portal do comprador nem do morador.
- WhatsApp apenas por link (sem API, sem registro do que foi enviado); notificações sem push/e-mail.
- Exportações limitadas (sem PDF do espelho com layout, sem relatórios agendados).
- Acessibilidade e responsividade não verificadas a fundo; navegação depende de emojis como ícones e de cor para status.

## Requisitos para o novo sistema

O novo sistema deve manter tudo o que o Prisma faz ("Paridade") e acrescentar as melhorias ("Melhoria"). Prioridade: P1 = MVP, P2 = segunda fase, P3 = evolução.

### Requisitos funcionais

| ID | Módulo | Requisito | Origem | Prioridade |
| --- | --- | --- | --- | --- |
| RF-01 | Plataforma | Login com e-mail/senha e SSO, recuperação de senha, 2FA opcional | Melhoria | P1 |
| RF-02 | Plataforma | Perfis e permissões por papel (admin, gestor comercial, corretor, imobiliária parceira, síndico, administradora, porteiro, zelador, morador) e por empreendimento | Melhoria | P1 |
| RF-03 | Plataforma | Multi-empreendimento e multi-empresa, com seletor no topo | Melhoria | P1 |
| RF-04 | Cadastros | Empreendimento, torres/blocos, andares, plantas (com ambientes e imagens), unidades, vagas, depósitos, corretores, áreas comuns, armários | Melhoria | P1 |
| RF-05 | Cadastros | Tabela de preços versionada por mês, com regra paramétrica (base por m², incremento por andar, ágio por vista/posição) e reajuste por índice (INCC) | Melhoria | P1 |
| RF-06 | Espelho 3D | Prédio por sequência de imagens + máscaras, janelas coloridas por status, clique abre a unidade, deep link por unidade | Paridade | P1 |
| RF-07 | Espelho 3D | Câmeras (livre, aérea, topo, lados, frente, fundos), zoom, giro automático, dia/noite, salvar imagem, tela cheia, centralizar | Paridade | P1 |
| RF-08 | Espelho 3D | Filtros por planta, status, faixa de preço, andar, vista e corretor; legenda com contadores | Paridade + Melhoria | P1 |
| RF-09 | Espelho 3D | Espelho em grade (andar × coluna) e exportação em PDF com layout e data da tabela | Paridade + Melhoria | P1 |
| RF-10 | Espelho 3D | Modo público (link para cliente) sem dados internos, só disponíveis e preços autorizados | Melhoria | P2 |
| RF-11 | Espelho 3D | Pipeline de importação de renders e máscaras (upload das sequências e mapeamento unidade ↔ cor da máscara) | Melhoria | P2 |
| RF-12 | Unidade | Ficha por status (disponível, reservada, vendida/habitada, bloqueada) com ações contextuais | Paridade | P1 |
| RF-13 | Unidade | Bloqueio para venda com motivo obrigatório e responsável | Paridade + Melhoria | P1 |
| RF-14 | Unidade | Apartamento 3D com ambientes e áreas; tour 360° e opções de personalização (acabamentos) | Paridade + Melhoria | P2 |
| RF-15 | Reserva | Reserva com validade (48 h / 72 h / 7 dias), prorrogação, cancelamento, expiração automática e fila de espera | Paridade + Melhoria | P1 |
| RF-16 | Reserva | Impedir duas reservas na mesma unidade (bloqueio transacional) e amarrar a etapa "Reserva" do CRM à unidade | Melhoria | P1 |
| RF-17 | Proposta | Simulador (desconto, entrada, parcelas, balões, saldo bancário ou direto) com fluxo de pagamento mês a mês e correção | Paridade + Melhoria | P1 |
| RF-18 | Proposta | Alçada de desconto: acima do limite do corretor exige aprovação do gestor | Melhoria | P1 |
| RF-19 | Proposta | Documento PDF com marca, planta e validade; envio por WhatsApp/e-mail; status enviada, em análise, aceita, recusada, expirada; aceite gera reserva/venda | Paridade + Melhoria | P1 |
| RF-20 | Venda | Fechamento de venda com contrato gerado por modelo, assinatura digital, análise de crédito e checklist de documentos | Melhoria | P2 |
| RF-21 | Venda | Comissões por corretor/imobiliária, distrato e cessão de direitos | Melhoria | P2 |
| RF-22 | CRM | Kanban arrastável com etapas configuráveis, origem, interesse, corretor, anotações | Paridade | P1 |
| RF-23 | CRM | Linha do tempo de interações, tarefas e agenda de visitas, motivo de perda obrigatório, distribuição de leads (roleta) | Melhoria | P1 |
| RF-24 | CRM | Captura automática de leads (site, portais, Meta Lead Ads, WhatsApp) e deduplicação | Melhoria | P2 |
| RF-25 | Dashboard | KPIs (VGV lançado/vendido, estoque, reservas, conversão), vendas por mês, funil, ranking, por empreendimento | Paridade | P1 |
| RF-26 | Dashboard | Filtros por período/empreendimento/corretor, velocidade de vendas (VSO), ticket médio, desconto médio, metas | Melhoria | P2 |
| RF-27 | Portaria | Registrar encomenda (apto, destinatário, loja, tipo, local livre, foto real pela câmera, aviso no app) | Paridade + Melhoria | P1 |
| RF-28 | Portaria | Leitura de etiqueta/código de barras por OCR para preencher destinatário e rastreio | Melhoria | P3 |
| RF-29 | Portaria | Entrega com código/QR, pessoa autorizada, assinatura ou foto de quem retira; exceção "sem código" com justificativa registrada | Paridade + Melhoria | P1 |
| RF-30 | Portaria | Controle de visitantes e prestadores (pré-autorização pelo morador, QR de acesso, histórico) e livro de ocorrências | Melhoria | P2 |
| RF-31 | Portaria | Turnos e passagem de plantão, indicadores (aguardando, paradas +3 dias, chegaram hoje, avisos não vistos), aviso em lote | Paridade | P1 |
| RF-32 | Chamados | Abertura pelo morador ou síndico, tipo, categoria, local, fotos, SLA em horas, garantia, responsável, visita agendada, etapas | Paridade + Melhoria | P1 |
| RF-33 | Chamados | Chat no chamado, avaliação ao concluir, custo e fornecedor, regra de garantia por sistema construtivo e prazo legal | Melhoria | P2 |
| RF-34 | Financeiro | Contas por competência (condomínio, luz, água, gás), multa 2% + juros 1% a.m. pro rata, marcar pago, cobrar, inadimplência, exportar CSV | Paridade | P1 |
| RF-35 | Financeiro | Emissão de boleto/Pix com baixa automática, conciliação bancária, acordos, rateio por fração ideal, leitura de medidores, prestação de contas | Melhoria | P2 |
| RF-36 | Financeiro | Declaração de quitação e 2ª via com validação por QR | Paridade + Melhoria | P1 |
| RF-37 | Reservas | Áreas com capacidade e taxa, grade de 14 dias, pendente/confirmada, cancelar | Paridade | P1 |
| RF-38 | Reservas | Regras por área (antecedência, limite, horários, bloqueio de inadimplente), lista de convidados, taxa lançada no boleto, checklist de vistoria | Melhoria | P2 |
| RF-39 | Comunicados | Público-alvo, fixar, leitura ("lido por X de Y"), WhatsApp, excluir | Paridade | P1 |
| RF-40 | Comunicados | Agendamento, anexos, push/e-mail, enquetes e assembleias virtuais com votação por fração | Melhoria | P2 |
| RF-41 | Moradores | Pessoas, papéis, autorizações (app, retirada), pets, veículos, vagas, mudança (agendamento) | Paridade + Melhoria | P1 |
| RF-42 | Unidade | Linha do tempo única da unidade: visita → compra → contrato → chaves → mudança → eventos do condomínio | Paridade | P1 |
| RF-43 | App | App real do morador/comprador (PWA ou nativo): encomendas com QR, boletos/Pix, avisos, chamados, reservas, visitantes, andamento da obra | Melhoria | P2 |
| RF-44 | Transversal | Notificações in-app, push e e-mail com regras configuráveis (lead novo, reserva vencendo, SLA, encomenda parada, atraso) | Paridade + Melhoria | P1 |
| RF-45 | Transversal | WhatsApp via API oficial (templates aprovados, registro do envio e da resposta) mantendo a opção de link | Melhoria | P2 |
| RF-46 | Transversal | Busca global (unidade, pessoa, protocolo), exportações (CSV, XLSX, PDF) e relatórios agendados | Melhoria | P2 |
| RF-47 | Transversal | Trilha de auditoria (quem alterou o quê e quando) em preços, status, pagamentos e entregas | Melhoria | P1 |
| RF-48 | Integrações | API pública e webhooks; integrações com ERP de incorporação, bancos, portais imobiliários e controle de acesso | Melhoria | P3 |

### Requisitos não funcionais

| ID | Categoria | Requisito |
| --- | --- | --- |
| RNF-01 | Desempenho | Primeira imagem do prédio em até 2 s em 4G; carregamento progressivo dos quadros; qualidade adaptativa (alta/média/baixa) como já existe |
| RNF-02 | Responsividade | Todas as telas utilizáveis em celular e tablet (portaria e corretor no plantão usam tablet) |
| RNF-03 | Segurança | HTTPS, senhas com hash forte, sessões expiráveis, isolamento de dados por empresa e empreendimento |
| RNF-04 | LGPD | Base legal e consentimento para leads, minimização de dados, direito de exclusão/portabilidade, fotos de encomendas com retenção limitada |
| RNF-05 | Disponibilidade | 99,5% mensal; backups diários com teste de restauração |
| RNF-06 | Consistência | Regras de integridade no servidor (uma reserva por unidade, etapa do CRM coerente com o status da unidade) |
| RNF-07 | Acessibilidade | WCAG 2.1 AA: status não depende só de cor, ícones com texto alternativo, navegação por teclado |
| RNF-08 | Tempo real | Mudanças de status refletidas para todos os usuários em poucos segundos (WebSocket), evitando venda duplicada |
| RNF-09 | Internacionalização | Moeda, datas e textos parametrizáveis (pt-BR padrão) |
| RNF-10 | Observabilidade | Logs estruturados, métricas e alertas de erro |

## Roadmap sugerido

A Fase 1 já entrega tudo o que o Prisma faz hoje, mas com login, banco de dados e as regras de integridade; as fases seguintes acrescentam o que o Prisma só simula (app, boletos, contratos) e as integrações. Os prazos de cada fase dependem do tamanho do time e ficam em aberto.

```mermaid
flowchart LR
    F1["**Fase 1 · MVP** — Operar com dados reais<br/>Login, perfis, multiempresa<br/>Cadastros e tabela de preços<br/>Espelho 3D, reserva, proposta<br/>CRM kanban e dashboard<br/>Portaria, chamados, finanças<br/>Comunicados e moradores<br/>Auditoria e notificações"]
    F2["**Fase 2 · V2** — Fechar o ciclo digital<br/>App do morador (PWA)<br/>Boleto e Pix com baixa<br/>Contrato e assinatura digital<br/>WhatsApp via API oficial<br/>Visitantes; regras de reserva<br/>Espelho público p/ cliente<br/>Importação de renders"]
    F3["**Fase 3 · V3** — Escalar e integrar<br/>OCR de etiquetas<br/>Assembleias e enquetes<br/>Captura automática de leads<br/>Comissões e distrato<br/>API, webhooks, ERP<br/>Tour 360° e acabamentos<br/>Relatórios agendados"]
    F1 -->|"Marco: 1º empreendimento real em operação"| F2
    F2 -->|"Marco: moradores usando o app e o Pix"| F3
```

Os requisitos P1, P2 e P3 da seção anterior correspondem às Fases 1, 2 e 3. Cada marco só é cruzado quando o anterior está em uso real.

**Pontos em aberto para decidir antes de começar:**

- [ ] Público principal: incorporadora (vendas primeiro) ou administradora de condomínio (gestão primeiro)?
- [ ] Manter o 3D por imagens pré-renderizadas (fotorrealista, exige renders por empreendimento) ou migrar para modelo 3D em tempo real (BIM/glTF, mais flexível, mais pesado)?
- [ ] Stack do backend e hospedagem (ex.: Node/NestJS ou Laravel + PostgreSQL) e se o app do morador será PWA ou nativo.
- [ ] Gateway de pagamentos e banco para boletos/Pix, e provedor de assinatura digital.

---

# Parte 2 — Guia de execução do projeto

Este guia transforma a análise do Prisma num plano de execução em 7 etapas (0 a 6). Ele diz o que criar em cada momento, o que precisa estar pronto antes e quando cada peça pode ser considerada concluída.

## Como usar este guia

1. Siga as etapas na ordem. Cada uma termina num **marco**: só avance quando os itens do marco estiverem marcados.
2. Cada peça tem uma frase **"Peça para o Claude"**: copie e cole numa conversa comigo, junto com este arquivo ou o link do documento. Eu leio a análise e este guia e produzo a peça.
3. Marque as caixas `[ ]` → `[x]` conforme avança; o arquivo vira o painel de status do projeto.
4. Registre as decisões tomadas nas próprias seções. Elas alimentam as etapas seguintes.

**Importante sobre a continuidade:** eu não guardo memória entre conversas diferentes. Por isso **este documento é a memória do projeto**. Ao retomar, abra uma conversa, anexe este arquivo (ou cole o link do documento) e diga em que etapa está — por exemplo: *"Estamos na Etapa 2 do Guia de execução; leia o documento e me diga o próximo passo."*

## Visão das etapas

```mermaid
flowchart LR
    E0["Etapa 0<br/>Decisões e escopo"] -->|M0| E1["Etapa 1<br/>Descoberta com o cliente"]
    E1 -->|M1| E2["Etapa 2<br/>Identidade e protótipo"]
    E2 -->|M2| E3["Etapa 3<br/>Especificação técnica"]
    E3 -->|M3| E5["Etapa 5<br/>MVP em ciclos"]
    E5 -->|M5| E6["Etapa 6<br/>Piloto e entrega"]
    E6 -->|M6| FIM(("Fase 2"))
    E1 -.->|começa já| E4["Etapa 4<br/>3D a partir de imagens<br/>prova de conceito → caderno → renders reais"]
    E4 -.->|M4 · entra no ciclo 3| E5
```

As etapas 0, 1, 2, 3, 5 e 6 seguem em sequência, cada uma fechando num marco. A Etapa 4 (o 3D) começa junto com a descoberta, porque é o maior risco técnico e depende de terceiros (estúdio de renders); ela se junta ao desenvolvimento no ciclo 3.

## Quando criar cada peça

São 20 peças no total. A ordem importa: cada uma usa o resultado das anteriores.

| # | Peça | Etapa | Precisa antes | Formato | Pronta quando |
| --- | --- | --- | --- | --- | --- |
| 1 | Registro de decisões | 0 | Esta análise | Seção deste documento | As 4 decisões em aberto respondidas |
| 2 | Escopo e proposta do projeto para o cliente | 0 | Peça 1 | Apresentação (Slides) | Cliente aprovou escopo do MVP |
| 3 | Roteiro de entrevistas | 1 | Peça 2 | Documento | Perguntas por perfil (diretor, corretor, síndico, porteiro, morador) |
| 4 | Checklist de materiais do cliente | 1 | Peça 2 | Lista neste documento | Todos os itens recebidos ou com data |
| 5 | Perfis e jornadas | 1 | Entrevistas feitas | Quadro (Whiteboard) | Jornada de cada perfil validada |
| 6 | Identidade visual (design system) | 2 | Marca do cliente | Design System | Cores, tipografia, componentes aprovados |
| 7 | Protótipo das telas | 2 | Peças 5 e 6 | Design | Cliente clicou e aprovou o fluxo do MVP |
| 8 | Arquitetura técnica | 3 | Decisão de stack | Documento + diagrama | Componentes, hospedagem e segurança definidos |
| 9 | Modelo de banco de dados | 3 | Peça 8 | Arquivo SQL + diagrama | Tabelas, chaves e regras de integridade |
| 10 | Contrato da API | 3 | Peças 7 e 9 | Arquivo OpenAPI | Todas as telas do protótipo atendidas |
| 11 | Backlog com critérios de aceite | 3 | Peças 7 e 10 | Planilha (Sheets) | Cada RF P1 virou histórias testáveis |
| 12 | Prova de conceito do 3D | 4 (já na etapa 1) | Imagens de teste | Página web | Gira, clica e colore por status no celular |
| 13 | Caderno de especificação dos renders | 4 | Peça 12 aprovada | Documento | Estúdio confirmou que consegue entregar |
| 14 | Planilha de importação de dados | 5 | Peça 9 | Planilha (Sheets) | Unidades, plantas e preços reais preenchidos |
| 15 | Visualizador 3D de produção | 5 | Peças 12 e 13 + renders | Código | Renders reais carregando com máscaras |
| 16 | Código dos módulos do MVP | 5 | Peças 10 e 11 | Código | Histórias do ciclo aceitas |
| 17 | Plano de testes | 5 | Peça 11 | Planilha (Sheets) | Casos de teste por critério de aceite |
| 18 | Painel do piloto | 6 | Sistema no ar | Dashboard | Métricas de uso e de vendas visíveis |
| 19 | Manual e treinamento | 6 | Sistema estável | Documento + Slides | Cada perfil sabe fazer suas tarefas |
| 20 | Apresentação de entrega | 6 | Piloto concluído | Apresentação (Slides) | Resultados do piloto e plano da Fase 2 |

## Etapa 0 — Decisões e escopo

Antes de qualquer tela ou código, decida para quem é o produto e o que entra no MVP. Uma decisão errada aqui custa mais que qualquer outra.

**Peça 1 · Registro de decisões** — responda e anote a resposta ao lado de cada item:

- [ ] Cliente-alvo principal: incorporadora/construtora (vendas primeiro) ou administradora/síndico (condomínio primeiro)?
- [ ] Empreendimento piloto: qual é, em que fase está (lançamento, obra, entregue) e quantas unidades tem?
- [ ] 3D: renders a partir do projeto, drone num prédio pronto, ou fachada clicável como MVP? (ver Etapa 4)
- [ ] Stack e hospedagem (ex.: Node/NestJS ou Laravel + PostgreSQL; app do morador PWA ou nativo)
- [ ] Banco/gateway para boleto e Pix e provedor de assinatura digital (podem ficar para a Fase 2)
- [ ] Quem desenvolve: time próprio, freelancers ou fábrica de software — e o orçamento

> Peça para o Claude: *"Leia a análise e me ajude a decidir os itens da Etapa 0: liste prós, contras e custo de cada opção para o meu caso: [descreva o cliente]."*

**Peça 2 · Escopo e proposta para o cliente** — apresentação com o problema do cliente, o que o MVP entrega (RF P1), o que fica para depois, os diferenciais, o cronograma por etapas e o que o cliente precisa fornecer.

> Peça para o Claude: *"Com base nas decisões da Etapa 0, crie a apresentação de escopo do MVP para o cliente [nome]."*

**Marco 0:**

- [ ] Decisões registradas
- [ ] Escopo do MVP aprovado pelo cliente

## Etapa 1 — Descoberta com o cliente

O objetivo é trocar os dados fictícios do Prisma pela realidade do seu cliente: como ele vende, como o condomínio funciona e o que dói hoje.

**Peça 3 · Roteiro de entrevistas** — 30 a 45 minutos por perfil: diretor comercial, corretor, gerente de vendas, síndico/administradora, porteiro e 2 ou 3 moradores. Foco no que fazem hoje, em que ferramenta, e o que mais atrasa.

> Peça para o Claude: *"Crie o roteiro de entrevistas da Etapa 1 para estes perfis: [lista]."*

**Peça 4 · Checklist de materiais a pedir ao cliente:**

- [ ] Projeto arquitetônico em 3D (Revit, SketchUp ou ArchiCAD) ou contato do estúdio que fez as maquetes eletrônicas
- [ ] Plantas baixas de cada tipologia (PDF/DWG) e plantas humanizadas, se existirem
- [ ] Lista de unidades: número, andar, posição, planta, área privativa, vagas, vista, fração ideal
- [ ] Tabela de preços vigente, regras de reajuste (INCC) e política de descontos/alçadas
- [ ] Condições de pagamento padrão (entrada, parcelas, balões, financiamento) e modelo de proposta atual
- [ ] Lista de corretores/imobiliárias e regras de comissão
- [ ] Situação comercial atual (vendidas, reservadas, bloqueadas) e base de leads existente
- [ ] Logo, cores e fontes da marca do empreendimento e da incorporadora
- [ ] Se já entregue: lista de moradores, áreas comuns e regras, armários, regimento interno, modelo de cobrança
- [ ] Ferramentas usadas hoje (CRM, ERP, planilhas, app de condomínio) e o que precisa integrar

**Peça 5 · Perfis e jornadas** — um quadro com a jornada de cada perfil (do lead ao morador) e os pontos de dor marcados. É a base do protótipo.

> Peça para o Claude: *"Com as notas das entrevistas [cole aqui], monte os perfis e as jornadas da Etapa 1 num Whiteboard."*

**Em paralelo, já nesta etapa:** peça a **Prova de conceito do 3D** (Peça 12, Etapa 4). Ela tira o maior risco técnico do projeto cedo e impressiona o cliente na apresentação seguinte.

**Marco 1:**

- [ ] Entrevistas feitas
- [ ] Materiais recebidos
- [ ] Jornadas validadas com o cliente

## Etapa 2 — Identidade e protótipo das telas

O cliente precisa ver e clicar no sistema antes de uma linha de código. Mudar um protótipo custa horas; mudar código custa semanas.

**Peça 6 · Identidade visual (design system)** — cores (incluindo as cores de status: disponível, reservado, vendido, bloqueado, atraso), tipografia, espaçamentos, botões, cartões, chips, tabelas e modais. Evite copiar o visual do Prisma: use a marca do cliente.

> Peça para o Claude: *"Crie o design system do projeto com a marca [logo/cores], incluindo cores de status para o espelho de vendas."*

**Peça 7 · Protótipo** — nesta ordem, que segue o valor para o cliente:

1. Espelho 3D com o painel do empreendimento e a ficha da unidade disponível (versão desktop e tablet do plantão)
2. Simulador de proposta e documento da proposta
3. Reserva da unidade e a ficha da unidade reservada
4. CRM kanban e a ficha do cliente com linha do tempo
5. Dashboard geral
6. Portaria (registrar e entregar encomenda) em tablet
7. Chamados, Financeiro, Reservas, Comunicados, Moradores
8. App do morador (celular): encomendas com QR, boletos, avisos
9. Login e gestão de usuários e permissões

> Peça para o Claude: *"Crie o protótipo da tela [nº e nome] do Guia de execução, com o design system do projeto e os requisitos da análise."* (uma ou duas telas por pedido dá melhor resultado)

**Marco 2:**

- [ ] Design system aprovado
- [ ] Protótipo do MVP clicado e aprovado pelo cliente
- [ ] Ajustes anotados

## Etapa 3 — Especificação técnica

Aqui o protótipo aprovado vira instruções que qualquer desenvolvedor consegue seguir sem adivinhar.

**Peça 8 · Arquitetura técnica** — frontend, backend, banco, armazenamento de imagens (renders, fotos de encomendas), tempo real (WebSocket para o espelho não vender a mesma unidade duas vezes), autenticação, multiempresa, notificações, filas e hospedagem; segurança e LGPD.

> Peça para o Claude: *"Escreva a arquitetura técnica do projeto com a stack [escolhida na Etapa 0], com diagrama."*

**Peça 9 · Modelo de banco de dados** — parte das 17 entidades da análise; inclui as regras que faltam no Prisma: uma reserva ativa por unidade, etapa do CRM ligada ao status da unidade, auditoria em preços, status e pagamentos.

> Peça para o Claude: *"Gere o modelo de banco (SQL para PostgreSQL + diagrama) a partir do modelo de dados da análise."*

**Peça 10 · Contrato da API** — cada tela do protótipo mapeada para os endpoints que ela usa, em OpenAPI.

**Peça 11 · Backlog com critérios de aceite** — cada requisito P1 dividido em histórias ("Como corretor, quero reservar uma unidade…") com critérios testáveis e estimativa. Exemplo de critério: *"Ao confirmar a reserva, a unidade fica Reservada para todos os usuários em até 3 segundos e o cliente vai para a etapa Reserva."*

> Peça para o Claude: *"Monte o backlog do MVP em planilha, com histórias, critérios de aceite e prioridade, a partir dos RF P1 da análise."*

**Marco 3:**

- [ ] Arquitetura revisada por quem vai desenvolver
- [ ] Banco e API fechados
- [ ] Backlog estimado e ordenado

## Etapa 4 — O 3D a partir de imagens

Sim, é possível criar o 3D a partir de imagens, e é assim que o Prisma faz. O prédio "3D" são fotos do prédio girando; para cada foto existe uma **máscara** em que cada apartamento tem uma cor lisa e única. O navegador mostra a foto e consulta a máscara: a cor do pixel clicado diz qual é o apartamento, e colorir por status é pintar só os pixels daquela cor.

```mermaid
flowchart LR
    M["Modelo 3D do projeto<br/>(Revit / SketchUp / ArchiCAD)"] --> R1["Render bonito<br/>WebP · 1 quadro a cada 2°–10°"]
    M --> R2["Render máscara<br/>PNG · cor lisa por unidade"]
    R1 --> V["Visualizador no navegador"]
    R2 --> V
    V --> C["Clique → lê a cor da máscara → abre a unidade"]
    V --> S["Status → pinta os pixels daquela cor"]
```

### Escolha do caminho (decisão da Etapa 0)

| Caminho | Quando usar | De onde vêm as imagens | De onde vem a máscara | Esforço |
| --- | --- | --- | --- | --- |
| 1 · Renders do projeto | Prédio na planta ou em obra (vendas) | Estúdio de maquete eletrônica renderiza o modelo 3D girando (Lumion, D5, Twinmotion, Blender) | Mesma câmera, segundo render com as unidades pintadas em cores lisas — automático | Alto na primeira vez; resultado mais bonito |
| 2 · Drone | Prédio já construído (condomínio) | Vídeo de drone em órbita; os quadros viram a sequência | Desenhada em alguns ângulos e interpolada, ou gerada por um modelo 3D simples da fachada alinhado ao vídeo | Médio; máscara é a parte trabalhosa |
| 3 · Fachada clicável | Validar rápido e barato (MVP) | Uma a quatro fotos ou renders estáticos da fachada | Polígonos desenhados sobre cada apartamento | Baixo; não gira |

IA que gera 3D a partir de fotos (Gaussian Splatting, fotogrametria) ainda não separa as unidades de forma limpa; acompanhe, mas não use como base.

O **apartamento em 3D** (planta humanizada com cômodos clicáveis) é outra peça: pode ser feito com Three.js a partir da planta baixa, como no Prisma, ou com um render pronto com os cômodos marcados como áreas clicáveis.

### Peça 12 · Prova de conceito (fazer cedo, já na Etapa 1)

Uma página que carrega uma sequência de imagens com máscaras e demonstra: girar arrastando, clicar numa janela e abrir a unidade, colorir por status, trocar dia e noite e funcionar bem num celular comum. Pode começar com um prédio de teste montado no Blender, sem depender do cliente.

> Peça para o Claude: *"Crie a prova de conceito do visualizador 3D da Etapa 4: sequência de imagens + máscaras, giro, clique e cores por status."*

### Peça 13 · Caderno de especificação dos renders (para o estúdio)

Recomendações iniciais, a confirmar na prova de conceito:

| Item | Especificação recomendada |
| --- | --- |
| Sequências | Giro completo de 360° na altura do observador; vista aérea; vista de topo; aproximação da fachada principal. Cada uma em dia e noite (ou fim de tarde) |
| Passo do giro | Um quadro a cada 2° (180 quadros) para o giro suave, como o Prisma; ou a cada 10° (36 quadros) numa versão leve |
| Resolução | 2560×1440 para desktop e uma versão 1280×720 para celular |
| Formato da foto | WebP, qualidade ajustada para cada quadro ficar leve; nomes `seq/{vista}/{angulo com 3 dígitos}.webp` |
| Máscara | PNG sem compressão com perdas, mesma câmera e mesma resolução, **sem antialiasing**, sem luz, sombra ou reflexo: só cores lisas (material de emissão) |
| Cor de cada unidade | Codificar a unidade na cor, por exemplo R = andar, G = coluna, B = torre. Fundo e partes comuns em preto |
| O que pintar | Toda a área visível da unidade na fachada (vidros, varanda, guarda-corpo), não só o vidro |
| Consistência | Nenhuma mudança de câmera, lente ou geometria entre a foto e a máscara; árvores e carros não podem tapar unidades na máscara |
| Apartamento por dentro | Planta humanizada vista de cima ou em perspectiva por tipologia, com uma máscara por ambiente (sala, suítes…) para clicar nos cômodos |
| Entregáveis extras | Imagens estáticas para a proposta em PDF e para o modo público do espelho |

> Peça para o Claude: *"Transforme a especificação da Etapa 4 num caderno de encomenda para o estúdio de renders do empreendimento [nome], com [nº] andares e [nº] unidades."*

**Marco 4:**

- [ ] Prova de conceito aprovada no celular
- [ ] Estúdio contratado com o caderno
- [ ] Primeira sequência real com máscara validada

## Etapa 5 — Desenvolvimento do MVP

Desenvolva em ciclos curtos (1 a 2 semanas), cada um terminando com algo que o cliente consegue usar e aprovar. A ordem abaixo entrega primeiro o que gera receita para o cliente.

| Ciclo | Entrega | Aceite pelo cliente |
| --- | --- | --- |
| 1 | Base: login, perfis, empresas e empreendimentos, cadastros; importação pela planilha (Peça 14); auditoria | Cliente entra e vê o empreendimento real cadastrado |
| 2 | Espelho em grade + tabela de unidades + tabela de preços | Status e preços batem com a planilha dele |
| 3 | Visualizador 3D de produção (Peça 15) ligado aos status, com tempo real | Duas pessoas veem a mesma reserva aparecer ao mesmo tempo |
| 4 | Reserva, proposta (simulador, PDF, alçada de desconto), fechar venda | Uma venda completa feita do início ao fim |
| 5 | CRM kanban, linha do tempo, tarefas, notificações; dashboard | Corretores usam no plantão por uma semana |
| 6 | Condomínio: moradores, portaria, chamados | Porteiro registra e entrega encomendas no tablet |
| 7 | Financeiro básico, reservas de áreas, comunicados; ajustes finais | Lista de pendências do piloto zerada |

Se o foco decidido na Etapa 0 for condomínio, inverta: ciclos 6 e 7 vêm logo após o ciclo 2.

**Peça 14 · Planilha de importação** — colunas exatas do banco, com validação, para o cliente preencher unidades, plantas, preços e situação comercial.

**Peças 15 e 16 · Código** — peça uma história ou um módulo por vez, sempre com este documento e a história do backlog.

> Peça para o Claude: *"Implemente a história [ID] do backlog, seguindo a arquitetura e o contrato da API do projeto."*

**Peça 17 · Plano de testes** — um caso de teste por critério de aceite, incluindo os casos que o Prisma erra (duas reservas na mesma unidade, cliente em Reserva sem unidade, encomenda entregue sem código sem justificativa).

**Marco 5:**

- [ ] Todos os RF P1 aceitos
- [ ] Testes passando
- [ ] Sistema no ar em ambiente de produção com backup

## Etapa 6 — Piloto e entrega

Coloque o sistema para uso real no empreendimento piloto por algumas semanas antes de vender para outros clientes.

- [ ] Treinar cada perfil com o manual (Peça 19): corretor, gestor, síndico, porteiro, morador
- [ ] Acompanhar o painel do piloto (Peça 18): usuários ativos, reservas e vendas pelo sistema, tempo de entrega de encomendas, chamados no prazo, inadimplência
- [ ] Coletar feedback semanal e corrigir o que impede o uso
- [ ] Registrar depoimentos e números de antes e depois (viram material de venda)
- [ ] Apresentação de entrega (Peça 20) com resultados e a proposta da Fase 2

> Peça para o Claude: *"Crie o painel do piloto com estas métricas: [lista]"* · *"Crie o manual do perfil [porteiro]"* · *"Crie a apresentação de entrega com os resultados do piloto: [dados]".*

**Marco 6:**

- [ ] Piloto concluído
- [ ] Cliente aceitou a entrega
- [ ] Fase 2 aprovada (ver Roadmap na Parte 1)

## Diferenciais para entregar algo diferente

O Prisma impressiona pelo prédio 3D, mas para no visual. A maior diferença está em transformar esse visual em decisão e em continuidade: o mesmo prédio mostra o que vende, o que trava e o que acontece depois da entrega. Escolha 3 ou 4 destes para a proposta da Etapa 0.

| Diferencial | O que é | Por que o cliente valoriza | Fase |
| --- | --- | --- | --- |
| Espelho ao vivo sem venda duplicada | Reserva bloqueada no servidor e refletida para todos em segundos | Acaba o "vendi a mesma unidade que o colega" | MVP |
| Modo plantão / apresentação | Tela cheia no tablet ou TV do estande, sem dados internos, com simulador ao lado | Corretor vende olhando para o cliente, não para a planilha | MVP |
| Mapa de calor no prédio | Colorir o 3D por interesse (visitas, propostas, tempo parado), não só por status | Mostra que andar ou vista está encalhando e onde reajustar preço | V2 |
| Tabela de preços assistida | Sugestão de reajuste por andar/vista conforme velocidade de venda, com aprovação do gestor | Mais margem nas unidades que vendem rápido | V2 |
| Link do espelho para o comprador | Página pública por corretor, com rastreio de quem abriu e o que olhou | Gera leads qualificados e dá sinal de interesse ao corretor | V2 |
| Do contrato às chaves no mesmo app | O comprador acompanha obra, parcelas e documentos; na entrega o app vira o app do morador | Relacionamento contínuo; nenhum concorrente de condomínio tem o histórico da compra | V2 |
| Assistência técnica inteligente | Chamado com garantia calculada pela data das chaves e pelo sistema construtivo, com manual do proprietário | Reduz custo da construtora e briga com o morador | V2 |
| Mapa de manutenção predial | Chamados e preventivas plotados no 3D por andar e por sistema | Síndico enxerga problemas recorrentes (ex.: infiltração na mesma prumada) | V2 |
| Personalização de acabamentos | Comprador escolhe opções na planta 3D e o valor entra na proposta | Receita extra e encantamento | V3 |
| Assistente com IA | Resume o histórico do lead, sugere a próxima ação, redige mensagens, responde dúvidas do morador | Corretor e síndico ganham tempo | V3 |
| Relatório para sócios e investidores | VGV, velocidade de vendas, recebimentos e estoque por empreendimento, em PDF automático | A diretoria para de montar planilha todo mês | V2 |

> Peça para o Claude: *"Escolha os 4 diferenciais mais fortes para o cliente [descrição] e escreva como apresentá-los na proposta."*

---

# Parte 3 — Perguntas frequentes

## Com este documento eu consigo iniciar um sistema como esse?

Consegue **planejar e dimensionar**: o documento responde *o que* o sistema faz (telas, campos, regras, cálculos, cadastros e prioridades) e permite a um time ou fornecedor estimar prazo e custo. Para começar a **programar**, faltam quatro peças, todas previstas na Parte 2:

1. Protótipo das telas do seu sistema, já com as melhorias (Etapa 2).
2. Especificação técnica: tecnologia, banco detalhado, APIs e montagem do 3D (Etapa 3).
3. Critérios de aceite por requisito (Etapa 3, Peça 11).
4. As decisões em aberto, principalmente se o foco inicial é a construtora (vendas) ou a administradora (condomínio) (Etapa 0).

## Para criar o 3D a partir de imagens, será possível?

Sim — é exatamente o que o Prisma faz: sequências de imagens pré-renderizadas do prédio girando, cada uma com uma máscara em que cada apartamento tem uma cor lisa e única. O clique lê a cor da máscara para saber o apartamento, e o status é aplicado pintando os pixels daquela cor. Os três caminhos (renders do projeto, drone, fachada clicável), as especificações para o estúdio e a prova de conceito estão na Etapa 4 da Parte 2.

**Recomendação:** caminho 1 (renders) se o foco for vender na planta; caminho 3 (fachada clicável) para validar rápido e barato.

## O que não está neste documento

- **Capturas de tela do Prisma:** cada tela foi descrita em texto, mas as imagens não foram incluídas.
- **Código-fonte do Prisma:** a leitura direta dos arquivos de código foi bloqueada no navegador; a análise foi feita pela interface (telas, formulários e cálculos conferidos com os números exibidos).
