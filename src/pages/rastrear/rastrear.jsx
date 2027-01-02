import { useEffect, useState, useCallback, useRef } from "react";
import { useParams, useSearchParams, Link } from "react-router-dom";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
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

const ROTULOS = ["", "Muito ruim", "Ruim", "Regular", "Muito bom", "Excelente"];

const MOTIVOS = ["⏱️ Demorou muito", "🍔 Lanche frio ou errado", "🛵 Problema na entrega"];
const OUTRO = "✏️ Outro";

// Tira o motivo rápido do começo do texto, preservando o que o cliente digitou
function semMotivo(texto) {
  const motivo = MOTIVOS.find((m) => texto.startsWith(m));
  return motivo ? texto.slice(motivo.length).replace(/^[\s.,:;-]+/, "") : texto;
}

// Ajuste a chave se o cardápio salvar o session_id do aparelho com outro nome
function lerSessionId() {
  try {
    return localStorage.getItem("session_id") || "";
  } catch {
    return "";
  }
}

function CardAvaliacao({ idPedido }) {
  const [searchParams] = useSearchParams();
  const a = searchParams.get("a") || "";
  const [info, setInfo] = useState(null);
  const [estrelas, setEstrelas] = useState(0);
  const [comentario, setComentario] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState("");

  const [outro, setOutro] = useState(false);
  const textoRef = useRef(null);
  const notaBaixa = estrelas > 0 && estrelas <= 3;

  function escolherEstrelas(n) {
    setEstrelas(n);
    // Nota boa: o motivo de reclamação não pode ir junto (4 e 5 aparecem no cardápio)
    if (n >= 4) {
      setComentario(semMotivo);
      setOutro(false);
    }
  }

  function escolherMotivo(motivo) {
    setOutro(false);
    setComentario((atual) => {
      const resto = semMotivo(atual);
      return (resto ? `${motivo}. ${resto}` : motivo).slice(0, 1000);
    });
  }

  function escolherOutro() {
    setOutro(true);
    setComentario(semMotivo);
    textoRef.current?.focus();
  }

  const consultar = useCallback(async () => {
    try {
      const { data } = await api.get(`/pedidos/publico/${idPedido}/avaliacao`, {
        params: { a, session_id: lerSessionId() },
      });
      setInfo(data);
    } catch (err) {
      console.error("Erro ao consultar avaliação:", err);
    }
  }, [idPedido, a]);

  useEffect(() => {
    consultar();
    // Se o cliente responder pelo WhatsApp e voltar para a tela, atualiza
    window.addEventListener("focus", consultar);
    return () => window.removeEventListener("focus", consultar);
  }, [consultar]);

  async function enviar() {
    if (!estrelas || enviando) return;
    setEnviando(true);
    setErro("");
    try {
      await api.post(`/pedidos/publico/${idPedido}/avaliacao`, {
        estrelas,
        comentario: comentario.trim(),
        a,
        session_id: lerSessionId(),
      });
      setInfo((atual) => ({
        ...atual,
        pode_avaliar: false,
        avaliacao: { estrelas, comentario: comentario.trim() },
      }));
    } catch (err) {
      setErro(err.response?.data?.error || "Não foi possível enviar. Tente novamente.");
      if (err.response?.status === 409) consultar();
    } finally {
      setEnviando(false);
    }
  }

  if (info?.avaliacao) {
    const nota = Number(info.avaliacao.estrelas);
    return (
      <section className="correios-card avaliacao-card">
        <h3>Obrigado pela avaliação! ❤️</h3>
        <div className="avaliacao-estrelas is-fixa" role="img" aria-label={`${nota} de 5 estrelas`}>
          {[1, 2, 3, 4, 5].map((n) => (
            <span key={n} className={`avaliacao-estrela ${n <= nota ? "is-on" : ""}`}>★</span>
          ))}
        </div>
        {info.avaliacao.comentario && (
          <p className="avaliacao-comentario">“{info.avaliacao.comentario}”</p>
        )}
      </section>
    );
  }

  if (!info?.pode_avaliar) return null;

  return (
    <section className="correios-card avaliacao-card">
      <h3>Como foi o seu pedido?</h3>
      <div className="avaliacao-estrelas">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            className={`avaliacao-estrela ${n <= estrelas ? "is-on" : ""}`}
            onClick={() => escolherEstrelas(n)}
            aria-label={`${n} ${n === 1 ? "estrela" : "estrelas"}`}
            aria-pressed={n === estrelas}
          >
            ★
          </button>
        ))}
      </div>
      <div className="avaliacao-rotulo">{ROTULOS[estrelas] || "Toque nas estrelas"}</div>
      {notaBaixa && (
        <div className="avaliacao-motivos" role="group" aria-label="O que aconteceu?">
          {MOTIVOS.map((motivo) => (
            <button
              key={motivo}
              type="button"
              className={`avaliacao-motivo ${comentario.startsWith(motivo) ? "is-on" : ""}`}
              aria-pressed={comentario.startsWith(motivo)}
              onClick={() => escolherMotivo(motivo)}
            >
              {motivo}
            </button>
          ))}
          <button
            type="button"
            className={`avaliacao-motivo ${outro ? "is-on" : ""}`}
            aria-pressed={outro}
            onClick={escolherOutro}
          >
            {OUTRO}
          </button>
        </div>
      )}
      <textarea
        ref={textoRef}
        className="avaliacao-texto"
        rows={3}
        maxLength={1000}
        placeholder="Deixe um elogio ou sugestão (opcional)"
        value={comentario}
        onChange={(e) => setComentario(e.target.value)}
      />
      {erro && <p className="avaliacao-erro">{erro}</p>}
      <button
        type="button"
        className="rastrear-btn avaliacao-enviar"
        disabled={!estrelas || enviando}
        onClick={enviar}
      >
        {enviando ? "Enviando..." : "Enviar Avaliação"}
      </button>
    </section>
  );
}

