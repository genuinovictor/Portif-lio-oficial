// Acesso e transformação dos dados do SICONFI (Tesouro Nacional).
// Funções puras e testáveis: nenhuma depende do DOM.

export const API = "https://apidatalake.tesouro.gov.br/ords/siconfi/tt/dca";
export const ANEXO = "DCA-Anexo I-E";
export const COLUNA = "Despesas Liquidadas";

const RE_FUNCAO = /^(\d{2}) - (.+)$/;

/** Monta a URL da consulta DCA para um ente e um exercício. */
export function urlDca(idEnte, ano) {
  const p = new URLSearchParams({ an_exercicio: String(ano), no_anexo: ANEXO, id_ente: String(idEnte) });
  return `${API}?${p}`;
}

/**
 * Converte os itens da API em { populacao, funcoes: { "10 - Saúde": valor } }.
 * Mantém só despesas liquidadas no nível de função (ignora subfunções como "10.301 - ...").
 */
export function extrairFuncoes(itens) {
  const funcoes = {};
  let populacao = null;
  for (const item of itens ?? []) {
    populacao ??= item.populacao ?? null;
    if (item.coluna !== COLUNA || !RE_FUNCAO.test(item.conta)) continue;
    funcoes[item.conta] = (funcoes[item.conta] ?? 0) + Number(item.valor || 0);
  }
  return { populacao, funcoes };
}

/** Busca na API com tempo limite. Lança erro em caso de falha ou resposta vazia. */
export async function buscarDca(idEnte, ano, { fetchFn = fetch, timeoutMs = 15000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetchFn(urlDca(idEnte, ano), { signal: ctrl.signal });
    if (!resp.ok) throw new Error(`SICONFI respondeu ${resp.status}`);
    const json = await resp.json();
    const dados = extrairFuncoes(json.items);
    if (!Object.keys(dados.funcoes).length) throw new Error("Sem dados declarados para este ano");
    return dados;
  } finally {
    clearTimeout(timer);
  }
}

export const nomeFuncao = (conta) => conta.replace(RE_FUNCAO, "$2");
export const total = (funcoes) => Object.values(funcoes).reduce((s, v) => s + v, 0);

/** Lista ordenada por valor, com participação e valor por habitante. */
export function ranking(dados) {
  const t = total(dados.funcoes);
  return Object.entries(dados.funcoes)
    .map(([conta, valor]) => ({
      funcao: nomeFuncao(conta),
      valor,
      participacao: t ? valor / t : 0,
      porHabitante: dados.populacao ? valor / dados.populacao : null,
    }))
    .sort((a, b) => b.valor - a.valor);
}

/** Variação percentual entre dois valores; null se a base for zero ou ausente. */
export function variacao(atual, anterior) {
  if (!anterior) return null;
  return (atual / anterior - 1) * 100;
}

export const brl = (v, digitos = 0) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: digitos, minimumFractionDigits: digitos });

/** Formato compacto: R$ 2,5 bi, R$ 310 mi, R$ 12 mil. */
export function brlCompacto(v) {
  const abs = Math.abs(v);
  if (abs >= 1e9) return `R$ ${(v / 1e9).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} bi`;
  if (abs >= 1e6) return `R$ ${(v / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mi`;
  if (abs >= 1e3) return `R$ ${(v / 1e3).toLocaleString("pt-BR", { maximumFractionDigits: 0 })} mil`;
  return brl(v);
}

/** Gera CSV (separador ;) para abrir direto no Excel em português. */
export function paraCsv(linhas) {
  const cab = "funcao;valor_liquidado;participacao_pct;por_habitante";
  const corpo = linhas.map((l) =>
    [l.funcao, l.valor.toFixed(2), (l.participacao * 100).toFixed(2), l.porHabitante?.toFixed(2) ?? ""].join(";"),
  );
  return [cab, ...corpo].join("\n");
}
