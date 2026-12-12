import { useEffect, useState, useCallback } from "react";
import { useParams, Link } from "react-router-dom";
import api from "../../services/api.js";
import "./rastrear.css";

const ETAPAS_DELIVERY = [
  {
    chave: "A",
    titulo: "Pedido recebido",
    descricao: "A lanchonete recebeu o seu pedido e já vai iniciar.",
    icone: "🧾",
  },
  {
    chave: "P",
    titulo: "Em preparação",
    descricao: "Seu lanche está sendo preparado na cozinha.",
    icone: "👨‍🍳",
  },
  {
    chave: "E",
    titulo: "Saiu para entrega",
    descricao: "O entregador está a caminho do seu endereço.",
    icone: "🛵",
  },
  {
    chave: "F",
    titulo: "Pedido entregue",
    descricao: "Entrega concluída! Bom apetite.",
    icone: "✅",
  },
];

const ETAPAS_RETIRADA = [
  {
    chave: "A",
    titulo: "Pedido recebido",
    descricao: "A lanchonete recebeu o seu pedido.",
    icone: "🧾",
  },
  {
    chave: "P",
    titulo: "Em preparação",
    descricao: "Seu lanche está sendo preparado na cozinha.",
    icone: "👨‍🍳",
  },
  {
    chave: "E",
    titulo: "Pronto para retirada",
    descricao: "Seu pedido já está pronto no balcão!",
    icone: "🛍️",
  },
  {
    chave: "F",
    titulo: "Pedido retirado",
    descricao: "Pedido concluído! Bom apetite.",
    icone: "✅",
  },
];

function indiceStatus(status) {
  const s = String(status || "").toUpperCase();
  if (s === "W" || s === "A") return 0;
  if (s === "P") return 1;
  if (s === "E") return 2;
  if (s === "F") return 3;
  return 0;
}

