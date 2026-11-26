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

## Estrutura

```
server/
  index.js     inicia o servidor e cria a demonstração
  app.js       API (rotas, permissões, transações, tempo real)
  rules.js     regras de negócio puras (preço, simulação, juros, protocolos)
  schema.sql   modelo de dados com as regras de integridade
  seed.js      dados de demonstração
public/
  js/predio.js visualizador por imagens + máscaras
  js/views/    telas de vendas, condomínio e morador
test/          testes das regras e dos fluxos da API
docs/          documentação do projeto e registro de decisões
```

## O 3D a partir de imagens

O prédio é uma sequência de imagens (uma a cada 10°) com uma **máscara** por imagem, em que cada unidade tem uma cor lisa (R = andar × 20, G = coluna × 40, B = 255). O clique lê a cor da máscara; o status pinta só os pixels daquela cor.

Hoje as imagens são geradas no navegador (`FonteProcedural`) para não depender de renders. Para usar renders reais do estúdio, troque por `FonteImagens({ base: '/seq' })` e coloque os arquivos em `public/seq/{dia,noite}/{000..350}.webp` e `public/seq/mask/{000..350}.png`, seguindo o caderno de renders da Etapa 4.
