# Registro de decisões e status · Peça 1

Complementa `Documentacao_Completa.md` (a análise e o guia de execução). Ao retomar o projeto numa nova conversa, anexe os dois arquivos e diga em que etapa está.

## Decisões da Etapa 0

As decisões abaixo foram **adotadas como padrão provisório** para conseguir iniciar o sistema. Todas podem ser revistas; o impacto de cada troca está indicado.

| # | Decisão em aberto | Escolha provisória | Por quê | Custo de mudar depois |
| --- | --- | --- | --- | --- |
| 1 | Público principal | **Incorporadora (vendas primeiro)**, com o condomínio já funcional | O diferencial é o espelho 3D, que vende; a ordem dos ciclos da Etapa 5 segue a do guia | Baixo: os dois módulos já existem; só muda a prioridade dos ciclos |
| 2 | Empreendimento piloto | **A definir.** A demonstração usa dados fictícios (Residencial Mirante, 8 × 4 = 32 unidades, e o Residencial Aurora, de 8 unidades, para testar vários empreendimentos) | Sem cliente definido ainda | Nenhum: troca-se por importação (Peça 14) |
| 3 | 3D | **Caminho 1 (renders + máscaras)**, com prova de conceito procedural já funcionando; caminho 3 (fachada clicável) cabe na mesma interface | Melhor resultado para vender na planta | Baixo: o visualizador aceita qualquer sequência de imagens + máscaras (`FonteImagens`) |
| 4 | Stack | **Node.js 22 (sem framework) + SQLite embutido no MVP**, SQL escrito para migrar a **PostgreSQL**; frontend em JS puro (ES modules); tempo real por Server-Sent Events | Zero dependências: roda com `npm start` em qualquer máquina, sem instalar nada | Médio: trocar SQLite → PostgreSQL é mecânico (ver `server/schema.sql`); trocar para NestJS/Laravel reaproveita regras, schema e telas |
| 5 | Boleto/Pix e assinatura digital | **Fase 2** | Não bloqueiam o MVP | — |
| 6 | Quem desenvolve e orçamento | **A definir** | — | — |

## O que já foi construído (Fase 1)

