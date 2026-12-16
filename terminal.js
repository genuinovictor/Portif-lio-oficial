// Terminal interativo: o visitante testa como eu penso.
// Tudo aqui vem dos projetos reais (READMEs e código dos repositórios públicos).
// As demos reproduzem regras que estão no código de verdade.
(() => {
  const root = document.getElementById('term');
  if (!root) return;
  const out = document.getElementById('termOut');
  const form = document.getElementById('termForm');
  const input = document.getElementById('termInput');

  // ---------- Saída ----------
  // Marcação só para textos escritos aqui (nunca para o que o visitante digita):
  // *destaque*  ~discreto~  !alerta!  [comando clicável]
  const MARK = /\*([^*]+)\*|~([^~]+)~|!([^!]+)!|\[([^\]]+)\]/g;

  function line(text = '', cls) {
    const el = document.createElement('div');
    el.className = 't-line' + (cls ? ' ' + cls : '');
    let last = 0;
    text.replace(MARK, (m, a, b, c, d, i) => {
      if (i > last) el.append(text.slice(last, i));
      const span = document.createElement(d ? 'button' : 'span');
      span.textContent = a || b || c || d;
      span.className = a ? 't-acc' : b ? 't-mut' : c ? 't-warn' : 't-cmd';
      if (d) { span.type = 'button'; span.dataset.cmd = d; }
      el.append(span);
      last = i + m.length;
      return m;
    });
    if (last < text.length) el.append(text.slice(last));
    out.append(el);
  }
  const print = (...lines) => lines.forEach(l => line(l));
  const plain = (text, cls) => { // texto do visitante, sem marcação
    const el = document.createElement('div');
    el.className = 't-line' + (cls ? ' ' + cls : '');
    el.textContent = text;
    out.append(el);
  };
  const echo = cmd => {
    const el = document.createElement('div');
    el.className = 't-line t-echo';
    const p = document.createElement('span');
    p.className = 't-prompt';
    p.textContent = 'visitante@joao:~$ ';
    el.append(p, cmd);
    out.append(el);
  };
  const scroll = () => { out.scrollTop = out.scrollHeight; };

  // ---------- Dinheiro em centavos (nunca float, como na Go Wallet) ----------
  const brl = c => (c < 0 ? '-' : '') + 'R$ ' + Math.floor(Math.abs(c) / 100).toLocaleString('pt-BR') + ',' + String(Math.abs(c) % 100).padStart(2, '0');
  function toCents(s) {
    if (!/^\d{1,9}([.,]\d{1,2})?$/.test(s || '')) return null;
    const [i, d = ''] = s.replace(',', '.').split('.');
    return Number(i) * 100 + Number(d.padEnd(2, '0'));
  }

  // ---------- CPF (porta de Cpf.java da Bolsistas API) ----------
  const cpfDigito = (d, n) => {
    let soma = 0;
    for (let i = 0; i < n; i++) soma += Number(d[i]) * (n + 1 - i);
    const r = (soma * 10) % 11;
    return r === 10 ? 0 : r;
  };
  const cpfValido = d => d.length === 11 && new Set(d).size > 1 &&
    cpfDigito(d, 9) === Number(d[9]) && cpfDigito(d, 10) === Number(d[10]);
  const cpfMascara = d => `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**`;

  // ---------- Folha proporcional (porta de CalculadoraFolha.java) ----------
  const parseData = s => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
    if (!m) return null;
    const dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return dt.getUTCMonth() === +m[2] - 1 ? dt : null;
  };
  const fmtData = d => d.toISOString().slice(0, 10).split('-').reverse().join('/');
  const DIA = 86400000;
  function halfEven(num, den) { // divisão inteira com arredondamento HALF_EVEN
    let q = Math.floor(num / den);
    const r2 = 2 * (num - q * den);
    if (r2 > den || (r2 === den && q % 2 === 1)) q++;
    return q;
  }

  // ---------- Estado das demos ----------
  const wallet = { saldo: 0, chaves: new Map(), seq: 0 };
  let desafioAtual = null;
  let proximoDesafio = 0;

  // ---------- Conteúdo: projetos e decisões reais ----------
  const PROJETOS = {
    'go-wallet': {
      nome: 'Go Wallet API', stack: 'Go puro, zero dependências',
      problema: 'Em pagamentos, três falhas custam dinheiro: race condition, cobrança em dobro e perda de dados no restart.',
      decisoes: [
        'Um mutex *por conta*, não um global. Na transferência, as duas contas são travadas *sempre em ordem crescente de ID*, o que elimina deadlock. Teste: [corrida ordem]',
        'Header *Idempotency-Key*: repetir a chave devolve a mesma transação; reusar com outros dados retorna 409. Teste: [deposito 150 chave-1]',
        'Journal append-only com fsync: o evento é gravado *antes* de o saldo mudar. Se o disco falha, o saldo não muda.',
        'Valores em centavos (int64), nunca float.',
        'O domínio recebe uma interface Journal: trocar o arquivo por PostgreSQL não muda nenhuma regra.',
      ],
      tradeoffs: [
        'Sem dependências para mostrar o que a biblioteca padrão entrega, ao custo de escrever mais coisa à mão.',
        'Estado em memória e journal sem compactação: simples e rápido (~1,4 µs por transferência), mas o restart fica mais lento com o tempo. Próximo passo: snapshot ou SELECT ... FOR UPDATE.',
        'Autenticação e estorno ficaram de fora *de propósito* e estão no roadmap.',
      ],
      prova: '8.000 transferências aleatórias em 16 goroutines conservam o dinheiro total; 50 requisições com a mesma chave aplicam o depósito uma vez. Tudo com o detector de race ligado.',
      link: 'https://github.com/genuinovictor/go-wallet-api',
    },
    bolsistas: {
      nome: 'Bolsistas API', stack: 'Java 21, Spring Boot, PostgreSQL, Flyway',
      problema: 'Programas de bolsa em planilha erram em coisas que custam dinheiro público: pagar desligado, pagar mês cheio a quem entrou no dia 20, duplicar a folha, expor CPF.',
      decisoes: [
        'Cada erro vira uma *regra explícita e testada*. Folha proporcional aos dias de vigência. Teste: [folha 2500 2026-11-16]',
        'Folha idempotente no código *e* no banco: UNIQUE (bolsista, competência).',
        'CPF validado pelos dígitos e *mascarado* em toda resposta (LGPD). Teste: [cpf 529.982.247-25]',
        'Lock otimista com @Version: na edição concorrente, o segundo recebe 409 em vez de sobrescrever.',
        'CalculadoraFolha não depende de Spring nem de banco, então é testada com testes unitários rápidos.',
      ],
      tradeoffs: [
        'Pacotes por funcionalidade, não por camada: tudo sobre folha fica em folha/.',
        'ddl-auto: validate. Quem cria o banco é o Flyway; o Hibernate só confere se o mapeamento bate com ele.',
        '@EntityGraph na consulta da folha para evitar o problema de N+1 consultas.',
      ],
      prova: 'Testes unitários do CPF e do cálculo (mês cheio, meio do mês, fora da vigência, arredondamento) e de integração com MockMvc.',
      link: 'https://github.com/genuinovictor/bolsistas-api-spring',
    },
    helpdesk: {
      nome: 'Help Desk', stack: 'Django, DRF, Vue 3, Docker',
      problema: 'Chamados de TI precisam de prazo, fluxo e indicadores, com três perfis de acesso que veem coisas diferentes.',
      decisoes: [
        'Regras no backend, não na tela. O front mostra só os botões que a API manda, *e a API revalida tudo*, porque a interface não é barreira de segurança.',
        'Máquina de estados: não dá para resolver sem antes atender. Teste: [chamado aberto resolvido]',
        'SLA pela categoria, ajustado pela prioridade (urgente = 1/4 do prazo, baixa = o dobro). Teste: [sla rede urgente]',
        'Solicitante recebe *404, não 403*, ao abrir chamado alheio: assim nem fica sabendo que ele existe.',
        'select_for_update numa transação para dois atendentes não mudarem o mesmo chamado ao mesmo tempo.',
      ],
      tradeoffs: [
        'SQLite na demo para subir com um comando, trocável por PostgreSQL.',
        'select_related na listagem contra N+1 e índice em (status, prazo_sla) para o filtro de SLA estourado.',
      ],
      prova: '13 testes: cálculo de SLA, fluxo completo, transições inválidas, isolamento entre solicitantes, notas internas e permissões.',
      link: 'https://github.com/genuinovictor/helpdesk-django-vue',
    },
    transparencia: {
      nome: 'Transparência PB', stack: 'JavaScript, Chart.js, API SICONFI, Vercel',
      problema: 'Para onde vai o dinheiro público da Paraíba, de um jeito que qualquer pessoa consiga ler.',
      decisoes: [
        'Sem servidor: site estático e o navegador consulta direto a API do Tesouro.',
        'Abre na hora com um *snapshot* e atualiza com os dados ao vivo. Se a API cai, o snapshot segue e um selo avisa.',
        'Despesa *liquidada*, não empenhada: o serviço já foi entregue, então é mais fiel.',
        'Gasto *por habitante* para comparar cidades de tamanhos diferentes de forma justa.',
      ],
      tradeoffs: [
        'Valores nominais, sem correção pela inflação, e isso está declarado no painel.',
        'Lógica de dados em funções puras, separada da interface, para dar para testar com o runner nativo do Node.',
      ],
      prova: 'Testes da camada de dados. Quando o Tesouro publica um ano novo, ele aparece sem mudar código.',
      link: 'transparencia/',
    },
    'clima-safra': {
      nome: 'Clima x Safra', stack: 'Python, pandas, statsmodels, scikit-learn, SQL',
      problema: 'Quanto da safra de feijão e milho se perde quando falta chuva, e dá para antecipar?',
      decisoes: [
        'Perda = 1 − área colhida ÷ área plantada: o indicador mais direto de quebra de safra no semiárido.',
        'Chuva como *anomalia em relação à média do próprio município*, para não comparar Sertão com Litoral.',
        'Validação *temporal*: treino até 2018, teste em 2019–2023, sem embaralhar anos. O modelo nunca vê o futuro.',
        'A comparação é com a média histórica do município, não com zero. O modelo errou 8,9% menos que ela.',
      ],
      tradeoffs: [
        'R² = 0,18 e isso está no README. Chuva explica parte da perda; pragas, crédito e preço não estão no modelo.',
        'Chuva de satélite tem resolução de ~50 km e suaviza o local. Interpolação IDW com os 4 pontos mais próximos.',
        'É associação, não experimento controlado. Forte e coerente com a agronomia, mas dito com esse cuidado.',
      ],
      prova: 'Com chuva 40% abaixo da média, 65% da área plantada não é colhida; em ano normal, menos de 5%. Testes de dados, interpolação e modelo.',
      link: 'https://github.com/genuinovictor/clima-safra-pb',
    },
    'licitacoes-pb': {
      nome: 'Lakehouse de Compras Públicas PB', stack: 'PySpark, Delta Lake, dbt, AWS (S3, Glue, Athena), Terraform, Databricks',
      problema: 'As compras públicas da Paraíba estão no PNCP, mas espalhadas numa API paginada e instável, com registros retificados e dados de pessoas físicas.',
      decisoes: [
        'Arquitetura medalhão: a bronze guarda o JSON bruto, então uma mudança na API nunca perde dado e tudo pode ser reprocessado.',
        'Silver em Delta com *MERGE* pela chave e versão mais recente: o PNCP republica retificações e só a última fica.',
        'CPF de pessoa física mascarado antes do consumo, com regra de qualidade e teste do dbt que barram qualquer CPF completo (LGPD).',
      ],
      tradeoffs: [
        'Camada serving em Parquet simples para qualquer motor ler (Athena, DuckDB, Power BI), mesmo duplicando a silver.',
        'Infra na AWS por Terraform com OIDC: nenhuma chave guardada no GitHub, papel restrito à branch main.',
      ],
      prova: 'CI roda os testes em Parquet e em Delta, o dbt com 36 modelos e testes, e terraform validate a cada push.',
      link: 'https://github.com/genuinovictor/licitacoes-pb-lakehouse',
    },
    'agro-pb': {
      nome: 'Agro PB em Dados', stack: 'Python, pandas, SQLite, SQL, Streamlit',
      problema: 'Dados oficiais da agricultura da Paraíba espalhados em tabelas difíceis de consultar. A ideia veio do trabalho na EMPAER.',
      decisoes: [
        'Retentativas com backoff exponencial e, se a API do IBGE cair, o último snapshot salvo: o pipeline nunca quebra por instabilidade externa.',
        'Regras de qualidade antes da carga: sem duplicidade, sem negativos, só municípios da Paraíba, e os símbolos de ausente do IBGE (-, ..., X) tratados.',
        'Modelo dimensional (dimensões + fatos) e views com funções de janela para ranking e variação ano a ano.',
      ],
      tradeoffs: [
        'SQLite como banco analítico, com chaves primárias e estrangeiras.',
        'Valores nominais em mil reais, como o IBGE publica, e declarados assim.',
      ],
      prova: 'CI roda os testes e o pipeline completo a cada push. Modo --offline usa o snapshot do repositório.',
      link: 'https://github.com/genuinovictor/agro-pb-pipeline',
    },
    tcle: {
      nome: 'TCLE de pesquisa · UNIPÊ', stack: 'HTML, CSS, JavaScript, Apps Script, Google Sheets',
      problema: 'Uma pesquisa acadêmica precisa de registro do consentimento de cada participante.',
      decisoes: [
        'Cada aceite é registrado na planilha *antes* de liberar o PDF do termo. Primeiro a prova, depois a entrega.',
        'Os aceites vão para uma planilha do Google Sheets via Apps Script.',
      ],
      tradeoffs: [],
      prova: 'No ar em projeto-giselle.vercel.app.',
      link: 'https://projeto-giselle.vercel.app',
    },
    laboratorio: {
      nome: 'Laboratório de análise de dados', stack: 'JavaScript, SVG, SQL, estatística',
      problema: 'Mostrar análises de BI funcionando, não só descritas.',
      decisoes: [
        '21 tipos de gráfico e 7 análises que rodam no navegador: coorte, RFM, previsão, teste A/B, qualidade de dados e um gerador de SQL.',
      ],
      tradeoffs: ['Tudo no cliente: abre sem login e sem backend.'],
      prova: 'Aberto em /dados.',
      link: 'dados/',
    },
    empaer: {
      nome: 'EMPAER Atende', stack: 'Django, DRF, JWT, Vue 3, Pinia, PostgreSQL',
      privado: true,
      problema: 'Produtores rurais e organizações da Paraíba pedem apoio técnico (assistência técnica, crédito rural, regularização fundiária) e acompanham cada chamado.',
      decisoes: [
        'Login único com *cinco perfis de acesso*: cada perfil vê e faz só o que precisa.',
        'A mesma plataforma organiza o lado da equipe: metas, atividades, agenda, diárias e veículos.',
      ],
      tradeoffs: [],
      prova: 'No ar como plataforma oficial de atendimento da EMPAER.',
      link: 'https://prodes.empaer.pb.gov.br/empaeratende/login',
    },
    'rh-prodes': {
      nome: 'RH PRODES', stack: 'Django, DRF, Vue 3, Chart.js, Leaflet, Docker',
      privado: true,
      problema: 'Gestão dos bolsistas do PRODES-PB nas 36 unidades da EMPAER.',
      decisoes: [
        'Dados bancários *criptografados* e trilha de auditoria desde o início.',
        'Cadastro único, lotação nas 36 unidades, ocorrências e importação de planilha CSV.',
        'Relatórios em Excel e PDF e mapa interativo da Paraíba para a gestão.',
      ],
      tradeoffs: [],
      prova: 'Em uso interno na EMPAER.',
    },
    videira: {
      nome: 'Videira', stack: 'Next.js 14, TypeScript, Prisma, PostgreSQL',
      privado: true,
      problema: 'Escalas de culto para ministérios de louvor sem conflito de disponibilidade.',
      decisoes: [
        'Detector de conflitos de disponibilidade na hora de montar a escala.',
        'Repertório com tons e divisão vocal, equipe por papéis, convites e resumos via WhatsApp e PWA no celular.',
      ],
      tradeoffs: [],
      prova: 'Em desenvolvimento.',
    },
  };

  // ---------- Desafios: o visitante decide, depois vê o que eu fiz ----------
  const DESAFIOS = [
    {
      titulo: 'O cliente clica duas vezes em "Pagar" (ou a rede cai e o app reenvia).',
      opcoes: ['a) Desabilito o botão depois do primeiro clique', 'b) Exijo um Idempotency-Key e o servidor devolve a mesma transação', 'c) Recuso transações iguais feitas nos últimos 5 segundos'],
      certa: 'b',
      porque: [
        'Desabilitar o botão ajuda a experiência, mas não resolve o reenvio da rede. A interface não é barreira.',
        'A janela de 5 s bloqueia duas compras legítimas e iguais e deixa passar um reenvio lento.',
        'Na Go Wallet, a mesma chave devolve a mesma transação; requisições simultâneas com a mesma chave esperam a primeira; reusar a chave com outros dados dá 409.',
        'Prove você mesmo: [deposito 150 chave-1] duas vezes, depois [deposito 999 chave-1].',
      ],
    },
    {
      titulo: 'Duas transferências simultâneas entre as mesmas contas, uma A→B e outra B→A.',
      opcoes: ['a) Um mutex global para o sistema inteiro', 'b) Um mutex por conta, travando na ordem em que a transferência chega', 'c) Um mutex por conta, travando sempre na ordem crescente de ID'],
      certa: 'c',
      porque: [
        'O global é correto, mas serializa tudo: uma transferência trava todas as outras.',
        'Travar na ordem de chegada causa deadlock: uma pega A e espera B, a outra pega B e espera A.',
        'Ordem fixa por ID faz as duas tentarem A primeiro. Uma espera, nenhuma trava para sempre.',
        'Veja acontecer: [corrida ordem]',
      ],
    },
    {
      titulo: 'Bolsa de R$ 2.500. O bolsista entrou no dia 16 de um mês de 30 dias, e alguém rodou a folha duas vezes.',
      opcoes: ['a) Paga R$ 2.500 duas vezes: a folha é a folha', 'b) Paga 15/30 da bolsa uma única vez', 'c) Paga 16/30 da bolsa uma única vez'],
      certa: 'b',
      porque: [
        'Do dia 16 ao dia 30 são 15 dias, contando os dois. 16/30 é o erro clássico de subtrair datas.',
        'A folha é idempotente: garantido no código e também por UNIQUE (bolsista, competência) no banco.',
        'Calcule: [folha 2500 2026-11-16]',
      ],
    },
    {
      titulo: 'A API pública da qual o seu painel depende caiu.',
      opcoes: ['a) Mostro uma mensagem de erro e peço para tentar depois', 'b) Abro com o último snapshot salvo e aviso que os dados não estão ao vivo', 'c) Fico tentando de novo até a API voltar'],
      certa: 'b',
      porque: [
        'No Transparência PB o painel abre na hora com o snapshot e atualiza com os dados ao vivo; se a API cai, um selo avisa.',
        'No Agro PB o pipeline tenta com backoff exponencial e, se não der, usa o snapshot. Ele nunca quebra por instabilidade externa.',
        'Tentar de novo tem lugar, mas com limite. Esconder que o dado é antigo não tem.',
      ],
    },
    {
      titulo: 'Um solicitante troca o número na URL e tenta abrir o chamado de outra pessoa.',
      opcoes: ['a) 403 Proibido', 'b) 404 Não encontrado', 'c) Mostro o chamado sem as notas internas'],
      certa: 'b',
      porque: [
        '403 confirma que o chamado existe, e isso já é informação.',
        'No Help Desk o solicitante recebe 404: para ele, o chamado de outra pessoa simplesmente não existe.',
      ],
    },
    {
      titulo: 'Você quer prever perda de safra por município. Como separa treino e teste?',
      opcoes: ['a) 80/20 aleatório entre todas as linhas', 'b) Treino até 2018, teste em 2019–2023', 'c) Validação cruzada com 5 dobras aleatórias'],
      certa: 'b',
      porque: [
        'Embaralhar anos deixa o modelo ver o futuro: 2019 no treino ajuda a "prever" 2018 no teste, e o número fica bonito e falso.',
        'No Clima x Safra o corte é temporal e a comparação é com a média histórica do município. O ganho foi de 8,9%, e é esse número que aparece.',
      ],
    },
    {
      titulo: 'Onde guardar R$ 0,10 + R$ 0,20?',
      opcoes: ['a) float64', 'b) Centavos em inteiro (int64)', 'c) String formatada'],
      certa: 'b',
      porque: [
        'Em float, 0.1 + 0.2 dá 0.30000000000000004. Em dinheiro, essa sobra vira divergência no fechamento.',
        'Na Go Wallet tudo é centavo em int64; na Bolsistas API, BigDecimal com arredondamento explícito (HALF_EVEN).',
      ],
    },
  ];

  // ---------- Demos ----------
  const SLA = { acesso: ['Acesso e senha', 8], computadores: ['Computadores e periféricos', 24], impressoras: ['Impressoras', 24], rede: ['Rede e internet', 8], sistemas: ['Sistemas internos', 16], software: ['Instalação de software', 48] };
  const FATOR = { baixa: 2, media: 1, alta: 0.5, urgente: 0.25 };
  const TRANSICOES = {
    aberto: ['em_atendimento', 'fechado'],
    em_atendimento: ['aguardando', 'resolvido'],
    aguardando: ['em_atendimento', 'resolvido'],
    resolvido: ['fechado', 'em_atendimento'],
    fechado: [],
  };

  function mostrarDesafio(i) {
    desafioAtual = DESAFIOS[i];
    print('', `*Desafio ${i + 1}/${DESAFIOS.length}.* ${desafioAtual.titulo}`, 'O que você faria?');
    desafioAtual.opcoes.forEach(o => print(`  [${o[0]}]${o.slice(1)}`));
    print('~Clique na letra ou digite a, b ou c.~');
  }

  function responder(letra) {
    const d = desafioAtual;
    desafioAtual = null;
    print(letra === d.certa ? '*Foi o que eu fiz.* Por quê:' : `!Eu fui de ${d.certa}.! Meu raciocínio:`);
    d.porque.forEach(p => print('  · ' + p));
    print('', proximoDesafio < DESAFIOS.length ? 'Próximo: [desafio]' : 'Esses foram todos. Quer ver o código? [decisoes go-wallet]');
  }

  const COMANDOS = {
    ajuda: {
      desc: 'lista os comandos',
      run() {
        print('*Pensar:*',
          '  [desafio]                 um problema real: você decide, depois vê o que eu fiz',
          '  [decisoes go-wallet]      decisões e trade-offs de um projeto',
          '  [como-penso]              o método por trás de tudo',
          '  [buscar idempotência]     procura um tema em todas as decisões',
          '*Executar (regras reais dos projetos):*',
          '  [cpf 529.982.247-25]      valida e mascara um CPF (LGPD)',
          '  [folha 2500 2026-11-16]   folha proporcional: valor, início [fim] [AAAA-MM]',
          '  [corrida sem-lock]        race condition em um saque; tente com-lock e ordem',
          '  [deposito 150 chave-1]    depósito idempotente; veja também [saldo]',
          '  [sla rede urgente]        prazo de atendimento do Help Desk',
          '  [chamado aberto resolvido] testa a máquina de estados de um chamado',
          '*Outros:* [projetos] [sobre] [contato] [limpar]');
      },
    },
    projetos: {
      desc: 'projetos e a palavra para usar em decisoes',
      run() {
        Object.entries(PROJETOS).forEach(([k, p]) => print(`  [decisoes ${k}]`.padEnd(28) + ` ${p.nome}${p.privado ? ' ~(código privado)~' : ''}`));
      },
    },
    decisoes: {
      desc: 'decisões e trade-offs de um projeto',
      run(args) {
        const p = PROJETOS[args[0]];
        if (!p) { print('Qual projeto? Por exemplo [decisoes bolsistas]. Veja a lista em [projetos].'); return; }
        print(`*${p.nome}* ~· ${p.stack}~`, '', '*Problema:* ' + p.problema, '', '*Decisões:*');
        p.decisoes.forEach(d => print('  · ' + d));
        if (p.tradeoffs.length) { print('', '*Trade-offs e limites que assumi:*'); p.tradeoffs.forEach(t => print('  · ' + t)); }
        print('', '*Como sei que funciona:* ' + p.prova);
        if (p.privado) print('~Código privado: os detalhes de implementação ficam para a conversa.~');
      },
    },
    'como-penso': {
      desc: 'o método',
      run() {
        print('O padrão que se repete nos meus projetos:', '',
          '  1. *Começo pela pergunta.* Que decisão o sistema precisa apoiar? Que erro custa dinheiro?',
          '  2. *Cada erro vira uma regra explícita.* "Não pagar desligado" vira código, não cuidado.',
          '  3. *A regra fica longe do framework.* CalculadoraFolha não conhece Spring; o domínio da carteira não conhece HTTP.',
          '  4. *Um teste prova a regra.* Se não tem teste, é promessa.',
          '  5. *O banco também garante.* UNIQUE, @Version, select_for_update: a regra não depende só do código.',
          '  6. *Declaro o limite.* R² = 0,18, valores nominais, sem autenticação ainda. Está escrito.',
          '', 'E por princípio: segurança não é extra, e dado sem validação é opinião.',
          'Quer testar isso? [desafio]');
      },
    },
    desafio: {
      desc: 'um problema real para você resolver',
      run() {
        if (proximoDesafio >= DESAFIOS.length) proximoDesafio = 0;
        mostrarDesafio(proximoDesafio++);
      },
    },
    buscar: {
      desc: 'procura um tema nas decisões',
      run(args) {
        const termo = args.join(' ').trim();
        if (!termo) { print('Uso: buscar <termo>. Exemplo: [buscar snapshot]'); return; }
        const norm = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
        const t = norm(termo);
        let n = 0;
        Object.entries(PROJETOS).forEach(([k, p]) => {
          [...p.decisoes, ...p.tradeoffs].forEach(d => {
            if (norm(d).includes(t)) { if (n++ < 8) print(`  [decisoes ${k}] ${d}`); }
          });
        });
        if (!n) { line('Nada encontrado para: ', 't-mut'); plain(termo, 't-mut'); print('Tente [buscar teste], [buscar banco] ou [buscar api].'); }
        else if (n > 8) print(`~...e mais ${n - 8}.~`);
      },
    },
    cpf: {
      desc: 'valida e mascara um CPF',
      run(args) {
        const d = (args.join('') || '').replace(/\D/g, '');
        if (!d) { print('Uso: cpf <número>. Exemplo fictício: [cpf 529.982.247-25]'); return; }
        if (d.length !== 11) { print(`!inválido!: tem ${d.length} dígitos, precisa de 11.`); return; }
        if (new Set(d).size === 1) { print('!inválido!: todos os dígitos iguais passam no cálculo, mas não são CPF. Por isso a regra recusa antes.'); return; }
        const d1 = cpfDigito(d, 9), d2 = cpfDigito(d, 10);
        print(`Dígitos esperados: ${d1}${d2} · informados: ${d.slice(9)}`);
        if (cpfValido(d)) {
          print('*válido.* A API guarda o número e só devolve:');
          plain('  ' + cpfMascara(d), 't-acc');
          print('~O CPF completo nunca sai da API (LGPD). Seu número não sai deste navegador.~');
        }
        else print('!inválido!: a API responde 400 com { "campos": { "cpf": "CPF inválido" } }.');
      },
    },
    folha: {
      desc: 'calcula a folha proporcional',
      run(args) {
        const [v, ini, a3, a4] = args;
        const valor = toCents(v);
        const inicio = parseData(ini);
        let fim = null, comp = null;
        for (const a of [a3, a4]) {
          if (!a) continue;
          if (/^\d{4}-\d{2}$/.test(a)) comp = a; else fim = parseData(a);
        }
        const argsRuins = [a3, a4].some(a => a && !/^\d{4}-\d{2}$/.test(a) && !parseData(a));
        if (valor === null || !inicio || argsRuins) {
          plain('Uso: folha <valor> <início AAAA-MM-DD> [fim AAAA-MM-DD] [competência AAAA-MM]');
          print('Exemplos: [folha 2500 2026-11-16] · [folha 2500 2026-01-01 2026-02-10 2026-02]');
          return;
        }
        if (fim && fim < inicio) { print('!400!: vigência invertida, o fim vem antes do início. A API recusa.'); return; }
        const [ano, mes] = (comp || ini.slice(0, 7)).split('-').map(Number);
        if (mes < 1 || mes > 12) { print('!Competência inválida.!'); return; }
        const primeiro = new Date(Date.UTC(ano, mes - 1, 1));
        const ultimo = new Date(Date.UTC(ano, mes, 0));
        const diasNoMes = ultimo.getUTCDate();
        const de = inicio > primeiro ? inicio : primeiro;
        const ate = fim && fim < ultimo ? fim : ultimo;
        const compTxt = `${String(mes).padStart(2, '0')}/${ano}`;
        if (ate < de) { print(`Competência ${compTxt}: *0 dias, R$ 0,00.* Fora da vigência, fora da folha.`); return; }
        const dias = Math.round((ate - de) / DIA) + 1;
        const pago = dias === diasNoMes ? valor : halfEven(valor * dias, diasNoMes);
        print(`Competência ${compTxt} · vigência no mês: ${fmtData(de)} a ${fmtData(ate)}`,
          `Dias pagos: ${dias} de ${diasNoMes} ~(os dois extremos contam)~`,
          `Valor: ${brl(valor)} × ${dias}/${diasNoMes} = *${brl(pago)}*`,
          '~Arredondamento HALF_EVEN, igual ao BigDecimal da API. Rodar de novo não duplica: UNIQUE (bolsista, competência).~');
      },
    },
    corrida: {
      desc: 'race condition e deadlock, passo a passo',
      run(args) {
        const modo = args[0];
        if (modo === 'sem-lock') {
          print('Conta com *R$ 100,00*. Dois saques de R$ 80,00 chegam ao mesmo tempo, sem trava:', '',
            '  t1  lê saldo ........ R$ 100,00',
            '  t2  lê saldo ........ R$ 100,00   ~(t1 ainda não gravou)~',
            '  t1  100 − 80 ≥ 0 ✓  grava R$ 20,00',
            '  t2  100 − 80 ≥ 0 ✓  grava R$ 20,00',
            '', '!Saíram R$ 160,00 de uma conta com R$ 100,00.! O saldo diz R$ 20,00 e o dinheiro sumiu.',
            'Agora com a trava: [corrida com-lock]');
        } else if (modo === 'com-lock') {
          print('Mesma conta, mesmos saques, com um mutex *por conta*:', '',
            '  t1  trava a conta',
            '  t2  tenta travar … espera',
            '  t1  lê R$ 100,00 → grava R$ 20,00 → solta',
            '  t2  trava, lê R$ 20,00 → 20 − 80 < 0',
            '  t2  !422 insufficient_funds! → solta',
            '', '*Saldo nunca negativo.* Por conta, não global: saques em contas diferentes seguem em paralelo.',
            'E se a transferência envolve duas contas? [corrida ordem]');
        } else if (modo === 'ordem') {
          print('t1 transfere A→B e t2 transfere B→A ao mesmo tempo.', '',
            '*Travando na ordem de chegada:*',
            '  t1  trava A, espera B',
            '  t2  trava B, espera A',
            '  !deadlock!: as duas esperam para sempre.', '',
            '*Travando sempre pelo menor ID primeiro (o que a Go Wallet faz):*',
            '  t1  trava A, trava B, transfere, solta',
            '  t2  tenta A … espera … trava A, trava B, transfere',
            '  *ok*: uma regra de ordem simples elimina o deadlock.',
            '', '~No projeto: 8.000 transferências em 16 goroutines com o detector de race ligado.~');
        } else {
          print('Escolha: [corrida sem-lock] · [corrida com-lock] · [corrida ordem]');
        }
      },
    },
    deposito: {
      desc: 'depósito idempotente',
      run(args) {
        const valor = toCents(args[0]);
        const chave = args[1];
        if (valor === null || !chave || !/^[\w-]{1,40}$/.test(chave)) {
          print('Uso: deposito <valor> <idempotency-key>. Exemplo: [deposito 150 chave-1]'); return;
        }
        if (valor === 0 || valor > 100000000) { print('!400!: valor fora do limite (até R$ 1 milhão por operação).'); return; }
        const anterior = wallet.chaves.get(chave);
        if (anterior) {
          if (anterior.valor !== valor) {
            print(`!409 idempotency_conflict!: essa chave já foi usada com ${brl(anterior.valor)}. Mesma chave, dados diferentes é erro, não novo depósito.`);
          } else {
            print(`*200* mesma transação #${anterior.id} devolvida. Saldo continua ${brl(wallet.saldo)}.`, '~O clique duplo não cobrou duas vezes.~');
          }
          return;
        }
        wallet.saldo += valor;
        const tx = { id: ++wallet.seq, valor };
        wallet.chaves.set(chave, tx);
        print(`*201* transação #${tx.id}: +${brl(valor)}. Saldo ${brl(wallet.saldo)}.`, `Repita o mesmo comando para ver o que acontece: [deposito ${args[0]} ${chave}]`);
      },
    },
    saldo: {
      desc: 'saldo da carteira de teste',
      run() { print(`Saldo: *${brl(wallet.saldo)}* · ${wallet.seq} transação(ões) · ${wallet.chaves.size} chave(s) de idempotência`); },
    },
    sla: {
      desc: 'prazo de atendimento do Help Desk',
      run(args) {
        const c = SLA[args[0]], f = FATOR[args[1]];
        if (!c || f === undefined) {
          print('Uso: sla <categoria> <prioridade>',
            '  categorias: ' + Object.keys(SLA).join(', '),
            '  prioridades: baixa, media, alta, urgente',
            'Exemplo: [sla sistemas alta]');
          return;
        }
        const h = c[1] * f;
        print(`${c[0]}: ${c[1]} h na prioridade média × ${String(f).replace('.', ',')} (${args[1]}) = *${h} h*`,
          '~O prazo é calculado e gravado na abertura do chamado. Categorias e horas da demo do projeto.~');
      },
    },
    chamado: {
      desc: 'testa a máquina de estados',
      run(args) {
        const [de, para] = args;
        if (!TRANSICOES[de] || !TRANSICOES[para]) {
          print('Uso: chamado <de> <para>', '  status: ' + Object.keys(TRANSICOES).join(', '), 'Exemplo: [chamado resolvido em_atendimento]');
          return;
        }
        if (TRANSICOES[de].includes(para)) {
          print(`*permitido*: ${de} → ${para}. Vai para o histórico com autor e horário.`);
          if (de === 'resolvido' && para === 'em_atendimento') print('~É a reabertura: o solicitante não concordou com a solução.~');
        } else {
          print(`!400!: ${de} → ${para} não é uma transição válida.`,
            TRANSICOES[de].length ? `A partir de ${de}: ${TRANSICOES[de].join(', ')}.` : 'Fechado é final.',
            '~O front só mostra os botões permitidos, mas é a API que decide.~');
        }
      },
    },
    sobre: {
      desc: 'quem sou',
      run() {
        print('*João Victor Genuino*: desenvolvedor full stack e analista de dados na Paraíba.',
          'Formado em Análise e Desenvolvimento de Sistemas, pós em Business Intelligence em andamento.',
          'Hoje desenvolvo sistemas para o PRODES-PB, na EMPAER.',
          'Como eu penso: [como-penso]');
      },
    },
    contato: {
      desc: 'como falar comigo',
      run() {
        print('E-mail: victorgenuino@gmail.com', 'GitHub: github.com/genuinovictor', 'LinkedIn: linkedin.com/in/joaovictorgenuino', '~Ou role até a seção de contato.~');
      },
    },
    limpar: { desc: 'limpa a tela', run() { out.textContent = ''; } },
  };
  const ALIAS = { help: 'ajuda', '?': 'ajuda', ls: 'projetos', clear: 'limpar', cls: 'limpar', whoami: 'sobre', decisões: 'decisoes', depósito: 'deposito', 'trade-offs': 'decisoes', tradeoffs: 'decisoes' };

  // ---------- Execução ----------
  const historico = [];
  let hIdx = 0;

  function run(raw, { silent = false } = {}) {
    const cmd = raw.trim();
    if (!silent) echo(cmd);
    if (cmd) { historico.push(cmd); hIdx = historico.length; }
    const lower = cmd.toLowerCase();
    if (desafioAtual && /^[abc]$/.test(lower)) { responder(lower); scroll(); return; }
    if (!cmd) { scroll(); return; }
    const [nome, ...args] = lower.split(/\s+/);
    const c = COMANDOS[ALIAS[nome] || nome];
    if (c) c.run(args);
    else {
      const el = document.createElement('div');
      el.className = 't-line';
      el.append('Comando não encontrado: ');
      const s = document.createElement('span'); s.className = 't-warn'; s.textContent = nome; el.append(s);
      out.append(el);
      print('Digite [ajuda] para ver o que dá para fazer.');
    }
    scroll();
  }

  form.addEventListener('submit', e => {
    e.preventDefault();
    run(input.value);
    input.value = '';
  });

  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowUp' && historico.length) {
      e.preventDefault(); hIdx = Math.max(0, hIdx - 1); input.value = historico[hIdx];
    } else if (e.key === 'ArrowDown' && historico.length) {
      e.preventDefault(); hIdx = Math.min(historico.length, hIdx + 1); input.value = historico[hIdx] || '';
    } else if (e.key === 'Tab') {
      const v = input.value.toLowerCase();
      if (!v) return;
      const parts = v.split(/\s+/);
      const pool = parts.length === 1 ? Object.keys(COMANDOS)
        : parts[0] === 'decisoes' ? Object.keys(PROJETOS)
        : parts[0] === 'corrida' ? ['sem-lock', 'com-lock', 'ordem']
        : parts[0] === 'sla' && parts.length === 2 ? Object.keys(SLA)
        : parts[0] === 'sla' ? Object.keys(FATOR)
        : parts[0] === 'chamado' ? Object.keys(TRANSICOES) : [];
      const last = parts[parts.length - 1];
      const hits = pool.filter(k => k.startsWith(last));
      e.preventDefault();
      if (hits.length === 1) { parts[parts.length - 1] = hits[0]; input.value = parts.join(' ') + ' '; }
      else if (hits.length > 1) { echo(input.value); print('~' + hits.join('   ') + '~'); scroll(); }
    } else if (e.key === 'l' && e.ctrlKey) {
      e.preventDefault(); out.textContent = '';
    }
  });

  // Comandos clicáveis (na saída e nos atalhos abaixo do terminal)
  root.addEventListener('click', e => {
    const b = e.target.closest('[data-cmd]');
    if (b) { run(b.dataset.cmd); if (window.matchMedia('(hover: hover)').matches) input.focus({ preventScroll: true }); return; }
    if (e.target.closest('.term-screen') && !window.getSelection().toString()) input.focus({ preventScroll: true });
  });

  // Abrir e fechar: o terminal fica escondido até o visitante pedir
  const launch = document.getElementById('termLaunch');
  const openBtn = document.getElementById('termOpen');
  const closeBtn = document.getElementById('termClose');
  let abriuAntes = false;
  function abrir({ focar = true } = {}) {
    if (!root.hidden) return;
    root.hidden = false;
    launch.hidden = true;
    openBtn.setAttribute('aria-expanded', 'true');
    if (!abriuAntes) { abriuAntes = true; run('desafio'); }
    root.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (focar && window.matchMedia('(hover: hover)').matches) input.focus({ preventScroll: true });
  }
  function fechar() {
    root.hidden = true;
    launch.hidden = false;
    openBtn.setAttribute('aria-expanded', 'false');
    openBtn.focus({ preventScroll: true });
  }
  openBtn.addEventListener('click', () => abrir());
  closeBtn.addEventListener('click', fechar);
  document.querySelectorAll('a[data-open-term]').forEach(a => a.addEventListener('click', () => abrir()));

  // Boas-vindas
  print('*Portfólio bom é o que prova, não o que promete.*',
    'Este terminal roda regras que estão no código dos meus projetos. Teste, discorde, quebre.',
    '',
    'Use os botões acima, clique nos comandos em azul ou digite [ajuda].');
  if (location.hash === '#terminal') abrir({ focar: false });
})();
