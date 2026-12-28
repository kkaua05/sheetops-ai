# Segurança

SheetOps AI processa planilhas **no navegador**. A única rota de servidor que faz trabalho de verdade é `POST /api/ai/plan`, que fala com a Groq (serviço pago). Este documento descreve o modelo de ameaças, as defesas implementadas e o que verificar antes de publicar.

## Como reportar uma vulnerabilidade

Use **GitHub → Security → Report a vulnerability** (aviso privado) neste repositório. Não abra issue pública com detalhes de exploração. Descreva o impacto e como reproduzir; a resposta inicial deve acontecer em poucos dias.

## Modelo de ameaças

| Ameaça | Defesa |
|---|---|
| XSS / injeção de script | CSP estrita com nonce por requisição e `strict-dynamic` (`src/proxy.ts`, `lib/security/csp.ts`); sem `eval`; React escapa todo texto; o único `dangerouslySetInnerHTML` é uma constante do próprio código |
| Clickjacking | `frame-ancestors 'none'` + `X-Frame-Options: DENY` |
| Uso da cota da Groq por outros sites (CSRF) | Verificação de `Sec-Fetch-Site`/`Origin`, `Content-Type: application/json` obrigatório (415) |
| Abuso e custo da rota de IA | Limite por cliente e **teto global**, chave de cliente resistente a `X-Forwarded-For` forjado, tabela de limites com tamanho máximo, corpo limitado por streaming (512 KB), prompt ≤ 2000 caracteres, ≤ 20 operações, tokens máximos fixos, prazo total de 55 s |
| Vazamento de dados para a IA | Só nomes de colunas, tipos e **contagens** saem do navegador. Nenhum valor de célula e **nenhum nome de arquivo**. Teste automatizado garante. Arquivo sem cabeçalho: o import pergunta (e há a opção “Primeira linha é cabeçalho”), e nomes de coluna que são e-mail/CPF/CNPJ/telefone são recusados no navegador e no servidor |
| Prompt injection | Saída do modelo nunca é executada: só operações da whitelist, validadas por Zod (com limites de tamanho) e por `finalizePlan`; o usuário revisa e desmarca operações antes de aplicar; destrutivas são sinalizadas |
| Arquivo malicioso (zip bomb) | Antes de abrir um XLSX, o diretório do ZIP é inspecionado: soma descompactada ≤ 150 MB (medido: ~7× de compressão, ~7–9× de memória ao abrir), ≤ 2000 entradas, assinatura ZIP válida; CSV e XLSX têm corte por número de linhas; o XLSX também corta por colunas **antes** de alocar (uma célula na coluna XFD de cada linha não estoura a memória) |
| Cabeçalhos como `__proto__` | Nomes reservados ganham sufixo; linhas e contadores não usam o protótipo de `Object` |
| Injeção de fórmula (CSV Injection) | Células **e cabeçalhos** que começam com `= + - @ TAB CR` recebem `'` no CSV; o usuário é avisado quantas foram protegidas. Números com sinal (`-149,90`) e telefones com `+` (`+55 11 99999-8888`) não podem conter fórmula e passam intactos. XLSX grava texto como texto |
| Nome de arquivo malicioso no download | `safeFileName` remove separadores de caminho, caracteres de controle e nomes ocultos |
| Gasto da IA por visitantes | Limite por minuto por cliente e global, **orçamento diário** por cliente e global (consultados juntos e cobrados só quando todos permitem), chave-mestra `AI_DISABLED` e, na tela, o **assistente local** como alternativa sem custo quando a IA falha, está desligada ou atingiu o limite |
| Segredos | `GROQ_API_KEY` só é lida no servidor; nunca `NEXT_PUBLIC_`; sem segredos no histórico do git; logs usam `describeError` (sem corpo/cabeçalhos do SDK) |
| Informação em erros | Respostas de erro são mensagens fixas; detalhes do Zod e do provedor nunca vão ao cliente |
| Dependências | `npm audit` no CI (falha em high/critical), Dependabot semanal (npm e GitHub Actions). As ações do CI são fixadas pelo hash do commit (o comentário `# v4` diz a versão), para que uma tag movida não injete código no pipeline |
| Edição de texto em massa com plano de IA ou receita de terceiros | Cada célula ≤ 32.767 caracteres **e** um orçamento total de 64 milhões de caracteres por operação (`MAX_TEXT_EDIT_OUTPUT_CHARS`): uma substituição maliciosa não derruba a aba. Receitas importadas passam pelo mesmo schema do plano de IA, com limite de tamanho antes do `JSON.parse` |

