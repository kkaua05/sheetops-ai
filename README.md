# SheetOps AI

> Plataforma inteligente e segura para limpeza, validação, consolidação,
> comparação e transformação de planilhas XLSX e CSV.

[![CI](https://img.shields.io/github/actions/workflow/status/kkaua05/sheetops-ai/ci.yml?branch=main&style=for-the-badge&label=CI)](https://github.com/kkaua05/sheetops-ai/actions/workflows/ci.yml)
[![Next.js](https://img.shields.io/badge/Next.js-16-111827?style=for-the-badge&logo=next.js)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?style=for-the-badge&logo=typescript)](https://www.typescriptlang.org/)
[![Licença: MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-16a34a?style=for-the-badge)](LICENSE)

O SheetOps AI transforma tarefas repetitivas de planilhas em um fluxo de
trabalho organizado, auditável e seguro. O usuário importa seus arquivos,
analisa a qualidade dos dados, aplica operações determinísticas, solicita um
plano de transformação por IA, revisa as alterações e exporta o resultado.

O processamento dos arquivos ocorre localmente no navegador. Os arquivos de
origem não são enviados nem armazenados em um servidor.

## Como fica

| Landing page | Visão geral com o arquivo importado |
| --- | --- |
| ![Landing page com o painel "Antes e depois"](docs/screenshots/landing.png) | ![Visão geral do workspace](docs/screenshots/workspace-overview.png) |
| **Aba Qualidade: problemas com a quantidade exata de cada correção** | **Assistente local (sem IA) gerando um plano revisável** |
| ![Aba Qualidade](docs/screenshots/quality.png) | ![Plano gerado pelo assistente local](docs/screenshots/local-assistant-plan.png) |

Depois de aplicar o plano, as células alteradas ficam destacadas e o valor anterior aparece ao passar o mouse:

![Células alteradas destacadas na tabela](docs/screenshots/before-after.png)

As imagens usam só a planilha de exemplo embutida (dados inventados) e podem ser refeitas com `node scripts/screenshots.mjs` (veja o cabeçalho do script).

## Por que este projeto existe

Automação de planilhas costuma seguir dois caminhos problemáticos: processos
manuais demais para escalar ou automações opacas demais para serem confiáveis.
O SheetOps AI foi construído com os seguintes princípios:

- **Privacidade por padrão:** os arquivos são processados localmente.
- **Operações explicáveis:** cada transformação é representada por operações
  tipadas e validadas, em vez de scripts arbitrários.
- **Aprovação humana:** sugestões da IA aparecem como plano e pré-visualização
  antes de alterar o conjunto de dados.
- **Segurança desde a arquitetura:** contexto sensível é sanitizado, a chave da
  API fica no servidor e fórmulas perigosas são neutralizadas na exportação.
- **Domínio testável:** as regras de dados ficam separadas da interface e são
  cobertas por testes unitários e testes de navegador.

## Funcionalidades

### Workspace de dados

- Importação por arrastar e soltar ou seleção de arquivos `.csv` e `.xlsx`.
- Parsing no navegador com limites de tamanho, linhas, colunas e formatos.
- Gerenciamento de datasets e dataset ativo por contexto de workspace.
- Pré-visualização tabular com metadados, tipos inferidos e linhas de exemplo; busca e ordenação na tabela são só de visualização (não alteram o arquivo).
- **Edição de células** por duplo clique, Enter ou F2; cada edição é um passo que pode ser desfeito.
- **Antes e depois:** as células alteradas pela última correção ficam destacadas, e o valor anterior aparece ao passar o mouse.
- Primeira linha como cabeçalho ou como dado (com detecção quando o "cabeçalho" parece um registro), planilha de exemplo, paleta de comandos (Ctrl/Cmd+K) e atalhos de teclado.
- Valores brasileiros são reconhecidos como número: `1.250,50`, `R$ 10,00`, `(10,00)`.

### Qualidade e transformação

- Perfil automático dos dados e cálculo de **Data Health Score**.
- Detecção de valores ausentes, duplicidades, valores inválidos e conflitos de tipo.
- Validadores para CPF, CNPJ, e-mail, telefone e datas.
- Limpeza de texto, normalização de datas, normalização de telefones e deduplicação.
- Pré-visualização das mudanças e suporte a desfazer antes da aplicação.

### Qualidade com correção em 1 clique

- Aba **Qualidade**: lista os problemas encontrados por coluna (espaços, caixa de nomes, telefones, datas, CPF/CNPJ, e-mails, linhas vazias/duplicadas) com a **quantidade exata** que cada correção altera.
- **Corrigir tudo (seguro)** aplica apenas correções de formatação; ações que removem linhas ou esvaziam células ficam separadas e pedem confirmação. Tudo pode ser desfeito.
- Itens que dependem de decisão humana (telefones/CPFs/datas inválidos, colunas quase vazias) aparecem em "Para revisar manualmente", junto com o perfil de cada coluna.
- Funciona sem IA.
- **Editar texto em massa:** localizar e substituir (texto simples, nunca expressão regular), remover acentos e preencher células vazias, com a contagem exata antes de aplicar.
- **Organizar colunas:** mover, dividir uma coluna em várias por um separador e excluir colunas (com confirmação).

### Receitas reutilizáveis

- Salve uma limpeza (plano da IA ou correções da aba Qualidade) como **receita** e reaplique em qualquer arquivo novo com um clique; as colunas são reconhecidas pelo nome, mesmo em outra ordem.
- Antes de aplicar, a tela mostra quantas operações da receita se aplicam ao arquivo atual. Receitas ficam apenas no navegador.
- **Compartilhar receitas:** exporte como arquivo e importe em outro computador (ou cole o texto). O arquivo guarda só as operações configuradas, nunca valores das suas planilhas, e é validado como qualquer plano antes de entrar.

### Consolidação, comparação e reconciliação

- Consolidação de datasets com mapeamento explícito de colunas.
- **Cruzar por chave (como um PROCV):** traz colunas de um arquivo para outro, com chaves simples ou compostas; ignora espaços e maiúsculas e, nas opções marcadas, a pontuação de CPF/CNPJ e de telefones. O resultado é um arquivo novo e os originais não mudam.
- Comparação para identificar registros adicionados, removidos e alterados, mostrando **quais campos mudaram (A → B)** e quais colunas mais divergem.
- Chaves compostas (ex.: Cliente + Mês) em Comparar e Reconciliar.
- **Relatórios em XLSX**: divergências da comparação, divergências da reconciliação (valores numéricos) e relatório de alterações (trilha de auditoria da limpeza).
- Reconciliação numérica com parsing tolerante de valores monetários e relatório de diferenças.

### Planejamento assistido por IA

- Solicitações em linguagem natural convertidas em planos estruturados pelo Groq.
- A IA recebe contagens agregadas por coluna (espaços sobrando, e-mails/CPFs/telefones válidos, formatos de data, linhas repetidas…) para decidir o que realmente precisa de limpeza. **Nenhum valor de célula é transmitido.**
- Planos validados com Zod e conferidos contra as colunas reais do arquivo; operações inválidas são descartadas com aviso.
- Se a resposta da IA vier malformada, o modelo é consultado novamente com a lista exata de problemas (uma vez).
- Sugestões de instrução geradas a partir dos tipos de coluna e escolha de quais operações aplicar antes de executar; operações destrutivas são destacadas.
- Indicador de conexão: a tela informa se a IA está conectada (chave e modelo verificados) ou como configurá-la.
- Ferramentas manuais continuam disponíveis sem uma chave do Groq configurada.

### Assistente local (sem IA)

A tela **Limpeza com IA** tem dois modos que geram o **mesmo tipo de plano** (revisão, desmarcar operações, aplicar, desfazer, salvar como receita):

- **IA:** entende pedidos livres (padrão quando a IA está disponível).
- **Assistente local:** lê a instrução em português **no próprio navegador**, sem IA, sem chave e sem enviar nada para fora. Entende pedidos como *"remova espaços extras"*, *"padronize os telefones e as datas"*, *"formate os CPFs"*, *"coloque os nomes em maiúsculas"*, *"remova linhas duplicadas e vazias"*, *"remova os acentos"*, *"substitua "SP" por "São Paulo" na coluna Estado"*, *"preencha os vazios da coluna Cidade com "N/D""*, *"ordene por Nome de A a Z"*, *"exclua a coluna Observações"* e *"limpe tudo"*.
- O que o assistente não entende é **avisado, nunca adivinhado**; uma operação que não mudaria nada fica de fora do plano com um aviso, e as quantidades do plano são as da execução real.
- Se a IA não estiver ativada na hospedagem, falhar ou atingir o limite diário, a tela usa/oferece o assistente local ("Usar o assistente local com esta instrução"): o visitante nunca fica sem caminho.

### Exportação segura

- Exportação do resultado transformado em CSV ou XLSX.
- Neutralização de células que começam com `=`, `+`, `-` ou `@`, reduzindo o risco de CSV formula injection.

## Arquitetura

```text
Navegador
  |
  |-- Upload -> Parser CSV/XLSX -> Dataset normalizado
  |                                  |
  |                                  +-> profiler / Data Health Score
  |                                  +-> limpeza / comparação / reconciliação
  |                                  +-> preview / aplicação / desfazer
  |                                  +-> exportação CSV/XLSX
  |
  +-- Painel de IA -> /api/ai/plan -> Groq
                           |
                           +-> contexto sanitizado
                           +-> plano validado com Zod
```

O projeto separa a orquestração da interface da lógica de domínio:

```text
src/
  app/                  Rotas Next.js e telas da aplicação
  components/ui/        Primitivas reutilizáveis de interface
  components/workspace Componentes do fluxo de trabalho
  config/               Limites do sistema e configuração de IA
  lib/ai/               Prompts, planejamento e sanitização de contexto
  lib/compare/          Algoritmos de comparação de datasets
  lib/export/           Exportação CSV/XLSX e sanitização de fórmulas
  lib/merge/            Consolidação de datasets
  lib/profiler/         Inferência de tipos e detecção de problemas
  lib/quality/          Cálculo de qualidade dos dados
  lib/reconcile/        Parsing monetário e reconciliação
  lib/spreadsheet/      Parsing e normalização de planilhas
  lib/transformations/  Operações determinísticas de limpeza
  lib/validation/       Validadores de domínio
  schemas/              Contratos de operações com Zod
  types/                Tipos compartilhados do domínio
e2e/                    Testes de navegador com Playwright
```

## Stack tecnológica

| Área | Tecnologia |
| --- | --- |
| Aplicação | Next.js 16 App Router, React 19 e TypeScript strict |
| Interface | Tailwind CSS v4, Radix UI e Lucide |
| Planilhas | ExcelJS e Papa Parse |
| Inteligência artificial | Groq SDK com rota server-side |
| Validação | Zod e módulos de validação de domínio |
| Testes unitários | Vitest, Testing Library e jsdom |
| Testes E2E | Playwright com Chromium |
| Qualidade | ESLint, TypeScript e build de produção |

## Como executar

### Pré-requisitos

- Node.js 22 ou superior (versão usada no CI)
- npm 10 ou superior
- Chave da API Groq somente se o planejamento por IA for utilizado

### Instalação e desenvolvimento

```bash
npm install
npm run dev
```

Acesse [http://localhost:3000](http://localhost:3000).

### Configuração opcional da IA

Copie `.env.example` para `.env.local` e informe a chave exclusivamente no servidor
(crie a chave em <https://console.groq.com/keys>):

```env
GROQ_API_KEY=sua_chave_groq
# GROQ_MODEL=openai/gpt-oss-120b

# Endereço público do site (só a origem). Usado no sitemap, no robots.txt e na
# prévia ao compartilhar o link. Defina em produção.
# SITE_URL=https://seu-dominio.com
```

Reinicie o servidor (`npm run dev`) após alterar o arquivo. Para confirmar a conexão, abra
**Limpeza com IA** no workspace: a tela mostra *"IA conectada · modelo …"* quando a chave e o
modelo foram aceitos pela Groq, ou explica o que corrigir. O mesmo diagnóstico está em
`GET /api/ai/status?probe=1` (nunca retorna a chave).

Nunca utilize o prefixo `NEXT_PUBLIC_` nessa chave. Sem ela, todas as operações locais continuam disponíveis e o **assistente local** faz o planejamento sem IA; somente o modo IA fica desabilitado.

Proteção de custo para quem publica com chave (variáveis opcionais, só no servidor):

| Variável | Padrão | Efeito |
| --- | --- | --- |
| `AI_DAILY_CLIENT_LIMIT` | 30 | Pedidos de IA por visitante em 24 h; acima disso a API responde 429 e a tela oferece o assistente local |
| `AI_DAILY_GLOBAL_LIMIT` | 500 | Pedidos de IA do site inteiro em 24 h (teto de custo) |
| `AI_DISABLED` | desligado | `1`/`true`/`yes`/`on` desliga a IA sem remover a chave (a API responde 503 e a tela usa o assistente local) |

Em produção a tela nunca mostra nomes de variáveis ou detalhes da chave aos visitantes; o diagnóstico técnico só aparece fora de produção.

## Scripts disponíveis

| Comando | Finalidade |
| --- | --- |
| `npm run dev` | Inicia o servidor de desenvolvimento |
| `npm run build` | Gera o build de produção |
| `npm run start` | Executa o build de produção |
| `npm run lint` | Executa o ESLint |
| `npm run typecheck` | Executa o TypeScript sem gerar arquivos |
| `npm test` | Executa os testes unitários com Vitest |
| `npm run test:e2e` | Executa os testes de navegador com Playwright |

## Qualidade e testes

O projeto possui gates automatizados para reduzir regressões:

```bash
npm run typecheck
npm run lint
npm test
npm run build
npm run test:e2e
```

Estado atual validado (CI a cada push e pull request):

- **850 testes unitários** (Vitest) e **86 testes E2E** (Playwright, em Chromium), incluindo cabeçalhos de segurança, CSP e erros de hidratação/console nos temas claro e escuro.
- **Acessibilidade:** uma varredura automática (axe-core, WCAG 2.x A/AA) cobre a landing, todos os módulos do workspace e os estados do painel de IA, nos temas claro e escuro.
- **Testes de propriedades:** `engine.fuzz.test.ts` executa 1.500 planos aleatórios e `multi-dataset.fuzz.test.ts` compara 800 pares de arquivos com um oráculo de força bruta; ambos foram validados quebrando o código de propósito.
- TypeScript strict, ESLint, `npm audit` sem vulnerabilidades e build de produção com Next.js 16.

### Limitações conhecidas

- Os testes E2E rodam só em Chromium; Firefox, Safari e telas de celular não foram testados.
- A varredura de acessibilidade é automática; teste manual com leitor de tela não foi feito.
- O assistente local entende um vocabulário fixo de pedidos (a tela lista quais); pedidos livres precisam do modo IA.
- Os limites de uso da rota de IA ficam na memória de cada instância do servidor. Em hospedagem serverless, o limite de gasto no painel da Groq continua sendo a proteção definitiva.
- A integração com a Groq é coberta por testes contra um servidor falso (protocolo, reparo, erros); a chamada real depende da sua chave.

## Segurança e privacidade

- Arquivos de origem são lidos no navegador e não são persistidos pela aplicação.
- Somente a solicitação de planejamento por IA atravessa a fronteira do servidor.
- O contexto da IA é reduzido a metadados e estatísticas agregadas (nenhum valor de célula é transmitido).
- A chave do Groq é acessada apenas por código server-side.
- Planos de operações são validados por schema antes da execução.
- Valores exportados para CSV são protegidos contra injeção de fórmulas.
- Tamanho de arquivo, dimensões do dataset e tamanho descompactado do XLSX são limitados antes do processamento (proteção contra zip bomb).
- CSP estrita com nonce, cabeçalhos de segurança, verificação de origem, limite de requisições por cliente e global na rota de IA.
- O nome do arquivo nunca é enviado à IA.

O modelo de ameaças completo, o checklist de publicação e os riscos aceitos estão em [SECURITY.md](SECURITY.md).

## Deploy

A aplicação pode ser publicada na Vercel ou em qualquer plataforma compatível com Next.js. Para habilitar o modo IA em produção, configure `GROQ_API_KEY` como variável de ambiente server-side (e defina um limite de gasto no painel da Groq); sem a chave a aplicação funciona normalmente com o assistente local. O fluxo local de planilhas não precisa de banco de dados nem de armazenamento de arquivos.

## Status do projeto

Este é um projeto de portfólio funcional que demonstra um fluxo completo de produto de dados: modelagem de domínio tipada, processamento de arquivos no navegador, transformações determinísticas, integração segura com IA, interface acessível e gates automatizados de qualidade.

## Desenvolvimento assistido por IA

Este projeto foi desenvolvido com apoio de assistentes de IA (Claude Code). O prompt de especificação original está em [docs/original-prompt.txt](docs/original-prompt.txt) e as convenções que o assistente segue estão em [CLAUDE.md](CLAUDE.md). Toda alteração passa pelos mesmos portões automatizados (tipos, lint, testes unitários e e2e, auditoria de dependências).

## Licença

Distribuído sob a licença [MIT](LICENSE).
