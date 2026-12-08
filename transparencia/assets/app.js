import { brl, brlCompacto, buscarDca, nomeFuncao, paraCsv, ranking, total, variacao } from "./dados.js";

const ID_ESTADO = 25;
const CORES = ["#1e4d7b", "#2e8b57", "#d97706", "#7c3aed", "#0891b2"];
const DESTAQUES = ["12 - Educação", "10 - Saúde", "09 - Previdência Social", "06 - Segurança Pública"];
const $ = (sel) => document.querySelector(sel);

Chart.defaults.font.family = getComputedStyle(document.documentElement).fontFamily;
Chart.defaults.color = "#374151";

const estado = { anos: {}, graficos: {}, ordem: { campo: "valor", desc: true } };

// ---------- Status ----------
function status(texto, classe) {
  const el = $("#status");
  el.textContent = texto;
  el.className = `status ${classe}`;
}

// ---------- Governo do Estado ----------
async function carregarEstado() {
  const snap = await fetch("data/estado_pb_snapshot.json").then((r) => r.json());
  for (const [ano, d] of Object.entries(snap.anos)) estado.anos[ano] = { populacao: d.populacao, funcoes: d.funcoes };
  montarSelectAnos();
  renderEstado();
  status("Dados do snapshot · atualizando com o Tesouro…", "carregando");

  // Atualiza com a API ao vivo, incluindo anos novos que ainda não estão no snapshot.
  const ultimo = Math.max(...Object.keys(estado.anos).map(Number));
  const anos = [...Object.keys(estado.anos).map(Number), ultimo + 1];
  const resultados = await Promise.allSettled(anos.map((a) => buscarDca(ID_ESTADO, a)));
  let ok = 0;
  resultados.forEach((r, i) => {
    if (r.status === "fulfilled") {
      estado.anos[anos[i]] = r.value;
      ok++;
    }
  });
  if (ok) {
    montarSelectAnos();
    $("#ano-estado").value = String(anosOrdenados().at(-1)); // abre no ano mais recente publicado
    renderEstado();
    status(`Dados ao vivo do Tesouro Nacional · ${ok} exercícios`, "ao-vivo");
  } else {
    status("Tesouro indisponível agora · exibindo snapshot salvo", "offline");
  }
}

function anosOrdenados() {
  return Object.keys(estado.anos).map(Number).sort((a, b) => a - b);
}

function montarSelectAnos() {
  const sel = $("#ano-estado");
  const atual = sel.value;
  const anos = anosOrdenados();
  sel.innerHTML = anos.slice().reverse().map((a) => `<option>${a}</option>`).join("");
  sel.value = atual && anos.includes(Number(atual)) ? atual : String(anos.at(-1));
}

function renderEstado() {
  const ano = Number($("#ano-estado").value);
  const dados = estado.anos[ano];
  const anterior = estado.anos[ano - 1];
  const linhas = ranking(dados);
  const t = total(dados.funcoes);
  const var_ = anterior ? variacao(t, total(anterior.funcoes)) : null;
  const pct = (conta) => (dados.funcoes[conta] ?? 0) / t;

  $("#kpis-estado").innerHTML = [
    kpi("Gasto total", brlCompacto(t), var_ != null ? `${var_ >= 0 ? "▲" : "▼"} ${Math.abs(var_).toFixed(1).replace(".", ",")}% vs ${ano - 1}` : "", var_ >= 0 ? "sobe" : "desce"),
    kpi("Por habitante", brl(t / dados.populacao), `${dados.populacao.toLocaleString("pt-BR")} habitantes`),
    kpi("Educação", `${(pct("12 - Educação") * 100).toFixed(1).replace(".", ",")}%`, brlCompacto(dados.funcoes["12 - Educação"] ?? 0)),
    kpi("Saúde", `${(pct("10 - Saúde") * 100).toFixed(1).replace(".", ",")}%`, brlCompacto(dados.funcoes["10 - Saúde"] ?? 0)),
  ].join("");

  const top = linhas.slice(0, 10);
  desenhar("ranking", "#g-ranking", {
    type: "bar",
    data: { labels: top.map((l) => l.funcao), datasets: [{ data: top.map((l) => l.valor), backgroundColor: "#1e4d7b", borderRadius: 6 }] },
    options: {
      indexAxis: "y",
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => ` ${brlCompacto(c.raw)} (${(top[c.dataIndex].participacao * 100).toFixed(1)}%)` } } },
      scales: { x: { ticks: { callback: (v) => brlCompacto(v), maxTicksLimit: 6, maxRotation: 0 }, grid: { color: "#eef1f5" } }, y: { grid: { display: false } } },
    },
  });

  const anos = anosOrdenados();
  desenhar("evolucao", "#g-evolucao", {
    type: "line",
    data: {
      labels: anos,
      datasets: DESTAQUES.map((conta, i) => ({
        label: nomeFuncao(conta),
        data: anos.map((a) => (estado.anos[a].funcoes[conta] ?? 0) / 1e9),
        borderColor: CORES[i],
        backgroundColor: CORES[i],
        tension: 0.3,
        pointRadius: anos.map((a) => (a === ano ? 6 : 3)),
      })),
    },
    options: {
      plugins: { legend: { position: "bottom", labels: { usePointStyle: true, boxWidth: 8 } }, tooltip: { callbacks: { label: (c) => ` ${c.dataset.label}: R$ ${c.raw.toFixed(2).replace(".", ",")} bi` } } },
      scales: { y: { ticks: { callback: (v) => `R$ ${String(v).replace(".", ",")} bi` }, grid: { color: "#eef1f5" } }, x: { grid: { display: false } } },
    },
  });

  renderTabela(linhas);
}