Cabeçalhos em todas as respostas: `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy` (câmera, microfone, geolocalização… desligados), `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy`, `Strict-Transport-Security`. As rotas `/api/*` respondem com `default-src 'none'` e `Cache-Control: no-store`.

## Checklist antes de publicar

### No GitHub (repositório público)

Estas opções ficam em **Settings** do repositório e não podem ser feitas por código:

1. **Security → Private vulnerability reporting**: ative. É o canal que este documento promete em “Como reportar uma vulnerabilidade”.
2. **Code security**: ative *Dependabot alerts*, *Dependabot security updates*, *Secret scanning* e **Push protection** (bloqueia o commit de uma chave por engano) e o *Code scanning (CodeQL) – default setup*.
3. **Branches → regra para `main`**: exigir que o CI (`verify` e `e2e`) passe e bloquear *force push* e exclusão da branch.
4. **Actions → General**: permissões padrão do `GITHUB_TOKEN` em *Read repository contents*, e exigir aprovação para workflows de quem contribui pela primeira vez.
5. Nunca coloque `GROQ_API_KEY` em *Secrets* de um workflow que rode código de forks.

### Na hospedagem

1. **Sirva somente por HTTPS** (o HSTS só vale sobre HTTPS).
2. Configure `GROQ_API_KEY` como variável **do servidor**. Crie uma chave dedicada à produção e **defina um limite de gasto/cota** no painel da Groq: é a proteção definitiva contra custo. Além dos limites por minuto, a rota tem **orçamentos diários** (`AI_DAILY_CLIENT_LIMIT`, padrão 30 por visitante; `AI_DAILY_GLOBAL_LIMIT`, padrão 500 no site todo) e uma **chave-mestra** (`AI_DISABLED=1` desliga a IA sem apagar a chave). Pedidos malformados ou recusados por um dos orçamentos não gastam os orçamentos diários nem o global.
3. Atrás de proxy ou CDN: confirme que ele define `X-Forwarded-For` (acrescentando o IP real ao final) ou que a plataforma fornece `x-vercel-forwarded-for`/`cf-connecting-ip`. Com **mais de um proxy em cadeia** (ex.: CDN + balanceador), defina `TRUSTED_PROXY_HOPS` com o número deles (o IP do visitante é a entrada que fica essa quantidade de posições antes do fim); com o padrão (1) todos os visitantes seriam vistos como o CDN e dividiriam um único limite. Sem proxy algum, o cliente escolhe o próprio IP: o app usa uma impressão digital de `User-Agent` + `Accept-Language` como chave e só o teto global protege o custo.
4. Em Vercel/serverless cada instância tem seus próprios limites em memória. Se precisar de limite global rígido, use um armazenamento compartilhado (Redis/KV).
5. Defina `SITE_URL` (origem do site, ex.: `https://seu-dominio.com`); sem ela o sitemap, o `robots.txt` e a prévia de link apontam para `localhost`.
6. Rode `npm audit` e `npm run test:e2e` contra o build de produção.
7. **Demo pública sem custo** (é o que roda em https://sheetops-ai.vercel.app): se você não configurar `GROQ_API_KEY`, a única rota paga deixa de existir (responde 503) e todo o resto do produto continua funcionando: a tela detecta isso e usa o **assistente local** (sem IA, no navegador), então o visitante ainda consegue descrever a limpeza em português. É a opção mais segura para um portfólio.
8. Visitantes nunca veem nomes de variáveis ou detalhes da chave: em produção `GET /api/ai/status` devolve só um código (`reason`) e a tela escreve a mensagem.

## Riscos conhecidos e aceitos

- **`style-src 'unsafe-inline'`**: o React renderiza atributos `style=""` (barras de progresso, atrasos de animação) que um nonce não cobre. Estilo inline não executa código.
- **Avisos moderados do `npm audit`** em `archiver` → `glob` (dependências do ExcelJS). São código de Node que o ExcelJS não usa no navegador (o bundle do navegador do ExcelJS não os inclui) e o ExcelJS está fora do bundle do servidor (`serverExternalPackages`). Sem correção compatível disponível.
- **Limites em memória** (ver item 4 do checklist).
- A leitura de planilhas roda num Web Worker (a interface não congela), mas as operações de limpeza, comparação e ordenação ainda usam a thread principal; os limites (15 MB, 50 mil linhas, 100 colunas, 150 MB descompactados) existem para manter isso viável.
