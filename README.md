<div align="center">

# SheetOps AI

**Suas planilhas. Finalmente sob controle.**

Limpe, valide, consolide, compare e reconcilie arquivos **XLSX e CSV** direto no navegador.<br/>
Seus dados não saem do seu computador. A IA é opcional, e existe um assistente local que funciona sem ela.

<br/>

[![Ver o sistema ao vivo](https://img.shields.io/badge/%E2%96%B6%20Ver%20o%20sistema%20ao%20vivo-sheetops--ai.vercel.app-16a34a?style=for-the-badge&logo=vercel&logoColor=white)](https://sheetops-ai.vercel.app)

[![CI](https://img.shields.io/github/actions/workflow/status/kkaua05/sheetops-ai/ci.yml?branch=main&style=flat-square&label=CI)](https://github.com/kkaua05/sheetops-ai/actions/workflows/ci.yml)
[![Next.js 16](https://img.shields.io/badge/Next.js-16-111827?style=flat-square&logo=next.js)](https://nextjs.org/)
[![React 19](https://img.shields.io/badge/React-19-087ea4?style=flat-square&logo=react&logoColor=white)](https://react.dev/)
[![TypeScript strict](https://img.shields.io/badge/TypeScript-strict-3178c6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Testes](https://img.shields.io/badge/testes-852%20unit%20%2B%2091%20e2e-16a34a?style=flat-square)](#qualidade-e-testes)
[![npm audit](https://img.shields.io/badge/npm%20audit-0%20vulnerabilidades-16a34a?style=flat-square)](#segurança-e-privacidade)
[![Acessibilidade](https://img.shields.io/badge/axe--core-WCAG%202.x%20AA-16a34a?style=flat-square)](#qualidade-e-testes)
[![Licença: MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-lightgrey?style=flat-square)](LICENSE)

<br/>

<a href="https://sheetops-ai.vercel.app"><img src="docs/screenshots/landing.png" alt="Landing page do SheetOps AI com o painel Antes e depois" width="860"/></a>

</div>

---

## Sumário

- [Experimente em 30 segundos](#experimente-em-30-segundos)
- [O problema e a proposta](#o-problema-e-a-proposta)
- [O projeto em números](#o-projeto-em-números)
- [Como fica](#como-fica)
- [Funcionalidades](#funcionalidades)
- [Arquitetura](#arquitetura)
- [Decisões de engenharia](#decisões-de-engenharia)
- [Segurança e privacidade](#segurança-e-privacidade)
- [Qualidade e testes](#qualidade-e-testes)
- [Stack tecnológica](#stack-tecnológica)
- [Estrutura do repositório](#estrutura-do-repositório)
- [Como executar](#como-executar)
- [Configuração](#configuração)
- [Deploy na Vercel](#deploy-na-vercel)
- [Limites e limitações conhecidas](#limites-e-limitações-conhecidas)
- [Desenvolvimento assistido por IA](#desenvolvimento-assistido-por-ia)
- [Licença](#licença)

---

## Experimente em 30 segundos

1. Abra **[sheetops-ai.vercel.app](https://sheetops-ai.vercel.app)** e clique em **Testar com exemplo**. Uma lista de clientes propositalmente bagunçada (dados inventados) é importada na hora.
2. Na aba **Qualidade**, veja cada problema com a **quantidade exata** de valores que a correção altera e clique em **Corrigir tudo (seguro)**.
3. Em **Limpeza com IA**, escreva em português, por exemplo: *"Remova espaços extras, coloque os nomes em maiúsculas e padronize os telefones, as datas e os CPFs"*. O **assistente local** (sem IA) monta um plano que você revisa, desmarca o que não quiser e aplica.
4. De volta à **Visão geral**, as células alteradas ficam **destacadas** e o valor anterior aparece ao passar o mouse. Desfaça com `Ctrl+Z`, exporte em CSV/XLSX ou baixe o relatório de alterações.

> Nada é enviado a servidor algum: o arquivo é lido e processado no seu navegador. A demonstração pública roda **sem chave de IA** (custo zero), então o modo ativo é o assistente local.

---

## O problema e a proposta

Automação de planilhas costuma cair em dois extremos: processos manuais demais para escalar, ou automações opacas demais para serem confiáveis. Em dados brasileiros isso se agrava: CPF e CNPJ com e sem pontuação, telefones em dez formatos, datas como `15/03/2024`, `15-03-2024` e `2024-03-15` na mesma coluna, valores como `1.250,50` e `R$ 10,00`.

O SheetOps AI foi construído sobre cinco princípios:

| Princípio | Como se traduz no sistema |
| --- | --- |
| **Privacidade por padrão** | Todo o processamento acontece no navegador. A única rota de servidor é o planejamento por IA, e ela recebe contagens agregadas, **nunca valores de células**. |
| **Operações explicáveis** | Toda transformação é uma operação tipada de uma lista fechada (whitelist), validada por schema. Não há scripts arbitrários nem código gerado por modelo sendo executado. |
| **Aprovação humana** | Planos (da IA ou do assistente local) são revisados, cada operação pode ser desmarcada e todo resultado pode ser desfeito. Ações destrutivas são sinalizadas. |
| **Números que não mentem** | A quantidade mostrada em cada correção é obtida **executando a operação de verdade**, então é exatamente o que o clique altera. Um teste garante isso. |
| **Nunca deixar o usuário sem caminho** | Sem chave, com a IA desligada, falhando ou no limite diário, o **assistente local** continua disponível. |

---

## O projeto em números

| | |
| --- | --- |
| **~17 mil** linhas de código de produto e **~10 mil** de testes | TypeScript `strict`, ESLint limpo |
| **852** testes unitários em 86 arquivos | Vitest + Testing Library |
| **91** execuções de navegador (87 em Chromium + fumaça em Firefox, WebKit e 2 celulares) | Playwright: fluxos, cabeçalhos de segurança, CSP, console limpo em tema claro e escuro, acessibilidade |
| **1.500** planos aleatórios + **800** pares de arquivos aleatórios | Testes de propriedades contra invariantes e contra um oráculo de força bruta |
| **25** operações na whitelist (22 oferecidas à IA) | Cada uma com tipo, schema Zod, motor, teste e documentação no prompt |
| **0** vulnerabilidades no `npm audit` | Dependências de produção e de desenvolvimento; ações do CI fixadas por hash de commit |
| **WCAG 2.x A/AA** | Varredura automática com axe-core na landing, em todos os módulos e nos estados dos painéis |

---

## Como fica

| Visão geral com o arquivo importado | Aba Qualidade: cada problema com a quantidade exata |
| --- | --- |
| ![Visão geral do workspace](docs/screenshots/workspace-overview.png) | ![Aba Qualidade](docs/screenshots/quality.png) |

**Assistente local (sem IA) gerando um plano revisável**, com cada operação descrita e contada de verdade:

![Plano gerado pelo assistente local](docs/screenshots/local-assistant-plan.png)

**Antes e depois:** depois de aplicar, as células alteradas ficam destacadas e o valor anterior aparece ao passar o mouse.

![Células alteradas destacadas na tabela](docs/screenshots/before-after.png)

<sub>As imagens usam só a planilha de exemplo embutida (dados inventados) e podem ser refeitas com `node scripts/screenshots.mjs`.</sub>

---

## Funcionalidades

<details open>
<summary><b>Workspace de dados</b></summary>

- Importação por arrastar e soltar ou seleção de `.csv` e `.xlsx`, com **limites** de tamanho, linhas e colunas e proteção contra *zip bomb* em XLSX.
- *Parsing* em **Web Worker** (a página não trava em arquivos grandes), com recuperação automática na thread principal se o worker não iniciar.
- CSV com detecção de delimitador e de codificação (UTF-8 com *fallback* para Windows-1252, o padrão do Excel brasileiro).
- Primeira linha como cabeçalho **ou** como dado, com detecção quando o "cabeçalho" parece um registro (e-mail, CPF/CNPJ válido, telefone, datas).
- Vários arquivos abertos ao mesmo tempo, troca rápida e remoção desfazível.
- Tabela com **busca e ordenação** apenas de visualização (nunca alteram o arquivo), **edição de células** (duplo clique, Enter ou F2; cada edição é um passo desfazível) e *undo/redo* com histórico limitado.
- Paleta de comandos (`Ctrl/Cmd+K`), atalhos de teclado e arquivo de exemplo embutido.
- Valores brasileiros reconhecidos como número: `1.250,50`, `R$ 10,00`, `(10,00)`, `1,234.56`.

</details>

<details open>
<summary><b>Qualidade com correção em 1 clique (sem IA)</b></summary>

- Perfil automático das colunas e **Data Health Score**.
- Aba **Qualidade**: problemas por coluna (espaços, caixa de nomes, telefones, datas, CPF/CNPJ, e-mails, linhas vazias e duplicadas) com a **quantidade exata** que cada correção altera.
- **Corrigir tudo (seguro)** aplica apenas correções de formatação. O que remove linhas ou esvazia células fica separado e pede confirmação.
- Itens que dependem de decisão humana (telefones, CPFs e datas inválidos, colunas quase vazias) aparecem em *Para revisar manualmente*.
- **Editar texto em massa:** localizar e substituir (texto simples, **nunca** expressão regular), remover acentos e preencher vazios.
- **Organizar colunas:** mover, dividir uma coluna em várias por um separador e excluir colunas (com confirmação).
- Validadores brasileiros: CPF, CNPJ (dígitos verificadores), e-mail, telefone (fixo e celular, com DDI), datas com calendário real (anos bissextos) e horário (`2024-12-31 14:30:00`).
- Datas lidas com `/`, `-` ou `.` como separador (`15/03/2024`, `15-03-2024`, `15.03.2024`, `2024/03/15`) e escritas no formato escolhido.

</details>

<details open>
<summary><b>Limpeza com IA e assistente local</b></summary>

A tela tem dois modos que geram o **mesmo tipo de plano**, com a mesma revisão, aplicação, desfazer e opção de salvar como receita:

| | **IA (Groq)** | **Assistente local (sem IA)** |
| --- | --- | --- |
| Entende | Pedidos livres em linguagem natural | Um vocabulário fixo de pedidos comuns |
| Roda | No servidor, via `/api/ai/plan` | **No navegador**, sem chave e sem rede |
| Envia | Nomes de colunas, tipos e contagens agregadas | **Nada** |
| Quando usar | Pedidos complexos ou incomuns | Sempre disponível: demo pública, IA desligada, falha ou limite diário |

O assistente local entende, por exemplo: *"remova espaços extras"*, *"padronize os telefones e as datas"*, *"converta as datas para AAAA-MM-DD"*, *"formate os CPFs"*, *"coloque os nomes em maiúsculas"*, *"remova linhas duplicadas e vazias"*, *"mantenha a última ocorrência"*, *"remova os acentos"*, *"substitua "SP" por "São Paulo" na coluna Estado"*, *"preencha os vazios da coluna Cidade com "N/D""*, *"ordene por Nome de A a Z"*, *"mantenha apenas linhas em que Estado seja "SP""*, *"renomeie a coluna "Nome" para "Cliente""*, *"exclua a coluna Observações"* e *"limpe tudo"*.

Ele **pergunta em vez de adivinhar**: texto entre aspas ausente, coluna que o arquivo não tem (lista as disponíveis), tipo de dado sem coluna correspondente, filtro que esvaziaria o arquivo. O que não foi entendido é citado de volta. Operações que não mudariam nada ficam fora do plano, com aviso. Quando a IA falha, a tela oferece **"Usar o assistente local com esta instrução"**.

</details>

<details>
<summary><b>Consolidação, comparação e reconciliação</b></summary>

- **Consolidar** arquivos com mapeamento explícito de colunas.
- **Cruzar por chave (como um PROCV):** traz colunas de um arquivo para outro, com chaves simples ou compostas; ignora espaços e maiúsculas e, nas opções marcadas, a pontuação de CPF/CNPJ e telefones. Gera um arquivo novo; os originais não mudam.
- **Comparar:** registros adicionados, removidos e alterados, mostrando **quais campos mudaram (A → B)** e quais colunas mais divergem. Chaves compostas.
- **Reconciliar:** conferência numérica com parsing tolerante de valores monetários e tolerância em **centavos inteiros** (sem erro de ponto flutuante). Chaves repetidas nos dois arquivos viram um item *ambíguo*, nunca um pareamento arbitrário.
- Linhas com chave totalmente vazia **nunca** são pareadas entre si.
- **Relatórios XLSX:** divergências da comparação, da reconciliação e trilha de auditoria da limpeza.

</details>

<details>
<summary><b>Receitas reutilizáveis</b></summary>

- Salve uma limpeza (plano da IA, do assistente ou correções da aba Qualidade) como **receita** e reaplique em qualquer arquivo novo com um clique. As colunas são reconhecidas **pelo nome**, mesmo em outra ordem.
- Antes de aplicar, a tela mostra quantas operações da receita se aplicam ao arquivo atual.
- **Exportar e importar** receitas como arquivo ou texto colado. O arquivo guarda só as operações configuradas, nunca valores das suas planilhas, e é revalidado como qualquer plano antes de entrar.

</details>

<details>
<summary><b>Exportação segura</b></summary>

- CSV e XLSX do resultado.
- Células **e cabeçalhos** que começam com `=`, `+`, `-`, `@`, tab ou CR recebem `'` no CSV (proteção contra *CSV formula injection*), e o usuário é avisado de quantas foram protegidas. Números com sinal e telefones com `+` passam intactos.

</details>

---

## Arquitetura

### Fluxo de dados

```mermaid
flowchart LR
    F[Arquivo CSV / XLSX] --> W["Web Worker<br/>parse-core"]
    W --> D[("Dataset<br/>imutável")]
    D --> P["Profiler<br/>tipos + problemas"]
    P --> Q["Qualidade<br/>diagnóstico + Health Score"]
    D --> E["Motor determinístico<br/>executePlan"]
    Q -->|correções de 1 clique| E
    L["Assistente local<br/>planLocally"] -->|OperationPlan| E
    A["IA (opcional)<br/>/api/ai/plan"] -->|OperationPlan validado| E
    E --> R["ProcessingResult<br/>+ células alteradas"]
    R --> S[("Estado do workspace<br/>undo / redo")]
    S --> X["Exportação<br/>CSV / XLSX / relatório"]
```

### Planejamento por IA: o que atravessa a fronteira do servidor

```mermaid
sequenceDiagram
    participant U as Navegador
    participant API as /api/ai/plan
    participant G as Groq
    U->>U: sanitiza o perfil (sem valores, sem nome do arquivo)
    U->>API: instrução + nomes de colunas, tipos e contagens
    API->>API: origem, limites por minuto e por dia, tamanho, schema (Zod)
    API->>G: prompt de sistema + contexto reduzido
    G-->>API: JSON com operações
    API->>API: valida com Zod, finalizePlan confere as colunas reais
    API-->>U: plano
    U->>U: usuário revisa, desmarca, aplica (motor local)
```

O modelo **só escolhe operações da whitelist**; quem altera dados é o motor TypeScript no navegador. Se a resposta vier malformada, o modelo é consultado mais uma vez com a lista exata de problemas.

### Camadas

- **`Dataset`** é a única representação interna. Linhas são indexadas por **id de coluna**, nunca por nome, então renomear não quebra operações. Nenhuma regra de negócio conhece ExcelJS ou PapaParse.
- **Motor** (`lib/transformations`): funções puras que devolvem um novo `Dataset` mais a lista exata de `CellChange`. Nada é mutado.
- **Estado** (`workspace-context`): `useReducer` puro com histórico limitado de *undo/redo*. Efeitos colaterais ficam fora dos reducers (em StrictMode eles disparariam duas vezes).
- **Interface** é só orquestração: toda regra de dados está em `lib/` e é testada sem renderizar nada.

---

## Decisões de engenharia

As decisões que mais mostram o cuidado do projeto, e o motivo de cada uma:

| Decisão | Por quê |
| --- | --- |
| **Whitelist de operações validada por Zod; o modelo nunca executa nada** | Saída de LLM é entrada não confiável. O pior que um plano malicioso ou alucinado pode fazer é propor uma operação permitida, que o usuário revisa. |
| **Colunas conferidas antes de cada operação** (id exato, ou nome único sem diferenciar caixa, senão erro) | Um id inventado pelo modelo fazia `REMOVE_DUPLICATES` colapsar o arquivo em uma linha. Agora falha com mensagem clara. |
| **Contagens obtidas executando a operação** | O número na tela é exatamente o que o clique altera. Um teste impõe essa invariante. |
| **Importação preserva o texto como foi escrito** | Aparar espaços na entrada tornaria "remover espaços" um no-op e cegaria a IA para o problema mais comum. Comparações que precisam ignorar espaços (chaves, filtros, duplicadas) aparam por conta própria. |
| **Assistente local lê o texto com `fold` que preserva posições** | Minúsculas e sem acento, um caractere para um caractere, então posições mapeiam de volta ao texto original e valores citados mantêm caixa e acentos. Texto entre aspas é mascarado: palavras dentro de aspas nunca viram comandos. |
| **Assistente local ordena os pedidos por estágio** | Normalizar antes de remover duplicadas, excluir colunas por último, independentemente da ordem em que o usuário escreveu. Cada operação é medida no estado deixado pela anterior. |
| **Orçamentos de IA consultados juntos e cobrados só se todos permitem** (`peek` e depois `check`) | Um pedido recusado por um limite não gasta o outro. Sem isso, um visitante bloqueado consumiria o teto global. |
| **Resposta de status só com um código de motivo** | Em produção o visitante nunca lê nomes de variáveis nem detalhes da chave; a interface escreve a mensagem. |
| **Parsing em Web Worker com política de recuperação** | Falha *antes* de iniciar → tenta de novo na thread principal. Morte *depois* de iniciar → erro claro, nunca nova tentativa (congelaria a página). |
| **CSP com nonce por requisição e `strict-dynamic`, sem `unsafe-inline` em scripts** | O único script inline (tema) recebe nonce; qualquer outro seria bloqueado. Testes de navegador tratam violação de CSP como erro. |
| **Realce de células alteradas é conservador** | Só aparece se os índices de linha ainda valem (nenhuma operação estrutural rodou depois de alterar células). Prefere não mostrar a mostrar errado. |
| **Reconciliação em centavos inteiros** | `1.005` vira 101 centavos por arredondamento do texto decimal, não por `valor * 100`. |
| **Memoização por objeto `Dataset` (WeakMap)** | Datasets são imutáveis, então o cache nunca fica velho e a análise pesada não roda no render. |
| **Limites centralizados em `config/limits.ts`** | Nenhum número mágico espalhado; os mesmos limites valem no cliente e no servidor. |

---

## Segurança e privacidade

O modelo de ameaças completo, o checklist de publicação e os riscos aceitos estão em **[SECURITY.md](SECURITY.md)**. Resumo:

| Ameaça | Defesa |
| --- | --- |
| Vazamento de dados para a IA | Só nomes de colunas, tipos e contagens inteiras agregadas. Valores de células e nome do arquivo nunca saem. Nomes de coluna que são dados pessoais (e-mail, CPF, telefone) **bloqueiam o envio**. Um teste confere que nenhum valor aparece no *payload*. |
| Prompt injection / saída do modelo | Só operações da whitelist, validadas por schema com limites de tamanho e conferidas contra as colunas reais; o usuário revisa antes de aplicar. Nada de `eval`. |
| Custo da IA em demo pública | Limite por minuto por cliente e global, **orçamento diário** por cliente e global, chave-mestra `AI_DISABLED` e, sem chave, a rota paga simplesmente não existe (503). |
| Abuso da rota | Verificação de origem e `Sec-Fetch-Site`, tipo de conteúdo JSON, corpo limitado e lido em *streaming*, schema, identificação do cliente resistente a `X-Forwarded-For` forjado. |
| Arquivo malicioso | Inspeção do diretório do ZIP antes de abrir o XLSX (soma descompactada, número de entradas, assinatura); corte de linhas e colunas **antes** de alocar. |
| Injeção de fórmula na exportação | Prefixo `'` em células e cabeçalhos perigosos, com aviso ao usuário. |
| XSS / injeção de scripts | CSP com nonce, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, HSTS; React escapa texto por padrão. |
| Cabeçalhos como `__proto__` | Nomes reservados ganham sufixo; estruturas indexadas por nome vindo de arquivo não usam o protótipo de `Object`. |
| Receitas e planos de terceiros | Mesmo schema do plano de IA, tamanho limitado antes do `JSON.parse`, e um **orçamento de caracteres** por operação de texto para que uma substituição maliciosa não derrube a aba. |
| Cadeia de suprimentos | `npm audit` sem vulnerabilidades, Dependabot semanal, ações do CI fixadas por hash de commit. |

---

## Qualidade e testes

```bash
npm run typecheck   # TypeScript strict
npm run lint        # ESLint
npm test            # 852 testes unitários (Vitest)
npm run build       # build de produção
npm run test:e2e    # 91 execuções de navegador (Playwright; veja a nota sobre instalar Firefox e WebKit)
```

| Camada | O que cobre |
| --- | --- |
| **Unitários** (852) | Cada operação do motor, validadores, parsing, perfil, diagnóstico, comparação, reconciliação, cruzamento por chave, assistente local, rota de IA (incluindo orçamentos diários), limitador de requisições, receitas e exportação. |
| **Protocolo da IA, offline** | O SDK real conversa com um servidor falso local: cabeçalho de autenticação, corpo da requisição, novas tentativas, reparo de JSON malformado e mapeamento de erros, sem precisar de chave. |
| **Propriedades** | `engine.fuzz.test.ts` roda 1.500 planos aleatórios (todas as operações, ids obsoletos, parâmetros inválidos) conferindo que o arquivo de entrada nunca é mutado, ids e nomes seguem únicos e as contagens fecham. `multi-dataset.fuzz.test.ts` compara 800 pares de arquivos com um oráculo de força bruta. Ambos foram validados **quebrando o código de propósito** (teste de mutação). |
| **Navegador** (87 em Chromium + fumaça em 4 projetos) | Fluxos completos, cabeçalhos de segurança e CSP, **nenhum erro de console** nos temas claro e escuro, Web Worker de fato usado, teclado e acessibilidade. Um teste de fumaça roda também em **Firefox, WebKit e celular** (Pixel 7 e iPhone 14 emulados), conferindo o fluxo, o console e que a página não rola para o lado. A suíte inteira foi repetida 3 vezes em paralelo para caçar testes instáveis. |
| **Acessibilidade** | Varredura axe-core (WCAG 2.x A/AA) na landing, em todos os módulos, na paleta, nos estados de edição e realce, no formulário de cruzamento e no painel de planejamento, nos dois temas. As cores do tema foram ajustadas para passar nos contrastes. |

O **CI** (GitHub Actions) roda em todo push e pull request: tipos, lint, testes unitários, build, `npm audit` das dependências de produção e a suíte de navegador.

---

## Stack tecnológica

| Área | Tecnologia |
| --- | --- |
| Aplicação | Next.js 16 (App Router), React 19, TypeScript `strict` |
| Interface | Tailwind CSS v4, Radix UI, Lucide, tema claro e escuro |
| Planilhas | ExcelJS e Papa Parse, só no navegador (importados dinamicamente) |
| Inteligência artificial | Groq SDK, rota server-side, saída estruturada em JSON |
| Validação | Zod (contratos de operações e do plano) e validadores de domínio brasileiros |
| Testes | Vitest 5, Testing Library, jsdom, Playwright (Chromium, Firefox, WebKit), axe-core |
| Qualidade e CI | ESLint, TypeScript, GitHub Actions, Dependabot |
| Hospedagem | Vercel |

---

## Estrutura do repositório

```text
src/
  app/                    Rotas (landing, /workspace, /api/ai/plan, /api/ai/status), metadados e ícones
  components/ui/          Primitivas de interface reutilizáveis
  components/workspace/   Fluxo de trabalho: importação, tabela, qualidade, IA, consolidar, comparar...
  config/                 Limites do sistema (limits.ts), IA e site
  lib/
    ai/                   Planejador (Groq), assistente local, sanitização de contexto, status
    compare/ merge/       Comparação e consolidação/cruzamento por chave
    reconcile/            Parsing monetário e reconciliação em centavos
    profiler/ quality/    Inferência de tipos, problemas, diagnóstico e Health Score
    transformations/      Motor determinístico e operações
    spreadsheet/          Parsing (Worker), normalização, exportação CSV/XLSX, relatórios
    recipes/              Receitas salvas e compartilháveis
    security/ server/     CSP, proteção de requisições, limitadores, logs seguros
    validation/           CPF, CNPJ, e-mail, telefone, datas, números
  schemas/                Contratos Zod das operações e do plano
  types/                  Tipos de domínio compartilhados
e2e/                      Playwright: fluxos e acessibilidade
docs/                     Screenshots e o prompt de especificação original
scripts/                  Launcher dos testes e gerador de screenshots
```

---

## Como executar

**Pré-requisitos:** Node.js 22 ou superior (versão do CI) e npm 10 ou superior. Chave da Groq só se quiser o modo IA.

```bash
git clone https://github.com/kkaua05/sheetops-ai.git
cd sheetops-ai
npm install
npm run dev
```

Abra [http://localhost:3000](http://localhost:3000). Sem nenhuma configuração tudo funciona, com o assistente local no lugar da IA.

| Comando | Finalidade |
| --- | --- |
| `npm run dev` | Servidor de desenvolvimento |
| `npm run build` / `npm run start` | Build e execução de produção |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript sem gerar arquivos (rode `npx next typegen` uma vez em um clone novo) |
| `npm test` | Testes unitários (`npm test -- src/lib/ai` roda uma pasta ou arquivo) |
| `npm run test:e2e` | Testes de navegador (Playwright sobe o servidor sozinho). Na primeira vez rode `npx playwright install` para baixar Chromium, Firefox e WebKit |

> **Windows:** use sempre `npm test`, não `npx vitest`. O launcher `scripts/vitest.mjs` normaliza a letra do drive, que o Git Bash às vezes envia em minúscula e que faz o Vitest 4+ falhar em todos os arquivos.

---

## Configuração

Todas as variáveis são opcionais e **só do servidor** (nunca use o prefixo `NEXT_PUBLIC_`). Copie `.env.example` para `.env.local`.

| Variável | Padrão | Efeito |
| --- | --- | --- |
| `GROQ_API_KEY` | vazio | Ativa o modo IA. Sem ela a rota de IA responde 503 e a tela usa o assistente local. Crie em <https://console.groq.com/keys>. |
| `GROQ_MODEL` | `openai/gpt-oss-120b` | Modelo usado no planejamento. |
| `AI_DAILY_CLIENT_LIMIT` | `30` | Pedidos de IA por visitante em 24 h. Acima disso: 429 e a tela oferece o assistente local. |
| `AI_DAILY_GLOBAL_LIMIT` | `500` | Pedidos de IA do site inteiro em 24 h (teto de custo). |
| `AI_DISABLED` | desligado | `1`/`true`/`yes`/`on` desliga a IA sem remover a chave. |
| `TRUSTED_PROXY_HOPS` | `1` | Quantos proxies em cadeia há na frente do app (define como o IP do visitante é lido para o limite por cliente). Desnecessário na Vercel e no Cloudflare. |
| `SITE_URL` | `http://localhost:3000` | Origem pública do site, usada no sitemap, no `robots.txt` e na prévia ao compartilhar o link. **Defina em produção.** |

Para conferir a conexão com a IA, abra **Limpeza com IA**: a tela mostra *"IA conectada · modelo …"* quando chave e modelo foram aceitos. O mesmo diagnóstico está em `GET /api/ai/status?probe=1`, que nunca devolve a chave.

---

## Deploy na Vercel

A demonstração pública está em **[sheetops-ai.vercel.app](https://sheetops-ai.vercel.app)** e roda **sem chave de IA**, ou seja, sem custo e sem risco de alguém gastar uma cota. O projeto está ligado a este repositório: cada push em `main` gera um novo deploy de produção.

Para publicar a sua própria cópia:

1. Importe o repositório em [vercel.com/new](https://vercel.com/new). O Next.js é detectado sozinho; não há comandos para configurar.
2. Em *Settings → Environment Variables*, defina `SITE_URL` com o endereço final (por exemplo `https://seu-projeto.vercel.app`) e faça um novo deploy.
3. **Opcional, para ligar a IA:** adicione `GROQ_API_KEY`. Antes disso, **defina um limite de gasto no painel da Groq**: ele é a proteção definitiva contra custo. Os orçamentos diários e a chave-mestra `AI_DISABLED` são camadas adicionais.

Detalhes e o checklist completo de publicação estão em [SECURITY.md](SECURITY.md). Os limites de uso da rota de IA ficam na memória de cada instância; em hospedagem *serverless* cada instância tem os seus.

---

## Limites e limitações conhecidas

**Limites do sistema** (todos em [`src/config/limits.ts`](src/config/limits.ts)):

| Limite | Valor |
| --- | --- |
| Tamanho do arquivo | 15 MB |
| Linhas por arquivo | 50.000 |
| Colunas por arquivo | 100 |
| XLSX descompactado | 150 MB, no máximo 2.000 entradas no ZIP |
| Operações por plano | 20 |
| Instrução (IA ou assistente local) | 2.000 caracteres |
| Histórico de desfazer | 20 passos |

**Limitações conhecidas**, ditas com franqueza:

- A suíte completa de navegador roda em **Chromium**; Firefox, WebKit (Safari) e telas de celular (Pixel 7 e iPhone 14 emulados) rodam um teste de fumaça do fluxo principal. Dispositivos reais não foram testados.
- A acessibilidade foi verificada por ferramenta automática; **teste manual com leitor de tela não foi feito**.
- O assistente local entende um **vocabulário fixo** (a tela lista quais pedidos); pedidos livres precisam do modo IA.
- A integração com a Groq é coberta por testes contra um servidor falso; a chamada real depende da chave de quem hospeda.
- Os arquivos não são persistidos: ao recarregar a página, o workspace recomeça (é uma escolha de privacidade, não um defeito).
- Limites de uso da rota de IA em memória, por instância.

---

## Desenvolvimento assistido por IA

Este projeto foi desenvolvido com apoio de assistentes de IA (Claude Code). O prompt de especificação original está em [docs/original-prompt.txt](docs/original-prompt.txt) e as convenções que o assistente segue estão em [CLAUDE.md](CLAUDE.md). A IA acelera a escrita; o que garante a qualidade são os portões automatizados que todo código precisa atravessar: tipos estritos, lint, 852 testes unitários, 91 execuções de navegador, testes de propriedades com mutação, varredura de acessibilidade e auditoria de dependências.

---

## Licença

Distribuído sob a licença [MIT](LICENSE).

<div align="center">

<br/>

**[▶ Ver o sistema ao vivo](https://sheetops-ai.vercel.app)** · [Segurança](SECURITY.md) · [Código](src)

</div>
