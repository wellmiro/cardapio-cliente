import { useEffect, useRef, useState, useCallback } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import api from "../../services/api.js";
import "./localizacao.css";

/* ============================================================
   FLUXO LEGADO: /localizacao/:id_pedido  (sem alterações)
   ============================================================ */
function LocalizacaoPedido({ id_pedido }) {
  // estados: "inicial" | "buscando" | "enviando" | "enviado" | "erro"
  const [estado, setEstado] = useState("inicial");
  const [tipoErro, setTipoErro] = useState(""); // "permissao" | "outro"
  const ocupadoRef = useRef(false);
  const enviadoRef = useRef(false);

  const enviarLocalizacao = useCallback(async (latitude, longitude) => {
    try {
      setEstado("enviando");
      await api.post(`/pedidos/publico/${id_pedido}/localizacao`, { latitude, longitude });
      enviadoRef.current = true;
      setEstado("enviado");
    } catch (err) {
      console.error("Erro ao enviar localização", err);
      setTipoErro("outro");
      setEstado("erro");
    } finally {
      ocupadoRef.current = false;
    }
  }, [id_pedido]);

  const capturar = useCallback(() => {
    if (ocupadoRef.current || enviadoRef.current) return;

    if (!navigator.geolocation) {
      setTipoErro("outro");
      setEstado("erro");
      return;
    }

    ocupadoRef.current = true;
    setEstado("buscando");

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        enviarLocalizacao(pos.coords.latitude, pos.coords.longitude);
      },
      (err) => {
        console.error("Erro de GPS", err);
        ocupadoRef.current = false;
        setTipoErro(err.code === 1 ? "permissao" : "outro");
        setEstado("erro");
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  }, [enviarLocalizacao]);

  // Tenta capturar automaticamente ao abrir
  useEffect(() => {
    capturar();
  }, [capturar]);

  return (
    <div className="loc-page">
      <div className="loc-card">
        {estado === "enviado" ? (
          <div className="loc-sucesso">
            <div className="loc-icone-grande">✅</div>
            <h1>Localização enviada com sucesso!</h1>
            <p>O motoboy já recebeu sua rota ✅</p>
          </div>
        ) : (
          <>
            <div className="loc-icone-grande">📍</div>
            <h1>Sua localização para a entrega</h1>
            <p className="loc-sub">É só um toque. Não precisa digitar nada.</p>

            {(estado === "buscando" || estado === "enviando") && (
              <div className="loc-status">
                <div className="loc-spinner"></div>
                <span>{estado === "buscando" ? "Obtendo sua localização..." : "Enviando ao motoboy..."}</span>
              </div>
            )}

            {estado === "erro" && (
              <div className="loc-erro">
                {tipoErro === "permissao" ? (
                  <>
                    <strong>A localização está bloqueada.</strong>
                    <ul>
                      <li>Toque no <b>cadeado</b> (ou ícone de ajustes) ao lado do endereço do site e permita <b>Localização</b>.</li>
                      <li>Confira se o <b>GPS do celular</b> está ligado.</li>
                      <li>Depois toque em <b>Tentar novamente</b>.</li>
                    </ul>
                  </>
                ) : (
                  <strong>Não conseguimos obter ou enviar sua localização. Verifique o GPS e a internet e tente de novo.</strong>
                )}
              </div>
            )}

            {estado === "erro" ? (
              <button type="button" className="loc-btn" onClick={capturar}>
                Tentar novamente
              </button>
            ) : (
              <button
                type="button"
                className="loc-btn"
                onClick={capturar}
                disabled={estado === "buscando" || estado === "enviando"}
              >
                📍 Enviar minha localização ao motoboy
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/* ============================================================
   NOVO FLUXO: /localizacao?t=<token>
   ============================================================ */
const TIMEOUT_RENDER = 55000; // Render free pode levar ~50s para acordar

// Monta as linhas de texto de um endereço salvo (campos tratados de forma tolerante)
function formatarEndereco(e) {
  // campos do backend (endCompleto): endereco, numero, bairro, cidade, uf, referencia
  const rua = String(e.endereco || "").trim();
  const numero = e.numero ? String(e.numero).trim() : "";
  // endereco_texto pode já conter o número; só acrescenta se ainda não estiver lá
  const linha1 = numero && !rua.includes(numero) ? `${rua}, ${numero}` : rua;
  const linha2 = [e.bairro, [e.cidade, e.uf].filter(Boolean).join(" - ")].filter(Boolean).join(" • ");
  const linha3 = e.referencia ? `Ref.: ${e.referencia}` : "";
  return {
    titulo: "",
    linhas: [linha1, linha2, linha3].filter(Boolean),
  };
}

function idDoEndereco(e) {
  return e.id_endereco ?? e.id;
}

function LocalizacaoToken({ token }) {
  // estados: "carregando" | "escolher" | "buscando" | "enviando" | "confirmado" | "expirado" | "erro"
  const [estado, setEstado] = useState("carregando");
  const [enderecos, setEnderecos] = useState([]);
  const [tipoErro, setTipoErro] = useState(""); // "permissao" | "outro"
  const [origemErro, setOrigemErro] = useState(""); // "carregar" | "confirmar" | "gps"
  const [idSelecionado, setIdSelecionado] = useState(null);
  const [mensagemErro, setMensagemErro] = useState("");
  const [jaConfirmado, setJaConfirmado] = useState(false);
  const ocupadoRef = useRef(false);
  const confirmadoRef = useRef(false);

  const tokenEnc = encodeURIComponent(token);

  const tratarFalhaApi = useCallback((err, origem) => {
    const status = err?.response?.status;
    const msg = err?.response?.data?.error || "";
    // 410 = expirou | 404 "Link inválido" = token inexistente
    if (status === 410 || (status === 404 && /link/i.test(msg))) {
      setEstado("expirado");
      return;
    }
    // 409 = já confirmado (clique duplo ou link já usado)
    if (status === 409) {
      confirmadoRef.current = true;
      setJaConfirmado(true);
      setEstado("confirmado");
      return;
    }
    setTipoErro("outro");
    setOrigemErro(origem);
    // 400 / 404 (endereço) / 422 / 429: mensagem do servidor é clara para o cliente
    setMensagemErro([400, 404, 422, 429].includes(status) ? msg : "");
    setEstado("erro");
  }, []);

  const confirmar = useCallback(async (payload) => {
    if (confirmadoRef.current) return;
    try {
      setEstado("enviando");
      await api.post(`/publico/endereco-solicitacao/${tokenEnc}/confirmar`, payload, {
        timeout: TIMEOUT_RENDER,
      });
      confirmadoRef.current = true;
      setEstado("confirmado");
    } catch (err) {
      console.error("Erro ao confirmar endereço", err);
      tratarFalhaApi(err, "confirmar");
    } finally {
      ocupadoRef.current = false;
    }
  }, [tokenEnc, tratarFalhaApi]);

  const capturarGps = useCallback(() => {
    if (ocupadoRef.current || confirmadoRef.current) return;

    if (!navigator.geolocation) {
      setTipoErro("outro");
      setOrigemErro("gps");
      setEstado("erro");
      return;
    }

    ocupadoRef.current = true;
    setIdSelecionado(null);
    setEstado("buscando");

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        confirmar({ latitude: pos.coords.latitude, longitude: pos.coords.longitude });
      },
      (err) => {
        console.error("Erro de GPS", err);
        ocupadoRef.current = false;
        setTipoErro(err.code === 1 ? "permissao" : "outro");
        setOrigemErro("gps");
        setEstado("erro");
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  }, [confirmar]);

  const escolherEndereco = useCallback((e) => {
    if (ocupadoRef.current || confirmadoRef.current) return;
    ocupadoRef.current = true;
    setIdSelecionado(idDoEndereco(e));
    confirmar({ id_endereco: idDoEndereco(e) });
  }, [confirmar]);

  const carregar = useCallback(async () => {
    setEstado("carregando");
    try {
      const { data } = await api.get(`/publico/endereco-solicitacao/${tokenEnc}`, {
        timeout: TIMEOUT_RENDER,
      });
      if (data?.status === "EXPIRADO") {
        setEstado("expirado");
        return;
      }
      if (data?.status === "CONFIRMADO") {
        confirmadoRef.current = true;
        setJaConfirmado(true);
        setEstado("confirmado");
        return;
      }
      const lista = Array.isArray(data?.enderecos_salvos) ? data.enderecos_salvos : [];
      setEnderecos(lista);
      if (lista.length > 0) {
        setEstado("escolher");
      } else {
        capturarGps(); // sem endereços salvos: vai direto para o GPS
      }
    } catch (err) {
      console.error("Erro ao carregar solicitação", err);
      tratarFalhaApi(err, "carregar");
    }
  }, [tokenEnc, capturarGps, tratarFalhaApi]);

  useEffect(() => {
    let cancelado = false;
    // evita setState após desmontar (carregar é assíncrono)
    (async () => {
      if (!cancelado) await carregar();
    })();
    return () => {
      cancelado = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const tentarNovamente = () => {
    ocupadoRef.current = false;
    if (origemErro === "carregar") {
      carregar();
    } else if (enderecos.length > 0) {
      setIdSelecionado(null);
      setEstado("escolher");
    } else {
      capturarGps();
    }
  };

  /* ---------- telas ---------- */

  if (estado === "confirmado") {
    return (
      <div className="loc-page">
        <div className="loc-card loc-sucesso">
          <div className="loc-icone-grande">✅</div>
          <h1>Endereço confirmado!</h1>
          <p>
            {jaConfirmado
              ? "Este endereço já foi confirmado. Seu pedido segue para entrega."
              : "Seu pedido já segue para entrega. Pode fechar esta página."}
          </p>
        </div>
      </div>
    );
  }

  if (estado === "expirado") {
    return (
      <div className="loc-page">
        <div className="loc-card">
          <div className="loc-icone-grande">⏰</div>
          <h1>Este link expirou</h1>
          <p>
            Esse link não é mais válido. Volte ao <b>WhatsApp</b> e responda o seu
            endereço direto na conversa que a gente continua o pedido por lá.
          </p>
        </div>
      </div>
    );
  }

  const ocupado = estado === "buscando" || estado === "enviando";

  return (
    <div className="loc-page">
      <div className="loc-card">
        <div className="loc-icone-grande">📍</div>
        <h1>Confirme o endereço de entrega</h1>

        {estado === "carregando" && (
          <>
            <p className="loc-sub">Aguarde um instante...</p>
            <div className="loc-status">
              <div className="loc-spinner"></div>
              <span>Carregando seus dados...</span>
            </div>
            <p className="loc-dica">Na primeira abertura pode levar até 1 minuto.</p>
          </>
        )}

        {estado !== "carregando" && (
          <p className="loc-sub">
            {enderecos.length > 0
              ? "Toque no endereço para onde devemos entregar."
              : "É só um toque. Não precisa digitar nada."}
          </p>
        )}

        {ocupado && (
          <div className="loc-status">
            <div className="loc-spinner"></div>
            <span>{estado === "buscando" ? "Obtendo sua localização..." : "Confirmando endereço..."}</span>
          </div>
        )}

        {estado === "erro" && (
          <div className="loc-erro">
            {origemErro === "gps" && tipoErro === "permissao" ? (
              <>
                <strong>A localização está bloqueada.</strong>
                <ul>
                  <li>Toque no <b>cadeado</b> (ou ícone de ajustes) ao lado do endereço do site e permita <b>Localização</b>.</li>
                  <li>Confira se o <b>GPS do celular</b> está ligado.</li>
                  <li>Depois toque em <b>Tentar novamente</b>.</li>
                </ul>
              </>
            ) : (
              <strong>
                {mensagemErro
                  ? mensagemErro
                  : origemErro === "carregar"
                  ? "Não conseguimos carregar seus dados. Verifique a internet e tente de novo."
                  : "Não conseguimos confirmar o endereço. Verifique o GPS e a internet e tente de novo."}
              </strong>
            )}
          </div>
        )}

        {estado === "erro" && (
          <button type="button" className="loc-btn" onClick={tentarNovamente}>
            Tentar novamente
          </button>
        )}

        {/* Lista de endereços salvos (1 clique) */}
        {(estado === "escolher" || (ocupado && enderecos.length > 0)) && (
          <>
            <div className="loc-lista">
              {enderecos.map((e) => {
                const id = idDoEndereco(e);
                const { titulo, linhas } = formatarEndereco(e);
                const selecionado = ocupado && idSelecionado === id;
                return (
                  <button
                    type="button"
                    key={id}
                    className={`loc-endereco${selecionado ? " loc-endereco-ativo" : ""}`}
                    onClick={() => escolherEndereco(e)}
                    disabled={ocupado}
                  >
                    <span className="loc-endereco-pin">🏠</span>
                    <span className="loc-endereco-texto">
                      {titulo && <strong>{titulo}</strong>}
                      {linhas.map((l, i) => (
                        <span key={i}>{l}</span>
                      ))}
                    </span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              className="loc-btn loc-btn-sec"
              onClick={capturarGps}
              disabled={ocupado}
            >
              📍 Usar minha localização atual (GPS)
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/* ============================================================
   Roteamento interno: token (?t=) x id_pedido (legado)
   ============================================================ */
function Localizacao() {
  const { id_pedido } = useParams();
  const [searchParams] = useSearchParams();
  const token = searchParams.get("t");

  if (token) return <LocalizacaoToken token={token} />;

  if (id_pedido) return <LocalizacaoPedido id_pedido={id_pedido} />;

  // /localizacao sem id e sem token
  return (
    <div className="loc-page">
      <div className="loc-card">
        <div className="loc-icone-grande">⚠️</div>
        <h1>Link inválido</h1>
        <p>Volte ao WhatsApp e responda o seu endereço direto na conversa.</p>
      </div>
    </div>
  );
}

export default Localizacao;

// nova atualização