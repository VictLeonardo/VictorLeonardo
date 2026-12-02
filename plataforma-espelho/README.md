# Plataforma Espelho

Espelho de vendas 3D e gestão do condomínio no mesmo prédio: vende as unidades clicando nas janelas e, depois das chaves, administra portaria, chamados, financeiro, reservas e comunicados no mesmo visual.

Esta é a **Fase 1 (MVP)** descrita em [`docs/Documentacao_Completa.md`](docs/Documentacao_Completa.md). As decisões tomadas para começar e o que já está pronto estão em [`docs/DECISOES.md`](docs/DECISOES.md).

## Como rodar

Requer **Node.js 22.13 ou mais novo**. Não há dependências para instalar.

```bash
npm start
```

Abra http://localhost:3000. Na primeira execução o banco (`data/app.db`) é criado com dados de demonstração.

Acessos de demonstração (senha `demo123`):

| E-mail | Perfil | O que vê |
| --- | --- | --- |
| `admin@demo.local` | Administrador | Tudo |
| `gestor@demo.local` | Gestor comercial | Vendas, aprova descontos, tabela de preços, auditoria |
| `corretor@demo.local` | Corretor(a) | Espelho, seus clientes e propostas |
| `sindico@demo.local` | Síndico(a) | Condomínio inteiro |
| `porteiro@demo.local` | Porteiro | Portaria e moradores |
| `morador@demo.local` | Morador (Apto 301) | App do morador |

Outros comandos:

```bash
npm test
```

```bash
npm run reset
```

`reset` apaga o banco; o próximo `npm start` recria a demonstração. Variáveis: `PORT` (padrão 3000) e `DB_FILE`.

## Cadastros e importação

Em **Gestão › Cadastros** ficam o empreendimento, as torres/blocos, as plantas (com ambientes), as unidades (com o gerador de grade andar × coluna), as áreas comuns, os armários da portaria e, para o administrador, os usuários. O síndico vê só áreas comuns e armários.

Em **Gestão › Importar planilha** você baixa o modelo `.xlsx` (em branco, ou já preenchido com os dados atuais), preenche no Excel ou no Google Sheets e envia de volta. O sistema valida tudo e mostra os erros por aba e linha; só grava quando não houver erro. Uma cópia do modelo está em [`docs/planilha-importacao-modelo.xlsx`](docs/planilha-importacao-modelo.xlsx) para mandar ao cliente.

## Torres e blocos

Cada empreendimento tem uma ou mais torres, cada uma com seus andares e unidades por andar. Com uma torre só, os apartamentos são identificados pelo número (`101`); a partir da segunda torre, pelo código da torre e o número (`A-101`, `B-101`), e a mesma numeração pode se repetir entre torres. O prédio 3D mostra uma torre por vez, com o seletor no topo, e o espelho em grade fica agrupado por torre.

Bancos criados antes das torres são migrados automaticamente na primeira vez que o servidor abre: cada empreendimento ganha uma "Torre única" e nada muda para quem usa.

## Estrutura

```
server/
  index.js     inicia o servidor e cria a demonstração
  app.js       API (rotas, permissões, transações, tempo real)
  rules.js     regras de negócio puras (preço, simulação, juros, protocolos)
  schema.sql   modelo de dados com as regras de integridade
  seed.js      dados de demonstração (Mirante: torre única; Aurora: dois blocos)
  torres.js    torres/blocos e rótulo das unidades
  cadastros.js rotas de cadastro, usuários e importação
  importacao.js planilha de importação (modelo, validação, gravação)
  xlsx.js      leitura e escrita de .xlsx sem dependências
public/
  js/predio.js visualizador por imagens + máscaras
  js/views/    telas de vendas, condomínio e morador
test/          testes das regras e dos fluxos da API
docs/          documentação do projeto e registro de decisões
```

## O 3D a partir de imagens

O prédio é uma sequência de imagens (uma a cada 10°) com uma **máscara** por imagem, em que cada unidade tem uma cor lisa (R = andar, G = coluna, B = 255). O clique lê a cor da máscara; o status pinta só os pixels daquela cor.

Hoje as imagens são geradas no navegador (`FonteProcedural`) para não depender de renders. Para usar renders reais do estúdio, troque por `FonteImagens({ base: '/seq', frente: <colunas na fachada da frente> })` e coloque os arquivos em `public/seq/{dia,noite}/{000..350}.webp` e `public/seq/mask/{000..350}.png`, seguindo o caderno de renders da Etapa 4. Com várias torres, use uma sequência por torre (ex.: `public/seq/A/…`, `public/seq/B/…`).