// O backend pode mandar número ou texto; vazio e 0,0 não viram pino
function ponto(lat, lng) {
  if (lat == null || lng == null || lat === "" || lng === "") return null;
  const p = [Number(lat), Number(lng)];
  return p.every(Number.isFinite) && (p[0] || p[1]) ? p : null;
}

function icone(emoji, classe = "") {
  return L.divIcon({
    className: "mapa-pino-base",
    html: `<span class="mapa-pino ${classe}">${emoji}</span>`,
    iconSize: [38, 38],
    iconAnchor: [19, 19],
  });
}

const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services";

function MapaEntrega({ loja, casa, moto }) {
  const divRef = useRef(null);
  const mapaRef = useRef(null);
  const marcadores = useRef({});
  const animacao = useRef(0);
  const enquadrados = useRef("");

  // Cria o mapa uma vez só
  useEffect(() => {
    const mapa = L.map(divRef.current).setView([-23.81, -47.71], 14);
    const camada = (nome) =>
      L.tileLayer(`${ESRI}/${nome}/MapServer/tile/{z}/{y}/{x}`, {
        maxZoom: 19,
        attribution: "Tiles &copy; Esri",
      });
    const satelite = L.layerGroup([
      camada("World_Imagery"),
      camada("Reference/World_Transportation"),
      camada("Reference/World_Boundaries_and_Places"),
    ]).addTo(mapa);
    L.control.layers({ "Satélite": satelite, "Ruas": camada("World_Street_Map") }).addTo(mapa);
    mapaRef.current = mapa;

    return () => {
      cancelAnimationFrame(animacao.current);
      mapa.remove();
      marcadores.current = {};
      enquadrados.current = "";
    };
  }, []);

  // Atualiza os pinos a cada consulta, sem recriar o mapa
  useEffect(() => {
    const mapa = mapaRef.current;
    const m = marcadores.current;

    const fixo = (chave, pos, emoji, titulo) => {
      if (!pos) return;
      if (m[chave]) m[chave].setLatLng(pos);
      else m[chave] = L.marker(pos, { icon: icone(emoji), title: titulo }).addTo(mapa);
    };
    fixo("loja", loja, "🏪", "Loja");
    fixo("casa", casa, "🏠", "Seu endereço");

    if (moto && !m.moto) {
      m.moto = L.marker(moto, {
        icon: icone("🛵", "is-moto"),
        title: "Entregador",
        zIndexOffset: 1000,
      }).addTo(mapa);
    } else if (moto) {
      // Desliza da posição antiga até a nova
      cancelAnimationFrame(animacao.current);
      const de = m.moto.getLatLng();
      const inicio = performance.now();
      const passo = (agora) => {
        const t = Math.max(0, Math.min((agora - inicio) / 1500, 1));
        m.moto.setLatLng([de.lat + (moto[0] - de.lat) * t, de.lng + (moto[1] - de.lng) * t]);
        if (t < 1) animacao.current = requestAnimationFrame(passo);
      };
      animacao.current = requestAnimationFrame(passo);
    }

    // Reenquadra só quando surge um pino novo; depois respeita o zoom do cliente
    const pontos = [loja, casa, moto].filter(Boolean);
    const quais = [!!loja, !!casa, !!moto].join();
    if (pontos.length && enquadrados.current !== quais) {
      enquadrados.current = quais;
      mapa.fitBounds(pontos, { padding: [40, 40], maxZoom: 17 });
    } else if (moto && !mapa.getBounds().contains(moto)) {
      mapa.panTo(moto);
    }
  }, [loja?.[0], loja?.[1], casa?.[0], casa?.[1], moto?.[0], moto?.[1]]);

  return <div ref={divRef} className="mapa-entrega" />;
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
    // Celular congela o timer em segundo plano: atualiza assim que o cliente volta
    const aoVoltar = () => {
      if (document.visibilityState === "visible") buscarRastreio();
    };
    document.addEventListener("visibilitychange", aoVoltar);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", aoVoltar);
    };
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
        {dados.status === "F" && <CardAvaliacao idPedido={id_pedido} />}
      </div>
    );
  }

  const retirada = String(dados?.local_consumo || "").toUpperCase() === "RETIRADA";
  const etapas = retirada ? ETAPAS_RETIRADA : ETAPAS_DELIVERY;
  const etapaAtualIdx = indiceStatus(dados?.status);
  const etapaAtual = etapas[etapaAtualIdx] || etapas[0];
  const finalizado = dados?.status === "F";

  // Nomes que o GET /pedidos/publico/:id/rastrear precisa devolver
  const loja = ponto(dados?.loja_lat, dados?.loja_lng);
  const casa = ponto(dados?.destino_lat, dados?.destino_lng);
  const moto = ponto(dados?.motoboy_lat, dados?.motoboy_lng);
  // Mesmo limite do backend (RASTREIO_POSICAO_VELHA_SEG = 3 min)
  const semSinal =
    !!dados?.motoboy_atualizado_em && Date.now() - Date.parse(dados.motoboy_atualizado_em) > 180000;
  const mostrarMapa = dados?.status === "E" && !retirada && (loja || casa || moto);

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

        {finalizado && <CardAvaliacao key={id_pedido} idPedido={id_pedido} />}

        {/* Aviso se houver outra entrega antes */}
        {dados?.outra_entrega_na_frente && !finalizado && (
          <div className="correios-alerta">
            🛵 O entregador está fazendo uma parada próxima antes de chegar no seu endereço.
          </div>
        )}

        {mostrarMapa && (
          <section className="correios-card">
            <h3>Entregador no mapa</h3>
            <MapaEntrega loja={loja} casa={casa} moto={moto} />
            <p className="mapa-aviso" role="status">
              {erro
                ? "Sem conexão. Mostrando a última posição recebida."
                : moto && semSinal
                  ? "GPS do entregador sem sinal há alguns minutos. Mostrando a última posição."
                  : moto
                    ? "A posição é atualizada automaticamente."
                  : "Aguardando o sinal de GPS do entregador."}
            </p>
          </section>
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