function Rastrear() {
  const { id_pedido } = useParams();
  const [dados, setDados] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [atualizadoHora, setAtualizadoHora] = useState("");

  const buscarRastreio = useCallback(async () => {
    try {
      const { data } = await api.get(`/pedidos/publico/${id_pedido}/rastrear`);
      setDados(data);
      setErro("");
      const agora = new Date();
      setAtualizadoHora(
        agora.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })
      );
    } catch (err) {
      console.error("Erro ao consultar rastreamento:", err);
      setErro("Não foi possível carregar o rastreamento agora.");
    } finally {
      setCarregando(false);
    }
  }, [id_pedido]);

  useEffect(() => {
    buscarRastreio();
    if (dados?.expirado || dados?.status === "F") return undefined;
    const timer = setInterval(buscarRastreio, 6000);
    return () => clearInterval(timer);
  }, [buscarRastreio, dados?.expirado, dados?.status]);

  if (carregando) {
    return (
      <div className="rastrear-estado-tela">
        <div className="rastrear-spinner"></div>
        <p>Consultando andamento do pedido...</p>
      </div>
    );
  }

  if (erro && !dados) {
    return (
      <div className="rastrear-estado-tela">
        <div className="rastrear-icone-estado">⚠️</div>
        <h2>Ops!</h2>
        <p>{erro}</p>
        <button type="button" className="rastrear-btn" onClick={buscarRastreio}>
          Tentar novamente
        </button>
      </div>
    );
  }

  if (dados?.expirado) {
    const cancelado = dados.status === "C";
    return (
      <div className="rastrear-estado-tela">
        <div className="rastrear-icone-estado">{cancelado ? "❌" : "⏱️"}</div>
        <h2>{cancelado ? "Pedido cancelado" : "Rastreamento encerrado"}</h2>
        <p>
          {cancelado
            ? "Este pedido foi cancelado pelo estabelecimento."
            : "O prazo de acompanhamento deste pedido já foi encerrado."}
        </p>
        {dados.slug && (
          <Link to={`/cardapio_digital/${dados.slug}`} className="rastrear-btn">
            Voltar ao cardápio
          </Link>
        )}
      </div>
    );
  }

  const retirada = String(dados?.local_consumo || "").toUpperCase() === "RETIRADA";
  const etapas = retirada ? ETAPAS_RETIRADA : ETAPAS_DELIVERY;
  const etapaAtualIdx = indiceStatus(dados?.status);
  const etapaAtual = etapas[etapaAtualIdx] || etapas[0];
  const finalizado = dados?.status === "F";

  return (
    <div className="correios-page">
      <div className="correios-wrapper">
        {/* Cabeçalho */}
        <header className="correios-header">
          <div>
            <span className="correios-loja">{dados?.estabelecimento || "Acompanhamento"}</span>
            <h1 className="correios-codigo">Pedido #{id_pedido}</h1>
          </div>
          <button
            type="button"
            className="correios-refresh-btn"
            onClick={buscarRastreio}
            title="Atualizar agora"
          >
            🔄 Atualizar
          </button>
        </header>

        {/* Card de Destaque (Status Atual) */}
        <section className={`correios-hero ${finalizado ? "is-finalizado" : ""}`}>
          <div className="correios-hero-icone">{etapaAtual.icone}</div>
          <div className="correios-hero-info">
            <span className="correios-hero-tag">
              {finalizado ? "CONCLUÍDO" : "STATUS ATUAL"}
            </span>
            <h2>{etapaAtual.titulo}</h2>
            <p>
              {dados?.status === "E" && !retirada && dados?.motoboy_nome
                ? `Entregador ${dados.motoboy_nome} já saiu com o seu pedido.`
                : etapaAtual.descricao}
            </p>
          </div>
        </section>

        {/* Aviso se houver outra entrega antes */}
        {dados?.outra_entrega_na_frente && !finalizado && (
          <div className="correios-alerta">
            🛵 O entregador está fazendo uma parada próxima antes de chegar no seu endereço.
          </div>
        )}

        {/* Linha do tempo estilo Correios */}
        <section className="correios-card">
          <div className="correios-card-topo">
            <h3>Movimentações do Pedido</h3>
            {atualizadoHora && <span className="correios-hora-sync">Atualizado às {atualizadoHora}</span>}
          </div>

          <div className="correios-timeline">
            {etapas.map((etapa, idx) => {
              const concluida = idx < etapaAtualIdx || (finalizado && idx === etapaAtualIdx);
              const atual = idx === etapaAtualIdx && !finalizado;
              const pendente = idx > etapaAtualIdx;

              let descCustom = etapa.descricao;
              if (etapa.chave === "A" && dados?.dt_pedido_fmt) {
                descCustom = `Recebido em ${dados.dt_pedido_fmt}.`;
              } else if (etapa.chave === "E" && !retirada && dados?.motoboy_nome && (atual || concluida)) {
                descCustom = `Saiu com o entregador ${dados.motoboy_nome}.`;
              }

              return (
                <div
                  key={etapa.chave}
                  className={`correios-step ${concluida ? "is-done" : ""} ${atual ? "is-current" : ""} ${
                    pendente ? "is-pending" : ""
                  }`}
                >
                  <div className="correios-step-marker">
                    <div className="correios-dot">{concluida ? "✓" : etapa.icone}</div>
                    {idx < etapas.length - 1 && <div className="correios-line" />}
                  </div>

                  <div className="correios-step-body">
                    <div className="correios-step-head">
                      <strong>{etapa.titulo}</strong>
                      {idx === 0 && dados?.hora_pedido && (
                        <span className="correios-step-time">{dados.hora_pedido}</span>
                      )}
                      {atual && <span className="correios-badge-agora">Agora</span>}
                    </div>
                    <p>{descCustom}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Detalhes da entrega / resumo */}
        <section className="correios-card">
          <h3>Detalhes da Entrega</h3>

          {!retirada && (
            <div className="correios-info-row">
              <span className="correios-info-label">📍 Endereço</span>
              <span className="correios-info-val">
                {dados?.endereco_entrega || "Não informado"}
              </span>
            </div>
          )}

          {dados?.motoboy_nome && !retirada && (
            <div className="correios-info-row">
              <span className="correios-info-label">🏍️ Entregador</span>
              <span className="correios-info-val">{dados.motoboy_nome}</span>
            </div>
          )}

          {dados?.minutos_estimados && !retirada && !finalizado && (
            <div className="correios-info-row">
              <span className="correios-info-label">⏱️ Tempo de trajeto</span>
              <span className="correios-info-val">
                ~{dados.minutos_estimados} min ({String(dados.distancia_km).replace(".", ",")} km)
              </span>
            </div>
          )}

          <div className="correios-info-row">
            <span className="correios-info-label">💳 Pagamento</span>
            <span className="correios-info-val">{dados?.forma_pagamento || "-"}</span>
          </div>

          <div className="correios-info-row">
            <span className="correios-info-label">💰 Total</span>
            <span className="correios-info-val">
              {Number(dados?.vl_total || 0).toLocaleString("pt-BR", {
                style: "currency",
                currency: "BRL",
              })}
            </span>
          </div>

          {!retirada && !dados?.tem_destino && !finalizado && (
            <div className="correios-dica-loc">
              Quer ajudar o motoboy a achar sua casa mais rápido?{" "}
              <Link to={`/localizacao/${id_pedido}`}>Enviar minha localização 📍</Link>
            </div>
          )}
        </section>

        {dados?.slug && (
          <div className="correios-footer">
            <Link to={`/cardapio_digital/${dados.slug}`} className="correios-link-voltar">
              ← Voltar para {dados.estabelecimento || "o cardápio"}
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}

export default Rastrear;