function renderTabela(linhas) {
  const { campo, desc } = estado.ordem;
  const ordenadas = [...linhas].sort((a, b) => {
    const [x, y] = [a[campo], b[campo]];
    const r = typeof x === "string" ? x.localeCompare(y, "pt-BR") : x - y;
    return desc ? -r : r;
  });
  const max = Math.max(...linhas.map((l) => l.participacao));
  const seta = (c) => (c === campo ? (desc ? " ↓" : " ↑") : "");
  $("#tabela-estado").innerHTML = `
    <thead><tr>
      <th data-campo="funcao">Área${seta("funcao")}</th>
      <th data-campo="valor" class="num">Valor liquidado${seta("valor")}</th>
      <th data-campo="participacao" class="num">Participação${seta("participacao")}</th>
      <th data-campo="porHabitante" class="num">Por habitante${seta("porHabitante")}</th>
      <th></th>
    </tr></thead>
    <tbody>${ordenadas.map((l) => `
      <tr>
        <td>${l.funcao}</td>
        <td class="num">${brl(l.valor)}</td>
        <td class="num">${(l.participacao * 100).toFixed(1).replace(".", ",")}%</td>
        <td class="num">${l.porHabitante != null ? brl(l.porHabitante, 2) : "–"}</td>
        <td style="width:120px"><div class="barra"><i style="width:${(l.participacao / max) * 100}%"></i></div></td>
      </tr>`).join("")}
    </tbody>`;
  $("#tabela-estado").querySelectorAll("th[data-campo]").forEach((th) =>
    th.addEventListener("click", () => {
      const c = th.dataset.campo;
      estado.ordem = { campo: c, desc: estado.ordem.campo === c ? !estado.ordem.desc : c !== "funcao" };
      renderTabela(linhas);
    }),
  );
  estado.linhasAtuais = linhas;
}

function baixarCsv() {
  const ano = $("#ano-estado").value;
  const blob = new Blob(["﻿" + paraCsv(estado.linhasAtuais)], { type: "text/csv;charset=utf-8" });
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `gastos_governo_pb_${ano}.csv` });
  a.click();
  URL.revokeObjectURL(a.href);
}

// ---------- Municípios ----------
let municipios = [];
const cacheMun = new Map();

async function carregarMunicipios() {
  municipios = await fetch("data/municipios_pb.json").then((r) => r.json());
  const opcoes = municipios.map((m) => `<option value="${m.id}">${m.nome}</option>`).join("");
  $("#mun-a").innerHTML = opcoes;
  $("#mun-b").innerHTML = opcoes;
  $("#mun-a").value = "2507507"; // João Pessoa
  $("#mun-b").value = "2504009"; // Campina Grande
  const ultimo = new Date().getFullYear() - 1;
  $("#ano-mun").innerHTML = Array.from({ length: 8 }, (_, i) => `<option>${ultimo - i}</option>`).join("");
  $("#ano-mun").value = String(Math.min(ultimo, anosOrdenados().at(-1) ?? ultimo));
}