| Requisito | Situação | Onde |
| --- | --- | --- |
| RF-01 Login (e-mail/senha) | ✅ senhas com scrypt, sessão em cookie HttpOnly de 12 h. SSO e 2FA ficam para depois | `server/auth.js` |
| RF-02 Perfis e permissões | ✅ admin, gestor, corretor, síndico, porteiro, morador; cada rota declara a permissão | `server/auth.js` |
| RF-03 Multi-empreendimento | ✅ seletor no topo; isolamento por empresa no servidor | `server/app.js` |
| RF-04 Cadastros | ✅ empreendimento, **torres/blocos**, plantas com ambientes, unidades (gerador de grade por torre), áreas comuns, armários e usuários (senha provisória, reset, desativar). Exclusão bloqueada quando há histórico. Depósitos ainda não | tela *Cadastros* |
| Torres / blocos | ✅ andares e unidades por andar por torre; aptos identificados como `A-101` quando há mais de uma torre (numeração pode repetir entre torres); prédio 3D com seletor de torre; espelho e mapa do condomínio agrupados por torre; aba Torres e coluna Torre na planilha; bancos antigos migrados para "Torre única" | `server/torres.js` |
| Peça 14 Planilha de importação | ✅ modelo `.xlsx` com 8 abas, listas suspensas e instruções; validação por aba e linha sem gravar; importação atômica; reimportação atualiza sem duplicar | `docs/planilha-importacao-modelo.xlsx`, `server/importacao.js` |
| RF-05 Tabela de preços versionada | ✅ regra paramétrica, histórico, reprecifica só o estoque, com auditoria | tela *Tabela de preços* |
| RF-06/07/08 Espelho 3D | ✅ técnica imagem + máscara, clique abre a unidade, deep link `#/espelho/801`, câmeras, zoom, giro, dia/noite, salvar imagem, tela cheia, filtro por planta, legenda | `public/js/predio.js` |
| RF-09 Espelho em grade e exportação | ✅ grade + CSV (PDF com layout fica para depois) | painel lateral |
| RF-12/13 Ficha por status, bloqueio com motivo | ✅ motivo obrigatório (também no banco) | |
| RF-15/16 Reserva | ✅ 48 h / 72 h / 7 dias, +48 h, cancelamento, **expiração automática**, **uma reserva ativa por unidade garantida pelo banco**, cliente vai para "Reserva" na mesma transação | `reservar()` |
| RF-17/18/19 Proposta | ✅ simulador, **alçada de desconto** (corretor 3%, gestor 10%), documento imprimível, WhatsApp, **aceite gera a reserva** e recusa as concorrentes | |
| RF-22/23 CRM | ✅ kanban arrastável, linha do tempo de interações, motivo de perda obrigatório, deduplicação por telefone. Faltam tarefas/agenda e roleta | |
| RF-25 Dashboard | ✅ KPIs, vendas por mês, funil (regra única com o kanban), ranking, empreendimentos | |
| RF-27/29/31 Portaria | ✅ registrar (só armário livre), avisar, aviso em lote, entrega com código ou **justificativa obrigatória**, só pessoa autorizada retira. Falta foto real e turnos | |
| RF-32 Chamados | ✅ protocolos CH/RC-AAMM-###, SLA, garantia, etapas, visita | |
| RF-34/36 Financeiro e quitação | ✅ multa 2% + juros 1% a.m. pro rata, vencimento sempre visível, marcar pago, CSV, quitação só sem débito | |
| RF-37 Reservas de áreas | ✅ grade de 14 dias, conflito de horário, **eventos do condomínio bloqueiam a agenda** | |
| RF-39 Comunicados | ✅ público, fixar, "lido por X de Y" (a leitura vem do app do morador) | |
| RF-41/42 Moradores e linha do tempo | ✅ pessoas, autorizações (app/retira), pets, vagas no padrão `G1-01`; histórico da venda às chaves | |
| RF-43 App do morador | ✅ prévia funcional com login próprio: encomendas com QR e código, boletos, avisos, chamados | `#/app` |
| RF-44 Notificações | ✅ lead novo, reserva vencendo, aprovação pendente, SLA, encomenda parada, atraso — por perfil | |
| RF-47 Auditoria | ✅ preços, status, pagamentos, entregas, propostas | tela *Auditoria* |
| RNF-06 Integridade no servidor | ✅ restrições no banco + transações | `server/schema.sql` |
| RNF-07 Acessibilidade | ⚠️ status com texto + símbolo além da cor, foco visível, navegação por teclado no prédio (setas); falta auditoria completa WCAG | |
| RNF-08 Tempo real | ✅ SSE: uma reserva aparece para todos em segundos | `/api/eventos` |

### As 7 inconsistências da análise e como ficaram

1. Funil × kanban com contagens diferentes → **regra única**: "em atendimento" exclui perdidos nas duas telas.
2. Cliente em Reserva sem unidade → **proibido pelo banco** (`CHECK`) e pela API; o kanban abre o modal de reserva.
3. Proposta aceita sem reserva → **aceite reserva a unidade** na mesma transação.
4. Vaga fora do padrão → **`CHECK` no formato `G<n>-<nn>`**.
5. Código de retirada parecido com ano → **gerador aleatório que rejeita 19xx/20xx**, rótulo "Código de retirada".
6. Atraso sem vencimento → **vencimento obrigatório e exibido** em cada conta.
7. Assembleia não bloqueava a agenda → **evento do condomínio ocupa a área** e gera conflito.

## Próximos passos (na ordem do guia)

- [ ] Responder as decisões 2 e 6 e confirmar 1, 3 e 4
- [ ] Etapa 1: roteiro de entrevistas (Peça 3) e checklist de materiais (Peça 4)
- [x] Peça 14: planilha de importação de unidades, plantas e preços reais
- [x] Telas de cadastro (empreendimento, plantas, unidades, usuários)
- [ ] Enviar o modelo da planilha ao cliente piloto e importar os dados reais
- [x] Torres/blocos
- [ ] Vista do conjunto (todas as torres na mesma imagem, com B = torre na máscara) quando houver renders reais do conjunto
- [ ] Depósitos (box) como unidade vinculada
- [ ] Peça 13: caderno de especificação dos renders para o estúdio
- [ ] Migrar para PostgreSQL quando houver servidor de produção