async function dadosMunicipio(id, ano) {
  const chave = `${id}-${ano}`;
  if (!cacheMun.has(chave)) cacheMun.set(chave, buscarDca(id, ano).catch((e) => { cacheMun.delete(chave); throw e; }));
  return cacheMun.get(chave);
}

async function renderMunicipios() {
  const ids = [$("#mun-a").value, $("#mun-b").value];
  const ano = $("#ano-mun").value;
  const nomes = ids.map((id) => municipios.find((m) => String(m.id) === id).nome);
  $("#kpis-mun").innerHTML = `<div class="kpi"><span>Consultando o Tesouro…</span><strong>⏳</strong></div>`;

  const res = await Promise.allSettled(ids.map((id) => dadosMunicipio(id, ano)));
  const falhas = res.map((r, i) => (r.status === "rejected" ? `${nomes[i]}: ${r.reason.message}` : null)).filter(Boolean);
  if (falhas.length) {
    $("#kpis-mun").innerHTML = `<div class="erro">Não foi possível carregar ${ano}. ${falhas.join(" · ")}. Tente outro ano: alguns municípios entregam a declaração com atraso.</div>`;
    estado.graficos.comparacao?.destroy();
    delete estado.graficos.comparacao;
    return;
  }
  const [a, b] = res.map((r) => r.value);

  $("#kpis-mun").innerHTML = [a, b].map((d, i) => {
    const t = total(d.funcoes);
    return kpi(nomes[i], brl(t / d.populacao), `por habitante · total ${brlCompacto(t)} · ${d.populacao.toLocaleString("pt-BR")} hab.`);
  }).join("");

  const contas = ranking(a).slice(0, 8).map((l) => l.funcao);
  const porHab = (d, funcao) => {
    const conta = Object.keys(d.funcoes).find((c) => nomeFuncao(c) === funcao);
    return conta ? d.funcoes[conta] / d.populacao : 0;
  };
  desenhar("comparacao", "#g-comparacao", {
    type: "bar",
    data: {
      labels: contas,
      datasets: [a, b].map((d, i) => ({ label: nomes[i], data: contas.map((f) => porHab(d, f)), backgroundColor: CORES[i], borderRadius: 6 })),
    },
    options: {
      indexAxis: "y",
      plugins: { legend: { position: "bottom" }, tooltip: { callbacks: { label: (c) => ` ${c.dataset.label}: ${brl(c.raw, 2)} por habitante` } } },
      scales: { x: { ticks: { callback: (v) => brl(v), maxTicksLimit: 6, maxRotation: 0 }, grid: { color: "#eef1f5" } }, y: { grid: { display: false } } },
    },
  });
}

// ---------- Utilidades ----------
function kpi(rotulo, valor, detalhe = "", classe = "") {
  return `<div class="kpi"><span>${rotulo}</span><strong>${valor}</strong>${detalhe ? `<small class="${classe}">${detalhe}</small>` : ""}</div>`;
}

function desenhar(nome, seletor, config) {
  estado.graficos[nome]?.destroy();
  config.options = { responsive: true, maintainAspectRatio: false, ...config.options };
  estado.graficos[nome] = new Chart($(seletor), config);
}

// ---------- Inicialização ----------
document.querySelectorAll(".aba").forEach((botao) =>
  botao.addEventListener("click", () => {
    document.querySelectorAll(".aba").forEach((b) => b.classList.toggle("ativa", b === botao));
    document.querySelectorAll(".painel-aba").forEach((s) => s.classList.toggle("oculto", s.id !== `aba-${botao.dataset.aba}`));
    if (botao.dataset.aba === "municipios" && !estado.graficos.comparacao) renderMunicipios();
  }),
);
$("#ano-estado").addEventListener("change", renderEstado);
$("#baixar-csv").addEventListener("click", baixarCsv);
["#mun-a", "#mun-b", "#ano-mun"].forEach((s) => $(s).addEventListener("change", renderMunicipios));

carregarEstado().catch((e) => status(`Erro ao carregar: ${e.message}`, "offline"));
carregarMunicipios();
